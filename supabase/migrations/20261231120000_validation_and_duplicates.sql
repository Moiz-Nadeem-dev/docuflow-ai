-- Validation and duplicate detection.
--
-- Every AI result and every edit is checked here, in the same transaction, so a result on
-- screen never describes older values. The browser can only read what was found and send a
-- decision about a duplicate. Nothing is ever deleted or changed because of a check.

-- validation results ----------------------------------------------------------
-- One current result per record. Editing marks it outdated (superseded_at) and adds a new one.
-- document_id is empty for records typed in by hand.
create table public.document_validations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('invoice', 'receipt', 'purchase_order', 'expense')),
  record_id uuid not null,
  document_id uuid,
  status text not null check (status in ('valid', 'needs_review', 'invalid')),
  checked_at timestamptz not null default now(),
  superseded_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (document_id, organization_id) references public.documents (id, organization_id) on delete set null (document_id)
);
create unique index document_validations_current_idx on public.document_validations (record_id) where superseded_at is null;
create index document_validations_record_idx on public.document_validations (record_id, created_at desc);
create index document_validations_document_idx on public.document_validations (document_id, organization_id) where document_id is not null;
create index document_validations_org_idx on public.document_validations (organization_id, status) where superseded_at is null;

create table public.document_validation_issues (
  id uuid primary key default gen_random_uuid(),
  validation_id uuid not null,
  organization_id uuid not null,
  position integer not null,
  field text not null,
  severity text not null check (severity in ('error', 'warning', 'info')),
  code text not null,
  message text not null,
  suggestion text,
  unique (validation_id, position),
  foreign key (validation_id, organization_id) references public.document_validations (id, organization_id) on delete cascade
);

-- duplicates ------------------------------------------------------------------
-- One row per pair of records that look alike. record_id is the newer one.
create table public.duplicate_detection_results (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('invoice', 'receipt', 'purchase_order', 'expense')),
  record_id uuid not null,
  document_id uuid,
  match_record_id uuid not null,
  match_document_id uuid,
  match_type text not null check (match_type in ('exact', 'likely', 'similar')),
  -- Only used to put the strongest matches first.
  match_score smallint not null check (match_score between 0 and 100),
  matching_reasons text[] not null check (cardinality(matching_reasons) > 0),
  review_status text not null default 'pending' check (review_status in ('pending', 'later', 'confirmed', 'dismissed')),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  -- Whether the newer record is left out of totals: once someone confirms it, or while a strong match waits for a decision.
  excluded boolean not null generated always as (review_status = 'confirmed' or (review_status in ('pending', 'later') and match_type in ('exact', 'likely'))) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (record_id <> match_record_id),
  unique (record_id, match_record_id),
  foreign key (document_id, organization_id) references public.documents (id, organization_id) on delete set null (document_id),
  foreign key (match_document_id, organization_id) references public.documents (id, organization_id) on delete set null (match_document_id)
);
create index duplicate_results_match_idx on public.duplicate_detection_results (match_record_id);
create index duplicate_results_org_idx on public.duplicate_detection_results (organization_id, review_status);
create index duplicate_results_document_idx on public.duplicate_detection_results (document_id, organization_id) where document_id is not null;
create index duplicate_results_match_document_idx on public.duplicate_detection_results (match_document_id, organization_id) where match_document_id is not null;
create index duplicate_results_reviewed_by_idx on public.duplicate_detection_results (reviewed_by);
create trigger set_updated_at before update on public.duplicate_detection_results for each row execute function private.set_updated_at();

-- Every decision, in order. Kept when a record, and with it the match, is deleted.
create table public.duplicate_review_actions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  result_id uuid references public.duplicate_detection_results (id) on delete set null,
  record_id uuid not null,
  match_record_id uuid not null,
  -- 'reopened' is the system's own: the records became more alike after someone said they weren't duplicates.
  action text not null check (action in ('confirmed', 'dismissed', 'later', 'reopened')),
  previous_status text not null,
  user_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index duplicate_review_actions_result_idx on public.duplicate_review_actions (result_id, created_at);
create index duplicate_review_actions_org_idx on public.duplicate_review_actions (organization_id, created_at desc);
create index duplicate_review_actions_user_idx on public.duplicate_review_actions (user_id);

