import assert from "node:assert/strict"
import { before, describe, it } from "node:test"
import { createDatabase, runAs, signUp } from "./harness.mjs"

describe("assistant and analytics", () => {
  let db
  // Alice owns an organization with Mia. Bob is an outsider.
  const u = {}
  let org
  let bobOrg
  const as = (name, sql, params) => runAs(db, { userId: u[name] }, sql, params)
  const server = (sql, params) => runAs(db, { role: "service_role" }, sql, params)
  const fails = (promise, code) => assert.rejects(promise, (error) => error.code === code || assert.fail(`${error.code}: ${error.message}`))
  const uuid = () => crypto.randomUUID()
  const ask = async (conversation, message = uuid(), question = "How many invoices are unpaid?", name = "alice", into = org) =>
    (await as(name, "select public.ask_assistant($1, $2, $3, $4) as r", [conversation, into, message, question])).rows[0].r
  const answer = async (message, text = "Two.") => (await server("select public.save_answer($1, $2, '[]', '[\"Invoices\"]', 'test') as r", [message, text])).rows[0].r
  const save = async (kind, changes, { name = "alice", into = org } = {}) => {
    const id = uuid()
    await as(name, "select public.save_record($1, $2, $3, null, $4, null)", [kind, id, into, JSON.stringify(changes)])
    return id
  }
  const invoice = (number, vendor, day, total, currency = "USD", due = "2026-12-31") => save("invoice", { invoice_number: number, vendor_name: vendor, invoice_date: day, due_date: due, total_amount: total, currency })
  const totals = async (kind, grouping, { from = null, to = null, party = null, status = null, name = "alice" } = {}) =>
    (await as(name, "select * from public.record_totals($1, $2, $3, $4, $5, $6, $7) order by currency, label", [org, kind, from, to, grouping, party, status])).rows
  const report = async (from, to, name = "alice", zone = "UTC") => (await as(name, "select public.analytics_report($1, $2, $3, $4) as r", [org, from, to, zone])).rows[0].r

  before(async () => {
    db = await createDatabase()
    for (const name of ["alice", "bob", "mia"]) u[name] = await signUp(db, `${name}@example.test`, { full_name: name })
    org = (await db.query("select id from public.organizations where owner_id = $1", [u.alice])).rows[0].id
    bobOrg = (await db.query("select id from public.organizations where owner_id = $1", [u.bob])).rows[0].id
    await db.query("insert into public.organization_members (organization_id, user_id, role) values ($1, $2, 'member')", [org, u.mia])
  })

  describe("asking", () => {
    it("needs consent, and keeps nothing without it", async () => {
      const c = uuid()
      await fails(ask(c), "DF031")
      assert.equal((await db.query("select 1 from public.ai_conversations where id = $1", [c])).rows.length, 0)
      await as("alice", "update public.user_preferences set ai_assistant_accepted_at = now()")
      await as("mia", "update public.user_preferences set ai_assistant_accepted_at = now()")
      await as("bob", "update public.user_preferences set ai_assistant_accepted_at = now()")
    })

    it("starts a conversation named after the question, and gives earlier messages as context", async () => {
      const [c, first, second] = [uuid(), uuid(), uuid()]
      assert.deepEqual(await ask(c, first, "  How many\n invoices? "), { question: "How many\n invoices?", history: [] })
      assert.equal((await as("alice", "select title from public.ai_conversations where id = $1", [c])).rows[0].title, "How many invoices?")
      assert.equal((await answer(first)).content, "Two.")
      const next = await ask(c, second, "And overdue?")
      assert.deepEqual(next.history, [{ role: "user", content: "How many\n invoices?" }, { role: "assistant", content: "Two." }])
    })

    it("answers one question at a time, and each only once", async () => {
      const [c, m] = [uuid(), uuid()]
      await ask(c, m)
      await fails(ask(c, m), "DF032")
      await fails(ask(c), "DF032")
      assert.ok(await answer(m))
      assert.equal(await answer(m, "Another"), null)
      assert.equal(await ask(c, m), null)
    })

    it("can retry a failed question, and one whose Worker stopped", async () => {
      const [c, m] = [uuid(), uuid()]
      await ask(c, m)
      await server("select public.fail_answer($1, 'ai_busy')", [m])
      assert.deepEqual((await as("alice", "select status, error_code from public.ai_messages where id = $1", [m])).rows[0], { status: "failed", error_code: "ai_busy" })
      assert.equal((await ask(c, m, "ignored, the saved question counts")).question, "How many invoices are unpaid?")
      await db.exec("alter table public.ai_messages disable trigger set_updated_at")
      await db.query("update public.ai_messages set updated_at = now() - interval '3 minutes' where id = $1", [m])
      await db.exec("alter table public.ai_messages enable trigger set_updated_at")
      assert.ok(await ask(c, m))
    })

    it("refuses empty and very long questions", async () => {
      await fails(ask(uuid(), uuid(), "  \n "), "22023")
      await fails(ask(uuid(), uuid(), "x".repeat(1001)), "22023")
    })

    it("does nothing with an answer to a deleted question", async () => {
      const [c, m] = [uuid(), uuid()]
      await ask(c, m)
      await as("alice", "delete from public.ai_conversations where id = $1", [c])
      assert.equal(await answer(m), null)
    })
  })

  describe("whose conversation it is", () => {
    const [c, m] = [uuid(), uuid()]
    before(async () => {
      await ask(c, m)
      await answer(m)
    })
    it("is private, even from colleagues", async () => {
      for (const name of ["mia", "bob"]) {
        for (const table of ["ai_conversations", "ai_messages"]) assert.equal((await as(name, `select 1 from public.${table} where organization_id = $1`, [org])).rows.length, 0)
        assert.equal((await as(name, "update public.ai_conversations set title = 'x' where id = $1", [c])).affectedRows, 0)
        assert.equal((await as(name, "delete from public.ai_conversations where id = $1", [c])).affectedRows, 0)
        assert.equal((await as(name, "delete from public.ai_messages where conversation_id = $1", [c])).affectedRows, 0)
      }
      await fails(ask(c, uuid(), "Hi", "mia"), "DF033")
      await fails(ask(c, uuid(), "Hi", "bob"), "DF033")
    })
    it("can't be started in, or moved to, someone else's organization", async () => {
      await fails(ask(uuid(), uuid(), "Hi", "bob", org), "DF033")
      await fails(ask(c, uuid(), "Hi", "alice", bobOrg), "DF033")
      await fails(ask(uuid(), m, "Hi", "bob", bobOrg), "DF033")
    })
    it("can be renamed, cleared and deleted by its owner", async () => {
      assert.equal((await as("alice", "update public.ai_conversations set title = 'Unpaid' where id = $1", [c])).affectedRows, 1)
      await assert.rejects(as("alice", "update public.ai_conversations set title = '  ' where id = $1", [c]))
      assert.equal((await as("alice", "delete from public.ai_messages where conversation_id = $1", [c])).affectedRows, 2)
      assert.equal((await as("alice", "delete from public.ai_conversations where id = $1", [c])).affectedRows, 1)
    })
    it("can't be written to directly, and nobody can answer in the AI's name", async () => {
      const denied = (sql, params) => assert.rejects(as("alice", sql, params), /permission denied/)
      await denied("insert into public.ai_conversations (id, organization_id, user_id, title) values ($1, $2, $3, 'x')", [uuid(), org, u.alice])
      await denied("insert into public.ai_messages (conversation_id, organization_id, user_id, role, content) values ($1, $2, $3, 'user', 'x')", [c, org, u.alice])
      await denied("update public.ai_messages set content = 'x'")
      await denied("update public.ai_conversations set organization_id = $1", [bobOrg])
      await denied("select public.save_answer($1, 'x', '[]', '[]', 'x')", [m])
      await denied("select public.fail_answer($1, 'x')", [m])
      await denied("select public.save_insights($1, '2026-01-01', '2026-01-31', 'USD', '[]', 'x')", [org])
      await denied("insert into public.ai_insights (organization_id, date_from, date_to, currency, items, ai_model) values ($1, now(), now(), 'USD', '[]', 'x')", [org])
      await denied("select * from public.ai_usage")
      await assert.rejects(runAs(db, { role: "anon" }, "select public.ask_assistant($1, $2, $3, 'Hi')", [uuid(), org, uuid()]), /permission denied/)
    })
  })

  it("limits requests, and deleting conversations doesn't reset the count", async () => {
    await db.query("delete from public.ai_usage")
    await db.query("insert into public.ai_usage (organization_id, user_id, feature) select $1, $2, 'assistant' from generate_series(1, 29)", [org, u.mia])
    const c = uuid()
    await ask(c)
    await as("alice", "delete from public.ai_conversations where id = $1", [c])
    await fails(ask(uuid()), "DF030")
    await fails(as("mia", "select public.start_insights($1)", [org]), "DF030")
    await as("bob", "select public.start_insights($1)", [bobOrg])
    await fails(as("bob", "select public.start_insights($1)", [org]), "DF033")
    await db.query("delete from public.ai_usage")
  })

  it("keeps the latest insights for a period, for the organization only", async () => {
    const put = (items) => server("select public.save_insights($1, '2026-01-01', '2026-01-31', 'USD', $2, 'test')", [org, JSON.stringify(items)])
    await put([{ code: "a" }])
    await put([{ code: "b" }])
    assert.deepEqual((await as("mia", "select items from public.ai_insights")).rows, [{ items: [{ code: "b" }] }])
    assert.equal((await as("bob", "select 1 from public.ai_insights")).rows.length, 0)
  })

  describe("figures", () => {
    before(async () => {
      const a = await invoice("A-1", "Birchwood Paper", "2026-10-05", "100.10", "USD", "2026-10-20")
      await invoice("A-2", "birchwood  paper", "2026-11-10", "200.20")
      const b = await invoice("B-1", "Moss Catering", "2026-11-30", "50.00", "USD", "2026-12-05")
      await invoice("E-1", "Atelier Morel", "2026-11-12", "999.99", "EUR")
      const cancelled = await invoice("C-1", "Moss Catering", "2026-11-15", "70.00")
      await as("alice", "select public.set_invoice_cancelled($1, true)", [cancelled])
      const pay = (id, amount, day) => as("alice", "select public.record_payment($1, $2, $3, $4, '', '', false)", [id, uuid(), amount, day])
      await pay(a, "100.10", "2026-11-04")
      await pay(b, "20.00", "2026-12-01")
      await db.query("update public.invoices set due_date = current_date - 5 where id = $1", [b])
      await db.query("update public.invoices set due_date = current_date + 900 where invoice_number in ('A-2', 'E-1')")
      for (const [name, day, amount, category] of [["Rail Co", "2026-11-03", "40.00", "travel"], ["Rail Co", "2026-10-31", "30.00", "travel"], ["Inkwell", "2026-11-20", "12.34", "office_supplies"]])
        await save("expense", { merchant_name: name, expense_date: day, amount, currency: "USD", expense_category: category })
      await save("purchase_order", { purchase_order_number: "PO-1", supplier_name: "Steelworks", order_date: "2026-11-02", total_amount: "500", currency: "USD" })
      await save("invoice", { invoice_number: "N-1", vendor_name: "No Date Ltd", total_amount: "5", currency: "USD" })
      // The same receipt twice: an exact match, so the second is left out.
      for (let i = 0; i < 2; i++) await save("receipt", { merchant_name: "Kettle", receipt_number: "7", receipt_date: "2026-11-08", total_amount: "9.99", currency: "EUR" })
    })

    it("adds up exactly, one currency at a time, without cancelled invoices", async () => {
      const rows = await totals("invoice", "none", { from: "2026-10-01", to: "2026-11-30" })
      assert.deepEqual(rows.map((r) => [r.currency, r.records, r.total, r.paid, r.outstanding, r.overdue, r.overdue_amount, r.cancelled]), [
        ["EUR", 1, "999.9900", "0.0000", "999.9900", 0, "0", 0],
        ["USD", 3, "350.3000", "120.1000", "230.2000", 1, "30.0000", 1],
      ])
    })
    it("includes the first and last day of a period, and nothing outside it", async () => {
      assert.deepEqual((await totals("expense", "none", { from: "2026-10-31", to: "2026-11-03" })).map((r) => r.total), ["70.0000"])
      assert.deepEqual((await totals("expense", "none", { from: "2026-11-01", to: "2026-11-20" })).map((r) => r.total), ["52.3400"])
      assert.deepEqual(await totals("expense", "none", { from: "2020-01-01", to: "2020-12-31" }), [])
    })
    it("groups by status, month and party, whatever the spelling's capitals and spaces", async () => {
      assert.deepEqual((await totals("expense", "status")).map((r) => [r.label, r.total]), [["office_supplies", "12.3400"], ["travel", "70.0000"]])
      assert.deepEqual((await totals("expense", "month")).map((r) => [r.label, r.total]), [["2026-10", "30.0000"], ["2026-11", "52.3400"]])
      const vendors = await totals("invoice", "party", { party: "BIRCH" })
      assert.deepEqual(vendors.map((r) => [r.records, r.total]), [[2, "300.3000"]])
      assert.deepEqual(await totals("invoice", "party", { party: "%" }), [])
      assert.deepEqual((await totals("invoice", "none", { status: "overdue" })).map((r) => [r.records, r.outstanding]), [[1, "30.0000"]])
    })
    it("leaves duplicates out and says how many", async () => {
      assert.deepEqual((await totals("receipt", "none")).map((r) => [r.currency, r.records, r.total, r.duplicates]), [["EUR", 1, "9.9900", 1]])
    })
    it("measures how long invoices took to be paid", async () => {
      assert.deepEqual((await as("alice", "select * from public.payment_totals($1, '2026-11-01', '2026-11-30')", [org])).rows, [{ currency: "USD", settled: 1, on_time: 0, late: 1, average_days: 30 }])
      assert.deepEqual((await as("alice", "select * from public.payment_totals($1, '2026-10-01', '2026-10-31')", [org])).rows, [])
    })
    it("counts documents by upload day in the reader's time zone", async () => {
      const id = uuid()
      const path = `${org}/${u.alice}/${id}/a.pdf`
      await db.query("insert into storage.objects (bucket_id, name, metadata) values ('docuflow-documents', $1, '{\"size\": 1, \"mimetype\": \"application/pdf\"}')", [path])
      await db.query("insert into public.documents (id, organization_id, uploaded_by, file_name, original_file_name, file_path, file_type, file_size) values ($1, $2, $3, 'a.pdf', 'a.pdf', $4, 'application/pdf', 1)", [id, org, u.alice, path])
      await db.query("update public.documents set uploaded_at = '2026-11-30 22:00+00', processing_status = 'failed' where id = $1", [id])
      const stats = async (zone, day) => (await as("alice", "select public.document_stats($1, $2, $2, $3) as r", [org, day, zone])).rows[0].r
      assert.equal((await stats("UTC", "2026-11-30")).failed, 1)
      assert.equal((await stats("Asia/Karachi", "2026-11-30")).documents, 0)
      assert.equal((await stats("Asia/Karachi", "2026-12-01")).documents, 1)
      assert.equal((await stats("Nowhere/Else'; drop", "2026-11-30")).documents, 1)
    })
    it("lists records with required values missing", async () => {
      const list = async (name, kind = null) => (await as(name, "select * from public.missing_information($1, $2, 10)", [org, kind])).rows
      assert.deepEqual((await list("alice", "invoice")).map((r) => [r.record_kind, r.label, r.fields, r.found]), [["invoice", "N-1", ["invoice_date"], 1]])
      assert.deepEqual(await list("alice", "expense"), [])
      assert.deepEqual(await list("bob"), [])
    })
    it("puts it all in one report", async () => {
      const r = await report("2026-11-01", "2026-11-30")
      assert.equal(r.bucket, "day")
      assert.deepEqual(r.vendors.filter((v) => v.currency === "USD").map((v) => [v.label, v.total, v.vendors]), [["birchwood  paper", "200.2000", 2], ["Moss Catering", "50.0000", 2]])
      assert.deepEqual(r.largest_expenses.map((e) => e.amount), ["40.0000", "12.3400"])
      assert.deepEqual(r.overdue_invoices.map((i) => [i.label, i.amount]), [["B-1", "30.0000"]])
      assert.deepEqual(r.orders.map((o) => [o.label, o.total]), [["pending", "500.0000"]])
      assert.equal(r.undated, 1)
      assert.equal((await report("2025-01-01", "2026-12-31")).bucket, "month")
      await fails(report("2026-12-01", "2026-11-01"), "22023")
      await fails(report(null, "2026-11-01"), "22023")
    })
    it("shows other organizations nothing", async () => {
      assert.deepEqual(await totals("invoice", "none", { name: "bob" }), [])
      const r = await report("2026-01-01", "2026-12-31", "bob")
      assert.deepEqual([r.invoices, r.vendors, r.largest_expenses, r.overdue_invoices, r.documents.documents, r.undated], [[], [], [], [], 0, 0])
      assert.equal((await totals("invoice", "none", { name: "mia" })).length, 2)
      await assert.rejects(runAs(db, { role: "anon" }, "select public.analytics_report($1, '2026-01-01', '2026-12-31', 'UTC')", [org]), /permission denied/)
    })
  })
})
