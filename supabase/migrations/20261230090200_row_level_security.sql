-- Row Level Security. Two layers: grants decide which operations and columns the
-- API roles can touch at all, and policies decide which rows.

alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.user_preferences enable row level security;
alter table public.documents enable row level security;
alter table public.document_processing_jobs enable row level security;
alter table public.activity_logs enable row level security;

-- Start from nothing, because Supabase projects may grant everything by default.
revoke all on
  public.profiles, public.organizations, public.organization_members, public.user_preferences,
  public.documents, public.document_processing_jobs, public.activity_logs
from anon, authenticated;

grant select on
  public.profiles, public.organizations, public.organization_members, public.user_preferences,
  public.documents, public.document_processing_jobs, public.activity_logs
to authenticated;

grant all on
  public.profiles, public.organizations, public.organization_members, public.user_preferences,
  public.documents, public.document_processing_jobs, public.activity_logs
to service_role;

-- Membership lookup. SECURITY DEFINER lets it read organization_members without
-- triggering that table's own policies, which would otherwise recurse. It only
-- ever answers for the caller, and the private schema keeps it off the Data API.
create function private.has_org_role(target_organization uuid, allowed public.organization_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_members
    where organization_id = target_organization
      and user_id = (select auth.uid())
      and role = any (allowed)
  );
$$;
revoke all on function private.has_org_role(uuid, public.organization_role[]) from public;
grant usage on schema private to authenticated;
grant execute on function private.has_org_role(uuid, public.organization_role[]) to authenticated;

-- profiles: your own only. Rows are created by the sign-up trigger; email
-- changes go through Supabase Auth.
grant update (full_name, avatar_url) on public.profiles to authenticated;

create policy "Users read their own profile" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "Users update their own profile" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- organizations: ownership and slug can't be changed from the browser.
grant update (name) on public.organizations to authenticated;

create policy "Members read their organizations" on public.organizations
  for select to authenticated using (private.has_org_role(id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "Owners and admins update their organization" on public.organizations
  for update to authenticated
  using (private.has_org_role(id, array['owner', 'admin']::public.organization_role[]))
  with check (private.has_org_role(id, array['owner', 'admin']::public.organization_role[]));

-- organization_members: nobody can change their own row or touch the owner's.
-- There is no insert policy; joining will arrive with invitations.
grant update (role), delete on public.organization_members to authenticated;

create policy "Members read their organization's members" on public.organization_members
  for select to authenticated using (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "Owners change other members' roles" on public.organization_members
  for update to authenticated
  using (
    user_id <> (select auth.uid()) and role <> 'owner'
    and private.has_org_role(organization_id, array['owner']::public.organization_role[])
  )
  with check (
    user_id <> (select auth.uid()) and role <> 'owner'
    and private.has_org_role(organization_id, array['owner']::public.organization_role[])
  );
create policy "Owners remove anyone else, admins remove members" on public.organization_members
  for delete to authenticated
  using (
    user_id <> (select auth.uid()) and role <> 'owner'
    and (
      private.has_org_role(organization_id, array['owner']::public.organization_role[])
      or (role = 'member' and private.has_org_role(organization_id, array['admin']::public.organization_role[]))
    )
  );

-- user_preferences: your own only.
grant update (theme, default_currency, date_format, default_document_category) on public.user_preferences to authenticated;

create policy "Users read their own preferences" on public.user_preferences
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Users update their own preferences" on public.user_preferences
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- documents: processing_status, file_path and organization_id are not updatable
-- from the browser, so results can't be faked and files can't change tenant.
grant insert (id, organization_id, uploaded_by, file_name, original_file_name, file_path, file_type, file_size, document_category)
  on public.documents to authenticated;
grant update (file_name, document_category), delete on public.documents to authenticated;

create policy "Members read their organization's documents" on public.documents
  for select to authenticated using (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "Members add documents as themselves" on public.documents
  for insert to authenticated
  with check (
    uploaded_by = (select auth.uid())
    and private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[])
  );
create policy "Members update their organization's documents" on public.documents
  for update to authenticated
  using (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]))
  with check (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "Uploaders, owners and admins delete documents" on public.documents
  for delete to authenticated
  using (
    private.has_org_role(organization_id, array['owner', 'admin']::public.organization_role[])
    or (uploaded_by = (select auth.uid()) and private.has_org_role(organization_id, array['member']::public.organization_role[]))
  );

-- Jobs and activity are read-only for users. Only the server writes them, so the
-- history can't be forged or erased.
create policy "Members read their organization's jobs" on public.document_processing_jobs
  for select to authenticated using (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "Members read their organization's activity" on public.activity_logs
  for select to authenticated using (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
