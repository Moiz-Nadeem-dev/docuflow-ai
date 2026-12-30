-- DocuFlow AI core schema: accounts, organizations, documents, jobs, activity.
-- Access rules are in 20261230090200_row_level_security.sql.

-- Functions that must never be callable through the Data API live here.
create schema if not exists private;
revoke all on schema private from public;

create type public.organization_role as enum ('owner', 'admin', 'member');
create type public.document_category as enum ('invoice', 'receipt', 'purchase_order', 'expense', 'general');
create type public.document_status as enum ('uploaded', 'pending', 'processing', 'processed', 'needs_review', 'failed');
create type public.job_status as enum ('queued', 'processing', 'completed', 'failed');

create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- profiles ---------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 1 and 100),
  email text not null,
  avatar_url text check (avatar_url is null or (avatar_url ~ '^https://' and char_length(avatar_url) <= 2048)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- organizations ----------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 80),
  -- An account can't be deleted while it still owns an organization and its records.
  owner_id uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index organizations_owner_id_idx on public.organizations (owner_id);

-- organization_members ---------------------------------------------------
create table public.organization_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.organization_role not null default 'member',
  created_at timestamptz not null default now(),
  unique (organization_id, user_id)
);
create index organization_members_user_id_idx on public.organization_members (user_id);
create unique index organization_members_one_owner_idx on public.organization_members (organization_id) where role = 'owner';

-- user_preferences -------------------------------------------------------
create table public.user_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  theme text not null default 'dark' check (theme in ('dark', 'light', 'system')),
  default_currency text not null default 'USD' check (default_currency ~ '^[A-Z]{3}$'),
  date_format text not null default 'MMM D, YYYY' check (date_format in ('MMM D, YYYY', 'DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD')),
  default_document_category public.document_category not null default 'invoice',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- documents --------------------------------------------------------------
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  -- Restrict: stored files must be removed first, or they would be orphaned.
  organization_id uuid not null references public.organizations (id) on delete restrict,
  uploaded_by uuid default auth.uid() references public.profiles (id) on delete set null,
  file_name text not null check (char_length(file_name) between 1 and 255),
  original_file_name text not null check (char_length(original_file_name) between 1 and 255),
  file_path text not null unique check (char_length(file_path) <= 1024),
  file_type text not null check (file_type in ('application/pdf', 'image/png', 'image/jpeg', 'image/webp')),
  file_size bigint not null check (file_size > 0 and file_size <= 52428800),
  document_category public.document_category not null default 'general',
  processing_status public.document_status not null default 'uploaded',
  uploaded_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Files are grouped by organization, so storage rules can check the first folder.
  check (starts_with(file_path, organization_id::text || '/')),
  -- Target for the composite foreign keys below.
  unique (id, organization_id)
);
create index documents_org_uploaded_idx on public.documents (organization_id, uploaded_at desc);
create index documents_org_status_idx on public.documents (organization_id, processing_status);
create index documents_org_category_idx on public.documents (organization_id, document_category);
create index documents_uploaded_by_idx on public.documents (uploaded_by);

-- document_processing_jobs -----------------------------------------------
create table public.document_processing_jobs (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null,
  organization_id uuid not null,
  job_status public.job_status not null default 'queued',
  attempts integer not null default 0 check (attempts >= 0),
  error_message text check (char_length(error_message) <= 1000),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (completed_at is null or started_at is null or completed_at >= started_at),
  -- Composite key: a job can't point at another organization's document.
  foreign key (document_id, organization_id) references public.documents (id, organization_id) on delete cascade
);
create index document_processing_jobs_document_idx on public.document_processing_jobs (document_id, organization_id);
create index document_processing_jobs_org_idx on public.document_processing_jobs (organization_id, created_at desc);
-- At most one unfinished job per document, so it can't be processed twice at once.
create unique index document_processing_jobs_one_active_idx
  on public.document_processing_jobs (document_id) where job_status in ('queued', 'processing');

-- activity_logs ----------------------------------------------------------
create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  document_id uuid,
  action text not null check (action ~ '^[a-z_]+(\.[a-z_]+)*$' and char_length(action) <= 80),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now(),
  -- The entry outlives the document it describes.
  foreign key (document_id, organization_id) references public.documents (id, organization_id) on delete set null (document_id)
);
create index activity_logs_org_created_idx on public.activity_logs (organization_id, created_at desc);
create index activity_logs_document_idx on public.activity_logs (document_id, organization_id) where document_id is not null;
create index activity_logs_user_id_idx on public.activity_logs (user_id);

-- updated_at triggers ----------------------------------------------------
create trigger set_updated_at before update on public.profiles for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.organizations for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.user_preferences for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.documents for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.document_processing_jobs for each row execute function private.set_updated_at();
