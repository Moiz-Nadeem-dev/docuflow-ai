# Supabase setup

About 10 minutes, on the free plan.

## 1. Create a project

At [supabase.com/dashboard](https://supabase.com/dashboard), create a project. Save the database password in your password manager; step 3 asks for it.

## 2. Add the keys

Copy `apps/web/.env.example` to `apps/web/.env.local` and fill in both values from **Project Settings > API Keys** (the URL is under **Data API**):

```
VITE_SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
VITE_SUPABASE_ANON_KEY=your publishable key, or the older anon key
```

Git ignores `.env.local`. Never use the **secret** or **service_role** key here: anything starting with `VITE_` is visible to every visitor. Restart `npm run dev` afterwards.

## 3. Create the tables

From the project folder:

```bash
npx supabase login
npx supabase link --project-ref YOUR-PROJECT-REF
npx supabase db push
```

`db push` lists ten migrations and asks before applying them.

**Without the CLI:** open **SQL Editor** and run these files in order, once each:

1. `supabase/migrations/20261230090000_core_schema.sql`
2. `supabase/migrations/20261230090100_account_creation.sql`
3. `supabase/migrations/20261230090200_row_level_security.sql`
4. `supabase/migrations/20261230120000_document_storage.sql`
5. `supabase/migrations/20261230150000_document_extraction.sql`
6. `supabase/migrations/20261231090000_business_records.sql`
7. `supabase/migrations/20261231120000_validation_and_duplicates.sql`
8. `supabase/migrations/20270101090000_assistant_and_analytics.sql`
9. `supabase/migrations/20270102090000_exports_settings_notifications.sql`
10. `supabase/migrations/20270103090000_storage_quota.sql`

The fourth also creates the private `docuflow-documents` bucket, its 10 MB and file type limits, and its access rules. There is nothing to set up under **Storage**. To change the size limit, change it in both the bucket and `MAX_FILE_BYTES` in `apps/web/src/validations/document.schema.ts`.

Choose one way and keep to it. The CLI doesn't know about files you ran by hand and would try to run them again.

## 4. Configure sign-in

Under **Authentication**:

| Setting | Value |
|---|---|
| URL Configuration > Site URL | `http://localhost:5173` (your live address later) |
| URL Configuration > Redirect URLs | `http://localhost:5173/dashboard` and `http://localhost:5173/reset-password` |
| Email provider > Confirm email | On |
| Email provider > Minimum password length | 8 |
| Email provider > Password requirements | Letters and digits |

If a redirect URL is missing, reset links open the home page instead of the reset form.

**Email limit:** the built-in sender allows about 2 emails an hour and may only deliver to members of your Supabase team. That's enough for a first test. Before anyone else signs up, add a free SMTP provider under **Authentication > Emails > SMTP Settings**.

## 5. Test it

1. Open `http://localhost:5173/register`, create an account, and open the link in the email. You should land on the dashboard.
2. In **Table Editor**, check for one new row each in `profiles`, `organizations`, `organization_members` (role `owner`), and `user_preferences`.
3. Refresh. You should still be logged in.
4. In **Settings**, change your name and refresh.
5. Log out, then open `/settings`. You should be sent to log in, then back to Settings.
6. Use **Forgot password?**, open the emailed link, and set a new password.
7. Under **Documents**, upload a PDF and an image. Preview, download, rename, and delete one.
8. In a private window, create a second account. It should see only its own name and organization, and none of your documents.
9. Under **Advisors > Security**, check that nothing is reported about these tables.

To delete a test user, delete their documents in the app and then their row in `organizations`. Delete the user under **Authentication > Users** last. The database refuses the other order, so records are never orphaned.

## Deletion requests

People can ask for their account to be deleted under Settings, Privacy and data. Nothing is deleted automatically, and nobody is alerted, so check for requests regularly in the SQL Editor:

```sql
select id, email, deletion_requested_at from public.profiles where deletion_requested_at is not null order by deletion_requested_at;
```

Before deleting anyone, confirm it with them. If they own an organization with other members, agree who takes it over first. Deleting can't be undone, and files in Storage have to be removed separately from the database rows.

## Database tests

```bash
npm run test:db
```

Runs the migration files in an embedded Postgres and checks account creation, file storage, and access rules between users. It needs no Supabase project and never touches yours.
