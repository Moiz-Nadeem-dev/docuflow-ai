-- Export history, organization details, personal preferences and in-app notifications.

-- Only ever answers for the caller, like has_org_role, and the policies below use it.
grant execute on function private.is_member(uuid) to authenticated;

-- organizations ----------------------------------------------------------
create function private.is_time_zone(name text)
returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from pg_catalog.pg_timezone_names z where z.name = is_time_zone.name);
$$;
revoke all on function private.is_time_zone(text) from public;

alter table public.organizations
  add column logo_path text check (logo_path ~ '^organization/[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$' and split_part(logo_path, '/', 2) = id::text),
  add column business_email text check (char_length(business_email) <= 254 and business_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  add column business_phone text check (business_phone ~ '^[0-9+() ./-]{5,30}$'),
  add column business_address text check (char_length(btrim(business_address)) between 1 and 300),
  add column country text check (country ~ '^[A-Z]{2}$'),
  add column default_currency text not null default 'USD' check (default_currency ~ '^[A-Z]{3}$'),
  -- Null follows each person's own device.
  add column time_zone text check (char_length(time_zone) <= 64),
  add column date_format text not null default 'MMM D, YYYY' check (date_format in ('MMM D, YYYY', 'DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'));

-- pg_timezone_names can't be used in a check constraint.
create function private.check_organization()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.time_zone is not null and not private.is_time_zone(new.time_zone) then
    raise exception 'Unknown time zone' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.check_organization() from public;
create trigger check_organization before insert or update of time_zone on public.organizations
  for each row execute function private.check_organization();

-- The existing policy lets only owners and admins update.
grant update (logo_path, business_email, business_phone, business_address, country, default_currency, time_zone, date_format)
  on public.organizations to authenticated;

-- profiles ---------------------------------------------------------------
alter table public.profiles
  add column avatar_path text check (avatar_path ~ '^user/[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$' and split_part(avatar_path, '/', 2) = id::text),
  -- A request, handled by hand. Nothing is deleted automatically.
  add column deletion_requested_at timestamptz;
grant update (avatar_path, deletion_requested_at) on public.profiles to authenticated;

create function private.set_deletion_request()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.deletion_requested_at is not null then
    new.deletion_requested_at := coalesce(old.deletion_requested_at, now());
  end if;
  return new;
end;
$$;
create trigger set_deletion_request before update of deletion_requested_at on public.profiles
  for each row execute function private.set_deletion_request();

-- user_preferences -------------------------------------------------------
-- Null means "same as the organization", or for the theme, "as set on this device".
alter table public.user_preferences
  alter column theme drop not null, alter column theme drop default,
  alter column default_currency drop not null, alter column default_currency drop default,
  alter column date_format drop not null, alter column date_format drop default,
  add column page_size integer not null default 10 check (page_size in (10, 25, 50)),
  add column dashboard_period text not null default 'all' check (dashboard_period in ('all', '30d', 'month', 'last_month', 'year')),
  add column notify_processed boolean not null default true,
  add column notify_failed boolean not null default true,
  add column notify_validation boolean not null default true,
  add column notify_duplicates boolean not null default true,
  add column notify_overdue boolean not null default true,
  add column notify_account boolean not null default true;
grant update (page_size, dashboard_period, notify_processed, notify_failed, notify_validation, notify_duplicates, notify_overdue, notify_account)
  on public.user_preferences to authenticated;

-- Organizations take over their owner's currency and date format. A person whose
-- choice is the same then follows the organization, so nobody sees a change.
update public.organizations o set default_currency = p.default_currency, date_format = p.date_format
from public.user_preferences p where p.user_id = o.owner_id;
update public.user_preferences p set
  default_currency = nullif(p.default_currency, o.default_currency),
  date_format = nullif(p.date_format, o.date_format)
from public.organization_members m join public.organizations o on o.id = m.organization_id
where m.user_id = p.user_id;
-- The app never saved this one until now.
update public.user_preferences set theme = null;

-- images -----------------------------------------------------------------
-- Logos and profile pictures, private like the documents, but kept apart from them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('docuflow-images', 'docuflow-images', false, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create function private.can_use_image(object_name text, change boolean)
returns boolean language sql stable set search_path = '' as $$
  select case
    when object_name !~ '^(organization|user)/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(png|jpg|webp)$' then false
    when starts_with(object_name, 'user/') then split_part(object_name, '/', 2)::uuid = (select auth.uid())
    else private.has_org_role(split_part(object_name, '/', 2)::uuid,
      case when change then array['owner', 'admin'] else array['owner', 'admin', 'member'] end::public.organization_role[])
  end;
$$;
revoke all on function private.can_use_image(text, boolean) from public;
grant execute on function private.can_use_image(text, boolean) to authenticated;

create policy "DocuFlow: read own images" on storage.objects for select to authenticated
  using (bucket_id = 'docuflow-images' and private.can_use_image(name, false));
create policy "DocuFlow: add own images" on storage.objects for insert to authenticated
  with check (bucket_id = 'docuflow-images' and private.can_use_image(name, true));
create policy "DocuFlow: remove own images" on storage.objects for delete to authenticated
  using (bucket_id = 'docuflow-images' and private.can_use_image(name, true));

-- export_history ---------------------------------------------------------
-- Files are made in the browser and never stored, so this holds only what was exported.
create table public.export_history (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  name text not null check (char_length(name) between 1 and 200),
  format text not null check (format in ('csv', 'xlsx', 'json', 'pdf')),
  category text not null check (category in ('invoice', 'receipt', 'purchase_order', 'expense', 'general', 'documents', 'validation', 'duplicates', 'analytics', 'everything')),
  -- The choices, as in the page's address, so an export can be repeated.
  filters text not null default '' check (char_length(filters) <= 2000),
  record_count integer not null default 0 check (record_count >= 0),
  status text not null default 'started' check (status in ('started', 'completed', 'failed')),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index export_history_org_idx on public.export_history (organization_id, created_at desc);
create index export_history_created_by_idx on public.export_history (created_by);
alter table public.export_history enable row level security;
revoke all on public.export_history from anon, authenticated;
grant select, insert (id, organization_id, name, format, category, filters), update (status, record_count) on public.export_history to authenticated;
grant all on public.export_history to service_role;
create policy "Members read their organization's exports" on public.export_history
  for select to authenticated using (private.is_member(organization_id));
create policy "Members record their own exports" on public.export_history
  for insert to authenticated with check (created_by = (select auth.uid()) and private.is_member(organization_id));
-- Only its maker can finish it, and only once.
create policy "People finish their own exports" on public.export_history
  for update to authenticated
  using (created_by = (select auth.uid()) and status = 'started' and private.is_member(organization_id))
  with check (created_by = (select auth.uid()) and status <> 'started' and private.is_member(organization_id));
create function private.finish_export()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.finished_at := now();
  return new;
end;
$$;
create trigger finish_export before update on public.export_history for each row execute function private.finish_export();

-- notifications ----------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  type text not null check (type in ('processed', 'failed', 'validation', 'duplicates', 'overdue', 'password_changed', 'role_changed')),
  -- The document or record it's about, and its kind when it's a record.
  subject_id uuid not null,
  kind text check (kind in ('invoice', 'receipt', 'purchase_order', 'expense')),
  name text check (char_length(name) <= 300),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, type, subject_id)
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_organization_idx on public.notifications (organization_id);
alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select, update (read_at), delete on public.notifications to authenticated;
grant all on public.notifications to service_role;
create policy "People read their own notifications" on public.notifications
  for select to authenticated using (user_id = (select auth.uid()) and private.is_member(organization_id));
create policy "People mark their own notifications" on public.notifications
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "People clear their own notifications" on public.notifications
  for delete to authenticated using (user_id = (select auth.uid()));

-- Adds one, if the person is still a member and wants this type. Something that
-- happens again brings the same notification back as unread.
create function private.notify(person uuid, organization uuid, what text, subject uuid, record_kind text, subject_name text)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, organization_id, type, subject_id, kind, name)
  select m.user_id, m.organization_id, what, subject, record_kind, left(subject_name, 300)
  from public.organization_members m join public.user_preferences p on p.user_id = m.user_id
  where m.user_id = person and m.organization_id = organization
    and case what when 'processed' then p.notify_processed when 'failed' then p.notify_failed when 'validation' then p.notify_validation
      when 'duplicates' then p.notify_duplicates when 'overdue' then p.notify_overdue else p.notify_account end
  on conflict (user_id, type, subject_id) do update set created_at = now(), read_at = null, name = excluded.name;
$$;
revoke all on function private.notify(uuid, uuid, text, uuid, text, text) from public;

-- Who made a record, and what to call it.
create function private.record_label(record_kind text, record uuid)
returns table (created_by uuid, name text) language sql stable security definer set search_path = '' as $$
  select i.created_by, coalesce(i.invoice_number, i.vendor_name) from public.invoices i where record_kind = 'invoice' and i.id = record
  union all select r.created_by, coalesce(r.merchant_name, r.receipt_number) from public.receipts r where record_kind = 'receipt' and r.id = record
  union all select o.created_by, coalesce(o.purchase_order_number, o.supplier_name) from public.purchase_orders o where record_kind = 'purchase_order' and o.id = record
  union all select e.created_by, coalesce(e.merchant_name, e.description) from public.expenses e where record_kind = 'expense' and e.id = record;
$$;
revoke all on function private.record_label(text, uuid) from public;

create function private.notify_job()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  doc record;
begin
  select d.uploaded_by, d.file_name into doc from public.documents d where d.id = new.document_id;
  -- One outcome per document: the latest.
  delete from public.notifications where subject_id = new.document_id and type in ('processed', 'failed');
  perform private.notify(coalesce(new.requested_by, doc.uploaded_by), new.organization_id,
    case new.job_status when 'completed' then 'processed' else 'failed' end, new.document_id, null, doc.file_name);
  return null;
end;
$$;
revoke all on function private.notify_job() from public;
create trigger notify_job after update of job_status on public.document_processing_jobs
  for each row when (old.job_status is distinct from new.job_status and new.job_status in ('completed', 'failed'))
  execute function private.notify_job();

create function private.notify_validation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  label record;
begin
  delete from public.notifications where subject_id = new.record_id and type = 'validation';
  if new.status <> 'valid' then
    select * into label from private.record_label(new.kind, new.record_id);
    -- Someone saving a record sees the result there already.
    if label.created_by is distinct from (select auth.uid()) then
      perform private.notify(label.created_by, new.organization_id, 'validation', new.record_id, new.kind, label.name);
    end if;
  end if;
  return null;
end;
$$;
revoke all on function private.notify_validation() from public;
create trigger notify_validation after insert on public.document_validations
  for each row execute function private.notify_validation();

create function private.notify_duplicate()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  label record;
begin
  select * into label from private.record_label(new.kind, new.record_id);
  if label.created_by is distinct from (select auth.uid()) then
    perform private.notify(label.created_by, new.organization_id, 'duplicates', new.record_id, new.kind, label.name);
  end if;
  return null;
end;
$$;
revoke all on function private.notify_duplicate() from public;
create trigger notify_duplicate after insert on public.duplicate_detection_results
  for each row when (new.review_status = 'pending') execute function private.notify_duplicate();

create function private.notify_role()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.notify(new.user_id, new.organization_id, 'role_changed', new.id, null, new.role::text);
  return null;
end;
$$;
revoke all on function private.notify_role() from public;
create trigger notify_role after update of role on public.organization_members
  for each row when (old.role is distinct from new.role) execute function private.notify_role();

-- Never stands in the way of a password change.
create function private.notify_password()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.notify(m.user_id, m.organization_id, 'password_changed', new.id, null, null)
  from public.organization_members m where m.user_id = new.id;
  return null;
exception when others then
  return null;
end;
$$;
revoke all on function private.notify_password() from public;
create trigger on_auth_user_password_changed after update of encrypted_password on auth.users
  for each row when (old.encrypted_password is distinct from new.encrypted_password)
  execute function private.notify_password();

-- Overdue depends on the date, so it's worked out when someone opens the app.
-- Runs with full rights but only ever touches the caller's own notifications.
create function private.refresh_notifications(target_organization uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null or not private.is_member(target_organization) then
    raise exception 'Not a member' using errcode = '42501';
  end if;
  delete from public.notifications n where n.user_id = me and (
    n.created_at < now() - interval '90 days' and n.type <> 'overdue'
    or n.type = 'overdue' and n.organization_id = target_organization and not exists (
      select 1 from public.invoice_list i where i.id = n.subject_id and i.payment_status = 'overdue' and not i.is_duplicate));
  insert into public.notifications (user_id, organization_id, type, subject_id, kind, name)
  select me, i.organization_id, 'overdue', i.id, 'invoice', coalesce(i.invoice_number, i.vendor_name)
  from public.invoice_list i join public.user_preferences p on p.user_id = me and p.notify_overdue
  where i.organization_id = target_organization and i.payment_status = 'overdue' and not i.is_duplicate
  order by i.due_date desc limit 50
  on conflict (user_id, type, subject_id) do nothing;
end;
$$;
revoke all on function private.refresh_notifications(uuid) from public;
grant execute on function private.refresh_notifications(uuid) to authenticated;

create function public.refresh_notifications(organization_id uuid)
returns void language sql set search_path = '' as $$
  select private.refresh_notifications(organization_id);
$$;
revoke all on function public.refresh_notifications(uuid) from public, anon;
grant execute on function public.refresh_notifications(uuid) to authenticated;
