-- AI extraction: document text, results, job tracking and a readable history.
--
-- The browser reads the document (PDF text or OCR) and sends the text to the API
-- Worker. The Worker calls the AI and is the only one that can save results.
-- Every state change goes through a function here, so statuses can't disagree.
--
-- Job steps: queued -> reading -> ocr -> waiting_for_ai -> analyzing -> done

-- consent ----------------------------------------------------------------
-- When this person agreed to document text being sent to the AI provider.
alter table public.user_preferences add column ai_processing_accepted_at timestamptz;
grant update (ai_processing_accepted_at) on public.user_preferences to authenticated;

-- categories -------------------------------------------------------------
-- True once a person has chosen the category. The AI may only change it before that.
alter table public.documents add column category_confirmed boolean not null default false;
-- Nobody chose the categories of earlier documents except by moving off the default.
update public.documents set category_confirmed = true where document_category <> 'general';
grant insert (category_confirmed) on public.documents to authenticated;

create function private.confirm_category()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null then
    new.category_confirmed := true;
  end if;
  return new;
end;
$$;
create trigger confirm_category before update of document_category on public.documents
  for each row execute function private.confirm_category();

-- jobs -------------------------------------------------------------------
alter table public.document_processing_jobs
  add column requested_by uuid references public.profiles (id) on delete set null,
  add column processing_step text not null default 'queued'
    check (processing_step in ('queued', 'reading', 'ocr', 'waiting_for_ai', 'analyzing', 'done')),
  -- A short code. The app turns it into words; technical detail stays in the Worker's log.
  add column error_code text check (error_code ~ '^[a-z_]{1,40}$'),
  add column retryable boolean not null default true,
  add column next_attempt_at timestamptz,
  add column ai_model text check (char_length(ai_model) <= 100),
  add unique (id, organization_id);
create index document_processing_jobs_requested_by_idx on public.document_processing_jobs (requested_by);

