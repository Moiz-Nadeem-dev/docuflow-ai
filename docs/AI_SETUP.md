# AI processing setup

About 5 minutes, free. Do [SUPABASE_SETUP.md](SUPABASE_SETUP.md) first, including all ten migrations. The assistant and AI explanations use the same two keys, with nothing extra to set. Each question makes up to two Gemini requests.

## Before you start

On Gemini's free tier, Google may use what you send to improve its products, and people may review it. **Use invented documents only.** Google's terms also require the paid tier for apps offered to people in the EEA, the UK, or Switzerland. Free limits vary by model and can change; yours are at [aistudio.google.com/rate-limit](https://aistudio.google.com/rate-limit).

A Claude subscription isn't used here and doesn't include API access.

## 1. Get the two keys

1. **Gemini:** create a free key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey). Don't turn on billing.
2. **Supabase:** in your project, open **Project Settings > API Keys** and copy the **secret** key (`sb_secret_...`).

## 2. Save them for local use

Copy `apps/api/.dev.vars.example` to `apps/api/.dev.vars` if it isn't there yet, and fill in every value. Git ignores this file. Never put these two keys in `apps/web`, in chat, or in GitHub.

In `apps/web/.env.local`, add:

```
VITE_API_URL=http://localhost:8787
```

## 3. Run and check

Run `npm run dev` and `npm run dev:api` in two terminals. `http://localhost:8787/health` should answer `"configured":true`. That means every value is filled in, not that the keys are right.

Log in, upload an invented invoice, and choose **Process document** in its menu.

## Limits

| Limit | Value | Where to change it |
|---|---|---|
| Pages per document | 30, of which 10 scanned | `packages/shared/src/document-text.ts` |
| Text per document | 100,000 characters | same file |
| Documents per organization | 20 an hour, 60 a day | `start_processing` in the fifth migration |
| Assistant and insight requests per organization | 30 an hour, 100 a day | `private.use_assistant` in the eighth migration |
| Question length | 1,000 characters | `packages/shared/src/assistant.ts` |
| Automatic attempts | 3, only for temporary failures | `apps/api/src/process.ts` |
| OCR language | English | `apps/web/src/lib/document-reader.ts` |

To change the model, edit `GEMINI_MODEL`. It must support structured JSON output.

## Deploy the Worker (later, optional)

This needs a free Cloudflare account. From `apps/api`:

```bash
npx wrangler login
npx wrangler queues create docuflow-jobs
npx wrangler deploy
npx wrangler secret put SUPABASE_SECRET_KEY
npx wrangler secret put GEMINI_API_KEY
```

First fill in `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `ALLOWED_ORIGIN` (the web app's live address) under `vars` in `wrangler.jsonc`. Then build the web app with `VITE_API_URL` set to the Worker's address.

If the project folder's path contains `&`, `npx` fails on Windows. Use `node ../../node_modules/wrangler/bin/wrangler.js` in place of `npx wrangler`.

## If something fails

| Message | Cause |
|---|---|
| "AI processing isn't set up in this copy" | `VITE_API_URL` is missing. Restart `npm run dev` after adding it. |
| "The processing service couldn't be reached" | `npm run dev:api` isn't running, or `ALLOWED_ORIGIN` doesn't match the web app's address. |
| "AI processing isn't set up correctly" | The Gemini key or model name is wrong. The Worker's terminal shows Google's answer. |
| "Today's free AI quota is used up" | Wait until midnight Pacific time, or set another free model. |
