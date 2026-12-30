-- AI assistant, AI insights and analytics.
--
-- The assistant only reads. The API Worker runs a fixed set of queries as the signed-in
-- person, so row level security decides what it can see, and the model never writes SQL.
-- Conversations are private to the person who had them, even within an organization.

-- consent ----------------------------------------------------------------------------
-- Separate from document processing: this covers questions and figures from any record,
-- including ones typed in by hand.
alter table public.user_preferences add column ai_assistant_accepted_at timestamptz;
grant update (ai_assistant_accepted_at) on public.user_preferences to authenticated;

-- conversations ----------------------------------------------------------------------
create table public.ai_conversations (
  -- Chosen by the browser, so asking twice doesn't start two.
  id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  unique (id, organization_id, user_id)
);
create index ai_conversations_user_idx on public.ai_conversations (user_id, organization_id, last_message_at desc);
create index ai_conversations_org_idx on public.ai_conversations (organization_id);

create table public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null,
  organization_id uuid not null,
  user_id uuid not null,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(content) between 1 and 12000),
  -- The question an answer belongs to. Unique, so a question gets one answer.
  reply_to uuid unique references public.ai_messages (id) on delete cascade,
  -- For questions: whether the answer has arrived. Answers are always 'answered'.
  status text not null default 'pending' check (status in ('pending', 'answered', 'failed')),
  error_code text check (error_code ~ '^[a-z_]{1,40}$'),
  -- Records the answer links to: [{ "ref": 1, "kind": "invoice", "id": "...", "label": "INV-1" }]
  record_links jsonb not null default '[]' check (jsonb_typeof(record_links) = 'array'),
  -- What was looked up, in words: ["Invoices, all dates"]
  based_on jsonb not null default '[]' check (jsonb_typeof(based_on) = 'array'),
  ai_model text check (char_length(ai_model) <= 100),
  -- clock_timestamp keeps a question before its answer.
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default now(),
  check ((role = 'assistant') = (reply_to is not null)),
  foreign key (conversation_id, organization_id, user_id) references public.ai_conversations (id, organization_id, user_id) on delete cascade
);
create index ai_messages_conversation_idx on public.ai_messages (conversation_id, organization_id, user_id);
create index ai_messages_created_idx on public.ai_messages (conversation_id, created_at desc);
create trigger set_updated_at before update on public.ai_messages for each row execute function private.set_updated_at();

-- insights -----------------------------------------------------------------------------
-- Gemini's wording for findings the app calculated. "fact" is the calculated sentence it was
-- written for; once the figures change, the two no longer match and the wording isn't shown.
create table public.ai_insights (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  created_by uuid references public.profiles (id) on delete set null,
  date_from date not null,
  date_to date not null check (date_to >= date_from),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  -- [{ "code": "...", "fact": "...", "explanation": "...", "suggestion": "..." }]
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 12 and octet_length(items::text) <= 40000),
  ai_model text not null check (char_length(ai_model) <= 100),
  created_at timestamptz not null default now(),
  unique (organization_id, date_from, date_to, currency)
);
create index ai_insights_created_by_idx on public.ai_insights (created_by);

-- One row for each request sent to Gemini. Apart from the messages, so deleting a
-- conversation doesn't reset the limit. Nobody reads it through the API.
create table public.ai_usage (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  feature text not null check (feature in ('assistant', 'insights')),
  created_at timestamptz not null default now()
);
create index ai_usage_org_idx on public.ai_usage (organization_id, created_at desc);
create index ai_usage_user_idx on public.ai_usage (user_id);

-- access ------------------------------------------------------------------------------
alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;
alter table public.ai_insights enable row level security;
alter table public.ai_usage enable row level security;
revoke all on public.ai_conversations, public.ai_messages, public.ai_insights, public.ai_usage from anon, authenticated;
grant select, delete on public.ai_conversations, public.ai_messages to authenticated;
grant update (title) on public.ai_conversations to authenticated;
grant select on public.ai_insights to authenticated;
grant all on public.ai_conversations, public.ai_messages, public.ai_insights, public.ai_usage to service_role;

