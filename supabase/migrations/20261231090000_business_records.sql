-- Business records: invoices, receipts, purchase orders, expenses and general documents.
--
-- When the AI finishes a document, a trigger turns its result into one record, in the
-- same transaction. People read these tables directly, but every change goes through a
-- function here, which checks access, keeps the AI's original values, notes which
-- fields a person edited, and writes the history.

-- what is kept from the AI --------------------------------------------------
-- Results replaced by processing a document again.
create table public.document_extraction_history (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null,
  organization_id uuid not null,
  extraction_version integer not null,
  document_type text not null,
  extracted_data jsonb not null,
  warnings jsonb not null,
  ai_model text not null,
  extracted_at timestamptz not null,
  unique (document_id, extraction_version),
  foreign key (document_id, organization_id) references public.documents (id, organization_id) on delete cascade
);

create function private.archive_extraction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.document_extraction_history (document_id, organization_id, extraction_version, document_type, extracted_data, warnings, ai_model, extracted_at)
  values (old.document_id, old.organization_id, old.extraction_version, old.document_type, old.extracted_data, old.warnings, old.ai_model, old.updated_at);
  return new;
end;
$$;
create trigger archive_extraction before update on public.document_extracted_data
  for each row when (old.extraction_version is distinct from new.extraction_version) execute function private.archive_extraction();

alter table public.activity_logs add column record_id uuid;
create index activity_logs_record_idx on public.activity_logs (record_id, created_at desc) where record_id is not null;

-- records -------------------------------------------------------------------
-- Every record has these. Money is exact: numeric, never floating point.
--   source             'extraction' or 'manual'
--   processing_status  whether a person still needs to check it
--   edited_fields      fields a person changed; processing again leaves them alone
--   extracted_data     what the AI read, never changed by editing
--   document_id        becomes null if the document is deleted; the record stays
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  document_id uuid unique,
  created_by uuid references public.profiles (id) on delete set null,
  source text not null default 'extraction' check (source in ('extraction', 'manual')),
  processing_status text not null default 'needs_review' check (processing_status in ('processed', 'needs_review')),
  edited_fields text[] not null default '{}',
  extracted_data jsonb,
  extraction_warnings jsonb not null default '[]',
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles (id) on delete set null,
  invoice_number text check (char_length(invoice_number) <= 100),
  invoice_date date check (invoice_date between '1900-01-01' and '2199-12-31'),
  due_date date check (due_date between '1900-01-01' and '2199-12-31'),
  vendor_name text check (char_length(vendor_name) <= 300),
  vendor_address text check (char_length(vendor_address) <= 500),
  vendor_email text check (char_length(vendor_email) <= 320),
  customer_name text check (char_length(customer_name) <= 300),
  customer_address text check (char_length(customer_address) <= 500),
  currency text check (currency ~ '^[A-Z]{3}$'),
  subtotal numeric(18, 4) check (subtotal >= 0),
  tax numeric(18, 4) check (tax >= 0),
  discount numeric(18, 4) check (discount >= 0),
  total_amount numeric(18, 4) check (total_amount >= 0),
  -- The sum of invoice_payments, kept by a trigger.
  amount_paid numeric(18, 4) not null default 0 check (amount_paid >= 0),
  cancelled_at timestamptz,
  -- Worked out by a trigger from the amounts. "Overdue" depends on today, so the list view adds it.
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'partially_paid', 'paid', 'cancelled')),
  -- Same number and vendor as an earlier invoice. Kept out of totals.
  is_duplicate boolean not null default false,
  notes text check (char_length(notes) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (document_id, organization_id) references public.documents (id, organization_id) on delete set null (document_id)
);
-- Invoices without a number or vendor can't be compared, so any number of them may exist.
create unique index invoices_number_idx on public.invoices (organization_id, lower(btrim(vendor_name)), lower(btrim(invoice_number)))
  where invoice_number is not null and vendor_name is not null and not is_duplicate;
create index invoices_org_date_idx on public.invoices (organization_id, invoice_date desc);
create index invoices_org_due_idx on public.invoices (organization_id, due_date);
create index invoices_org_total_idx on public.invoices (organization_id, total_amount);
create index invoices_org_vendor_idx on public.invoices (organization_id, vendor_name);

create table public.invoice_line_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id) on delete cascade,
  position integer not null check (position between 1 and 200),
  description text check (char_length(description) <= 500),
  -- Negative values are real here: returns, and discounts printed as a line.
  quantity numeric(18, 6),
  unit_price numeric(18, 6),
  total numeric(18, 4),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (invoice_id, position)
);

create table public.invoice_payments (
  -- Chosen by the browser before sending, so sending twice records one payment.
  id uuid primary key,
  invoice_id uuid not null,
  organization_id uuid not null,
  amount numeric(18, 4) not null check (amount > 0),
  payment_date date not null check (payment_date >= '1900-01-01'),
  payment_reference text check (char_length(payment_reference) <= 200),
  notes text check (char_length(notes) <= 1000),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (invoice_id, organization_id) references public.invoices (id, organization_id) on delete cascade
);
create index invoice_payments_invoice_idx on public.invoice_payments (invoice_id, organization_id, payment_date);