-- document text ----------------------------------------------------------
-- Kept so a retry doesn't have to read the file again. One row per document.
create table public.document_texts (
  document_id uuid primary key,
  organization_id uuid not null,
  -- [{ "page": 1, "text": "...", "source": "pdf" | "ocr", "confidence": 0-100 | null }]
  pages jsonb not null check (jsonb_typeof(pages) = 'array' and jsonb_array_length(pages) between 1 and 30 and octet_length(pages::text) <= 600000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (document_id, organization_id) references public.documents (id, organization_id) on delete cascade
);

-- results ----------------------------------------------------------------
create table public.document_extracted_data (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null unique,
  organization_id uuid not null,
  job_id uuid references public.document_processing_jobs (id) on delete set null,
  -- What the data was extracted as. It follows the person's category when they chose one.
  document_type text not null check (document_type in ('invoice', 'receipt', 'purchase_order', 'expense', 'general', 'unknown')),
  detected_type text not null check (detected_type in ('invoice', 'receipt', 'purchase_order', 'expense', 'general', 'unknown')),
  detection_reason text check (char_length(detection_reason) <= 500),
  extracted_data jsonb not null check (jsonb_typeof(extracted_data) = 'object'),
  -- The model's own estimate. Never proof that a value is right.
  extraction_confidence numeric(4, 3) check (extraction_confidence between 0 and 1),
  -- [{ "code": "missing" | "uncertain" | "not_in_text" | ..., "field": "total_amount" | null }]
  warnings jsonb not null default '[]'::jsonb check (jsonb_typeof(warnings) = 'array'),
  -- Counts up each time the document is processed again.
  extraction_version integer not null default 1 check (extraction_version > 0),
  ai_model text not null check (char_length(ai_model) <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (document_id, organization_id) references public.documents (id, organization_id) on delete cascade
);
create index document_extracted_data_org_idx on public.document_extracted_data (organization_id, document_type);
create index document_extracted_data_job_idx on public.document_extracted_data (job_id);

-- history ----------------------------------------------------------------
create table public.document_processing_logs (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null,
  organization_id uuid not null,
  job_id uuid not null,
  processing_step text not null check (processing_step ~ '^[a-z_]{1,40}$'),
  status text not null check (status in ('started', 'completed', 'retrying', 'failed')),
  -- An error code, or null.
  message text check (char_length(message) <= 200),
  -- clock_timestamp keeps entries written in one transaction in order.
  created_at timestamptz not null default clock_timestamp(),
  foreign key (document_id, organization_id) references public.documents (id, organization_id) on delete cascade,
  foreign key (job_id, organization_id) references public.document_processing_jobs (id, organization_id) on delete cascade
);
create index document_processing_logs_document_idx on public.document_processing_logs (document_id, organization_id);
create index document_processing_logs_job_idx on public.document_processing_logs (job_id, created_at);

create trigger set_updated_at before update on public.document_texts for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.document_extracted_data for each row execute function private.set_updated_at();

-- access: everyone in the organization reads, nobody writes directly -------
alter table public.document_texts enable row level security;
alter table public.document_extracted_data enable row level security;
alter table public.document_processing_logs enable row level security;
revoke all on public.document_texts, public.document_extracted_data, public.document_processing_logs from anon, authenticated;
grant select on public.document_texts, public.document_extracted_data, public.document_processing_logs to authenticated;
grant all on public.document_texts, public.document_extracted_data, public.document_processing_logs to service_role;

create policy "Members read their organization's document text" on public.document_texts
  for select to authenticated using (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "Members read their organization's extracted data" on public.document_extracted_data
  for select to authenticated using (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));
create policy "Members read their organization's processing history" on public.document_processing_logs
  for select to authenticated using (private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[]));

-- internal helpers -------------------------------------------------------
create function private.log_job(job public.document_processing_jobs, step text, status text, message text default null)
returns void
language sql
set search_path = ''
as $$
  insert into public.document_processing_logs (document_id, organization_id, job_id, processing_step, status, message)
  values (job.document_id, job.organization_id, job.id, step, status, message);
$$;

create function private.close_job_as_failed(target_job uuid, code text, can_retry boolean)
returns void
language plpgsql
set search_path = ''
as $$
declare
  job public.document_processing_jobs;
  failed_step text;
begin
  select processing_step into failed_step from public.document_processing_jobs where id = target_job;
  update public.document_processing_jobs
  set job_status = 'failed', error_code = code, retryable = can_retry, next_attempt_at = null, completed_at = now()
  where id = target_job and job_status in ('queued', 'processing')
  returning * into job;
  if not found then
    return;
  end if;
  update public.documents set processing_status = 'failed' where id = job.document_id;
  perform private.log_job(job, failed_step, 'failed', code);
  insert into public.activity_logs (organization_id, user_id, document_id, action, details)
  select job.organization_id, job.requested_by, d.id, 'document.processing_failed', jsonb_build_object('file_name', d.file_name, 'reason', code)
  from public.documents d where d.id = job.document_id;
end;
$$;

-- Reading happens in a browser tab, which reports in at least every 20 seconds.
-- The AI steps are retried by the queue, so they get longer.
create function private.job_is_stalled(job public.document_processing_jobs)
returns boolean
language sql
stable
set search_path = ''
as $$
  select case
    when job.processing_step in ('queued', 'reading', 'ocr') then job.updated_at < now() - interval '90 seconds'
    else greatest(job.updated_at, job.next_attempt_at) < now() - interval '5 minutes'
  end;
$$;

-- called by the signed-in person -------------------------------------------
create function private.start_processing(target_document uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  doc public.documents;
  job public.document_processing_jobs;
begin
  -- The lock makes two people pressing the button at once take turns.
  select * into doc from public.documents
  where id = target_document and deletion_requested_at is null
    and private.has_org_role(organization_id, array['owner', 'admin', 'member']::public.organization_role[])
  for update;
  if not found then
    raise exception 'Document not found' using errcode = 'DF013';
  end if;
  if not exists (select 1 from public.user_preferences where user_id = caller and ai_processing_accepted_at is not null) then
    raise exception 'AI processing has not been accepted' using errcode = 'DF012';
  end if;

  select * into job from public.document_processing_jobs where document_id = doc.id and job_status in ('queued', 'processing');
  if found then
    if not private.job_is_stalled(job) then
      raise exception 'Already being processed' using errcode = 'DF010';
    end if;
    perform private.close_job_as_failed(job.id, 'interrupted', true);
  end if;

  -- Keeps one organization from using up the free AI quota. One organization at a
  -- time, or requests arriving together could all pass the count.
  perform pg_advisory_xact_lock(hashtextextended(doc.organization_id::text, 4));
  if (select count(*) from public.document_processing_jobs where organization_id = doc.organization_id and created_at > now() - interval '1 hour') >= 20
    or (select count(*) from public.document_processing_jobs where organization_id = doc.organization_id and created_at > now() - interval '1 day') >= 60 then
    raise exception 'Processing limit reached' using errcode = 'DF011';
  end if;

  insert into public.document_processing_jobs (document_id, organization_id, requested_by, started_at)
  values (doc.id, doc.organization_id, caller, now()) returning * into job;
  update public.documents set processing_status = 'pending' where id = doc.id;
  perform private.log_job(job, 'queued', 'completed');
  return jsonb_build_object('job_id', job.id, 'has_text', exists (select 1 from public.document_texts where document_id = doc.id));
end;
$$;

-- Records which part of the reading is under way, and that the tab is still open.
-- Returns false when the job has ended, so the tab can stop.
create function private.report_reading(target_job uuid, step text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  job public.document_processing_jobs;
begin
  if step is null or step not in ('reading', 'ocr') then
    raise exception 'Unknown step' using errcode = '22023';
  end if;
  select * into job from public.document_processing_jobs
  where id = target_job and requested_by = (select auth.uid()) and processing_step in ('queued', 'reading', 'ocr') and job_status in ('queued', 'processing')
  for update;
  if not found then
    return false;
  end if;
  if job.processing_step is distinct from step then
    perform private.log_job(job, step, 'started');
    update public.documents set processing_status = 'processing' where id = job.document_id;
  end if;
  update public.document_processing_jobs set job_status = 'processing', processing_step = step where id = job.id;
  return true;
end;
$$;

create function private.fail_reading(target_job uuid, code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if code is null or code not in ('corrupted', 'password_protected', 'empty', 'unreadable', 'too_many_pages', 'too_long', 'ocr_failed', 'file_unavailable', 'interrupted', 'api_unavailable') then
    raise exception 'Unknown reason' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.document_processing_jobs
    where id = target_job and requested_by = (select auth.uid()) and processing_step in ('queued', 'reading', 'ocr')
  ) then
    -- Reading the same file again can't fix the file itself.
    perform private.close_job_as_failed(target_job, code, code in ('ocr_failed', 'file_unavailable', 'interrupted', 'api_unavailable'));
  end if;
end;
$$;

-- Saves the text, or reuses what an earlier attempt saved when new_pages is null.
create function private.submit_document_text(target_job uuid, new_pages jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  job public.document_processing_jobs;
begin
  select * into job from public.document_processing_jobs
  where id = target_job and requested_by = (select auth.uid()) and processing_step in ('queued', 'reading', 'ocr') and job_status in ('queued', 'processing')
  for update;
  if not found or not private.has_org_role(job.organization_id, array['owner', 'admin', 'member']::public.organization_role[]) then
    raise exception 'This job is no longer active' using errcode = 'DF014';
  end if;
  if new_pages is not null then
    insert into public.document_texts (document_id, organization_id, pages) values (job.document_id, job.organization_id, new_pages)
    on conflict (document_id) do update set pages = excluded.pages;
    perform private.log_job(job, 'text', 'completed');
  elsif not exists (select 1 from public.document_texts where document_id = job.document_id) then
    raise exception 'No text has been saved' using errcode = 'DF014';
  end if;
  update public.document_processing_jobs set job_status = 'processing', processing_step = 'waiting_for_ai' where id = job.id;
  update public.documents set processing_status = 'processing' where id = job.document_id;
end;
$$;

create function public.start_processing(document_id uuid) returns jsonb language sql set search_path = ''
as $$ select private.start_processing(document_id); $$;
create function public.report_reading(job_id uuid, step text) returns boolean language sql set search_path = ''
as $$ select private.report_reading(job_id, step); $$;
create function public.fail_reading(job_id uuid, code text) returns void language sql set search_path = ''
as $$ select private.fail_reading(job_id, code); $$;
create function public.submit_document_text(job_id uuid, pages jsonb) returns void language sql set search_path = ''
as $$ select private.submit_document_text(job_id, pages); $$;

-- called only by the Worker, with the secret key ------------------------------
-- Takes the job, so a queue message delivered twice runs once. Null means there is nothing to do.
create function public.claim_job(job_id uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  job public.document_processing_jobs;
begin
  update public.document_processing_jobs j
  set processing_step = 'analyzing', attempts = j.attempts + 1, next_attempt_at = null
  where j.id = claim_job.job_id and j.job_status = 'processing' and j.attempts < 3
    -- The second case is a Worker that stopped halfway.
    and (j.processing_step = 'waiting_for_ai' or (j.processing_step = 'analyzing' and j.updated_at < now() - interval '2 minutes'))
  returning * into job;
  if not found then
    return null;
  end if;
  perform private.log_job(job, 'analyzing', 'started');
  return (
    select jsonb_build_object('attempts', job.attempts, 'pages', t.pages, 'chosen_type', case when d.category_confirmed then d.document_category end)
    from public.documents d join public.document_texts t on t.document_id = d.id
    where d.id = job.document_id and d.deletion_requested_at is null
  );
end;
$$;

create function public.retry_job_later(job_id uuid, code text, delay_seconds integer)
returns void
language plpgsql
set search_path = ''
as $$
declare
  job public.document_processing_jobs;
begin
  update public.document_processing_jobs j
  set processing_step = 'waiting_for_ai', error_code = code, next_attempt_at = now() + make_interval(secs => delay_seconds)
  where j.id = retry_job_later.job_id and j.job_status = 'processing' and j.processing_step = 'analyzing'
  returning * into job;
  if found then
    perform private.log_job(job, 'analyzing', 'retrying', code);
  end if;
end;
$$;

create function public.fail_job(job_id uuid, code text, can_retry boolean)
returns void
language sql
set search_path = ''
as $$ select private.close_job_as_failed(job_id, code, can_retry); $$;

create function public.complete_job(
  job_id uuid, extracted_as text, detected_as text, reason text, data jsonb, confidence numeric, notes jsonb, needs_review boolean, model text
)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  job public.document_processing_jobs;
begin
  update public.document_processing_jobs j
  set job_status = 'completed', processing_step = 'done', error_code = null, next_attempt_at = null, completed_at = now(), ai_model = model
  where j.id = complete_job.job_id and j.job_status = 'processing' and j.processing_step = 'analyzing'
  returning * into job;
  if not found then
    return false;
  end if;

  insert into public.document_extracted_data as saved
    (document_id, organization_id, job_id, document_type, detected_type, detection_reason, extracted_data, extraction_confidence, warnings, ai_model)
  values (job.document_id, job.organization_id, job.id, extracted_as, detected_as, reason, data, confidence, notes, model)
  on conflict (document_id) do update set
    job_id = excluded.job_id, document_type = excluded.document_type, detected_type = excluded.detected_type,
    detection_reason = excluded.detection_reason, extracted_data = excluded.extracted_data,
    extraction_confidence = excluded.extraction_confidence, warnings = excluded.warnings, ai_model = excluded.ai_model,
    extraction_version = saved.extraction_version + 1;

  update public.documents d
  set processing_status = case when complete_job.needs_review then 'needs_review' else 'processed' end::public.document_status
  where d.id = job.document_id;
  -- Checked here rather than when the job was claimed, in case someone chose a category meanwhile.
  update public.documents d set document_category = detected_as::public.document_category
  where d.id = job.document_id and not d.category_confirmed and detected_as <> 'unknown' and d.document_category::text <> detected_as;

  perform private.log_job(job, 'analyzing', 'completed');
  perform private.log_job(job, 'saved', 'completed');
  insert into public.activity_logs (organization_id, user_id, document_id, action, details)
  select job.organization_id, job.requested_by, d.id, 'document.processed', jsonb_build_object('file_name', d.file_name, 'type', extracted_as)
  from public.documents d where d.id = job.document_id;
  return true;
end;
$$;

-- Run on a schedule, so a document never says "Processing" forever.
create function public.fail_stalled_jobs()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  stalled uuid;
  closed integer := 0;
begin
  for stalled in
    select j.id from public.document_processing_jobs j where j.job_status in ('queued', 'processing') and private.job_is_stalled(j) limit 100
  loop
    perform private.close_job_as_failed(stalled, 'interrupted', true);
    closed := closed + 1;
  end loop;
  return closed;
end;
$$;

-- function access --------------------------------------------------------
revoke all on function
  private.confirm_category(), private.log_job(public.document_processing_jobs, text, text, text), private.close_job_as_failed(uuid, text, boolean),
  private.job_is_stalled(public.document_processing_jobs), private.start_processing(uuid), private.report_reading(uuid, text),
  private.fail_reading(uuid, text), private.submit_document_text(uuid, jsonb),
  public.start_processing(uuid), public.report_reading(uuid, text), public.fail_reading(uuid, text), public.submit_document_text(uuid, jsonb),
  public.claim_job(uuid), public.retry_job_later(uuid, text, integer), public.fail_job(uuid, text, boolean),
  public.complete_job(uuid, text, text, text, jsonb, numeric, jsonb, boolean, text), public.fail_stalled_jobs()
from public, anon, authenticated;

grant execute on function
  private.start_processing(uuid), private.report_reading(uuid, text), private.fail_reading(uuid, text), private.submit_document_text(uuid, jsonb),
  public.start_processing(uuid), public.report_reading(uuid, text), public.fail_reading(uuid, text), public.submit_document_text(uuid, jsonb)
to authenticated;

grant usage on schema private to service_role;
grant execute on function
  private.log_job(public.document_processing_jobs, text, text, text), private.close_job_as_failed(uuid, text, boolean), private.job_is_stalled(public.document_processing_jobs),
  public.claim_job(uuid), public.retry_job_later(uuid, text, integer), public.fail_job(uuid, text, boolean),
  public.complete_job(uuid, text, text, text, jsonb, numeric, jsonb, boolean, text), public.fail_stalled_jobs()
to service_role;
