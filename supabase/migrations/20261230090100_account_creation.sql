-- Creates everything a new account needs, in the same transaction as the auth
-- user. If any insert fails the whole sign-up fails, so no account is half made.

create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Metadata comes from the browser: trim it, cap it, and never trust it for access.
  display_name text := left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 100);
  organization_id uuid := gen_random_uuid();
  slug_base text;
begin
  if display_name = '' then
    display_name := left(coalesce(nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'New user'), 100);
  end if;

  slug_base := btrim(left(regexp_replace(lower(display_name), '[^a-z0-9]+', '-', 'g'), 40), '-');
  if slug_base = '' then
    slug_base := 'workspace';
  end if;

  insert into public.profiles (id, full_name, email)
  values (new.id, display_name, coalesce(new.email, ''));

  insert into public.organizations (id, name, slug, owner_id)
  values (
    organization_id,
    display_name || '''s workspace',
    slug_base || '-' || left(replace(organization_id::text, '-', ''), 12),
    new.id
  );

  insert into public.organization_members (organization_id, user_id, role)
  values (organization_id, new.id, 'owner');

  insert into public.user_preferences (user_id) values (new.id);

  return new;
end;
$$;
revoke all on function private.handle_new_user() from public;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Keeps the profile's copy of the email in step with the sign-in email.
create function private.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = coalesce(new.email, '') where id = new.id;
  return new;
end;
$$;
revoke all on function private.handle_user_email_change() from public;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function private.handle_user_email_change();