create table public.receipts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  document_id uuid unique,
  created_by uuid references public.profiles (id) on delete set null,
  source text not null default 'extraction' check (source in ('extraction', 'manual')),
  processing_status text not null default 'needs_review' check (processing_status in ('processed', 'needs_review')),
  edited_fields text[] not null default '{}',
  extracted_data jsonb,
  extraction_warnings jsonb not null default '[]',
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles (id) on delete set null,
  merchant_name text check (char_length(merchant_name) <= 300),
  receipt_number text check (char_length(receipt_number) <= 100),
  receipt_date date check (receipt_date between '1900-01-01' and '2199-12-31'),
  currency text check (currency ~ '^[A-Z]{3}$'),
  subtotal numeric(18, 4) check (subtotal >= 0),
  tax numeric(18, 4) check (tax >= 0),
  total_amount numeric(18, 4) check (total_amount >= 0),
  payment_method text check (char_length(payment_method) <= 100),
  notes text check (char_length(notes) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (document_id, organization_id) references public.documents (id, organization_id) on delete set null (document_id)
);
create index receipts_org_date_idx on public.receipts (organization_id, receipt_date desc);
create index receipts_org_merchant_idx on public.receipts (organization_id, merchant_name);

create table public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  document_id uuid unique,
  created_by uuid references public.profiles (id) on delete set null,
  source text not null default 'extraction' check (source in ('extraction', 'manual')),
  processing_status text not null default 'needs_review' check (processing_status in ('processed', 'needs_review')),
  edited_fields text[] not null default '{}',
  extracted_data jsonb,
  extraction_warnings jsonb not null default '[]',
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles (id) on delete set null,
  purchase_order_number text check (char_length(purchase_order_number) <= 100),
  supplier_name text check (char_length(supplier_name) <= 300),
  customer_name text check (char_length(customer_name) <= 300),
  order_date date check (order_date between '1900-01-01' and '2199-12-31'),
  delivery_date date check (delivery_date between '1900-01-01' and '2199-12-31'),
  currency text check (currency ~ '^[A-Z]{3}$'),
  total_amount numeric(18, 4) check (total_amount >= 0),
  order_status text not null default 'pending' check (order_status in ('draft', 'pending', 'approved', 'completed', 'cancelled')),
  notes text check (char_length(notes) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (document_id, organization_id) references public.documents (id, organization_id) on delete set null (document_id)
);
create index purchase_orders_org_date_idx on public.purchase_orders (organization_id, order_date desc);
create index purchase_orders_org_supplier_idx on public.purchase_orders (organization_id, supplier_name);

