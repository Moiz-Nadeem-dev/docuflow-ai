// Runs the real migration files in PGlite (Postgres compiled to WebAssembly), so
// the tests need no Docker and no Supabase project. Only the parts Supabase
// provides itself, its roles and its auth and storage schemas, are recreated here.
import { readdir, readFile } from "node:fs/promises"
import { PGlite } from "@electric-sql/pglite"

const SUPABASE_BASE = `
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;
  create role supabase_auth_admin nologin noinherit;
  grant usage on schema public to anon, authenticated, service_role;
  -- The permissive case: our migrations must lock this down themselves.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role, supabase_auth_admin;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text unique,
    encrypted_password text,
    raw_user_meta_data jsonb default '{}'::jsonb
  );
  grant all on auth.users to supabase_auth_admin;
  create function auth.uid() returns uuid language sql stable as $$
    select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
  $$;

  create schema storage;
  grant usage on schema storage to anon, authenticated, service_role;
  create table storage.buckets (
    id text primary key,
    name text not null unique,
    public boolean default false,
    file_size_limit bigint,
    allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id),
    name text,
    owner_id text,
    created_at timestamptz default now(),
    metadata jsonb,
    unique (bucket_id, name)
  );
  alter table storage.objects enable row level security;
  grant all on storage.objects to anon, authenticated, service_role;
`

export async function createDatabase() {
  const db = new PGlite()
  await db.exec(SUPABASE_BASE)
  const folder = new URL("../migrations/", import.meta.url)
  for (const file of (await readdir(folder)).filter((name) => name.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(file, folder), "utf8"))
  }
  return db
}

/** Runs one statement the way the Data API does: as an API role, with the caller's JWT claims. */
export async function runAs(db, { role = "authenticated", userId = null }, sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [userId ? JSON.stringify({ sub: userId, role }) : ""])
    await tx.exec(`set local role ${role}`)
    return tx.query(sql, params)
  })
}

/** Creates an auth user with the role Supabase Auth uses, which fires the sign-up trigger. */
export async function signUp(db, email, metadata = {}) {
  const { rows } = await runAs(
    db,
    { role: "supabase_auth_admin" },
    "insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id",
    [email, JSON.stringify(metadata)],
  )
  return rows[0].id
}

/** Stores a file's metadata the way the Storage API does: as the caller, under its policies. */
export async function storeFile(db, userId, name, { size = 1000, mimetype = "application/pdf", role = "authenticated", bucket = "docuflow-documents" } = {}) {
  return runAs(db, { role, userId }, "insert into storage.objects (bucket_id, name, owner_id, metadata) values ($1, $2, $3, $4)", [
    bucket,
    name,
    userId,
    JSON.stringify({ size, mimetype }),
  ])
}
