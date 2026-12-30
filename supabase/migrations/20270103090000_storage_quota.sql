-- The free plan has 1 GB for everyone, so one organization can't be allowed to fill it.
-- Counts what's really stored, uploads without a record included. The limit must match
-- MAX_ORGANIZATION_BYTES in apps/web/src/services/document.service.ts. Uploads that arrive
-- together can pass it by their own size, which is at most 10 MB each.
create function private.has_storage_room(organization uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0) < 200 * 1024 * 1024
  from storage.objects o
  where o.bucket_id = 'docuflow-documents' and starts_with(o.name, organization::text || '/')
    and private.is_member(organization);
$$;
revoke all on function private.has_storage_room(uuid) from public;
grant execute on function private.has_storage_room(uuid) to authenticated;

alter policy "Members upload to their own folder" on storage.objects
  with check (
    bucket_id = 'docuflow-documents'
    and split_part(name, '/', 2) = (select auth.uid())::text
    and private.has_org_role(private.file_organization(name), array['owner', 'admin', 'member']::public.organization_role[])
    and private.has_storage_room(private.file_organization(name))
  );
