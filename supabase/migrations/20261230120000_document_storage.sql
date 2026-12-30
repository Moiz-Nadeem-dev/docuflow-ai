-- Private file storage, and the rules that keep files and document records in step.
--
-- Files live at organization_id/user_id/document_id/file-name. The browser uploads
-- the file first, then adds the record. To delete, it marks the record, removes the
-- file, then removes the record. Any interrupted step can be repeated safely.

-- The size limit must match MAX_FILE_BYTES in apps/web/src/validations/document.schema.ts.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('docuflow-documents', 'docuflow-documents', false, 10485760, array['application/pdf', 'image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- documents --------------------------------------------------------------
alter table public.documents
  -- Set while a deletion is under way, so an interrupted one can be finished.
  add column deletion_requested_at timestamptz,
  add column sort_name text generated always as (lower(file_name)) stored,
  add constraint documents_file_name_clean check (btrim(file_name) <> '' and file_name !~ '[[:cntrl:]]'),
  add constraint documents_original_file_name_clean check (btrim(original_file_name) <> '' and original_file_name !~ '[[:cntrl:]]');

create index documents_org_name_idx on public.documents (organization_id, sort_name);
create index documents_org_size_idx on public.documents (organization_id, file_size);

-- Which organization a stored file belongs to, or null if the path isn't one of ours.
create function private.file_organization(file_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when file_name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.(pdf|png|jpg|jpeg|webp)$'
    then split_part(file_name, '/', 1)::uuid
  end;
$$;

create function private.can_delete_document(target_organization uuid, uploader uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.has_org_role(target_organization, array['owner', 'admin']::public.organization_role[])
    or (uploader = (select auth.uid()) and private.has_org_role(target_organization, array['member']::public.organization_role[]));
$$;

-- A file may go only when its document is marked for deletion, or when it never got
-- a record because the upload was interrupted. SECURITY DEFINER so a record the
-- caller can't see still protects its file.
create function private.can_delete_file(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  doc public.documents;
begin
  select * into doc from public.documents where file_path = object_name;
  if found then
    return doc.deletion_requested_at is not null and private.can_delete_document(doc.organization_id, doc.uploaded_by);
  end if;
  return split_part(object_name, '/', 2) = (select auth.uid())::text;
end;
$$;

-- Before a record is added: the file must exist, and its size and type come from
-- storage, not from the browser.
create function private.check_new_document()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  stored jsonb;
begin
  if new.file_path not like new.organization_id::text || '/' || new.uploaded_by::text || '/' || new.id::text || '/%' then
    raise exception 'file_path must be organization/user/document/file' using errcode = '23514';
  end if;
  select metadata into stored from storage.objects where bucket_id = 'docuflow-documents' and name = new.file_path;
  if stored is null then
    raise exception 'The uploaded file was not found' using errcode = 'DF001';
  end if;
  new.file_size := (stored ->> 'size')::bigint;
  new.file_type := stored ->> 'mimetype';
  return new;
end;
$$;

create trigger check_new_document before insert on public.documents
  for each row execute function private.check_new_document();

-- Marking for deletion needs the same rights as deleting, and can't be undone.
create function private.check_deletion_request()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.deletion_requested_at is not null then
    new.deletion_requested_at := old.deletion_requested_at;
  elsif private.can_delete_document(old.organization_id, old.uploaded_by) then
    new.deletion_requested_at := now();
  else
    raise exception 'You cannot delete this document' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger check_deletion_request before update on public.documents
  for each row when (old.deletion_requested_at is distinct from new.deletion_requested_at)
  execute function private.check_deletion_request();

-- A record can't be removed while its file is still stored.
create function private.check_file_removed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from storage.objects where bucket_id = 'docuflow-documents' and name = old.file_path) then
    raise exception 'The stored file must be removed first' using errcode = 'DF002';
  end if;
  return old;
end;
$$;

create trigger check_file_removed before delete on public.documents
  for each row execute function private.check_file_removed();

-- activity ---------------------------------------------------------------
-- Written by the database, so no client can skip, forge or edit an entry.
create function private.log_document_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    insert into public.activity_logs (organization_id, user_id, document_id, action, details)
    values (new.organization_id, actor, new.id, 'document.uploaded',
      jsonb_build_object('file_name', new.file_name, 'file_type', new.file_type, 'file_size', new.file_size));
  elsif tg_op = 'DELETE' then
    -- The document is gone, so its id is kept in the details instead of the foreign key.
    insert into public.activity_logs (organization_id, user_id, action, details)
    values (old.organization_id, actor, 'document.deleted', jsonb_build_object('document_id', old.id, 'file_name', old.file_name));
  else
    if new.file_name is distinct from old.file_name then
      insert into public.activity_logs (organization_id, user_id, document_id, action, details)
      values (new.organization_id, actor, new.id, 'document.renamed', jsonb_build_object('from', old.file_name, 'to', new.file_name));
    end if;
    if new.document_category is distinct from old.document_category then
      insert into public.activity_logs (organization_id, user_id, document_id, action, details)
      values (new.organization_id, actor, new.id, 'document.category_changed',
        jsonb_build_object('file_name', new.file_name, 'from', old.document_category, 'to', new.document_category));
    end if;
  end if;
  return null;
end;
$$;

create trigger log_document_activity after insert or update or delete on public.documents
  for each row execute function private.log_document_activity();

create function private.log_document_download(target_document uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.activity_logs (organization_id, user_id, document_id, action, details)
  select d.organization_id, (select auth.uid()), d.id, 'document.downloaded', jsonb_build_object('file_name', d.file_name)
  from public.documents d
  where d.id = target_document
    and private.has_org_role(d.organization_id, array['owner', 'admin', 'member']::public.organization_role[]);
$$;

create function private.organization_people(target_organization uuid)
returns table (user_id uuid, full_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, p.full_name
  from public.organization_members m
  join public.profiles p on p.id = m.user_id
  where m.organization_id = target_organization
    and private.has_org_role(target_organization, array['owner', 'admin', 'member']::public.organization_role[]);
$$;

-- Data API functions -----------------------------------------------------
-- All run as the caller, so row level security applies to everything they read.
create function public.log_document_download(document_id uuid)
returns void
language sql
set search_path = ''
as $$
  select private.log_document_download(document_id);
$$;

-- Names of the people in an organization, without their email addresses.
create function public.organization_people(organization_id uuid)
returns table (user_id uuid, full_name text)
language sql
stable
set search_path = ''
as $$
  select p.user_id, p.full_name from private.organization_people(organization_id) p;
$$;

create function public.document_counts(organization_id uuid)
returns table (category public.document_category, status public.document_status, documents bigint, bytes bigint)
language sql
stable
set search_path = ''
as $$
  select d.document_category, d.processing_status, count(*), sum(d.file_size)::bigint
  from public.documents d
  where d.organization_id = document_counts.organization_id and d.deletion_requested_at is null
  group by 1, 2;
$$;

-- The caller's uploads that never got a record. The hour keeps it clear of uploads in progress.
create function public.orphaned_uploads()
returns setof text
language sql
stable
set search_path = ''
as $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'docuflow-documents'
    and split_part(o.name, '/', 2) = (select auth.uid())::text
    and o.created_at < now() - interval '1 hour'
    and not exists (select 1 from public.documents d where d.file_path = o.name)
  limit 100;
$$;

-- access -----------------------------------------------------------------
grant update (deletion_requested_at) on public.documents to authenticated;

revoke all on function
  private.file_organization(text), private.can_delete_document(uuid, uuid), private.can_delete_file(text),
  private.check_new_document(), private.check_deletion_request(), private.check_file_removed(), private.log_document_activity(),
  private.log_document_download(uuid), private.organization_people(uuid),
  public.log_document_download(uuid), public.organization_people(uuid), public.document_counts(uuid), public.orphaned_uploads()
from public, anon;
grant execute on function
  private.file_organization(text), private.can_delete_document(uuid, uuid), private.can_delete_file(text),
  private.log_document_download(uuid), private.organization_people(uuid),
  public.log_document_download(uuid), public.organization_people(uuid), public.document_counts(uuid), public.orphaned_uploads()
to authenticated;

-- There is no update policy, so a stored file can never be replaced.
create policy "Members read their organization's files" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'docuflow-documents'
    and private.has_org_role(private.file_organization(name), array['owner', 'admin', 'member']::public.organization_role[])
  );
create policy "Members upload to their own folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'docuflow-documents'
    and split_part(name, '/', 2) = (select auth.uid())::text
    and private.has_org_role(private.file_organization(name), array['owner', 'admin', 'member']::public.organization_role[])
  );
create policy "Members delete files that are marked or unfinished" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'docuflow-documents'
    and private.has_org_role(private.file_organization(name), array['owner', 'admin', 'member']::public.organization_role[])
    and private.can_delete_file(name)
  );
