# Architecture

Limits were checked on 2026-12-29; confirm them before launch.

## Overview

```
Browser (React, Cloudflare Pages)
  |  Supabase Auth: sign-in, session
  |  PDF text extraction (pdf.js) and OCR (Tesseract.js) in a Web Worker
  |
  |-- upload under RLS --> Supabase Storage (private bucket)
  |
  '-- JWT --> API (Cloudflare Worker)
                |  verifies the token, validates with Zod, rate limits
                |-- Supabase Postgres (RLS, using the user's token)
                '-- Cloudflare Queue --> consumer --> Gemini API
```

## Main decisions

1. **PDF parsing and OCR run in the browser.** Free Workers get 10 ms of CPU per request, too little for either. Waiting on network calls does not count, so the Worker can still coordinate storage, database, and Gemini. Side benefit: OCR costs nothing and keeps the image on the user's device.
2. **Browser-extracted text is untrusted input.** The Worker limits its size, validates it, and treats it as document content, never as instructions.
3. **Files upload straight to private storage**, under the user's own session. Storage policies check the organization, user, and path; the bucket limits size and type; the database copies size and type from storage, never from the browser. The Worker checks the stored file's first bytes again before it's processed.
   Deleting is marked, then the file is removed, then the record. If a step fails, the document stays hidden and the next visit finishes the job. Uploads that never got a record are cleaned up the same way.
4. **Jobs live in Postgres; the queue only delivers them.** An atomic status change claims a job, so a message delivered twice runs once. A scheduled Worker closes stalled jobs, so they can be started again.
5. **Supabase Storage, not R2.** Access rules sit beside the database's RLS policies, and only one service needs an account. R2 remains an option if 1 GB becomes tight.
6. **RLS is the security boundary.** The API uses the user's own token for user requests. The service role key is only for the queue consumer, saving the assistant's answers and insights, account deletion, and scheduled work.
7. **Every record has an `organization_id`.** Each user gets a personal organization at sign-up, so teams can be added without a redesign.
8. **The assistant picks from fixed queries.** Gemini chooses a function and arguments, Zod checks them, and the Worker runs a parameterized query. The model never writes SQL.
9. **The hero uses CSS 3D, not Three.js.** Flat paper needs no WebGL, so visitors skip that download.

## Free-tier limits

| Service | Limit | Effect | Plan |
|---|---|---|---|
| Workers | 100,000 requests/day, 10 ms CPU | No PDF parsing or OCR on the server | Run both in the browser |
| Queues | 10,000 operations/day (reads, writes, deletes) | About 3,300 jobs/day at 3 operations each | Enough for a portfolio project |
| Supabase database | 500 MB | Plenty for records | Keep files out of the database |
| Supabase Storage | 1 GB total, 50 MB per file | Fills up quickly | 10 MB per file, 200 MB per organization |
| Supabase projects | Paused after 1 week without activity | The live demo account stops working | Restore from the dashboard. Demo mode needs no database and stays up |
| Supabase email | 2 auth emails/hour with the built-in sender | Blocks sign-up and password reset testing | Add a free SMTP provider before others sign up |
| Gemini | Varies by model, can change without notice | Processing can stop for the day | Configurable model, back-off, clear quota message |

## Gemini free tier: decide before real clients use this

Google's Gemini API terms (effective March 23, 2026) say:

- Content sent on the free tier may be used to improve Google's products, and human reviewers may read it.
- Sensitive, confidential, or personal information must not be submitted to the free tier.
- Apps offered to users in the **EEA, Switzerland, or the UK must use the paid tier.**

So the free tier suits development and demos with invented documents. It does not suit real client invoices, and an app using it can't be offered to people in those regions. Going live there means a paid Gemini key or a different provider. That is the owner's decision; nothing paid will be added without approval.

Models listed with free input and output on the check date: `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`. The model will be a setting, not a constant.

## Environment variables

The landing page and demo need none. See [SUPABASE_SETUP.md](SUPABASE_SETUP.md).

