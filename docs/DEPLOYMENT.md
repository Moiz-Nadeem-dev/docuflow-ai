# Deployment

Web app on Cloudflare Pages, API on Cloudflare Workers, everything else on Supabase. All of it fits the free plans. Do [SUPABASE_SETUP.md](SUPABASE_SETUP.md) and [AI_SETUP.md](AI_SETUP.md) first.

| Part | Address |
|---|---|
| Web app | `https://docuflow-ai-app.pages.dev` |
| API | `https://docuflow-api.moiz-devmail.workers.dev` |

`docuflow-ai.pages.dev` belongs to someone else's product. Never put it in `ALLOWED_ORIGIN` or the redirect URLs.

## 1. API

Public settings are in `apps/api/wrangler.jsonc`. Run these in `apps/api`. (`npx wrangler` fails when the folder path contains `&`, so these call it directly.)

```powershell
node ../../node_modules/wrangler/bin/wrangler.js login
node ../../node_modules/wrangler/bin/wrangler.js queues create docuflow-jobs
npm run deploy
node ../../node_modules/wrangler/bin/wrangler.js secret put SUPABASE_SECRET_KEY
node ../../node_modules/wrangler/bin/wrangler.js secret put GEMINI_API_KEY
```

The last two ask for the value and store it encrypted. `/health` on the API then answers `"configured":true`. Until both are set, AI processing and the assistant refuse with a clear message, and everything else works.

## 2. Web app

Put the four public values from `.env.example` in `apps/web/.env.production.local`. Git ignores it, and it doesn't affect `npm run dev`. Then, in the project folder:

```powershell
npm run build
```

And in `apps/web`:

```powershell
node ../../node_modules/wrangler/bin/wrangler.js pages project create docuflow-ai-app --production-branch main
node ../../node_modules/wrangler/bin/wrangler.js pages deploy dist --project-name docuflow-ai-app --branch main
```

If the address changes, update `ALLOWED_ORIGIN` in `wrangler.jsonc`, `VITE_SITE_URL`, and step 3, then deploy both again.

## 3. Supabase

In Authentication, URL Configuration:

- **Site URL:** `https://docuflow-ai-app.pages.dev`
- **Redirect URLs:** add `https://docuflow-ai-app.pages.dev/**`, and keep `http://localhost:5173/**` for development

Without this, confirmation and reset emails lead to the wrong place.

## 4. Check it

1. Open the site, register, confirm the email, and log in.
2. Upload an invented invoice and process it.
3. Ask the assistant which invoices are overdue.
4. Open `/robots.txt` and `/sitemap.xml`.

## Before real customers use it

- **Email.** Supabase's own sender allows 2 emails an hour. Add a free SMTP provider.
- **Gemini.** The free tier isn't for confidential documents, or for users in the EEA, Switzerland, or the UK. See [ARCHITECTURE.md](ARCHITECTURE.md).
- **Sleep.** Free Supabase projects pause after a week without activity.
- **Terms and privacy.** The current texts describe an evaluation version. Have them reviewed.

## Going back

`node ../../node_modules/wrangler/bin/wrangler.js rollback` in `apps/api` restores the previous Worker. For the web app, choose an earlier deployment in the Pages dashboard. Migrations only add things, so older versions keep working.
