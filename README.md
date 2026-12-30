# DocuFlow AI

Intelligent invoice and document processing. Upload a document, let AI extract its data, check the numbers, and review everything before you export it.

**Status: all 9 phases built.** Records, documents, checks, and totals can be exported as CSV, Excel, JSON, or PDF, and there are settings for the profile, security, preferences, notifications, organization, and privacy. The landing page, demo mode, accounts, organizations, document storage, and AI extraction are built: a document's text is read in the browser (PDF text, or OCR for scans and images), and a Cloudflare Worker has Google Gemini classify it and extract its data. Each result is filed as an invoice, receipt, purchase order, expense, or general document that people can edit, search, and track payments on. Every record is validated when it's made or edited, and compared with the others to find duplicates. A read-only assistant answers questions about the records, and an analytics page shows totals, trends, and insights for any period.

**Checked on the real Supabase project (2026-12-30):** registration, email confirmation, login, logout, access rules between users, and the database side of storage, processing, the assistant, and analytics.

**Live:** https://docuflow-ai-app.pages.dev. AI processing and the assistant are off there until the two secret keys are added, and say so when used. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

**Not yet confirmed for real:** answers from the real Gemini service (tests used a stand-in for it), and using the deployed site while logged in.

## Run it

Needs Node 22 or newer.

```bash
npm install
npm run dev        # web app, http://localhost:5173
npm run dev:api    # processing API, http://localhost:8787
```

The landing page and demo work straight away. For accounts, follow [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md). For AI processing, follow [docs/AI_SETUP.md](docs/AI_SETUP.md). To put it online, follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

| Command | What it does |
|---|---|
| `npm run typecheck` | TypeScript, strict mode |
| `npm run lint` | ESLint |
| `npm test` | Unit tests for exact money, record checks and filters, statistics, search, filters, file checks, the upload and processing queues, PDF text layout, and error messages, plus the Worker, answer checks, Gemini errors, periods, insights, and the assistant |
| `npm run test:db` | Migrations, account creation, storage, business records, payments, validation, duplicates, conversations, analytics totals, and access rules, in embedded Postgres |
| `npm run build` | Production build in `apps/web/dist` |

## Where things are

- `apps/web/src/index.css`: design tokens and type scale
- `apps/web/src/lib`: document types, statistics, and query logic (no React)
- `apps/web/src/contexts/AuthContext.tsx`: session, profile, organization, and role
- `apps/web/src/services`: every Supabase call
- `apps/web/src/components/documents`: uploader, library, preview, and dialogs
- `apps/web/src/lib/upload-queue.ts`: parallel uploads, progress, cancel, and retry (no React)
- `apps/web/src/lib/document-reader.ts`: PDF text and OCR, in the browser
- `apps/web/src/lib/processing-queue.ts`: one document at a time, progress, and failures (no React)
- `apps/api`: the Worker that calls Gemini and saves results
- `packages/shared`: exact money, periods, insights, extraction schemas, the assistant's lookups, answer checks, and failure messages used by both
- `apps/web/src/routes/guards.tsx`: protected and guest-only routes
- `supabase/migrations`: schema, sign-up trigger, Row Level Security, private file storage, extraction, business records, validation, duplicates, assistant and analytics, exports and settings, storage limit
- `apps/web/src/demo/data.ts`: invented sample data, the only source for `/demo`
- `apps/web/src/components/ui`: shadcn/ui components
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): architecture, free-tier limits, environment variables, full folder plan