create table public.purchase_order_line_items (
  id uuid primary key default gen_random_uuid(),
  purchase_order_id uuid not null references public.purchase_orders (id) on delete cascade,
  position integer not null check (position between 1 and 200),
  description text check (char_length(description) <= 500),
  quantity numeric(18, 6),
  unit_price numeric(18, 6),
  total numeric(18, 4),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (purchase_order_id, position)
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  document_id uuid unique,
  created_by uuid references public.profiles (id) on delete set null,
  source text not null default 'extraction' check (source in ('extraction', 'manual')),
  processing_status text not null default 'needs_review' check (processing_status in ('processed', 'needs_review')),
  edited_fields text[] not null default '{}',
  extracted_data jsonb,
  extraction_warnings jsonb not null default '[]',
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles (id) on delete set null,
  merchant_name text check (char_length(merchant_name) <= 300),
  expense_date date check (expense_date between '1900-01-01' and '2199-12-31'),
  expense_category text check (expense_category in ('office_supplies', 'travel', 'software', 'marketing', 'utilities', 'food', 'equipment', 'other')),
  description text check (char_length(description) <= 1000),
  amount numeric(18, 4) check (amount >= 0),
  tax numeric(18, 4) check (tax >= 0),
  currency text check (currency ~ '^[A-Z]{3}$'),
  payment_method text check (char_length(payment_method) <= 100),
  notes text check (char_length(notes) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (document_id, organization_id) references public.documents (id, organization_id) on delete set null (document_id)
);
create index expenses_org_date_idx on public.expenses (organization_id, expense_date desc);
create index expenses_org_category_idx on public.expenses (organization_id, expense_category);

create table public.general_documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  document_id uuid unique,
  created_by uuid references public.profiles (id) on delete set null,
  source text not null default 'extraction' check (source in ('extraction', 'manual')),
  processing_status text not null default 'needs_review' check (processing_status in ('processed', 'needs_review')),
  edited_fields text[] not null default '{}',
  -- Also holds the names, dates and key facts that have no column of their own.
  extracted_data jsonb,
  extraction_warnings jsonb not null default '[]',
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles (id) on delete set null,
  document_title text check (char_length(document_title) <= 300),
  document_date date check (document_date between '1900-01-01' and '2199-12-31'),
  summary text check (char_length(summary) <= 2000),
  notes text check (char_length(notes) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (document_id, organization_id) references public.documents (id, organization_id) on delete set null (document_id)
);
create index general_documents_org_date_idx on public.general_documents (organization_id, document_date desc);

-- The foreign keys to profiles, for deleting a user.
create index invoices_created_by_idx on public.invoices (created_by);
create index receipts_created_by_idx on public.receipts (created_by);
create index purchase_orders_created_by_idx on public.purchase_orders (created_by);
create index expenses_created_by_idx on public.expenses (created_by);
create index general_documents_created_by_idx on public.general_documents (created_by);
create index invoice_payments_created_by_idx on public.invoice_payments (created_by);

create trigger set_updated_at before update on public.invoices for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.receipts for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.purchase_orders for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.expenses for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.general_documents for each row execute function private.set_updated_at();

-- access: members read, nobody writes directly ------------------------------
alter table public.document_extraction_history enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_line_items enable row level security;
alter table public.invoice_payments enable row level security;
alter table public.receipts enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.purchase_order_line_items enable row level security;
alter table public.expenses enable row level security;
alter table public.general_documents enable row level security;

revoke all on public.document_extraction_history, public.invoices, public.invoice_line_items, public.invoice_payments, public.receipts,
  public.purchase_orders, public.purchase_order_line_items, public.expenses, public.general_documents from anon, authenticated;
grant select on public.document_extraction_history, public.invoices, public.invoice_line_items, public.invoice_payments, public.receipts,
  public.purchase_orders, public.purchase_order_line_items, public.expenses, public.general_documents to authenticated;
grant all on public.document_extraction_history, public.invoices, public.invoice_line_items, public.invoice_payments, public.receipts,
  public.purchase_orders, public.purchase_order_line_items, public.expenses, public.general_documents to service_role;

create policy "Members read earlier results" on public.document_extraction_history
  for select to authenticated using (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "Members read their organization's invoices" on public.invoices
  for select to authenticated using (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "Members read their organization's payments" on public.invoice_payments
  for select to authenticated using (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "Members read their organization's receipts" on public.receipts
  for select to authenticated using (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "Members read their organization's purchase orders" on public.purchase_orders
  for select to authenticated using (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "Members read their organization's expenses" on public.expenses
  for select to authenticated using (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "Members read their organization's general documents" on public.general_documents
  for select to authenticated using (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
-- Line items follow their parent: these subqueries are filtered by the parent's own policy.
create policy "Members read their organization's invoice lines" on public.invoice_line_items
  for select to authenticated using (exists (select 1 from public.invoices i where i.id = invoice_id));
create policy "Members read their organization's order lines" on public.purchase_order_line_items
  for select to authenticated using (exists (select 1 from public.purchase_orders o where o.id = purchase_order_id));

-- invoice rules -------------------------------------------------------------
create function private.set_payment_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.payment_status := case
    when new.cancelled_at is not null then 'cancelled'
    when new.amount_paid >= new.total_amount then 'paid'
    when new.amount_paid > 0 then 'partially_paid'
    else 'unpaid'
  end;
  return new;
end;
$$;
create trigger set_payment_status before insert or update on public.invoices for each row execute function private.set_payment_status();

create function private.sum_payments()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target uuid := coalesce(new.invoice_id, old.invoice_id);
begin
  update public.invoices set amount_paid = (select coalesce(sum(p.amount), 0) from public.invoice_payments p where p.invoice_id = target) where id = target;
  return null;
end;
$$;
create trigger sum_payments after insert or update or delete on public.invoice_payments for each row execute function private.sum_payments();

create function private.flag_duplicate_invoice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and lower(btrim(new.invoice_number)) is not distinct from lower(btrim(old.invoice_number))
    and lower(btrim(new.vendor_name)) is not distinct from lower(btrim(old.vendor_name)) then
    return new;
  end if;
  new.is_duplicate := exists (
    select 1 from public.invoices i
    where i.organization_id = new.organization_id and i.id <> new.id and not i.is_duplicate
      and lower(btrim(i.invoice_number)) = lower(btrim(new.invoice_number)) and lower(btrim(i.vendor_name)) = lower(btrim(new.vendor_name))
  );
  return new;
end;
$$;
create trigger flag_duplicate_invoice before insert or update of invoice_number, vendor_name on public.invoices
  for each row execute function private.flag_duplicate_invoice();

-- When the original goes away, its oldest copy takes its place.
create function private.promote_duplicate_invoice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.is_duplicate or (tg_op = 'UPDATE' and lower(btrim(new.invoice_number)) is not distinct from lower(btrim(old.invoice_number))
    and lower(btrim(new.vendor_name)) is not distinct from lower(btrim(old.vendor_name))) then
    return null;
  end if;
  update public.invoices set is_duplicate = false where id = (
    select i.id from public.invoices i
    where i.organization_id = old.organization_id and i.is_duplicate
      and lower(btrim(i.invoice_number)) = lower(btrim(old.invoice_number)) and lower(btrim(i.vendor_name)) = lower(btrim(old.vendor_name))
    order by i.created_at, i.id limit 1
  );
  return null;
end;
$$;
create trigger promote_duplicate_invoice after update or delete on public.invoices for each row execute function private.promote_duplicate_invoice();

-- shared by all record types --------------------------------------------------
create function private.record_table(kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case kind when 'invoice' then 'invoices' when 'receipt' then 'receipts' when 'purchase_order' then 'purchase_orders'
    when 'expense' then 'expenses' when 'general' then 'general_documents' end;
$$;

-- What a person may change. Everything else is refused.
create function private.record_fields(kind text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case kind
    when 'invoice' then array['invoice_number', 'invoice_date', 'due_date', 'vendor_name', 'vendor_address', 'vendor_email', 'customer_name', 'customer_address', 'currency', 'subtotal', 'tax', 'discount', 'total_amount', 'notes']
    when 'receipt' then array['merchant_name', 'receipt_number', 'receipt_date', 'currency', 'subtotal', 'tax', 'total_amount', 'payment_method', 'notes']
    when 'purchase_order' then array['purchase_order_number', 'supplier_name', 'customer_name', 'order_date', 'delivery_date', 'currency', 'total_amount', 'order_status', 'notes']
    when 'expense' then array['merchant_name', 'expense_date', 'expense_category', 'description', 'amount', 'tax', 'currency', 'payment_method', 'notes', 'document_id']
    when 'general' then array['document_title', 'document_date', 'summary', 'notes']
  end;
$$;

create function private.record_label(kind text, r jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case kind
    when 'invoice' then coalesce(r ->> 'invoice_number', r ->> 'vendor_name')
    when 'receipt' then coalesce(r ->> 'merchant_name', r ->> 'receipt_number')
    when 'purchase_order' then coalesce(r ->> 'purchase_order_number', r ->> 'supplier_name')
    when 'expense' then coalesce(r ->> 'merchant_name', r ->> 'description')
    when 'general' then r ->> 'document_title'
  end;
$$;

create function private.log_record(kind text, r jsonb, actor uuid, event text, details jsonb default '{}')
returns void
language sql
set search_path = ''
as $$
  insert into public.activity_logs (organization_id, user_id, document_id, record_id, action, details)
  values ((r ->> 'organization_id')::uuid, actor, (r ->> 'document_id')::uuid, (r ->> 'id')::uuid,
    case kind when 'general' then 'general_document' else kind end || '.' || event,
    jsonb_strip_nulls(jsonb_build_object('label', left(private.record_label(kind, r), 200))) || details);
$$;

-- The fields that differ, as {"field": {"from": ..., "to": ...}}.
create function private.record_changes(kind text, before jsonb, after jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(f, jsonb_build_object('from', before -> f, 'to', after -> f)), '{}')
  from unnest(private.record_fields(kind)) f
  where before -> f is distinct from after -> f;
$$;

create function private.log_payment_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.log_record('invoice', to_jsonb(new), (select auth.uid()), 'payment_status_changed', jsonb_build_object('from', old.payment_status, 'to', new.payment_status));
  return null;
end;
$$;
create trigger log_payment_status after update on public.invoices
  for each row when (old.payment_status is distinct from new.payment_status) execute function private.log_payment_status();

-- Replaces the line items if they differ. Returns whether they did.
create function private.replace_items(kind text, target uuid, items jsonb)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  child text := case kind when 'invoice' then 'invoice_line_items' when 'purchase_order' then 'purchase_order_line_items' end;
  parent text := case kind when 'invoice' then 'invoice_id' when 'purchase_order' then 'purchase_order_id' end;
  current jsonb;
  wanted jsonb;
begin
  if child is null or items is null then
    return false;
  end if;
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > 200 then
    raise exception 'Too many line items' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(jsonb_build_array(nullif(btrim(i.description), ''), i.quantity::numeric(18, 6), i.unit_price::numeric(18, 6), i.total::numeric(18, 4)) order by n), '[]')
  into wanted
  from rows from (jsonb_to_recordset(items) as (description text, quantity numeric, unit_price numeric, total numeric)) with ordinality as i(description, quantity, unit_price, total, n)
  where nullif(btrim(i.description), '') is not null or i.quantity is not null or i.unit_price is not null or i.total is not null;
  execute format('select coalesce(jsonb_agg(jsonb_build_array(description, quantity, unit_price, total) order by position), ''[]'') from public.%I where %I = $1', child, parent)
    into current using target;
  if current = wanted then
    return false;
  end if;
  execute format('delete from public.%I where %I = $1', child, parent) using target;
  execute format('insert into public.%I (%I, position, description, quantity, unit_price, total)
    select $1, n, v ->> 0, (v ->> 1)::numeric, (v ->> 2)::numeric, (v ->> 3)::numeric from jsonb_array_elements($2) with ordinality as e(v, n)', child, parent) using target, wanted;
  return true;
end;
$$;

-- AI result -> record ---------------------------------------------------------
create function private.clean_text(data jsonb, key text, longest integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(data -> key) = 'string' then nullif(left(btrim(data ->> key), longest), '') end;
$$;
create function private.clean_date(data jsonb, key text)
returns date
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(data -> key) = 'string' and pg_input_is_valid(data ->> key, 'date') and data ->> key ~ '^(19|20|21)\d\d-\d\d-\d\d$' then (data ->> key)::date end;
$$;
create function private.clean_amount(data jsonb, key text)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(data -> key) = 'number' and (data ->> key)::numeric between 0 and 99999999999999 then round((data ->> key)::numeric, 4) end;
$$;
-- Only signs that mean one currency. "$" could be a dozen, so a person chooses.
create function private.clean_currency(data jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when upper(btrim(data ->> 'currency')) ~ '^[A-Z]{3}$' then upper(btrim(data ->> 'currency'))
    else case btrim(data ->> 'currency') when '€' then 'EUR' when '£' then 'GBP' when '₹' then 'INR' end end;
$$;

-- Only known fields are read, so anything unexpected in the answer is ignored.
create function private.map_extraction(kind text, data jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case kind
    when 'invoice' then jsonb_build_object(
      'invoice_number', private.clean_text(data, 'invoice_number', 100), 'invoice_date', private.clean_date(data, 'invoice_date'), 'due_date', private.clean_date(data, 'due_date'),
      'vendor_name', private.clean_text(data, 'vendor_name', 300), 'vendor_address', private.clean_text(data, 'vendor_address', 500), 'vendor_email', private.clean_text(data, 'vendor_email', 320),
      'customer_name', private.clean_text(data, 'customer_name', 300), 'customer_address', private.clean_text(data, 'customer_address', 500), 'currency', private.clean_currency(data),
      'subtotal', private.clean_amount(data, 'subtotal'), 'tax', private.clean_amount(data, 'tax'),
      -- Often printed with a minus sign. It means the same amount taken off.
      'discount', private.clean_amount(case when jsonb_typeof(data -> 'discount') = 'number' then jsonb_build_object('discount', abs((data ->> 'discount')::numeric)) end, 'discount'),
      'total_amount', private.clean_amount(data, 'total_amount'))
    when 'receipt' then jsonb_build_object(
      'merchant_name', private.clean_text(data, 'merchant_name', 300), 'receipt_number', private.clean_text(data, 'receipt_number', 100), 'receipt_date', private.clean_date(data, 'receipt_date'),
      'currency', private.clean_currency(data), 'subtotal', private.clean_amount(data, 'subtotal'), 'tax', private.clean_amount(data, 'tax'), 'total_amount', private.clean_amount(data, 'total_amount'),
      'payment_method', private.clean_text(data, 'payment_method', 100))
    when 'purchase_order' then jsonb_build_object(
      'purchase_order_number', private.clean_text(data, 'purchase_order_number', 100), 'supplier_name', private.clean_text(data, 'supplier_name', 300), 'customer_name', private.clean_text(data, 'customer_name', 300),
      'order_date', private.clean_date(data, 'order_date'), 'delivery_date', private.clean_date(data, 'delivery_date'), 'currency', private.clean_currency(data), 'total_amount', private.clean_amount(data, 'total_amount'))
    when 'expense' then jsonb_build_object(
      'merchant_name', private.clean_text(data, 'merchant_name', 300), 'expense_date', private.clean_date(data, 'expense_date'),
      'expense_category', (select c from unnest(array['office_supplies', 'travel', 'software', 'marketing', 'utilities', 'food', 'equipment', 'other']) c where c = replace(lower(btrim(data ->> 'expense_category')), ' ', '_')),
      'description', private.clean_text(data, 'description', 1000), 'amount', private.clean_amount(data, 'amount'), 'tax', private.clean_amount(data, 'tax'), 'currency', private.clean_currency(data),
      'payment_method', private.clean_text(data, 'payment_method', 100))
    when 'general' then jsonb_build_object(
      'document_title', private.clean_text(data, 'document_title', 300), 'document_date', private.clean_date(data, 'document_date'), 'summary', private.clean_text(data, 'summary', 2000))
  end;
$$;

create function private.map_items(kind text, data jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when kind in ('invoice', 'purchase_order') then coalesce((
    select jsonb_agg(jsonb_build_object('description', private.clean_text(v, 'description', 500),
      'quantity', case when jsonb_typeof(v -> 'quantity') = 'number' and abs((v ->> 'quantity')::numeric) < 1e12 then v -> 'quantity' end,
      'unit_price', case when jsonb_typeof(v -> 'unit_price') = 'number' and abs((v ->> 'unit_price')::numeric) < 1e12 then v -> 'unit_price' end,
      'total', case when jsonb_typeof(v -> 'total') = 'number' and abs((v ->> 'total')::numeric) < 1e14 then v -> 'total' end) order by n)
    from jsonb_array_elements(case when jsonb_typeof(data -> (case kind when 'invoice' then 'line_items' else 'items' end)) = 'array' then data -> (case kind when 'invoice' then 'line_items' else 'items' end) else '[]' end)
      with ordinality as e(v, n)
    where n <= 200 and jsonb_typeof(v) = 'object'
  ), '[]') end;
$$;

-- Creates or updates the one record for a document. With replace_edits, which only a
-- person can ask for, their corrections are replaced too.
create function private.sync_record(e public.document_extracted_data, actor uuid, replace_edits boolean)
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

  if kind = 'invoice' and (after ->> 'is_duplicate')::boolean then
    update public.invoices set processing_status = 'needs_review' where id = (after ->> 'id')::uuid;
  end if;
end;
$$;

create function private.record_from_extraction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.sync_record(new, (select requested_by from public.document_processing_jobs where id = new.job_id), false);
  return null;
end;
$$;
create trigger record_from_extraction after insert or update on public.document_extracted_data
  for each row execute function private.record_from_extraction();

-- called by signed-in people ----------------------------------------------------
create function private.is_member(target_organization uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.has_org_role(target_organization, array['owner', 'admin', 'member']::public.organization_role[]);
$$;

-- The locked record, if the caller may work on it.
create function private.open_record(kind text, target uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  r jsonb;
begin
  if private.record_table(kind) is null then
    raise exception 'Unknown record type' using errcode = '22023';
  end if;
  execute format('select to_jsonb(t) from public.%I t where id = $1 for update', private.record_table(kind)) into r using target;
  if r is null or not private.is_member((r ->> 'organization_id')::uuid) then
    raise exception 'Record not found' using errcode = 'DF026';
  end if;
  return r;
end;
$$;

-- Saves a person's changes. A null version creates the record, once, however often it's sent.
create function private.save_record(kind text, target uuid, target_organization uuid, version timestamptz, changes jsonb, items jsonb)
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
    if kind = 'invoice' and (after ->> 'is_duplicate')::boolean then
      raise exception 'This vendor already has an invoice with this number' using errcode = 'DF020';
    end if;
    perform private.log_record(kind, after, actor, 'created', '{"source": "manual"}');
    return;
  end if;

  if kind = 'invoice' then
    perform pg_advisory_xact_lock(hashtextextended((select organization_id::text from public.invoices where id = target), 5));
  end if;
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
  if kind = 'invoice' and (after ->> 'is_duplicate')::boolean and not (before ->> 'is_duplicate')::boolean then
    raise exception 'This vendor already has an invoice with this number' using errcode = 'DF020';
  end if;
  if diff = '{}' then
    return;
  end if;
  execute format('update public.%I set edited_fields = array(select distinct f from unnest(edited_fields || $1) f order by f) where id = $2', tbl)
    using array(select k from jsonb_object_keys(diff) k where k not in ('notes', 'order_status', 'document_id')), target;
  perform private.log_record(kind, after, actor, 'updated', jsonb_build_object('changes', diff));
end;
$$;

create function private.mark_reviewed(kind text, target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb := private.open_record(kind, target);
begin
  if r ->> 'processing_status' = 'processed' then
    return;
  end if;
  execute format('update public.%I set processing_status = ''processed'', reviewed_at = now(), reviewed_by = $1 where id = $2', private.record_table(kind)) using (select auth.uid()), target;
  update public.documents set processing_status = 'processed' where id = (r ->> 'document_id')::uuid and processing_status = 'needs_review';
  perform private.log_record(kind, r, (select auth.uid()), 'reviewed');
end;
$$;

-- Owners and admins delete anything; members delete what they created.
create function private.delete_record(kind text, target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb := private.open_record(kind, target);
  payments integer := 0;
begin
  if not private.can_delete_document((r ->> 'organization_id')::uuid, (r ->> 'created_by')::uuid) then
    raise exception 'You cannot delete this record' using errcode = '42501';
  end if;
  if kind = 'invoice' then
    select count(*) into payments from public.invoice_payments where invoice_id = target;
  end if;
  execute format('delete from public.%I where id = $1', private.record_table(kind)) using target;
  perform private.log_record(kind, r, (select auth.uid()), 'deleted',
    jsonb_strip_nulls(jsonb_build_object('amount', coalesce(r -> 'total_amount', r -> 'amount'), 'currency', r -> 'currency', 'payments', nullif(payments, 0))));
end;
$$;

-- Creates the record from the saved AI result, or replaces corrections with it. Doesn't call the AI.
create function private.apply_extraction(target_document uuid)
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
end;
$$;

-- payments ------------------------------------------------------------------------
create function private.record_payment(target uuid, payment uuid, paid numeric, paid_on date, reference text, note text, allow_overpayment boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- The lock makes payments to one invoice take turns, so each sees the balance the last one left.
  r jsonb := private.open_record('invoice', target);
  balance numeric := (r ->> 'total_amount')::numeric - (r ->> 'amount_paid')::numeric;
begin
  if exists (select 1 from public.invoice_payments where id = payment and invoice_id = target) then
    return;
  end if;
  if r ->> 'cancelled_at' is not null then
    raise exception 'The invoice is cancelled' using errcode = 'DF022';
  end if;
  if balance is null then
    raise exception 'The invoice has no total' using errcode = 'DF023';
  end if;
  -- A day of room, because the database runs on UTC.
  if payment is null or paid is null or paid <> round(paid, 4) or paid <= 0 or paid_on is null or paid_on > current_date + 1 then
    raise exception 'Invalid payment' using errcode = '23514';
  end if;
  if paid > balance and allow_overpayment is not true then
    raise exception 'More than the balance' using errcode = 'DF021';
  end if;
  insert into public.invoice_payments (id, invoice_id, organization_id, amount, payment_date, payment_reference, notes, created_by)
  values (payment, target, (r ->> 'organization_id')::uuid, paid, paid_on, nullif(btrim(reference), ''), nullif(btrim(note), ''), (select auth.uid()));
  perform private.log_record('invoice', r, (select auth.uid()), 'payment_recorded',
    jsonb_strip_nulls(jsonb_build_object('payment_id', payment, 'amount', paid, 'currency', r -> 'currency', 'date', paid_on, 'reference', nullif(btrim(reference), ''))));
end;
$$;

-- Removes one payment, or all of them when payment is null.
create function private.remove_payments(target uuid, payment uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb := private.open_record('invoice', target);
  p public.invoice_payments;
begin
  for p in select * from public.invoice_payments where invoice_id = target and (payment is null or id = payment) order by created_at loop
    if not private.can_delete_document(p.organization_id, p.created_by) then
      raise exception 'You cannot remove this payment' using errcode = '42501';
    end if;
    delete from public.invoice_payments where id = p.id;
    perform private.log_record('invoice', r, (select auth.uid()), 'payment_removed',
      jsonb_strip_nulls(jsonb_build_object('payment_id', p.id, 'amount', p.amount, 'currency', r -> 'currency', 'date', p.payment_date, 'reference', p.payment_reference)));
  end loop;
end;
$$;

create function private.set_invoice_cancelled(target uuid, cancelled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.open_record('invoice', target);
  update public.invoices set cancelled_at = case when cancelled then coalesce(cancelled_at, now()) end where id = target;
end;
$$;

create function public.save_record(kind text, record_id uuid, organization_id uuid, version timestamptz, changes jsonb, items jsonb) returns void language sql set search_path = ''
as $$ select private.save_record(kind, record_id, organization_id, version, changes, items); $$;
create function public.mark_reviewed(kind text, record_id uuid) returns void language sql set search_path = ''
as $$ select private.mark_reviewed(kind, record_id); $$;
create function public.delete_record(kind text, record_id uuid) returns void language sql set search_path = ''
as $$ select private.delete_record(kind, record_id); $$;
create function public.apply_extraction(document_id uuid) returns void language sql set search_path = ''
as $$ select private.apply_extraction(document_id); $$;
create function public.record_payment(invoice_id uuid, payment_id uuid, amount numeric, payment_date date, payment_reference text, notes text, allow_overpayment boolean) returns void language sql set search_path = ''
as $$ select private.record_payment(invoice_id, payment_id, amount, payment_date, payment_reference, notes, allow_overpayment); $$;
create function public.remove_payments(invoice_id uuid, payment_id uuid) returns void language sql set search_path = ''
as $$ select private.remove_payments(invoice_id, payment_id); $$;
create function public.set_invoice_cancelled(invoice_id uuid, cancelled boolean) returns void language sql set search_path = ''
as $$ select private.set_invoice_cancelled(invoice_id, cancelled); $$;

-- lists ------------------------------------------------------------------------------
-- security_invoker: the reader's own access rules apply. search_text is one lowercase string to match against.
create view public.invoice_list with (security_invoker = true) as
  select i.id, i.organization_id, i.document_id, i.created_by, i.source, i.invoice_number, i.invoice_date, i.due_date, i.vendor_name, i.customer_name, i.currency,
    i.total_amount, i.amount_paid, i.total_amount - i.amount_paid as balance, i.is_duplicate, i.created_at,
    case when i.payment_status in ('unpaid', 'partially_paid') and i.due_date < current_date then 'overdue' else i.payment_status end as payment_status,
    case when d.processing_status = 'failed' then 'failed' else i.processing_status end as processing_status,
    d.file_name,
    lower(concat_ws(' ', i.invoice_number, i.vendor_name, i.customer_name, d.file_name, round(i.total_amount, 2), trim_scale(i.total_amount))) as search_text
  from public.invoices i left join public.documents d on d.id = i.document_id;

create view public.receipt_list with (security_invoker = true) as
  select r.id, r.organization_id, r.document_id, r.created_by, r.source, r.merchant_name, r.receipt_number, r.receipt_date, r.currency, r.subtotal, r.tax, r.total_amount, r.payment_method, r.created_at,
    case when d.processing_status = 'failed' then 'failed' else r.processing_status end as processing_status, d.file_name,
    lower(concat_ws(' ', r.merchant_name, r.receipt_number, r.payment_method, d.file_name, round(r.total_amount, 2), trim_scale(r.total_amount))) as search_text
  from public.receipts r left join public.documents d on d.id = r.document_id;

create view public.purchase_order_list with (security_invoker = true) as
  select o.id, o.organization_id, o.document_id, o.created_by, o.source, o.purchase_order_number, o.supplier_name, o.customer_name, o.order_date, o.delivery_date, o.currency, o.total_amount, o.order_status, o.created_at,
    case when d.processing_status = 'failed' then 'failed' else o.processing_status end as processing_status, d.file_name,
    lower(concat_ws(' ', o.purchase_order_number, o.supplier_name, o.customer_name, d.file_name, round(o.total_amount, 2), trim_scale(o.total_amount))) as search_text
  from public.purchase_orders o left join public.documents d on d.id = o.document_id;

create view public.expense_list with (security_invoker = true) as
  select e.id, e.organization_id, e.document_id, e.created_by, e.source, e.merchant_name, e.expense_date, e.expense_category, e.description, e.amount, e.tax, e.currency, e.payment_method, e.created_at,
    case when d.processing_status = 'failed' then 'failed' else e.processing_status end as processing_status, d.file_name,
    lower(concat_ws(' ', e.merchant_name, e.description, e.payment_method, d.file_name, round(e.amount, 2), trim_scale(e.amount))) as search_text
  from public.expenses e left join public.documents d on d.id = e.document_id;

create view public.general_document_list with (security_invoker = true) as
  select g.id, g.organization_id, g.document_id, g.created_by, g.source, g.document_title, g.document_date, g.summary, g.created_at,
    case when jsonb_typeof(g.extracted_data -> 'organization_names') = 'array' then g.extracted_data -> 'organization_names' else '[]' end as organization_names,
    case when jsonb_typeof(g.extracted_data -> 'important_dates') = 'array' then g.extracted_data -> 'important_dates' else '[]' end as important_dates,
    case when d.processing_status = 'failed' then 'failed' else g.processing_status end as processing_status, d.file_name,
    lower(concat_ws(' ', g.document_title, g.summary, g.notes, d.file_name, g.extracted_data ->> 'organization_names')) as search_text
  from public.general_documents g left join public.documents d on d.id = g.document_id;

revoke all on public.invoice_list, public.receipt_list, public.purchase_order_list, public.expense_list, public.general_document_list from anon, authenticated;
grant select on public.invoice_list, public.receipt_list, public.purchase_order_list, public.expense_list, public.general_document_list to authenticated, service_role;

-- totals: always one row per currency, never added together. Amounts travel as text, so no digit is lost.
create function public.invoice_totals(organization_id uuid, date_from date, date_to date)
returns table (currency text, invoices bigint, paid bigint, unpaid bigint, partially_paid bigint, overdue bigint, cancelled bigint, duplicates bigint, total text, amount_paid text, outstanding text)
language sql
stable
set search_path = ''
as $$
  select l.currency, count(*), count(*) filter (where l.payment_status = 'paid'), count(*) filter (where l.payment_status = 'unpaid'), count(*) filter (where l.payment_status = 'partially_paid'),
    count(*) filter (where l.payment_status = 'overdue'), count(*) filter (where l.payment_status = 'cancelled'), count(*) filter (where l.is_duplicate),
    coalesce(sum(l.total_amount) filter (where l.payment_status <> 'cancelled' and not l.is_duplicate), 0)::text,
    coalesce(sum(l.amount_paid) filter (where l.payment_status <> 'cancelled' and not l.is_duplicate), 0)::text,
    coalesce(sum(greatest(l.balance, 0)) filter (where l.payment_status <> 'cancelled' and not l.is_duplicate), 0)::text
  from public.invoice_list l
  where l.organization_id = invoice_totals.organization_id and (date_from is null or l.invoice_date >= date_from) and (date_to is null or l.invoice_date <= date_to)
  group by l.currency;
$$;

create function public.receipt_totals(organization_id uuid, date_from date, date_to date)
returns table (currency text, receipts bigint, total text)
language sql
stable
set search_path = ''
as $$
  select r.currency, count(*), coalesce(sum(r.total_amount), 0)::text
  from public.receipts r
  where r.organization_id = receipt_totals.organization_id and (date_from is null or r.receipt_date >= date_from) and (date_to is null or r.receipt_date <= date_to)
  group by r.currency;
$$;

-- Null filters match everything. search is a LIKE pattern.
create function public.expense_totals(organization_id uuid, date_from date, date_to date, category text, merchant text, only_currency text, only_status text, amount_min numeric, amount_max numeric, search text)
returns table (currency text, expense_category text, expenses bigint, total text)
language sql
stable
set search_path = ''
as $$
  select l.currency, l.expense_category, count(*), coalesce(sum(l.amount), 0)::text
  from public.expense_list l
  where l.organization_id = expense_totals.organization_id and (date_from is null or l.expense_date >= date_from) and (date_to is null or l.expense_date <= date_to)
    and (category is null or l.expense_category = category) and (merchant is null or l.merchant_name = merchant) and (only_currency is null or l.currency = only_currency)
    and (only_status is null or l.processing_status = only_status) and (amount_min is null or l.amount >= amount_min) and (amount_max is null or l.amount <= amount_max)
    and (search is null or l.search_text like search)
  group by l.currency, l.expense_category;
$$;

-- The last 12 months, for the dashboard chart.
create function public.monthly_totals(organization_id uuid)
returns table (month date, currency text, invoiced text, spent text)
language sql
stable
set search_path = ''
as $$
  select date_trunc('month', a.day)::date, a.currency, coalesce(sum(a.invoiced), 0)::text, coalesce(sum(a.spent), 0)::text
  from (
    select i.invoice_date as day, i.currency, i.total_amount as invoiced, null::numeric as spent from public.invoices i
    where i.organization_id = monthly_totals.organization_id and i.cancelled_at is null and not i.is_duplicate
    union all
    select e.expense_date, e.currency, null, e.amount from public.expenses e where e.organization_id = monthly_totals.organization_id
  ) a
  where a.day >= date_trunc('month', current_date) - interval '11 months' and a.day < date_trunc('month', current_date) + interval '1 month' and a.currency is not null
  group by 1, 2;
$$;

-- What the vendor and currency filters can offer.
create function public.record_filter_options(kind text, organization_id uuid)
returns table (option text, value text)
language sql
stable
set search_path = ''
as $$
  with r as (
    select i.vendor_name as party, i.currency from public.invoices i where kind = 'invoice' and i.organization_id = record_filter_options.organization_id
    union all select t.merchant_name, t.currency from public.receipts t where kind = 'receipt' and t.organization_id = record_filter_options.organization_id
    union all select o.supplier_name, o.currency from public.purchase_orders o where kind = 'purchase_order' and o.organization_id = record_filter_options.organization_id
    union all select e.merchant_name, e.currency from public.expenses e where kind = 'expense' and e.organization_id = record_filter_options.organization_id
  )
  (select distinct 'party', party from r where party is not null order by 2 limit 500)
  union all
  (select distinct 'currency', currency from r where currency is not null order by 2);
$$;

-- function access ----------------------------------------------------------------------
revoke all on all functions in schema private from public, anon;
revoke all on function
  private.archive_extraction(), private.set_payment_status(), private.sum_payments(), private.flag_duplicate_invoice(), private.promote_duplicate_invoice(), private.log_payment_status(),
  private.record_table(text), private.record_fields(text), private.record_label(text, jsonb), private.log_record(text, jsonb, uuid, text, jsonb), private.record_changes(text, jsonb, jsonb),
  private.replace_items(text, uuid, jsonb), private.clean_text(jsonb, text, integer), private.clean_date(jsonb, text), private.clean_amount(jsonb, text), private.clean_currency(jsonb),
  private.map_extraction(text, jsonb), private.map_items(text, jsonb), private.sync_record(public.document_extracted_data, uuid, boolean), private.record_from_extraction(),
  private.is_member(uuid), private.open_record(text, uuid)
from public, anon, authenticated;
revoke all on function
  public.save_record(text, uuid, uuid, timestamptz, jsonb, jsonb), public.mark_reviewed(text, uuid), public.delete_record(text, uuid), public.apply_extraction(uuid),
  public.record_payment(uuid, uuid, numeric, date, text, text, boolean), public.remove_payments(uuid, uuid), public.set_invoice_cancelled(uuid, boolean),
  public.invoice_totals(uuid, date, date), public.receipt_totals(uuid, date, date), public.expense_totals(uuid, date, date, text, text, text, text, numeric, numeric, text), public.monthly_totals(uuid), public.record_filter_options(text, uuid)
from public, anon;
grant execute on function
  private.save_record(text, uuid, uuid, timestamptz, jsonb, jsonb), private.mark_reviewed(text, uuid), private.delete_record(text, uuid), private.apply_extraction(uuid),
  private.record_payment(uuid, uuid, numeric, date, text, text, boolean), private.remove_payments(uuid, uuid), private.set_invoice_cancelled(uuid, boolean),
  public.save_record(text, uuid, uuid, timestamptz, jsonb, jsonb), public.mark_reviewed(text, uuid), public.delete_record(text, uuid), public.apply_extraction(uuid),
  public.record_payment(uuid, uuid, numeric, date, text, text, boolean), public.remove_payments(uuid, uuid), public.set_invoice_cancelled(uuid, boolean),
  public.invoice_totals(uuid, date, date), public.receipt_totals(uuid, date, date), public.expense_totals(uuid, date, date, text, text, text, text, numeric, numeric, text), public.monthly_totals(uuid), public.record_filter_options(text, uuid)
to authenticated;

-- Documents processed before this existed.
select private.sync_record(e, (select j.requested_by from public.document_processing_jobs j where j.id = e.job_id), false) from public.document_extracted_data e;