create policy "People read their own conversations" on public.ai_conversations for select to authenticated
  using (user_id = (select auth.uid()) and private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "People rename their own conversations" on public.ai_conversations for update to authenticated
  using (user_id = (select auth.uid()) and private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]))
  with check (user_id = (select auth.uid()) and private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "People delete their own conversations" on public.ai_conversations for delete to authenticated
  using (user_id = (select auth.uid()) and private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "People read their own messages" on public.ai_messages for select to authenticated
  using (user_id = (select auth.uid()) and private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "People delete their own messages" on public.ai_messages for delete to authenticated
  using (user_id = (select auth.uid()) and private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "Members read their organization's insights" on public.ai_insights for select to authenticated
  using (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));

-- asking --------------------------------------------------------------------------------
-- Checks consent and the limits, and counts the request.
create function private.use_assistant(target_organization uuid, used_for text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is null or not private.has_org_role(target_organization, array['owner', 'admin', 'member']::public.organization_role[]) then
    raise exception 'Organization not found' using errcode = 'DF033';
  end if;
  if not exists (select 1 from public.user_preferences where user_id = caller and ai_assistant_accepted_at is not null) then
    raise exception 'The assistant has not been accepted' using errcode = 'DF031';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(target_organization::text, 7));
  if (select count(*) from public.ai_usage where organization_id = target_organization and created_at > now() - interval '1 hour') >= 30
    or (select count(*) from public.ai_usage where organization_id = target_organization and created_at > now() - interval '1 day') >= 100 then
    raise exception 'Assistant limit reached' using errcode = 'DF030';
  end if;
  insert into public.ai_usage (organization_id, user_id, feature) values (target_organization, caller, used_for);
end;
$$;

-- Saves a question, starting the conversation if it's the first. Asking again with the same
-- id retries a failed one. Returns null when it already has its answer.
create function private.ask_assistant(conversation uuid, target_organization uuid, message uuid, question text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  conv public.ai_conversations;
  msg public.ai_messages;
  clean text := btrim(question, E' \t\r\n');
begin
  if conversation is null or message is null or clean is null or char_length(clean) not between 1 and 1000 then
    raise exception 'Unusable question' using errcode = '22023';
  end if;
  select * into conv from public.ai_conversations where id = conversation for update;
  if found then
    if conv.user_id is distinct from caller or conv.organization_id is distinct from target_organization then
      raise exception 'Conversation not found' using errcode = 'DF033';
    end if;
  else
    -- Membership and consent are checked by use_assistant below, in the same transaction.
    if caller is null or not private.has_org_role(target_organization, array['owner', 'admin', 'member']::public.organization_role[]) then
      raise exception 'Organization not found' using errcode = 'DF033';
    end if;
    insert into public.ai_conversations (id, organization_id, user_id, title)
    values (conversation, target_organization, caller, left(regexp_replace(clean, '\s+', ' ', 'g'), 80)) returning * into conv;
  end if;

  select * into msg from public.ai_messages where id = message;
  if found then
    if msg.conversation_id is distinct from conv.id or msg.role <> 'user' then
      raise exception 'Message not found' using errcode = 'DF033';
    end if;
    if msg.status = 'answered' then
      return null;
    end if;
  end if;
  -- One at a time. After two minutes the Worker has stopped, whatever happened to it.
  if exists (select 1 from public.ai_messages m where m.conversation_id = conv.id and m.status = 'pending' and m.updated_at > now() - interval '2 minutes') then
    raise exception 'Still answering' using errcode = 'DF032';
  end if;
  perform private.use_assistant(conv.organization_id, 'assistant');

  if msg.id is not null then
    update public.ai_messages set status = 'pending', error_code = null where id = msg.id returning * into msg;
  else
    insert into public.ai_messages (id, conversation_id, organization_id, user_id, role, content)
    values (message, conv.id, conv.organization_id, conv.user_id, 'user', clean) returning * into msg;
  end if;
  update public.ai_conversations set last_message_at = now() where id = conv.id;
  return jsonb_build_object(
    'question', msg.content,
    'history', (select coalesce(jsonb_agg(jsonb_build_object('role', h.role, 'content', left(h.content, 700)) order by h.created_at), '[]') from (
      select m.role, m.content, m.created_at from public.ai_messages m
      where m.conversation_id = conv.id and m.status = 'answered' and m.created_at < msg.created_at order by m.created_at desc limit 6) h)
  );
end;
$$;
create function public.ask_assistant(conversation_id uuid, organization_id uuid, message_id uuid, question text) returns jsonb language sql set search_path = ''
as $$ select private.ask_assistant(conversation_id, organization_id, message_id, question); $$;

create function public.start_insights(organization_id uuid) returns void language sql set search_path = ''
as $$ select private.use_assistant(organization_id, 'insights'); $$;

-- called only by the Worker, with the secret key, so nobody can write an answer in the AI's name
-- Does nothing, and returns null, if the question was deleted or cleared meanwhile.
create function public.save_answer(message_id uuid, answer text, links jsonb, looked_up jsonb, model text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  asked public.ai_messages;
  saved public.ai_messages;
begin
  update public.ai_messages m set status = 'answered', error_code = null where m.id = message_id and m.role = 'user' and m.status <> 'answered' returning * into asked;
  if not found then
    return null;
  end if;
  insert into public.ai_messages (conversation_id, organization_id, user_id, role, content, reply_to, status, record_links, based_on, ai_model)
  values (asked.conversation_id, asked.organization_id, asked.user_id, 'assistant', answer, asked.id, 'answered', links, looked_up, model) returning * into saved;
  update public.ai_conversations set last_message_at = now() where id = asked.conversation_id;
  return to_jsonb(saved);
end;
$$;

create function public.fail_answer(message_id uuid, code text)
returns void
language sql
set search_path = ''
as $$
  update public.ai_messages m set status = 'failed', error_code = code where m.id = message_id and m.role = 'user' and m.status = 'pending';
$$;

create function public.save_insights(organization_id uuid, date_from date, date_to date, currency text, items jsonb, model text)
returns void
language sql
set search_path = ''
as $$
  insert into public.ai_insights (organization_id, date_from, date_to, currency, items, ai_model) values ($1, $2, $3, $4, $5, $6)
  on conflict (organization_id, date_from, date_to, currency) do update set items = excluded.items, ai_model = excluded.ai_model, created_at = now();
$$;

-- totals --------------------------------------------------------------------------------
-- Everything below is SECURITY INVOKER over the list views, so row level security applies.

-- One definition of what counts, for the assistant and the analytics page. Duplicates are left
-- out of every figure and counted on their own; so are cancelled invoices and orders.
-- split_by: 'status' (payment status, order status or expense category), 'party', 'day', 'month', 'year' or 'none'.
create function public.record_totals(organization_id uuid, kind text, date_from date, date_to date, split_by text, party text default null, status text default null)
returns table (currency text, label text, records bigint, total text, paid text, outstanding text, overdue bigint, overdue_amount text, duplicates bigint, cancelled bigint, without_amount bigint)
language sql
stable
set search_path = ''
as $$
  with r as (
    select l.invoice_date as day, l.vendor_name as party, l.payment_status as state, l.currency, l.total_amount as total, l.amount_paid as paid, greatest(l.balance, 0) as balance, l.is_duplicate, l.payment_status = 'cancelled' as cancelled
    from public.invoice_list l where record_totals.kind = 'invoice' and l.organization_id = record_totals.organization_id
    union all
    select l.receipt_date, l.merchant_name, null, l.currency, l.total_amount, null, null, l.is_duplicate, false
    from public.receipt_list l where record_totals.kind = 'receipt' and l.organization_id = record_totals.organization_id
    union all
    select l.order_date, l.supplier_name, l.order_status, l.currency, l.total_amount, null, null, l.is_duplicate, l.order_status = 'cancelled'
    from public.purchase_order_list l where record_totals.kind = 'purchase_order' and l.organization_id = record_totals.organization_id
    union all
    select l.expense_date, l.merchant_name, l.expense_category, l.currency, l.amount, null, null, l.is_duplicate, false
    from public.expense_list l where record_totals.kind = 'expense' and l.organization_id = record_totals.organization_id
  ), f as (
    select r.*, not r.is_duplicate and not r.cancelled as counts,
      case record_totals.split_by
        when 'status' then r.state
        when 'party' then lower(regexp_replace(btrim(r.party), '\s+', ' ', 'g'))
        when 'day' then r.day::text
        when 'month' then to_char(r.day, 'YYYY-MM')
        when 'year' then to_char(r.day, 'YYYY')
      end as grp
    from r
    where (date_from is null or r.day >= date_from) and (date_to is null or r.day <= date_to)
      and (record_totals.party is null or strpos(lower(r.party), lower(btrim(record_totals.party))) > 0)
      and (record_totals.status is null or r.state = record_totals.status)
  )
  select f.currency, case when record_totals.split_by = 'party' then min(btrim(f.party)) else f.grp end,
    count(*) filter (where f.counts), coalesce(sum(f.total) filter (where f.counts), 0)::text, coalesce(sum(f.paid) filter (where f.counts), 0)::text, coalesce(sum(f.balance) filter (where f.counts), 0)::text,
    count(*) filter (where f.counts and f.state = 'overdue'), coalesce(sum(f.balance) filter (where f.counts and f.state = 'overdue'), 0)::text,
    count(*) filter (where f.is_duplicate), count(*) filter (where f.cancelled and not f.is_duplicate), count(*) filter (where f.counts and f.total is null)
  from f group by f.currency, f.grp;
$$;

-- How long invoices took to be paid in full, by the day of their last payment.
create function public.payment_totals(organization_id uuid, date_from date, date_to date)
returns table (currency text, settled bigint, on_time bigint, late bigint, average_days integer)
language sql
stable
set search_path = ''
as $$
  select p.currency, count(*), count(*) filter (where p.settled_on <= p.due_date), count(*) filter (where p.settled_on > p.due_date),
    round(avg(greatest(p.settled_on - p.invoice_date, 0)))::integer
  from (
    select l.currency, l.invoice_date, l.due_date, (select max(y.payment_date) from public.invoice_payments y where y.invoice_id = l.id) as settled_on
    from public.invoice_list l where l.organization_id = payment_totals.organization_id and l.payment_status = 'paid' and not l.is_duplicate
  ) p
  where p.settled_on is not null and (date_from is null or p.settled_on >= date_from) and (date_to is null or p.settled_on <= date_to)
  group by p.currency;
$$;

-- Documents by upload day, in the reader's own time zone.
create function public.document_stats(organization_id uuid, date_from date, date_to date, time_zone text, category text default null)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with zone as (select coalesce((select z.name from pg_catalog.pg_timezone_names z where z.name = time_zone limit 1), 'UTC') as name),
  span as (select date_from::timestamp at time zone zone.name as starts, (date_to + 1)::timestamp at time zone zone.name as ends from zone),
  d as (
    select o.id, o.processing_status, o.document_category from public.documents o, span
    where o.organization_id = document_stats.organization_id and o.deletion_requested_at is null
      and (document_stats.category is null or o.document_category::text = document_stats.category)
      and (span.starts is null or o.uploaded_at >= span.starts) and (span.ends is null or o.uploaded_at < span.ends)
  ), j as (
    select k.job_status, k.started_at, k.completed_at from public.document_processing_jobs k, span
    where k.organization_id = document_stats.organization_id and (span.starts is null or k.created_at >= span.starts) and (span.ends is null or k.created_at < span.ends)
      and (document_stats.category is null or exists (select 1 from public.documents o where o.id = k.document_id and o.document_category::text = document_stats.category))
  )
  select jsonb_build_object(
    'documents', count(*),
    'processed', count(*) filter (where d.processing_status in ('processed', 'needs_review')),
    'needs_review', count(*) filter (where d.processing_status = 'needs_review'),
    'failed', count(*) filter (where d.processing_status = 'failed'),
    'not_processed', count(*) filter (where d.processing_status in ('uploaded', 'pending', 'processing')),
    'by_category', (select coalesce(jsonb_object_agg(c.document_category, c.n), '{}') from (select x.document_category, count(*) as n from d x group by 1) c),
    'invalid', (select count(distinct v.document_id) from public.document_validations v join d x on x.id = v.document_id where v.superseded_at is null and v.status = 'invalid'),
    'possible_duplicates', (select count(distinct m.document_id) from public.duplicate_detection_results m join d x on x.id = m.document_id where m.review_status in ('pending', 'later')
      and not exists (select 1 from public.duplicate_detection_results s where s.record_id = m.record_id and s.review_status = 'confirmed')),
    'finished_jobs', (select count(*) from j where j.job_status = 'completed'),
    'failed_jobs', (select count(*) from j where j.job_status = 'failed'),
    'average_seconds', (select round(avg(extract(epoch from j.completed_at - j.started_at)))::integer from j where j.job_status = 'completed' and j.started_at is not null)
  ) from d;
$$;

-- Records whose current check found required values missing. Newest check first.
create function public.missing_information(organization_id uuid, kind text, longest integer)
returns table (record_kind text, record_id uuid, label text, fields text[], found bigint)
language sql
stable
set search_path = ''
as $$
  select v.kind, v.record_id, coalesce(
      (select coalesce(i.invoice_number, i.vendor_name) from public.invoices i where i.id = v.record_id), (select coalesce(r.merchant_name, r.receipt_number) from public.receipts r where r.id = v.record_id),
      (select coalesce(o.purchase_order_number, o.supplier_name) from public.purchase_orders o where o.id = v.record_id), (select coalesce(e.merchant_name, e.description) from public.expenses e where e.id = v.record_id),
      (select d.file_name from public.documents d where d.id = v.document_id)),
    array_agg(s.field order by s.position), count(*) over ()
  from public.document_validations v join public.document_validation_issues s on s.validation_id = v.id and s.code = 'missing' and s.severity in ('error', 'warning')
  where v.organization_id = missing_information.organization_id and v.superseded_at is null and (missing_information.kind is null or v.kind = missing_information.kind)
  group by v.id, v.kind, v.record_id, v.document_id, v.checked_at order by v.checked_at desc, v.id limit least(greatest(longest, 1), 50);
$$;

-- Everything the analytics page shows for one period, from a single snapshot.
create function public.analytics_report(organization_id uuid, date_from date, date_to date, time_zone text)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
#variable_conflict use_column
declare
  org uuid := analytics_report.organization_id;
  starts date := analytics_report.date_from;
  ends date := analytics_report.date_to;
  bucket text;
begin
  if starts is null or ends is null or ends < starts or ends - starts > 366 * 20 then
    raise exception 'Unusable period' using errcode = '22023';
  end if;
  bucket := case when ends - starts <= 62 then 'day' when ends - starts <= 366 * 3 then 'month' else 'year' end;
  return jsonb_build_object(
    'bucket', bucket,
    'invoices', (select coalesce(jsonb_agg(t), '[]') from public.record_totals(org, 'invoice', starts, ends, 'status') t),
    'invoice_trend', (select coalesce(jsonb_agg(t), '[]') from public.record_totals(org, 'invoice', starts, ends, bucket) t),
    'receipts', (select coalesce(jsonb_agg(t), '[]') from public.record_totals(org, 'receipt', starts, ends, 'none') t),
    'orders', (select coalesce(jsonb_agg(t), '[]') from public.record_totals(org, 'purchase_order', starts, ends, 'status') t),
    'expenses', (select coalesce(jsonb_agg(t), '[]') from public.record_totals(org, 'expense', starts, ends, 'status') t),
    'expense_trend', (select coalesce(jsonb_agg(t), '[]') from public.record_totals(org, 'expense', starts, ends, bucket) t),
    'payments', (select coalesce(jsonb_agg(t), '[]') from public.payment_totals(org, starts, ends) t),
    'vendors', (select coalesce(jsonb_agg(to_jsonb(v) - 'place' order by v.place), '[]') from (
      select t.currency, t.label, t.records, t.total, t.paid, t.outstanding, count(*) over (partition by t.currency) as vendors,
        row_number() over (partition by t.currency order by t.total::numeric desc, t.label) as place
      from public.record_totals(org, 'invoice', starts, ends, 'party') t where t.label is not null and t.records > 0) v where v.place <= 10),
    'largest_expenses', (select coalesce(jsonb_agg(to_jsonb(e) - 'place' order by e.place), '[]') from (
      select l.id, coalesce(l.merchant_name, l.description) as label, l.expense_date as day, l.expense_category as category, l.currency, l.amount::text as amount,
        row_number() over (partition by l.currency order by l.amount desc, l.id) as place
      from public.expense_list l where l.organization_id = org and l.expense_date between starts and ends and l.amount is not null and not l.is_duplicate) e where e.place <= 5),
    'overdue_invoices', (select coalesce(jsonb_agg(to_jsonb(i) - 'place' order by i.place), '[]') from (
      select l.id, coalesce(l.invoice_number, l.vendor_name) as label, l.vendor_name as vendor, l.due_date as day, l.currency, l.balance::text as amount,
        row_number() over (partition by l.currency order by l.due_date, l.id) as place
      from public.invoice_list l where l.organization_id = org and l.invoice_date between starts and ends and l.payment_status = 'overdue' and not l.is_duplicate) i where i.place <= 5),
    'documents', public.document_stats(org, starts, ends, analytics_report.time_zone),
    -- Records with no date can't belong to any period.
    'undated', (select (select count(*) from public.invoices where organization_id = org and invoice_date is null) + (select count(*) from public.receipts where organization_id = org and receipt_date is null)
      + (select count(*) from public.purchase_orders where organization_id = org and order_date is null) + (select count(*) from public.expenses where organization_id = org and expense_date is null))
  );
end;
$$;

-- function access -----------------------------------------------------------------------
revoke all on function private.use_assistant(uuid, text), private.ask_assistant(uuid, uuid, uuid, text), public.ask_assistant(uuid, uuid, uuid, text), public.start_insights(uuid),
  public.save_answer(uuid, text, jsonb, jsonb, text), public.fail_answer(uuid, text), public.save_insights(uuid, date, date, text, jsonb, text),
  public.record_totals(uuid, text, date, date, text, text, text), public.payment_totals(uuid, date, date), public.document_stats(uuid, date, date, text, text), public.missing_information(uuid, text, integer), public.analytics_report(uuid, date, date, text)
from public, anon, authenticated;
grant execute on function private.use_assistant(uuid, text), private.ask_assistant(uuid, uuid, uuid, text), public.ask_assistant(uuid, uuid, uuid, text), public.start_insights(uuid),
  public.record_totals(uuid, text, date, date, text, text, text), public.payment_totals(uuid, date, date), public.document_stats(uuid, date, date, text, text), public.missing_information(uuid, text, integer), public.analytics_report(uuid, date, date, text)
to authenticated;
grant execute on function public.save_answer(uuid, text, jsonb, jsonb, text), public.fail_answer(uuid, text), public.save_insights(uuid, date, date, text, jsonb, text) to service_role;