| Variable | Where | Secret | Phase |
|---|---|---|---|
| `VITE_SUPABASE_URL` | Web | No | 2 |
| `VITE_SUPABASE_ANON_KEY` | Web | No, protected by RLS | 2 |
| `VITE_SITE_URL` | Web, deployed build only | No | 9 |
| `VITE_API_URL` | Web | No | 4 |
| `SUPABASE_URL` | Worker | No | 4 |
| `SUPABASE_PUBLISHABLE_KEY` | Worker | No | 4 |
| `ALLOWED_ORIGIN` | Worker | No | 4 |
| `SUPABASE_SECRET_KEY` | Worker secret | **Yes** | 4 |
| `GEMINI_API_KEY` | Worker secret | **Yes** | 4 |
| `GEMINI_MODEL` | Worker | No | 4 |

Anything starting with `VITE_` ends up in public JavaScript, so secrets must never use that prefix. Example files arrive with the phase that first reads them.

## Folder structure

```
docuflow-ai/
|-- apps/
|   |-- web/                    Phase 1
|   |   |-- public/             theme script, Pages headers and redirects
|   |   '-- src/
|   |       |-- components/     ui, brand, landing, dashboard
|   |       |-- demo/           sample data
|   |       |-- layouts/        site and dashboard shells
|   |       |-- lib/            types, statistics, queries, formatting
|   |       |-- contexts/, hooks/, services/, routes/, validations/, types/   Phase 2
|   |       |-- pages/
|   |       '-- features/       Phase 3+: documents, invoices, assistant, exports, settings
|   '-- api/                    Phase 4: submit route, queue consumer, schedule, Gemini and Supabase calls
|-- packages/
|   '-- shared/                 Phase 4: extraction schemas and limits used by both web and api
|-- supabase/
|   |-- migrations/             Phase 2
|   '-- tests/                  Phase 2: sign-up and RLS tests
'-- docs/
```

## Sources

- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Queues on the free plan](https://developers.cloudflare.com/changelog/post/2026-02-04-queues-free-plan/)
- [Supabase pricing](https://supabase.com/pricing), [auth rate limits](https://supabase.com/docs/guides/auth/rate-limits), [upload limits](https://supabase.com/docs/guides/storage/uploads/file-limits)
- [Gemini API terms](https://aistudio.google.com/docs/terms), [pricing](https://aistudio.google.com/docs/pricing)

## Business records (Phase 5)

- **AI result to record.** A trigger on `document_extracted_data` files each result as one record, in the same transaction that saves it. Only known fields are read. A value that can't be used, such as a currency printed as `$`, stays empty and the record asks for a review. Gemini is never called to show or edit a record.
- **Originals are kept.** Every record has the AI's own values in `extracted_data`, and results replaced by processing again go to `document_extraction_history`. `edited_fields` lists what a person changed. Processing again skips those fields; replacing them takes a confirmation, which calls `apply_extraction`.
- **Writes go through functions.** Members can read the tables, and nobody can write to them directly. `save_record`, `delete_record`, `mark_reviewed`, `record_payment`, `remove_payments`, and `set_invoice_cancelled` check membership, refuse unknown fields and stale versions, and write the activity log.
- **Money.** Amounts are `numeric` in the database, text on the way to the browser, and whole numbers of millionths in `packages/shared/src/money.ts`. Totals are grouped by currency and never added or converted across currencies. Only the bars in charts use ordinary numbers.
- **Payments.** One payment is recorded at a time per invoice, with an id chosen by the browser, so sending it twice records it once. Going over the balance is refused unless the person confirms an overpayment. Payment status is worked out from the payments. An invoice past its due date shows as overdue even if it's partly paid.
- **Repeated invoice numbers.** Adding an invoice by hand with a vendor and number that already exist is refused. Anything else that looks like a copy is flagged for a person: see below.
- **Deleting.** Deleting a document keeps its record. Deleting a record keeps its document. Owners and admins can delete any record; members only the ones they created.

## Validation and duplicates (Phase 6)

- **Where it runs.** `private.check_record` runs in the database, in the same transaction as every AI result and every saved edit. The browser can read results but not write them. Notes and order status aren't checked, and duplicates are looked for again only when a field that matters to them changes.
- **Validation.** `private.find_issues` lists what's wrong: an error (a required value is missing or can't be right) makes the record Invalid, a warning makes it Needs review, and information changes nothing. A new result marks the last one as outdated and keeps it, but only if something changed. Amounts may differ by one cent, or one whole unit for currencies without cents. Validation, AI processing, and payment each have their own status.
- **What it can't tell.** Valid means complete and consistent. It doesn't mean the values match the original document.
- **Matching.** Numbers are compared without punctuation or capitals, and names also without endings such as "Ltd". Only records that share a number, an amount, or a document's text are compared in detail. *Exact* means the same number, name, date, amount, and currency. *Likely* means the same number and name, or the same text. *Similar* means enough in common to ask. The same amount alone is never a match, and different numbers rule one out unless the text is the same.
- **Totals.** Exact and likely matches are left out of totals until someone decides. Similar ones are counted until someone confirms them. Nothing is ever deleted.
- **Decisions.** `review_duplicate` records each decision once, refuses to overrule a colleague's decision the person hasn't seen, and writes to `duplicate_review_actions` and the activity log. A pair marked as not a duplicate comes back only if an edit makes the match stronger.
- **If a check fails.** The document or edit is still saved, the record shows Not validated, and the reason goes to the Postgres log.

## Assistant and analytics (Phase 7)

- **From question to answer.** Gemini first turns the question into at most four lookups from a fixed list (`LOOKUPS` in `packages/shared/src/assistant.ts`), as JSON checked by Zod. The Worker runs them with the user's own token, so RLS decides what's found, and does all the arithmetic. Gemini then words the answer from those results. It never sees SQL, ids, or document text.
- **No invented figures.** Every number and currency symbol in the answer must appear in the results. If one doesn't, the wording is dropped and the results are shown as a table. This catches wrong figures. It can't catch a sentence that uses the right figure for the wrong thing, so answers list what was looked up and link to the records.
- **Untrusted text.** Names and descriptions come from uploaded documents, so results sit behind a random marker and the model is told they're data. If that ever failed, there's still nothing to abuse: the lookups only read, links work only to records that were found, and answers are never rendered as HTML.
- **Conversations** are private to the person who had them, also from colleagues. The browser can read, rename, clear, and delete them, but only the Worker can write an answer. Limits are counted in `ai_usage`, so deleting a conversation doesn't reset them. Consent is separate from document processing.
- **One definition of a total.** `record_totals` is behind both the assistant and the analytics page. It leaves out duplicates and cancelled records, says how many, and never adds currencies together. `analytics_report` returns a whole period from one snapshot, so the sections agree.
- **Periods.** Both ends are included, by record date, or by upload day in the reader's time zone for documents. This month and this year end today, and are compared with the same days before.
- **Insights** are calculated by `findInsights`, and trends need at least three records on each side. Gemini only adds an explanation and a suggestion, on request. They're stored with the calculated sentence they were written for and stop showing once it changes.

## Exports, settings, and notifications (Phase 8)

- **Exports are made in the browser** with the person's own token, so RLS decides what's in them, and files are never stored. Up to 10,000 records per file, or 1,000 for a PDF. `export_history` keeps the name, format, count, and filters, which is what makes Repeat possible.
- **Accuracy.** Amounts are read as text and added as decimals, per currency. Lists and exports share one set of filters. CSV text that could run as a formula gets a leading apostrophe. PDFs use a built-in font, so characters outside Western European scripts show as `?`; use Excel for those.
- **Settings.** Only owners and admins can change the organization, enforced by RLS. A person's empty preference means "same as the organization". Logos and profile pictures are redrawn in the browser, kept in the private `docuflow-images` bucket, and opened through expiring links.
- **Notifications** are in the app only, written by database triggers. Overdue invoices are looked up when someone opens the app, because the free plan has no scheduler here. Email would need a sending service and is a future integration.
- **Account deletion is a request**, not a button that deletes. See "Deletion requests" in [SUPABASE_SETUP.md](SUPABASE_SETUP.md).
- **Security headers** are in `apps/web/public/_headers`. The content policy allows `*.supabase.co` and `*.workers.dev`; add your own API address to `connect-src` if you use a custom domain. These checks lower risk. They aren't a security audit.