-- access: members read, nobody writes directly
alter table public.document_validations enable row level security;
alter table public.document_validation_issues enable row level security;
alter table public.duplicate_detection_results enable row level security;
alter table public.duplicate_review_actions enable row level security;
revoke all on public.document_validations, public.document_validation_issues, public.duplicate_detection_results, public.duplicate_review_actions from anon, authenticated;
grant select on public.document_validations, public.document_validation_issues, public.duplicate_detection_results, public.duplicate_review_actions to authenticated;
grant all on public.document_validations, public.document_validation_issues, public.duplicate_detection_results, public.duplicate_review_actions to service_role;
create policy "Members read their organization's validations" on public.document_validations
  for select to authenticated using (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "Members read their organization's validation issues" on public.document_validation_issues
  for select to authenticated using (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "Members read their organization's duplicates" on public.duplicate_detection_results
  for select to authenticated using (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "Members read their organization's duplicate decisions" on public.duplicate_review_actions
  for select to authenticated using (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));

-- Phase 5's flag on invoices worked only for an identical vendor and number, and nobody could overrule it.
drop view public.invoice_list, public.receipt_list, public.purchase_order_list, public.expense_list;
drop trigger flag_duplicate_invoice on public.invoices;
drop trigger promote_duplicate_invoice on public.invoices;
drop function private.flag_duplicate_invoice();
drop function private.promote_duplicate_invoice();
drop index public.invoices_number_idx;
alter table public.invoices drop column is_duplicate;

-- checking one record -----------------------------------------------------------
create function private.show_amount(v numeric, currency text)
returns text
language sql
immutable
set search_path = ''
as $$
  select to_char(v, case when currency in ('BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF') and v = trunc(v) then 'FM999,999,999,999,990' else 'FM999,999,999,999,990.00' end);
$$;

create function private.is_currency(code text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select code = any (string_to_array('AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLF CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VED VES VND VUV WST XAF XCD XCG XOF XPF YER ZAR ZMW ZWG', ' '));
$$;

create function private.issue(field text, severity text, code text, message text, suggestion text default null)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('field', field, 'severity', severity, 'code', code, 'message', message, 'suggestion', suggestion);
$$;

-- Everything wrong or doubtful about a record, as a list of issues.
--   error    a required value is missing or can't be right      -> invalid
--   warning  a person should look at it                         -> needs_review
--   info     worth knowing, and doesn't change the status
create function private.find_issues(kind text, r jsonb, items jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  found jsonb := '[]';
  field text;
  need record;
  date_key text := case kind when 'invoice' then 'invoice_date' when 'receipt' then 'receipt_date' when 'purchase_order' then 'order_date' else 'expense_date' end;
  end_key text := case kind when 'invoice' then 'due_date' when 'purchase_order' then 'delivery_date' end;
  total_key text := case kind when 'expense' then 'amount' else 'total_amount' end;
  day date := (r ->> date_key)::date;
  last_day date := (r ->> end_key)::date;
  currency text := r ->> 'currency';
  total numeric := (r ->> total_key)::numeric;
  subtotal numeric := (r ->> 'subtotal')::numeric;
  tax numeric := (r ->> 'tax')::numeric;
  discount numeric := (r ->> 'discount')::numeric;
  -- One cent, or one whole unit for currencies without cents.
  unit numeric := case when private.show_amount(1, r ->> 'currency') = '1' then 1 else 0.01 end;
  slack numeric;
  expected numeric;
  lines numeric;
  counted integer;
  wrong text;
  what text;
begin
  -- What the AI read but the record couldn't take, such as a negative total, a day that doesn't exist, or "$".
  for field in
    select f from unnest(private.record_fields(kind)) f
    where r ->> f is null and jsonb_typeof(r -> 'extracted_data' -> f) in ('string', 'number') and btrim(r -> 'extracted_data' ->> f) <> '' and not r -> 'edited_fields' ? f
  loop
    found := found || private.issue(field, case when field in (date_key, end_key, total_key, 'subtotal', 'tax', 'discount') then 'error' else 'warning' end, 'unreadable',
      format('The document shows “%s”, which can''t be used as it is.', left(r -> 'extracted_data' ->> field, 80)),
      case when field = 'currency' then 'Choose the currency from the original. Some signs, such as $, are shared by several.' else 'Enter the value from the original.' end);
  end loop;

  -- Required values.
  for need in
    select * from (values
      ('invoice', 'invoice_number', 'error', 'There''s no invoice number.', 'Enter the number printed on the invoice.'),
      ('invoice', 'invoice_date', 'error', 'There''s no invoice date.', 'Enter the date printed on the invoice.'),
      ('invoice', 'vendor_name', 'error', 'There''s no vendor.', 'Enter who sent the invoice.'),
      ('invoice', 'total_amount', 'error', 'There''s no total.', null),
      ('invoice', 'due_date', 'info', 'There''s no due date, so this can''t show as overdue.', null),
      ('receipt', 'merchant_name', 'error', 'There''s no merchant.', 'Enter where the purchase was made.'),
      ('receipt', 'receipt_date', 'error', 'There''s no date.', 'Enter the date printed on the receipt.'),
      ('receipt', 'total_amount', 'error', 'There''s no total.', null),
      ('purchase_order', 'purchase_order_number', 'error', 'There''s no order number.', 'Enter the number printed on the order.'),
      ('purchase_order', 'supplier_name', 'error', 'There''s no supplier.', 'Enter who the order was sent to.'),
      ('purchase_order', 'order_date', 'error', 'There''s no order date.', 'Enter the date printed on the order.'),
      ('purchase_order', 'total_amount', 'warning', 'There''s no total.', null),
      ('expense', 'expense_date', 'error', 'There''s no date.', 'Enter when the money was spent.'),
      ('expense', 'amount', 'error', 'There''s no amount.', 'Enter what was spent.'),
      ('expense', 'expense_category', 'warning', 'There''s no category.', 'Choose a category, so this counts in the right group.')
    ) as v(for_kind, key, severity, message, suggestion)
    where for_kind = kind and r ->> key is null and not exists (select 1 from jsonb_array_elements(found) f where f ->> 'field' = key)
  loop
    found := found || private.issue(need.key, need.severity, 'missing', need.message, need.suggestion);
  end loop;
  if kind = 'expense' and r ->> 'merchant_name' is null and r ->> 'description' is null then
    found := found || private.issue('merchant_name', 'warning', 'missing', 'There''s no merchant or description.', 'Add one, so people can tell what this was for.');
  end if;

  -- Currency.
  if currency is null and not exists (select 1 from jsonb_array_elements(found) f where f ->> 'field' = 'currency') then
    found := found || private.issue('currency', 'warning', 'missing', 'There''s no currency.', 'Choose one. Without it, this isn''t counted in your totals.');
  elsif not private.is_currency(currency) then
    found := found || private.issue('currency', 'error', 'invalid', format('%s isn''t a currency in use.', currency), 'Enter a three-letter code, such as USD or EUR.');
  end if;

  -- Dates.
  if day > current_date + 1 then
    found := found || private.issue(date_key, 'warning', 'future', 'This date is in the future.', 'Check that the day, month and year are right.');
  end if;
  if last_day < day then
    found := found || private.issue(end_key, 'error', 'before_start', case kind when 'invoice' then 'The due date is before the invoice date.' else 'The delivery date is before the order date.' end, 'Check both dates. The day and month may be swapped.');
  end if;

  if kind = 'invoice' and r ->> 'vendor_email' !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    found := found || private.issue('vendor_email', 'warning', 'invalid', 'This isn''t a complete email address.', null);
  end if;

  -- Amounts.
  if total = 0 then
    found := found || private.issue(total_key, 'warning', 'zero', case kind when 'expense' then 'The amount is zero.' else 'The total is zero.' end, 'Check the original.');
  end if;
  if kind = 'expense' and tax > total then
    found := found || private.issue('tax', 'error', 'tax_too_high', 'The tax is more than the amount.', 'The amount should include the tax.');
  end if;
  if subtotal is not null and total is not null then
    expected := subtotal + coalesce(tax, 0) - coalesce(discount, 0);
    if abs(expected - total) > unit then
      if tax > 0 and abs(expected - tax - total) <= unit then
        found := found || private.issue('tax', 'info', 'tax_included', 'The subtotal already includes the tax.', null);
      else
        what := concat('Subtotal', case when tax > 0 then ' plus tax' end, case when discount > 0 then ' minus discount' end);
        found := found || private.issue('total_amount', case kind when 'invoice' then 'error' else 'warning' end, 'total_mismatch',
          format('%s is %s, but the total is %s.', what, private.show_amount(expected, currency), private.show_amount(total, currency)),
          case kind when 'receipt' then 'Check the amounts. A tip or rounding could explain it.' else format('Check the amounts. If the rest is right, the total should be %s.', private.show_amount(expected, currency)) end);
      end if;
    end if;
  end if;

  -- Line items.
  if jsonb_array_length(items) > 0 then
    slack := unit * greatest(1, jsonb_array_length(items) / 2.0);
    select string_agg(n::text, ', ' order by n) into wrong from jsonb_array_elements(items) with ordinality as e(v, n)
      where abs((v ->> 'quantity')::numeric * (v ->> 'unit_price')::numeric - (v ->> 'total')::numeric) > unit;
    if wrong is not null then
      found := found || private.issue('line_items', 'warning', 'line_mismatch', format('Quantity times price doesn''t match the total on line %s.', wrong), 'Check those lines. A discount on the line could explain it.');
    end if;
    select string_agg(n::text, ', ' order by n) into wrong from jsonb_array_elements(items) with ordinality as e(v, n)
      where (v ->> 'quantity')::numeric <= 0 or (v ->> 'unit_price')::numeric < 0 or (v ->> 'total')::numeric < 0;
    if wrong is not null then
      found := found || private.issue('line_items', 'warning', 'line_not_positive', format('There''s a zero quantity or a negative amount on line %s.', wrong), 'That''s fine for a return or a discount. Otherwise, correct it.');
    end if;
    select string_agg(n::text, ', ' order by n) into wrong from jsonb_array_elements(items) with ordinality as e(v, n)
      where v ->> 'total' is null;
    if wrong is not null then
      found := found || private.issue('line_items', 'warning', 'line_without_total', format('There''s no total on line %s.', wrong), 'Without it, the lines can''t be compared with the total.');
    else
      select sum((v ->> 'total')::numeric), count(*) into lines, counted from jsonb_array_elements(items) v;
      if kind = 'invoice' and subtotal is not null then
        -- Some invoices print lines with tax included.
        if abs(lines - subtotal) > slack and abs(lines - total) > slack then
          found := found || private.issue('line_items', 'warning', 'lines_mismatch', format('The line items add up to %s, but the subtotal is %s.', private.show_amount(lines, currency), private.show_amount(subtotal, currency)), 'Check for a missing line or a misread amount.');
        end if;
      elsif total is not null and kind = 'invoice' then
        expected := lines + coalesce(tax, 0) - coalesce(discount, 0);
        if abs(expected - total) > slack and abs(lines - total) > slack then
          found := found || private.issue('total_amount', 'error', 'lines_mismatch', format('The line items come to %s, but the total is %s.', private.show_amount(expected, currency), private.show_amount(total, currency)), 'Check for a missing line or a misread amount.');
        end if;
      elsif abs(lines - total) > slack then
        found := found || private.issue('total_amount', case when lines > total then 'error' else 'warning' end, 'lines_mismatch', format('The line items add up to %s, but the total is %s.', private.show_amount(lines, currency), private.show_amount(total, currency)),
          case when lines > total then 'Check for a misread amount.' else 'Check the original. Tax or delivery could explain it.' end);
      end if;
    end if;
  end if;
  return found;
end;
$$;

-- comparing two records ---------------------------------------------------------------
-- "INV-001", "inv 001" and "INV/001" are the same number.
create function private.norm_number(v text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(lower(regexp_replace(v, '[\s!-/:-@\[-`{-~–—’]+', '', 'g')), '');
$$;

-- "The Rowan & Sons, Ltd." and "rowan and sons limited" are the same name.
create function private.norm_name(v text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(btrim(regexp_replace(regexp_replace(btrim(regexp_replace(regexp_replace(replace(lower(v), '&', ' and '), '[.''’]+', '', 'g'), '[\s!-/:-@\[-`{-~–—]+', ' ', 'g')),
    '( (ltd|limited|inc|incorporated|llc|llp|corp|corporation|co|company|gmbh|ag|plc|sa|srl|sarl|bv|nv|ab|oy|pty|pvt|private))+$', ''), '^the ', '')), '');
$$;

-- How alike two normalized names are, 0 to 1: the share of letter pairs they have in common.
-- Names with different numbers in them, such as two branches of a shop, aren't alike at all.
create function private.name_similarity(a text, b text)
returns numeric
language sql
immutable
set search_path = ''
as $$
  with x as (select distinct substr(replace(a, ' ', ''), i, 2) as pair from generate_series(1, greatest(length(replace(a, ' ', '')) - 1, 1)) i),
    y as (select distinct substr(replace(b, ' ', ''), i, 2) as pair from generate_series(1, greatest(length(replace(b, ' ', '')) - 1, 1)) i)
  select case when regexp_replace(a, '\D+', ' ', 'g') ~ '\d' and regexp_replace(b, '\D+', ' ', 'g') ~ '\d' and btrim(regexp_replace(a, '\D+', ' ', 'g')) <> btrim(regexp_replace(b, '\D+', ' ', 'g')) then 0
    else round(2.0 * (select count(*) from x join y using (pair)) / nullif((select count(*) from x) + (select count(*) from y), 0), 3) end;
$$;

create function private.item_table(kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case kind when 'invoice' then 'invoice_line_items' when 'purchase_order' then 'purchase_order_line_items' end;
$$;

create function private.record_items(kind text, target uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  items jsonb;
begin
  if private.item_table(kind) is null then
    return '[]';
  end if;
  execute format('select coalesce(jsonb_agg(to_jsonb(t) order by position), ''[]'') from public.%I t where %I = $1', private.item_table(kind), kind || '_id') into items using target;
  return items;
end;
$$;

-- What two records are compared by.
create function private.match_fields(kind text, r jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'number', private.norm_number(case kind when 'invoice' then r ->> 'invoice_number' when 'receipt' then r ->> 'receipt_number' when 'purchase_order' then r ->> 'purchase_order_number' end),
    'party', private.norm_name(case kind when 'invoice' then r ->> 'vendor_name' when 'purchase_order' then r ->> 'supplier_name' when 'expense' then coalesce(r ->> 'merchant_name', r ->> 'description') else r ->> 'merchant_name' end),
    'day', coalesce(r -> 'invoice_date', r -> 'receipt_date', r -> 'order_date', r -> 'expense_date'),
    'total', coalesce(r -> 'total_amount', r -> 'amount'),
    'currency', r -> 'currency');
$$;

-- Whether two documents contain exactly the same text, as the same file uploaded twice does.
-- Very short texts don't count.
create function private.same_text(a uuid, b uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.document_texts x join public.document_texts y on md5(x.pages::text) = md5(y.pages::text) where x.document_id = a and y.document_id = b and length(x.pages::text) >= 150);
$$;

-- Null when they aren't alike enough to mention. An equal amount alone never is.
--   exact    same number, name, date, amount and currency
--   likely   same number and name, or the same text
--   similar  enough in common to ask a person
create function private.compare_records(kind text, a jsonb, b jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  x jsonb := private.match_fields(kind, a);
  y jsonb := private.match_fields(kind, b);
  same_number boolean := coalesce(x ->> 'number' = y ->> 'number', false);
  other_number boolean := coalesce(x ->> 'number' <> y ->> 'number', false);
  same_party boolean := coalesce(x ->> 'party' = y ->> 'party', false);
  like_party boolean := not same_party and coalesce(private.name_similarity(x ->> 'party', y ->> 'party') >= 0.75
    or (least(length(x ->> 'party'), length(y ->> 'party')) >= 4 and (starts_with(x ->> 'party', (y ->> 'party') || ' ') or starts_with(y ->> 'party', (x ->> 'party') || ' '))), false);
  no_party boolean := x ->> 'party' is null or y ->> 'party' is null;
  same_day boolean := coalesce(x ->> 'day' = y ->> 'day', false);
  near_day boolean := not same_day and coalesce(abs((x ->> 'day')::date - (y ->> 'day')::date) <= 3, false);
  same_total boolean := coalesce((x ->> 'total')::numeric = (y ->> 'total')::numeric and (x ->> 'total')::numeric > 0, false) and coalesce(x ->> 'currency' = y ->> 'currency', true);
  same_text boolean := private.same_text((a ->> 'document_id')::uuid, (b ->> 'document_id')::uuid);
  same_lines boolean := false;
  type text;
begin
  type := case
    when same_number and same_party and same_day and same_total and x ->> 'currency' = y ->> 'currency' then 'exact'
    when (same_number and same_party) or (same_text and not other_number) then 'likely'
    when same_text then 'similar'
    when other_number then null
    when same_number and (like_party or (same_total and (no_party or same_day))) then 'similar'
    -- Without a matching number, everything else has to agree. Coffees on different days cost the same.
    when same_total and (same_party or like_party) and (same_day or (near_day and kind in ('invoice', 'purchase_order'))) then 'similar'
  end;
  if type is null then
    return null;
  end if;
  if private.item_table(kind) is not null then
    select coalesce(l1 = l2 and l1 <> '[]', false) into same_lines from
      (select coalesce(jsonb_agg(jsonb_build_array(private.norm_name(v ->> 'description'), v -> 'total') order by private.norm_name(v ->> 'description'), v -> 'total'), '[]') as l1 from jsonb_array_elements(private.record_items(kind, (a ->> 'id')::uuid)) v) p,
      (select coalesce(jsonb_agg(jsonb_build_array(private.norm_name(v ->> 'description'), v -> 'total') order by private.norm_name(v ->> 'description'), v -> 'total'), '[]') as l2 from jsonb_array_elements(private.record_items(kind, (b ->> 'id')::uuid)) v) q;
  end if;
  return jsonb_build_object('type', type,
    'score', case when type = 'exact' then 100 else least(99, 35 * same_number::int + 25 * same_party::int + 15 * like_party::int + 15 * same_day::int + 5 * near_day::int + 20 * same_total::int + 20 * same_text::int + 5 * same_lines::int) end,
    'reasons', to_jsonb(array_remove(array[case when same_number then 'number' end, case when same_party then 'party' when like_party then 'party_similar' end, case when same_day then 'date' when near_day then 'date_near' end,
      case when same_total then 'amount' end, case when same_lines then 'line_items' end, case when same_text then 'text' end], null)));
end;
$$;

create index invoices_match_number_idx on public.invoices (organization_id, private.norm_number(invoice_number));
create index receipts_match_number_idx on public.receipts (organization_id, private.norm_number(receipt_number));
create index purchase_orders_match_number_idx on public.purchase_orders (organization_id, private.norm_number(purchase_order_number));
create index receipts_org_total_idx on public.receipts (organization_id, total_amount);
create index purchase_orders_org_total_idx on public.purchase_orders (organization_id, total_amount);
create index expenses_org_amount_idx on public.expenses (organization_id, amount);
create index document_texts_match_idx on public.document_texts (organization_id, md5(pages::text));

-- Compares a record with the ones that share its number, amount or text, and keeps the results up to date.
-- A decision someone made stays, unless the two became more alike than when they said "not a duplicate".
create function private.find_duplicates(kind text, r jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  mine jsonb := private.match_fields(kind, r);
  me uuid := (r ->> 'id')::uuid;
  org uuid := (r ->> 'organization_id')::uuid;
  number_column text := case kind when 'invoice' then 'invoice_number' when 'receipt' then 'receipt_number' when 'purchase_order' then 'purchase_order_number' end;
  other jsonb;
  m jsonb;
  newer jsonb;
  older jsonb;
  prior public.duplicate_detection_results;
  strength constant jsonb := '{"similar": 1, "likely": 2, "exact": 3}';
  reopen boolean;
  seen uuid[] := '{}';
begin
  for other in execute format('select to_jsonb(t) from public.%I t where t.organization_id = $1 and t.id <> $2 and (%s or t.%I = $4
      or t.document_id in (select o.document_id from public.document_texts o join public.document_texts d on d.document_id = $5 and md5(o.pages::text) = md5(d.pages::text) where o.organization_id = $1))
      order by t.created_at desc limit 500',
    private.record_table(kind), case when number_column is null then 'false' else format('private.norm_number(t.%I) = $3', number_column) end, case kind when 'expense' then 'amount' else 'total_amount' end)
    using org, me, mine ->> 'number', (mine ->> 'total')::numeric, (r ->> 'document_id')::uuid
  loop
    m := private.compare_records(kind, r, other);
    continue when m is null;
    seen := seen || (other ->> 'id')::uuid;
    if ((r ->> 'created_at')::timestamptz, me) > ((other ->> 'created_at')::timestamptz, (other ->> 'id')::uuid) then
      newer := r; older := other;
    else
      newer := other; older := r;
    end if;
    select * into prior from public.duplicate_detection_results where record_id = (newer ->> 'id')::uuid and match_record_id = (older ->> 'id')::uuid for update;
    if not found then
      insert into public.duplicate_detection_results (organization_id, kind, record_id, document_id, match_record_id, match_document_id, match_type, match_score, matching_reasons)
      values (org, kind, (newer ->> 'id')::uuid, (newer ->> 'document_id')::uuid, (older ->> 'id')::uuid, (older ->> 'document_id')::uuid, m ->> 'type', (m ->> 'score')::smallint, array(select jsonb_array_elements_text(m -> 'reasons')));
    else
      reopen := prior.review_status = 'dismissed' and (strength ->> (m ->> 'type'))::int > (strength ->> prior.match_type)::int;
      if reopen then
        insert into public.duplicate_review_actions (organization_id, result_id, record_id, match_record_id, action, previous_status) values (org, prior.id, prior.record_id, prior.match_record_id, 'reopened', prior.review_status);
      end if;
      update public.duplicate_detection_results set document_id = (newer ->> 'document_id')::uuid, match_document_id = (older ->> 'document_id')::uuid,
        -- What someone said "no" to stays on record, so only a stronger match asks again.
        match_type = case when prior.review_status = 'dismissed' and not reopen then prior.match_type else m ->> 'type' end,
        match_score = (m ->> 'score')::smallint, matching_reasons = array(select jsonb_array_elements_text(m -> 'reasons')),
        review_status = case when reopen then 'pending' else prior.review_status end, reviewed_by = case when not reopen then prior.reviewed_by end, reviewed_at = case when not reopen then prior.reviewed_at end
      where id = prior.id;
    end if;
  end loop;
  delete from public.duplicate_detection_results d where me in (d.record_id, d.match_record_id) and d.review_status in ('pending', 'later') and not (case when d.record_id = me then d.match_record_id else d.record_id end = any (seen));
end;
$$;

-- Validates a record and looks for its duplicates. The caller holds the organization's lock.
-- A bug in here must not stop a document from being processed or a correction from being
-- saved, so a failure leaves the record "not validated" and is written to the database log.
create function private.check_record(kind text, target uuid, duplicates boolean)
returns void
language plpgsql
set search_path = ''
as $$
declare
  r jsonb;
  issues jsonb;
  outcome text;
  latest public.document_validations;
  before jsonb;
  fresh uuid;
begin
  if kind not in ('invoice', 'receipt', 'purchase_order', 'expense') then
    return;
  end if;
  begin
    execute format('select to_jsonb(t) from public.%I t where id = $1', private.record_table(kind)) into r using target;
    if r is null then
      return;
    end if;
    issues := private.find_issues(kind, r, private.record_items(kind, target));
    outcome := case when issues @> '[{"severity": "error"}]' then 'invalid' when issues @> '[{"severity": "warning"}]' then 'needs_review' else 'valid' end;
    select * into latest from public.document_validations where record_id = target and superseded_at is null for update;
    select coalesce(jsonb_agg(private.issue(i.field, i.severity, i.code, i.message, i.suggestion) order by i.position), '[]') into before from public.document_validation_issues i where i.validation_id = latest.id;
    if latest.id is not null and before = issues then
      -- Nothing new to say, so the history doesn't grow.
      update public.document_validations set checked_at = now(), document_id = (r ->> 'document_id')::uuid where id = latest.id;
    else
      update public.document_validations set superseded_at = now() where id = latest.id;
      insert into public.document_validations (organization_id, kind, record_id, document_id, status) values ((r ->> 'organization_id')::uuid, kind, target, (r ->> 'document_id')::uuid, outcome) returning id into fresh;
      insert into public.document_validation_issues (validation_id, organization_id, position, field, severity, code, message, suggestion)
        select fresh, (r ->> 'organization_id')::uuid, n, v ->> 'field', v ->> 'severity', v ->> 'code', v ->> 'message', v ->> 'suggestion' from jsonb_array_elements(issues) with ordinality as e(v, n);
    end if;
    if duplicates then
      perform private.find_duplicates(kind, r);
    end if;
  exception when others then
    raise warning 'check_record % % failed: % %', kind, target, sqlstate, sqlerrm;
    update public.document_validations set superseded_at = now() where record_id = target and superseded_at is null;
  end;
end;
$$;

create function private.check_document(kind text, document uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  target uuid;
begin
  if private.record_table(kind) is null then
    return;
  end if;
  execute format('select id from public.%I where document_id = $1', private.record_table(kind)) into target using document;
  perform private.check_record(kind, target, true);
end;
$$;

-- What was found about a record goes with it. The decisions stay.
create function private.forget_checks()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.document_validations where record_id = old.id;
  delete from public.duplicate_detection_results where old.id in (record_id, match_record_id);
  return null;
end;
$$;
create trigger forget_checks after delete on public.invoices for each row execute function private.forget_checks();
create trigger forget_checks after delete on public.receipts for each row execute function private.forget_checks();
create trigger forget_checks after delete on public.purchase_orders for each row execute function private.forget_checks();
create trigger forget_checks after delete on public.expenses for each row execute function private.forget_checks();

-- where checks run -----------------------------------------------------------------------
-- Same as before, without the old duplicate flag.
create or replace function private.sync_record(e public.document_extracted_data, actor uuid, replace_edits boolean)
returns void
language plpgsql
set search_path = ''
as $$
declare
  kind text := e.document_type;
  tbl text := private.record_table(kind);
  fresh jsonb;
  existing jsonb;
  after jsonb;
  other_kind text;
  other jsonb;
  has_payments boolean;
  keep text[] := '{}';
  columns text;
  picked text;
  review boolean;
  changes jsonb;
begin
  -- An "unknown" document has nothing to file. An earlier record stays as it was.
  if tbl is null then
    return;
  end if;
  -- One at a time per organization, so two copies of an invoice can't both count as the first.
  perform pg_advisory_xact_lock(hashtextextended(e.organization_id::text, 5));
  fresh := private.map_extraction(kind, e.extracted_data);

  -- The document was filed as something else before.
  foreach other_kind in array array['invoice', 'receipt', 'purchase_order', 'expense', 'general'] loop
    continue when other_kind = kind;
    execute format('select to_jsonb(t) from public.%I t where document_id = $1 and source = ''extraction'' for update', private.record_table(other_kind)) into other using e.document_id;
    continue when other is null;
    has_payments := other_kind = 'invoice' and exists (select 1 from public.invoice_payments where invoice_id = (other ->> 'id')::uuid);
    if has_payments and replace_edits then
      raise exception 'Remove the payments first' using errcode = 'DF025';
    end if;
    if not replace_edits and (has_payments or other -> 'edited_fields' <> '[]' or other ->> 'notes' is not null) then
      -- Someone worked on that record, so it stays until they say otherwise.
      return;
    end if;
    execute format('delete from public.%I where id = $1', private.record_table(other_kind)) using (other ->> 'id')::uuid;
    perform private.log_record(other_kind, other, actor, 'deleted', jsonb_build_object('reason', 'refiled', 'as', kind));
  end loop;

  execute format('select to_jsonb(t) from public.%I t where document_id = $1 for update', tbl) into existing using e.document_id;
  if existing is not null and not replace_edits then
    keep := array(select jsonb_array_elements_text(existing -> 'edited_fields'));
    -- A record typed in by hand: only fill what was left empty.
    if existing ->> 'source' = 'manual' then
      keep := array(select f from unnest(private.record_fields(kind)) f where existing ->> f is not null);
    end if;
  end if;
  -- Payments were recorded against this total and currency.
  if kind = 'invoice' and existing is not null and (existing ->> 'amount_paid')::numeric > 0 then
    keep := array(select distinct f from unnest(keep || array['total_amount', 'currency']) f);
  end if;

  -- Review it if the AI flagged a field nobody has corrected, or read a value that can't be used as it is.
  review := exists (select 1 from jsonb_array_elements(e.warnings) w where w ->> 'field' is null or not (w ->> 'field') = any (keep))
    or exists (select 1 from jsonb_each(fresh) f where f.value = 'null' and jsonb_typeof(e.extracted_data -> f.key) in ('string', 'number') and not f.key = any (keep));

  if existing is null then
    select string_agg(quote_ident(k), ', '), string_agg('r.' || quote_ident(k), ', ') into columns, picked from jsonb_object_keys(fresh) k;
    execute format('insert into public.%1$I as t (organization_id, document_id, created_by, processing_status, extracted_data, extraction_warnings, %2$s)
      select $1, $2, $3, $4, $5, $6, %3$s from jsonb_populate_record(null::public.%1$I, $7) r returning to_jsonb(t)', tbl, columns, picked)
      into after using e.organization_id, e.document_id, actor, case when review then 'needs_review' else 'processed' end, e.extracted_data, e.warnings, fresh;
    perform private.replace_items(kind, (after ->> 'id')::uuid, private.map_items(kind, e.extracted_data));
    perform private.log_record(kind, after, actor, 'created', '{"source": "ai"}');
  else
    select string_agg(quote_ident(k), ', '), string_agg('r.' || quote_ident(k), ', ') into columns, picked from jsonb_object_keys(fresh) k;
    execute format('update public.%1$I t set (%2$s) = (select %3$s from jsonb_populate_record(t, $1) r), extracted_data = $2, extraction_warnings = $3, processing_status = $4,
      edited_fields = $5, reviewed_at = null, reviewed_by = null where id = $6 returning to_jsonb(t)', tbl, columns, picked)
      into after using fresh - keep, e.extracted_data, e.warnings, case when review then 'needs_review' else 'processed' end,
        case when replace_edits then '{}' else array(select jsonb_array_elements_text(existing -> 'edited_fields')) end, (existing ->> 'id')::uuid;
    changes := private.record_changes(kind, existing, after);
    if not ('line_items' = any (keep)) and private.replace_items(kind, (existing ->> 'id')::uuid, private.map_items(kind, e.extracted_data)) then
      changes := changes || '{"line_items": {}}';
    end if;
    perform private.log_record(kind, after, actor, 'updated', jsonb_build_object('source', 'ai', 'changes', changes));
  end if;
end;
$$;

create or replace function private.record_from_extraction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.sync_record(new, (select requested_by from public.document_processing_jobs where id = new.job_id), false);
  perform private.check_document(new.document_type, new.document_id);
  return null;
end;
$$;

create or replace function private.apply_extraction(target_document uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.document_extracted_data;
begin
  select * into e from public.document_extracted_data where document_id = target_document;
  if not found or not private.is_member(e.organization_id) then
    raise exception 'Document not found' using errcode = 'DF013';
  end if;
  perform private.sync_record(e, (select auth.uid()), true);
  perform private.check_document(e.document_type, e.document_id);
end;
$$;

create function private.invoice_number_taken(r jsonb)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.invoices i where i.organization_id = (r ->> 'organization_id')::uuid and i.id <> (r ->> 'id')::uuid
    and lower(btrim(i.invoice_number)) = lower(btrim(r ->> 'invoice_number')) and lower(btrim(i.vendor_name)) = lower(btrim(r ->> 'vendor_name')));
$$;

-- Same as before, plus the checks at the end.
create or replace function private.save_record(kind text, target uuid, target_organization uuid, version timestamptz, changes jsonb, items jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  tbl text := private.record_table(kind);
  before jsonb;
  after jsonb;
  diff jsonb;
  columns text;
  picked text;
begin
  if tbl is null or target is null or jsonb_typeof(changes) is distinct from 'object'
    or exists (select 1 from jsonb_object_keys(changes) k where not k = any (private.record_fields(kind))) then
    raise exception 'Unknown field' using errcode = '22023';
  end if;
  -- An empty text box means "no value".
  select coalesce(jsonb_object_agg(key, case when jsonb_typeof(value) = 'string' and btrim(value #>> '{}') = '' then 'null'
    when jsonb_typeof(value) = 'string' then to_jsonb(btrim(value #>> '{}')) else value end), '{}') into changes from jsonb_each(changes);

  if version is null then
    if not private.is_member(target_organization) then
      raise exception 'Not a member' using errcode = '42501';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(target_organization::text, 5));
    execute format('select to_jsonb(t) from public.%I t where id = $1', tbl) into before using target;
    if before is not null then
      if not private.is_member((before ->> 'organization_id')::uuid) then
        raise exception 'Record not found' using errcode = 'DF026';
      end if;
      return;
    end if;
    if kind = 'purchase_order' then
      changes := '{"order_status": "pending"}' || jsonb_strip_nulls(changes);
    end if;
    if jsonb_strip_nulls(changes) = '{}' then
      raise exception 'Nothing to save' using errcode = '23514';
    end if;
    select string_agg(quote_ident(k), ', '), string_agg('r.' || quote_ident(k), ', ') into columns, picked from jsonb_object_keys(changes) k;
    execute format('insert into public.%1$I as t (id, organization_id, created_by, source, processing_status, %2$s)
      select $1, $2, $3, ''manual'', ''processed'', %3$s from jsonb_populate_record(null::public.%1$I, $4) r returning to_jsonb(t)', tbl, columns, picked)
      into after using target, target_organization, actor, changes;
    perform private.replace_items(kind, target, items);
    if kind = 'invoice' and private.invoice_number_taken(after) then
      raise exception 'This vendor already has an invoice with this number' using errcode = 'DF020';
    end if;
    perform private.log_record(kind, after, actor, 'created', '{"source": "manual"}');
    perform private.check_record(kind, target, true);
    return;
  end if;

  -- Taken before the row, in the same order as everywhere else, so two saves can't wait on each other.
  execute format('select pg_advisory_xact_lock(hashtextextended(organization_id::text, 5)) from public.%I where id = $1', tbl) using target;
  before := private.open_record(kind, target);
  if (before ->> 'updated_at')::timestamptz <> version then
    raise exception 'Changed by someone else' using errcode = 'DF024';
  end if;
  after := before;
  if changes <> '{}' then
    select string_agg(quote_ident(k), ', '), string_agg('r.' || quote_ident(k), ', ') into columns, picked from jsonb_object_keys(changes) k;
    execute format('update public.%1$I t set (%2$s) = (select %3$s from jsonb_populate_record(t, $1) r) where id = $2 returning to_jsonb(t)', tbl, columns, picked)
      into after using changes, target;
  end if;
  diff := private.record_changes(kind, before, after);
  if private.replace_items(kind, target, items) then
    diff := diff || '{"line_items": {}}';
  end if;
  -- Correcting what the AI misread must always work, so those are flagged for review instead.
  if kind = 'invoice' and before ->> 'source' = 'manual' and (diff ? 'invoice_number' or diff ? 'vendor_name') and private.invoice_number_taken(after) then
    raise exception 'This vendor already has an invoice with this number' using errcode = 'DF020';
  end if;
  if diff = '{}' then
    return;
  end if;
  execute format('update public.%I set edited_fields = array(select distinct f from unnest(edited_fields || $1) f order by f) where id = $2', tbl)
    using array(select k from jsonb_object_keys(diff) k where k not in ('notes', 'order_status', 'document_id')), target;
  perform private.log_record(kind, after, actor, 'updated', jsonb_build_object('changes', diff));
  -- Notes and order status aren't checked, and most fields play no part in finding duplicates.
  if exists (select 1 from jsonb_object_keys(diff) k where k not in ('notes', 'order_status')) then
    perform private.check_record(kind, target, exists (select 1 from jsonb_object_keys(diff) k where k in (
      'invoice_number', 'receipt_number', 'purchase_order_number', 'vendor_name', 'merchant_name', 'supplier_name', 'description', 'invoice_date', 'receipt_date', 'order_date', 'expense_date',
      'currency', 'total_amount', 'amount', 'line_items', 'document_id')));
  end if;
end;
$$;

-- decisions ------------------------------------------------------------------------------
-- seen_status is what the person was looking at, so nobody overrules a colleague without knowing.
create function private.review_duplicate(result uuid, decision text, seen_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.duplicate_detection_results;
  r jsonb;
  match jsonb;
begin
  if decision is null or decision not in ('confirmed', 'dismissed', 'later') then
    raise exception 'Unknown decision' using errcode = '22023';
  end if;
  select * into d from public.duplicate_detection_results where id = result for update;
  if not found or not private.is_member(d.organization_id) then
    raise exception 'Match not found' using errcode = 'DF026';
  end if;
  -- Sent twice.
  if d.review_status = decision then
    return;
  end if;
  if d.review_status is distinct from seen_status then
    raise exception 'Decided by someone else' using errcode = 'DF027';
  end if;
  update public.duplicate_detection_results set review_status = decision, reviewed_by = (select auth.uid()), reviewed_at = now() where id = d.id;
  insert into public.duplicate_review_actions (organization_id, result_id, record_id, match_record_id, action, previous_status, user_id)
  values (d.organization_id, d.id, d.record_id, d.match_record_id, decision, d.review_status, (select auth.uid()));
  execute format('select to_jsonb(t) from public.%I t where id = $1', private.record_table(d.kind)) into r using d.record_id;
  execute format('select to_jsonb(t) from public.%I t where id = $1', private.record_table(d.kind)) into match using d.match_record_id;
  perform private.log_record(d.kind, r, (select auth.uid()), 'duplicate_' || decision, jsonb_strip_nulls(jsonb_build_object('match_record_id', d.match_record_id, 'match_label', left(private.record_label(d.kind, match), 200))));
end;
$$;
create function public.review_duplicate(result_id uuid, decision text, seen_status text) returns void language sql set search_path = ''
as $$ select private.review_duplicate(result_id, decision, seen_status); $$;

-- lists and totals -----------------------------------------------------------------------
-- As before, plus the current validation and whether this record may be a copy of an older one.
create view public.invoice_list with (security_invoker = true) as
  select i.id, i.organization_id, i.document_id, i.created_by, i.source, i.invoice_number, i.invoice_date, i.due_date, i.vendor_name, i.customer_name, i.currency,
    i.total_amount, i.amount_paid, i.total_amount - i.amount_paid as balance, i.created_at,
    case when i.payment_status in ('unpaid', 'partially_paid') and i.due_date < current_date then 'overdue' else i.payment_status end as payment_status,
    case when d.processing_status = 'failed' then 'failed' else i.processing_status end as processing_status,
    d.file_name,
    lower(concat_ws(' ', i.invoice_number, i.vendor_name, i.customer_name, d.file_name, round(i.total_amount, 2), trim_scale(i.total_amount))) as search_text,
    coalesce(v.status, 'not_validated') as validation_status, dup.is_duplicate, dup.duplicate_status
  from public.invoices i left join public.documents d on d.id = i.document_id
    left join public.document_validations v on v.record_id = i.id and v.superseded_at is null
    left join lateral (
      select coalesce(bool_or(m.excluded), false) as is_duplicate, case when bool_or(m.review_status = 'confirmed') then 'confirmed' when bool_or(m.review_status in ('pending', 'later')) then 'possible' end as duplicate_status
      from public.duplicate_detection_results m where m.record_id = i.id
    ) dup on true;

create view public.receipt_list with (security_invoker = true) as
  select r.id, r.organization_id, r.document_id, r.created_by, r.source, r.merchant_name, r.receipt_number, r.receipt_date, r.currency, r.subtotal, r.tax, r.total_amount, r.payment_method, r.created_at,
    case when d.processing_status = 'failed' then 'failed' else r.processing_status end as processing_status, d.file_name,
    lower(concat_ws(' ', r.merchant_name, r.receipt_number, r.payment_method, d.file_name, round(r.total_amount, 2), trim_scale(r.total_amount))) as search_text,
    coalesce(v.status, 'not_validated') as validation_status, dup.is_duplicate, dup.duplicate_status
  from public.receipts r left join public.documents d on d.id = r.document_id
    left join public.document_validations v on v.record_id = r.id and v.superseded_at is null
    left join lateral (
      select coalesce(bool_or(m.excluded), false) as is_duplicate, case when bool_or(m.review_status = 'confirmed') then 'confirmed' when bool_or(m.review_status in ('pending', 'later')) then 'possible' end as duplicate_status
      from public.duplicate_detection_results m where m.record_id = r.id
    ) dup on true;

create view public.purchase_order_list with (security_invoker = true) as
  select o.id, o.organization_id, o.document_id, o.created_by, o.source, o.purchase_order_number, o.supplier_name, o.customer_name, o.order_date, o.delivery_date, o.currency, o.total_amount, o.order_status, o.created_at,
    case when d.processing_status = 'failed' then 'failed' else o.processing_status end as processing_status, d.file_name,
    lower(concat_ws(' ', o.purchase_order_number, o.supplier_name, o.customer_name, d.file_name, round(o.total_amount, 2), trim_scale(o.total_amount))) as search_text,
    coalesce(v.status, 'not_validated') as validation_status, dup.is_duplicate, dup.duplicate_status
  from public.purchase_orders o left join public.documents d on d.id = o.document_id
    left join public.document_validations v on v.record_id = o.id and v.superseded_at is null
    left join lateral (
      select coalesce(bool_or(m.excluded), false) as is_duplicate, case when bool_or(m.review_status = 'confirmed') then 'confirmed' when bool_or(m.review_status in ('pending', 'later')) then 'possible' end as duplicate_status
      from public.duplicate_detection_results m where m.record_id = o.id
    ) dup on true;

create view public.expense_list with (security_invoker = true) as
  select e.id, e.organization_id, e.document_id, e.created_by, e.source, e.merchant_name, e.expense_date, e.expense_category, e.description, e.amount, e.tax, e.currency, e.payment_method, e.created_at,
    case when d.processing_status = 'failed' then 'failed' else e.processing_status end as processing_status, d.file_name,
    lower(concat_ws(' ', e.merchant_name, e.description, e.payment_method, d.file_name, round(e.amount, 2), trim_scale(e.amount))) as search_text,
    coalesce(v.status, 'not_validated') as validation_status, dup.is_duplicate, dup.duplicate_status
  from public.expenses e left join public.documents d on d.id = e.document_id
    left join public.document_validations v on v.record_id = e.id and v.superseded_at is null
    left join lateral (
      select coalesce(bool_or(m.excluded), false) as is_duplicate, case when bool_or(m.review_status = 'confirmed') then 'confirmed' when bool_or(m.review_status in ('pending', 'later')) then 'possible' end as duplicate_status
      from public.duplicate_detection_results m where m.record_id = e.id
    ) dup on true;

-- Each pair with what's needed to recognize both. "old" is the older record. settled means nobody
-- needs to decide any more, because the newer record is already a confirmed duplicate of another.
create view public.duplicate_list with (security_invoker = true) as
  with records as (
    select 'invoice' as kind, i.id, i.invoice_number as number, i.vendor_name as party, i.invoice_date as day, i.currency, i.total_amount as total, d.file_name from public.invoices i left join public.documents d on d.id = i.document_id
    union all select 'receipt', r.id, r.receipt_number, r.merchant_name, r.receipt_date, r.currency, r.total_amount, d.file_name from public.receipts r left join public.documents d on d.id = r.document_id
    union all select 'purchase_order', o.id, o.purchase_order_number, o.supplier_name, o.order_date, o.currency, o.total_amount, d.file_name from public.purchase_orders o left join public.documents d on d.id = o.document_id
    union all select 'expense', e.id, null, coalesce(e.merchant_name, e.description), e.expense_date, e.currency, e.amount, d.file_name from public.expenses e left join public.documents d on d.id = e.document_id
  )
  select m.id, m.organization_id, m.kind, m.record_id, m.document_id, m.match_record_id, m.match_document_id, m.match_type, m.match_score, m.matching_reasons, m.review_status, m.reviewed_by, m.reviewed_at, m.excluded, m.created_at,
    m.review_status in ('pending', 'later') and exists (select 1 from public.duplicate_detection_results s where s.record_id = m.record_id and s.review_status = 'confirmed') as settled,
    n.number as new_number, n.party as new_party, n.day as new_day, n.currency as new_currency, n.total as new_total, n.file_name as new_file_name,
    o.number as old_number, o.party as old_party, o.day as old_day, o.currency as old_currency, o.total as old_total, o.file_name as old_file_name
  from public.duplicate_detection_results m
    join records n on n.kind = m.kind and n.id = m.record_id
    join records o on o.kind = m.kind and o.id = m.match_record_id;

revoke all on public.invoice_list, public.receipt_list, public.purchase_order_list, public.expense_list, public.duplicate_list from anon, authenticated;
grant select on public.invoice_list, public.receipt_list, public.purchase_order_list, public.expense_list, public.duplicate_list to authenticated, service_role;

-- Receipts and expenses can now be duplicates too, and are left out the same way.
drop function public.receipt_totals(uuid, date, date);
create function public.receipt_totals(organization_id uuid, date_from date, date_to date)
returns table (currency text, receipts bigint, duplicates bigint, total text)
language sql
stable
set search_path = ''
as $$
  select l.currency, count(*), count(*) filter (where l.is_duplicate), coalesce(sum(l.total_amount) filter (where not l.is_duplicate), 0)::text
  from public.receipt_list l
  where l.organization_id = receipt_totals.organization_id and (date_from is null or l.receipt_date >= date_from) and (date_to is null or l.receipt_date <= date_to)
  group by l.currency;
$$;

drop function public.expense_totals(uuid, date, date, text, text, text, text, numeric, numeric, text);
create function public.expense_totals(organization_id uuid, date_from date, date_to date, category text, merchant text, only_currency text, only_status text, only_validation text, only_duplicates text, amount_min numeric, amount_max numeric, search text)
returns table (currency text, expense_category text, expenses bigint, duplicates bigint, total text)
language sql
stable
set search_path = ''
as $$
  select l.currency, l.expense_category, count(*), count(*) filter (where l.is_duplicate), coalesce(sum(l.amount) filter (where not l.is_duplicate), 0)::text
  from public.expense_list l
  where l.organization_id = expense_totals.organization_id and (date_from is null or l.expense_date >= date_from) and (date_to is null or l.expense_date <= date_to)
    and (category is null or l.expense_category = category) and (merchant is null or l.merchant_name = merchant) and (only_currency is null or l.currency = only_currency)
    and (only_status is null or l.processing_status = only_status) and (only_validation is null or l.validation_status = only_validation) and (only_duplicates is null or l.duplicate_status = only_duplicates)
    and (amount_min is null or l.amount >= amount_min) and (amount_max is null or l.amount <= amount_max) and (search is null or l.search_text like search)
  group by l.currency, l.expense_category;
$$;

create or replace function public.monthly_totals(organization_id uuid)
returns table (month date, currency text, invoiced text, spent text)
language sql
stable
set search_path = ''
as $$
  select date_trunc('month', a.day)::date, a.currency, coalesce(sum(a.invoiced), 0)::text, coalesce(sum(a.spent), 0)::text
  from (
    select l.invoice_date as day, l.currency, l.total_amount as invoiced, null::numeric as spent from public.invoice_list l
    where l.organization_id = monthly_totals.organization_id and l.payment_status <> 'cancelled' and not l.is_duplicate
    union all
    select l.expense_date, l.currency, null, l.amount from public.expense_list l where l.organization_id = monthly_totals.organization_id and not l.is_duplicate
  ) a
  where a.day >= date_trunc('month', current_date) - interval '11 months' and a.day < date_trunc('month', current_date) + interval '1 month' and a.currency is not null
  group by 1, 2;
$$;

-- For the dashboard. Records are counted, including ones typed in by hand. not_validated counts
-- documents with nothing to check: not processed yet, or a kind that has no rules.
create function public.check_totals(organization_id uuid)
returns table (validated bigint, valid bigint, needs_review bigint, invalid bigint, not_validated bigint, potential_duplicates bigint, confirmed_duplicates bigint)
language sql
stable
set search_path = ''
as $$
  select v.*, n.*, d.* from
    (select count(*), count(*) filter (where c.status = 'valid'), count(*) filter (where c.status = 'needs_review'), count(*) filter (where c.status = 'invalid')
      from public.document_validations c where c.organization_id = check_totals.organization_id and c.superseded_at is null) v,
    (select count(*) from public.documents o where o.organization_id = check_totals.organization_id and o.deletion_requested_at is null
      and not exists (select 1 from public.document_validations c where c.document_id = o.id and c.superseded_at is null)) n,
    (select count(*) filter (where not s.confirmed and s.waiting), count(*) filter (where s.confirmed) from (
      select bool_or(m.review_status = 'confirmed') as confirmed, bool_or(m.review_status in ('pending', 'later')) as waiting
      from public.duplicate_detection_results m where m.organization_id = check_totals.organization_id group by m.record_id) s) d;
$$;

-- function access ------------------------------------------------------------------------
revoke all on all functions in schema private from public, anon;
revoke all on function
  private.show_amount(numeric, text), private.is_currency(text), private.issue(text, text, text, text, text), private.find_issues(text, jsonb, jsonb), private.norm_number(text), private.norm_name(text), private.name_similarity(text, text),
  private.item_table(text), private.record_items(text, uuid), private.match_fields(text, jsonb), private.same_text(uuid, uuid), private.compare_records(text, jsonb, jsonb), private.find_duplicates(text, jsonb),
  private.check_record(text, uuid, boolean), private.check_document(text, uuid), private.forget_checks(), private.invoice_number_taken(jsonb)
from public, anon, authenticated;
revoke all on function public.review_duplicate(uuid, text, text), public.receipt_totals(uuid, date, date), public.expense_totals(uuid, date, date, text, text, text, text, text, text, numeric, numeric, text), public.check_totals(uuid) from public, anon;
grant execute on function private.review_duplicate(uuid, text, text), public.review_duplicate(uuid, text, text), public.receipt_totals(uuid, date, date),
  public.expense_totals(uuid, date, date, text, text, text, text, text, text, numeric, numeric, text), public.check_totals(uuid) to authenticated;

-- Records that already exist, oldest first.
do $$
declare
  t record;
begin
  for t in
    select 'invoice' as kind, id, created_at from public.invoices union all select 'receipt', id, created_at from public.receipts
    union all select 'purchase_order', id, created_at from public.purchase_orders union all select 'expense', id, created_at from public.expenses order by 3, 2
  loop
    perform private.check_record(t.kind, t.id, true);
  end loop;
end;
$$;
