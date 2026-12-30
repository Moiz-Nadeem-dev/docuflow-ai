import assert from "node:assert/strict"
import { before, describe, it } from "node:test"
import { createDatabase, runAs, signUp, storeFile } from "./harness.mjs"

describe("document extraction", () => {
  let db
  // Alice owns an organization with Mia (member). Bob is an outsider.
  const u = {}
  let org
  const as = (name, sql, params) => runAs(db, { userId: u[name] }, sql, params)
  const worker = (sql, params) => runAs(db, { role: "service_role" }, sql, params)
  const fails = (promise, code) => assert.rejects(promise, (error) => error.code === code || assert.fail(`${error.code}: ${error.message}`))
  const one = async (promise) => (await promise).rows[0]
  const pages = [{ page: 1, text: "Invoice INV-1", source: "pdf", confidence: null }]

  const upload = async (name = "alice", columns = {}) => {
    const id = crypto.randomUUID()
    const path = `${org}/${u[name]}/${id}/a.pdf`
    await storeFile(db, u[name], path)
    const row = { id, organization_id: org, uploaded_by: u[name], file_name: "a.pdf", original_file_name: "a.pdf", file_path: path, file_type: "application/pdf", file_size: 1, ...columns }
    const keys = Object.keys(row)
    await as(name, `insert into public.documents (${keys}) values (${keys.map((_, i) => `$${i + 1}`)})`, Object.values(row))
    return id
  }
  const start = async (id, name = "alice") => (await one(as(name, "select public.start_processing($1) as r", [id]))).r
  const submit = (job, value = pages, name = "alice") => as(name, "select public.submit_document_text($1, $2)", [job, value && JSON.stringify(value)])
  const claim = async (job) => (await one(worker("select public.claim_job($1) as r", [job]))).r
  const complete = async (job, { type = "invoice", detected = type, review = false, data = { total_amount: 5 } } = {}) =>
    (await one(worker("select public.complete_job($1, $2, $3, 'why', $4, 0.9, '[]', $5, 'test-model') as r", [job, type, detected, JSON.stringify(data), review]))).r
  const document = (id) => one(db.query("select * from public.documents where id = $1", [id]))
  const jobRow = (id) => one(db.query("select * from public.document_processing_jobs where id = $1", [id]))
  const run = async (id, options) => {
    const { job_id } = await start(id)
    await submit(job_id)
    await claim(job_id)
    await complete(job_id, options)
    return job_id
  }
  const age = (job, interval) => db.exec(`alter table public.document_processing_jobs disable trigger set_updated_at; update public.document_processing_jobs set updated_at = now() - interval '${interval}' where id = '${job}'; alter table public.document_processing_jobs enable trigger set_updated_at;`)

  before(async () => {
    db = await createDatabase()
    for (const name of ["alice", "bob", "mia"]) u[name] = await signUp(db, `${name}@example.test`, { full_name: name })
    org = (await db.query("select id from public.organizations where owner_id = $1", [u.alice])).rows[0].id
    await db.query("insert into public.organization_members (organization_id, user_id, role) values ($1, $2, 'member')", [org, u.mia])
    for (const name of ["alice", "bob"]) await as(name, "update public.user_preferences set ai_processing_accepted_at = now() where user_id = $1", [u[name]])
  })

  it("walks through every status and saves the result", async () => {
    const id = await upload()
    assert.equal((await document(id)).processing_status, "uploaded")
    const { job_id, has_text } = await start(id)
    assert.equal(has_text, false)
    assert.equal((await document(id)).processing_status, "pending")
    assert.equal((await one(as("alice", "select public.report_reading($1, 'reading') as r", [job_id]))).r, true)
    assert.equal((await document(id)).processing_status, "processing")
    await submit(job_id)
    const claimed = await claim(job_id)
    assert.deepEqual(claimed, { attempts: 1, pages, chosen_type: null })
    assert.equal(await complete(job_id), true)
    const doc = await document(id)
    assert.equal(doc.processing_status, "processed")
    assert.equal(doc.document_category, "invoice")
    assert.equal(doc.category_confirmed, false)
    const saved = await one(as("mia", "select * from public.document_extracted_data where document_id = $1", [id]))
    assert.deepEqual([saved.extracted_data, saved.extraction_version, saved.job_id], [{ total_amount: 5 }, 1, job_id])
    const { rows } = await as("alice", "select processing_step || ':' || status as s from public.document_processing_logs where job_id = $1 order by created_at", [job_id])
    assert.deepEqual(rows.map((r) => r.s), ["queued:completed", "reading:started", "text:completed", "analyzing:started", "analyzing:completed", "saved:completed"])
    const job = await jobRow(job_id)
    assert.ok(job.started_at && job.completed_at && job.job_status === "completed")
  })

  it("only one job can run per document", async () => {
    const id = await upload()
    const { job_id } = await start(id)
    await fails(start(id), "DF010")
    await submit(job_id)
    await fails(start(id), "DF010")
    assert.ok(await claim(job_id))
    assert.equal(await claim(job_id), null, "a message delivered twice runs once")
    await complete(job_id)
    assert.equal(await complete(job_id), false)
  })

  it("an interrupted job can be replaced", async () => {
    const id = await upload()
    const first = await start(id)
    await age(first.job_id, "2 minutes")
    const second = await start(id)
    assert.notEqual(second.job_id, first.job_id)
    assert.equal((await jobRow(first.job_id)).error_code, "interrupted")
    assert.equal((await one(as("alice", "select public.report_reading($1, 'ocr') as r", [first.job_id]))).r, false)
  })

  it("a retry reuses the saved text and raises the version", async () => {
    const id = await upload()
    await run(id)
    const { job_id, has_text } = await start(id)
    assert.equal(has_text, true)
    await submit(job_id, null)
    assert.deepEqual((await claim(job_id)).pages, pages)
    await complete(job_id, { review: true })
    assert.equal((await document(id)).processing_status, "needs_review")
    assert.equal((await one(db.query("select extraction_version as v from public.document_extracted_data where document_id = $1", [id]))).v, 2)
  })

  it("submitting nothing without saved text is refused", async () => {
    const { job_id } = await start(await upload())
    await fails(submit(job_id, null), "DF014")
    await fails(submit(job_id, []), "23514")
  })

  it("automatic retries stop after three attempts", async () => {
    const { job_id } = await start(await upload())
    await submit(job_id)
    for (const n of [1, 2, 3]) {
      assert.equal((await claim(job_id)).attempts, n)
      await worker("select public.retry_job_later($1, 'ai_busy', 30)", [job_id])
    }
    assert.equal(await claim(job_id), null)
    assert.equal((await jobRow(job_id)).error_code, "ai_busy")
  })

  it("a failure keeps the document and earlier results", async () => {
    const id = await upload()
    await run(id)
    const { job_id } = await start(id)
    await submit(job_id, null)
    await claim(job_id)
    await worker("select public.fail_job($1, 'quota_exceeded', true)", [job_id])
    assert.equal((await document(id)).processing_status, "failed")
    assert.equal((await one(db.query("select count(*)::int as n from public.document_extracted_data where document_id = $1", [id]))).n, 1)
    assert.equal(await complete(job_id), false, "a failed job can't become successful")
  })

  it("reading problems are recorded, and only fixable ones can be retried", async () => {
    const { job_id } = await start(await upload())
    await fails(as("alice", "select public.fail_reading($1, 'anything I like')", [job_id]), "22023")
    await as("alice", "select public.fail_reading($1, 'corrupted')", [job_id])
    const job = await jobRow(job_id)
    assert.deepEqual([job.job_status, job.error_code, job.retryable], ["failed", "corrupted", false])
  })

  it("stalled jobs are closed on schedule, running ones are left alone", async () => {
    await db.exec("update public.document_processing_jobs set job_status = 'failed' where job_status in ('queued', 'processing')")
    const stalled = await start(await upload())
    const running = await start(await upload())
    await submit(stalled.job_id)
    await submit(running.job_id)
    await age(stalled.job_id, "6 minutes")
    assert.equal((await one(worker("select public.fail_stalled_jobs() as n"))).n, 1)
    assert.equal((await jobRow(running.job_id)).job_status, "processing")
    await db.exec("delete from public.document_processing_jobs")
  })

  it("a category chosen by a person is never overwritten", async () => {
    const chosen = await upload("alice", { document_category: "receipt", category_confirmed: true })
    const { job_id } = await start(chosen)
    await submit(job_id)
    assert.equal((await claim(job_id)).chosen_type, "receipt")
    await complete(job_id, { type: "receipt", detected: "invoice" })
    assert.equal((await document(chosen)).document_category, "receipt")

    const changed = await upload()
    const second = await start(changed)
    await submit(second.job_id)
    await claim(second.job_id)
    await as("mia", "update public.documents set document_category = 'general' where id = $1", [changed])
    await complete(second.job_id, { type: "invoice" })
    assert.equal((await document(changed)).document_category, "general", "chosen while the AI was working")
  })

  it("an unknown type leaves the category alone", async () => {
    const id = await upload()
    await run(id, { type: "unknown", data: {}, review: true })
    const doc = await document(id)
    assert.deepEqual([doc.document_category, doc.processing_status], ["general", "needs_review"])
  })

  it("consent is needed first", async () => {
    await fails(start(await upload("mia"), "mia"), "DF012")
  })

  it("outsiders can't start, read or submit anything", async () => {
    const id = await upload()
    await fails(start(id, "bob"), "DF013")
    const { job_id } = await start(id)
    await fails(submit(job_id, pages, "bob"), "DF014")
    await fails(submit(job_id, pages, "mia"), "DF014")
    assert.equal((await one(as("bob", "select public.report_reading($1, 'ocr') as r", [job_id]))).r, false)
    await as("bob", "select public.fail_reading($1, 'corrupted')", [job_id])
    assert.equal((await jobRow(job_id)).job_status, "queued")
    await submit(job_id)
    for (const table of ["document_texts", "document_extracted_data", "document_processing_logs", "document_processing_jobs"]) {
      assert.equal((await as("bob", `select 1 from public.${table}`)).rows.length, 0, table)
      assert.ok((await as("mia", `select 1 from public.${table}`)).rows.length > 0, table)
    }
  })

  it("people can't write results, statuses or history themselves", async () => {
    const id = await upload()
    const { job_id } = await start(id)
    for (const sql of [
      `insert into public.document_extracted_data (document_id, organization_id, document_type, detected_type, extracted_data, ai_model) values ('${id}', '${org}', 'invoice', 'invoice', '{}', 'x')`,
      "update public.document_extracted_data set extracted_data = '{}'",
      "update public.document_texts set pages = '[]'",
      "delete from public.document_processing_logs",
      "update public.document_processing_jobs set job_status = 'completed'",
      `update public.documents set processing_status = 'processed' where id = '${id}'`,
      `select public.claim_job('${job_id}')`,
      `select public.fail_job('${job_id}', 'x', true)`,
      `select public.complete_job('${job_id}', 'invoice', 'invoice', '', '{}', 1, '[]', false, 'x')`,
      "select public.fail_stalled_jobs()",
      `select private.close_job_as_failed('${job_id}', 'x', true)`,
    ]) {
      await assert.rejects(as("alice", sql), /permission denied/, sql)
      await assert.rejects(runAs(db, { role: "anon" }, sql), /permission denied/, sql)
    }
    await assert.rejects(runAs(db, { role: "anon" }, `select public.start_processing('${id}')`), /permission denied/)
  })

  it("the hourly limit stops an organization, not its neighbours", async () => {
    await db.exec("delete from public.document_processing_jobs")
    const id = await upload()
    await db.query("insert into public.document_processing_jobs (document_id, organization_id, job_status) select $1, $2, 'failed' from generate_series(1, 20)", [id, org])
    await fails(start(id), "DF011")
    await db.exec("update public.document_processing_jobs set created_at = now() - interval '2 hours'")
    await start(id)
  })

  it("deleting a document removes its text, results and history", async () => {
    await db.exec("delete from public.document_processing_jobs")
    const id = await upload()
    await run(id)
    await as("alice", "update public.documents set deletion_requested_at = now() where id = $1", [id])
    await fails(start(id), "DF013")
    await as("alice", "delete from storage.objects where name = (select file_path from public.documents where id = $1)", [id])
    await as("alice", "delete from public.documents where id = $1", [id])
    for (const table of ["document_texts", "document_extracted_data", "document_processing_logs"]) {
      assert.equal((await db.query(`select 1 from public.${table} where document_id = $1`, [id])).rows.length, 0, table)
    }
  })
})
