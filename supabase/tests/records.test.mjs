import assert from "node:assert/strict"
import { before, describe, it } from "node:test"
import { createDatabase, runAs, signUp, storeFile } from "./harness.mjs"

describe("business records", () => {
  let db
  // Alice owns an organization with Mia (member). Bob is an outsider.
  const u = {}
  let org
  let bobOrg
  const as = (name, sql, params) => runAs(db, { userId: u[name] }, sql, params)
  const fails = (promise, ...codes) => assert.rejects(promise, (error) => codes.includes(error.code) || assert.fail(`${error.code}: ${error.message}`))
  const one = async (promise) => (await promise).rows[0]
  const today = new Date().toISOString().slice(0, 10)
  let n = 0

  const invoice = (changes = {}) => ({
    document_type: "invoice", invoice_number: `INV-${++n}`, invoice_date: "2026-11-03", due_date: "2099-12-03", vendor_name: "Birchwood", customer_name: "Larkspur", currency: "USD",
    subtotal: 100, tax: 8.25, discount: null, total_amount: 108.25, line_items: [{ description: "Paper", quantity: 2, unit_price: 50, total: 100 }], ...changes,
  })
  const upload = async (name = "alice") => {
    const id = crypto.randomUUID()
    const path = `${org}/${u[name]}/${id}/a.pdf`
    await storeFile(db, u[name], path)
    await as(name, "insert into public.documents (id, organization_id, uploaded_by, file_name, original_file_name, file_path, file_type, file_size) values ($1, $2, $3, 'scan.pdf', 'scan.pdf', $4, 'application/pdf', 1)", [id, org, u[name], path])
    return id
  }
  /** Runs a document through processing with a given AI result. */
  const process = async (id, data, warnings = []) => {
    const { job_id } = (await one(as("alice", "select public.start_processing($1) as r", [id]))).r
    await as("alice", "select public.submit_document_text($1, '[{\"page\":1}]')", [job_id])
    await runAs(db, { role: "service_role" }, "select public.claim_job($1)", [job_id])
    await runAs(db, { role: "service_role" }, "select public.complete_job($1, $2, $2, 'why', $3, 0.9, $4, $5, 'test')", [job_id, data.document_type, JSON.stringify(data), JSON.stringify(warnings), warnings.length > 0])
    await db.exec("update public.document_processing_jobs set created_at = now() - interval '2 days'")
  }
  const fromAi = async (data, warnings) => {
    const doc = await upload()
    await process(doc, data, warnings)
    return doc
  }
  const row = (table, where, value) => one(db.query(`select * from public.${table} where ${where} = $1`, [value]))
  const text = (sql, params) => db.query(sql, params).then(({ rows }) => rows)
  const save = async (kind, table, id, changes, items = null, name = "alice") => {
    const { v } = await one(db.query(`select updated_at::text as v from public.${table} where id = $1`, [id]))
    return as(name, "select public.save_record($1, $2, null, $3, $4, $5)", [kind, id, v, JSON.stringify(changes), items && JSON.stringify(items)])
  }
  const create = (kind, changes, { items = null, name = "alice", id = crypto.randomUUID(), into = org } = {}) =>
    as(name, "select public.save_record($1, $2, $3, null, $4, $5)", [kind, id, into, JSON.stringify(changes), items && JSON.stringify(items)]).then(() => id)
  const pay = (invoiceId, amount, { id = crypto.randomUUID(), over = false, date = today, name = "alice" } = {}) =>
    as(name, "select public.record_payment($1, $2, $3, $4, 'REF-1', null, $5)", [invoiceId, id, amount, date, over])
  const actions = async (id) => (await db.query("select action from public.activity_logs where record_id = $1 order by created_at, action", [id])).rows.map((r) => r.action)

  before(async () => {
    db = await createDatabase()
    for (const name of ["alice", "bob", "mia"]) u[name] = await signUp(db, `${name}@example.test`, { full_name: name })
    org = (await db.query("select id from public.organizations where owner_id = $1", [u.alice])).rows[0].id
    bobOrg = (await db.query("select id from public.organizations where owner_id = $1", [u.bob])).rows[0].id
    await db.query("insert into public.organization_members (organization_id, user_id, role) values ($1, $2, 'member')", [org, u.mia])
    await db.query("update public.user_preferences set ai_processing_accepted_at = now()")
  })

  describe("from the AI", () => {
    it("creates one invoice with exact amounts, its lines and its original values", async () => {
      const data = invoice({ surprise: "ignored" })
      const doc = await fromAi(data)
      const saved = await row("invoices", "document_id", doc)
      assert.deepEqual([saved.invoice_number, saved.total_amount, saved.tax, saved.discount, saved.currency, saved.processing_status, saved.payment_status, saved.source], [data.invoice_number, "108.2500", "8.2500", null, "USD", "processed", "unpaid", "extraction"])
      assert.deepEqual(saved.extracted_data, data)
      assert.equal(saved.created_by, u.alice)
      const lines = await text("select description, quantity, total from public.invoice_line_items where invoice_id = $1", [saved.id])
      assert.deepEqual(lines, [{ description: "Paper", quantity: "2.000000", total: "100.0000" }])
      assert.deepEqual(await actions(saved.id), ["invoice.created"])
    })

    it("creates the right record for every other type", async () => {
      const receipt = await fromAi({ document_type: "receipt", merchant_name: "Cafe", receipt_date: "2026-10-01", currency: "€", total_amount: 14.58, items: [] })
      assert.deepEqual([(await row("receipts", "document_id", receipt)).currency, (await row("receipts", "document_id", receipt)).total_amount], ["EUR", "14.5800"])
      const order = await fromAi({ document_type: "purchase_order", purchase_order_number: "PO-1", supplier_name: "Tools", currency: "EUR", total_amount: 128, items: [{ description: "Clamp", quantity: 20, unit_price: 6.4, total: 128 }] })
      const savedOrder = await row("purchase_orders", "document_id", order)
      assert.equal(savedOrder.order_status, "pending")
      assert.equal((await text("select * from public.purchase_order_line_items where purchase_order_id = $1", [savedOrder.id])).length, 1)
      const expense = await fromAi({ document_type: "expense", merchant_name: "Rail", expense_category: "Travel", amount: 40, currency: "GBP" })
      assert.equal((await row("expenses", "document_id", expense)).expense_category, "travel")
      const general = await fromAi({ document_type: "general", document_title: "Notice", summary: "s", organization_names: ["North"], people_names: [], important_dates: [], key_information: [] })
      assert.equal((await row("general_documents", "document_id", general)).document_title, "Notice")
      assert.deepEqual((await one(as("alice", "select organization_names from public.general_document_list where document_id = $1", [general]))).organization_names, ["North"])
    })

    it("leaves unusable values empty and asks for a review", async () => {
      const doc = await fromAi(invoice({ currency: "$", total_amount: -5, invoice_date: null, discount: -3 }))
      const saved = await row("invoices", "document_id", doc)
      assert.deepEqual([saved.currency, saved.total_amount, saved.invoice_date, saved.discount, saved.processing_status], [null, null, null, "3.0000", "needs_review"])
      assert.equal(saved.extracted_data.total_amount, -5)
    })

    it("files nothing for an unknown document", async () => {
      const doc = await upload()
      await process(doc, { document_type: "unknown" }, [{ code: "unknown_type", field: null }])
      for (const table of ["invoices", "receipts", "general_documents"]) assert.equal(await row(table, "document_id", doc), undefined)
    })

    it("processing again updates the same record but keeps corrections", async () => {
      const doc = await fromAi(invoice({ vendor_name: "Brchwood" }))
      const first = await row("invoices", "document_id", doc)
      await save("invoice", "invoices", first.id, { vendor_name: "Birchwood Ltd" }, [{ description: "Corrected", quantity: "1", unit_price: "100", total: "100" }])
      await process(doc, invoice({ vendor_name: "Wrong again", customer_name: "New customer" }), [{ code: "uncertain", field: "vendor_name" }])
      const next = await row("invoices", "document_id", doc)
      assert.deepEqual([next.id, next.vendor_name, next.customer_name, next.processing_status], [first.id, "Birchwood Ltd", "New customer", "processed"])
      assert.deepEqual(next.edited_fields, ["line_items", "vendor_name"])
      assert.equal(next.extracted_data.vendor_name, "Wrong again")
      assert.equal((await text("select description from public.invoice_line_items where invoice_id = $1", [first.id]))[0].description, "Corrected")
      // The first answer is archived.
      assert.equal((await row("document_extraction_history", "document_id", doc)).extracted_data.vendor_name, "Brchwood")
      // Asking for it replaces the corrections.
      await as("alice", "select public.apply_extraction($1)", [doc])
      const replaced = await row("invoices", "document_id", doc)
      assert.deepEqual([replaced.id, replaced.vendor_name, replaced.edited_fields], [first.id, "Wrong again", []])
    })

    it("refiles an untouched record under a new type, but keeps one someone worked on", async () => {
      const receipt = { document_type: "receipt", merchant_name: "Shop", currency: "USD", total_amount: 5, items: [] }
      const untouched = await fromAi(invoice())
      await process(untouched, receipt)
      assert.equal(await row("invoices", "document_id", untouched), undefined)
      assert.ok(await row("receipts", "document_id", untouched))

      const edited = await fromAi(invoice())
      const saved = await row("invoices", "document_id", edited)
      await save("invoice", "invoices", saved.id, { customer_name: "Corrected" })
      await process(edited, receipt)
      assert.ok(await row("invoices", "document_id", edited))
      assert.equal(await row("receipts", "document_id", edited), undefined)
      await as("alice", "select public.apply_extraction($1)", [edited])
      assert.equal(await row("invoices", "document_id", edited), undefined)
      assert.ok(await row("receipts", "document_id", edited))
    })

    it("never replaces a paid invoice's total, or refiles it", async () => {
      const doc = await fromAi(invoice())
      const { id } = await row("invoices", "document_id", doc)
      await pay(id, "50")
      await process(doc, invoice({ total_amount: 9 }))
      assert.equal((await row("invoices", "id", id)).total_amount, "108.2500")
      await process(doc, { document_type: "receipt", merchant_name: "Shop", items: [] })
      assert.ok(await row("invoices", "id", id))
      await fails(as("alice", "select public.apply_extraction($1)", [doc]), "DF025")
    })
  })

  describe("editing", () => {
    it("saves changes, marks them edited and records what changed", async () => {
      const { id } = await row("invoices", "document_id", await fromAi(invoice()))
      await save("invoice", "invoices", id, { vendor_name: " Oakley ", total_amount: "0.3", notes: "call them", due_date: "" })
      const saved = await row("invoices", "id", id)
      assert.deepEqual([saved.vendor_name, saved.total_amount, saved.notes, saved.due_date, saved.edited_fields], ["Oakley", "0.3000", "call them", null, ["due_date", "total_amount", "vendor_name"]])
      const { details } = await one(db.query("select details from public.activity_logs where record_id = $1 and action = 'invoice.updated'", [id]))
      assert.deepEqual(details.changes.vendor_name, { from: "Birchwood", to: "Oakley" })
    })

    it("does nothing when nothing changed", async () => {
      const { id } = await row("invoices", "document_id", await fromAi(invoice()))
      await save("invoice", "invoices", id, { vendor_name: "Birchwood", total_amount: "108.25" }, [{ description: "Paper", quantity: "2", unit_price: "50.00", total: "100" }])
      assert.deepEqual([(await row("invoices", "id", id)).edited_fields, await actions(id)], [[], ["invoice.created"]])
    })

    it("refuses to overwrite someone else's newer change", async () => {
      const { id } = await row("invoices", "document_id", await fromAi(invoice()))
      const { v } = await one(db.query("select updated_at::text as v from public.invoices where id = $1", [id]))
      await save("invoice", "invoices", id, { notes: "mia was here" }, null, "mia")
      await fails(as("alice", "select public.save_record('invoice', $1, null, $2, '{\"notes\":\"x\"}', null)", [id, v]), "DF024")
    })

    it("refuses bad values and fields that aren't editable", async () => {
      const { id } = await row("invoices", "document_id", await fromAi(invoice()))
      for (const [changes, ...codes] of [
        [{ total_amount: "-1" }, "23514"], [{ total_amount: "abc" }, "22P02"], [{ total_amount: "999999999999999999" }, "22003"], [{ currency: "dollars" }, "23514"], [{ invoice_date: "2026-02-31" }, "22008"],
        [{ amount_paid: "5" }, "22023"], [{ organization_id: bobOrg }, "22023"], [{ extracted_data: {} }, "22023"],
      ]) await fails(save("invoice", "invoices", id, changes), ...codes)
      await fails(save("invoice", "invoices", id, {}, Array.from({ length: 201 }, () => ({ description: "x" }))), "22023")
    })

    it("creates records by hand, once, however often it's sent", async () => {
      const id = await create("expense", { merchant_name: "Taxi", amount: "12.10", currency: "USD", expense_category: "travel" })
      await create("expense", { merchant_name: "Taxi", amount: "12.10" }, { id })
      assert.equal((await text("select * from public.expenses where merchant_name = 'Taxi'")).length, 1)
      const order = await create("purchase_order", { purchase_order_number: "PO-9", supplier_name: "Tools" }, { items: [{ description: "Saw", quantity: "3", unit_price: "9.99", total: "29.97" }, { description: " " }] })
      assert.equal((await text("select total from public.purchase_order_line_items where purchase_order_id = $1", [order]))[0].total, "29.9700")
      await save("purchase_order", "purchase_orders", order, { order_status: "approved" })
      assert.equal((await row("purchase_orders", "id", order)).order_status, "approved")
      await fails(save("purchase_order", "purchase_orders", order, { order_status: "lost" }), "23514")
      await fails(create("expense", {}), "23514")
    })

    it("links an expense only to the organization's own documents", async () => {
      const doc = await upload()
      const id = await create("expense", { merchant_name: "Linked", document_id: doc })
      assert.equal((await row("expenses", "id", id)).document_id, doc)
      await fails(create("expense", { merchant_name: "Foreign", document_id: doc }, { name: "bob", into: bobOrg }), "23503", "23505")
    })

    it("marking as reviewed clears the document's review state too", async () => {
      const doc = await fromAi(invoice({ invoice_date: null }), [{ code: "missing", field: "invoice_date" }])
      const { id, processing_status } = await row("invoices", "document_id", doc)
      assert.equal(processing_status, "needs_review")
      await as("mia", "select public.mark_reviewed('invoice', $1)", [id])
      const saved = await row("invoices", "id", id)
      assert.deepEqual([saved.processing_status, saved.reviewed_by, (await row("documents", "id", doc)).processing_status], ["processed", u.mia, "processed"])
    })
  })

  describe("duplicates", () => {
    it("flags a repeated invoice from the AI and keeps it out of totals until the first is gone", async () => {
      const data = invoice({ vendor_name: "Copycat", currency: "SEK", total_amount: 10 })
      const first = await row("invoices", "document_id", await fromAi(data))
      const second = await row("invoices", "document_id", await fromAi({ ...data, vendor_name: "COPYCAT " }))
      const third = await row("invoices", "document_id", await fromAi(data))
      const flagged = async (id) => (await one(as("alice", "select is_duplicate from public.invoice_list where id = $1", [id]))).is_duplicate
      assert.deepEqual([await flagged(first.id), await flagged(second.id), second.processing_status, await flagged(third.id)], [false, true, "processed", true])
      const totals = async () => (await as("alice", "select invoices, duplicates, total from public.invoice_totals($1, null, null) where currency = 'SEK'", [org])).rows[0]
      assert.deepEqual(await totals(), { invoices: 3, duplicates: 2, total: "10.0000" })
      await as("alice", "select public.delete_record('invoice', $1)", [first.id])
      assert.deepEqual([await flagged(second.id), await flagged(third.id)], [false, true])
      assert.deepEqual(await totals(), { invoices: 2, duplicates: 1, total: "10.0000" })
    })

    it("refuses a repeated number typed by a person, and allows missing numbers", async () => {
      await create("invoice", { invoice_number: "A-1", vendor_name: "Rowan" })
      await fails(create("invoice", { invoice_number: "a-1 ", vendor_name: "rowan" }), "DF020")
      await create("invoice", { invoice_number: "A-1", vendor_name: "Another vendor" })
      await create("invoice", { vendor_name: "Rowan" })
      const other = await create("invoice", { vendor_name: "Rowan" })
      await fails(save("invoice", "invoices", other, { invoice_number: "A-1" }), "DF020")
      assert.equal((await row("invoices", "id", other)).invoice_number, null)
      // Another organization may use the same number.
      await create("invoice", { invoice_number: "A-1", vendor_name: "Rowan" }, { name: "bob", into: bobOrg })
    })
  })

  describe("payments", () => {
    const newInvoice = (changes = {}) => create("invoice", { invoice_number: `P-${++n}`, vendor_name: "Payee", currency: "USD", total_amount: "100.10", ...changes })
    const state = async (id) => { const r = await one(as("alice", "select payment_status, amount_paid::text, balance::text from public.invoice_list where id = $1", [id])); return [r.payment_status, r.amount_paid, r.balance] }

    it("goes from unpaid to partially paid to paid, exactly", async () => {
      const id = await newInvoice()
      assert.deepEqual(await state(id), ["unpaid", "0.0000", "100.1000"])
      await pay(id, "33.37")
      assert.deepEqual(await state(id), ["partially_paid", "33.3700", "66.7300"])
      await pay(id, "66.73")
      assert.deepEqual(await state(id), ["paid", "100.1000", "0.0000"])
      assert.deepEqual((await actions(id)).sort(), ["invoice.created", "invoice.payment_recorded", "invoice.payment_recorded", "invoice.payment_status_changed", "invoice.payment_status_changed"])
      await as("alice", "select public.remove_payments($1, null)", [id])
      assert.deepEqual(await state(id), ["unpaid", "0.0000", "100.1000"])
    })

    it("records a payment sent twice only once", async () => {
      const id = await newInvoice()
      const payment = crypto.randomUUID()
      await pay(id, "10", { id: payment })
      await pay(id, "10", { id: payment })
      assert.equal((await state(id))[1], "10.0000")
    })

    it("needs confirmation to go over the balance", async () => {
      const id = await newInvoice()
      await fails(pay(id, "100.11"), "DF021")
      await pay(id, "120", { over: true })
      assert.deepEqual(await state(id), ["paid", "120.0000", "-19.9000"])
    })

    it("refuses invalid payments", async () => {
      const id = await newInvoice()
      for (const amount of ["0", "-5", "0.00001"]) await fails(pay(id, amount), "23514")
      await fails(pay(id, "5", { date: "2099-01-01" }), "23514")
      await fails(pay(await newInvoice({ total_amount: "" }), "5"), "DF023")
      await as("alice", "select public.set_invoice_cancelled($1, true)", [id])
      assert.equal((await state(id))[0], "cancelled")
      await fails(pay(id, "5"), "DF022")
      await as("alice", "select public.set_invoice_cancelled($1, false)", [id])
      assert.equal((await state(id))[0], "unpaid")
    })

    it("shows overdue from the due date, and follows a corrected total", async () => {
      const id = await newInvoice({ due_date: "2020-01-01" })
      assert.equal((await state(id))[0], "overdue")
      await pay(id, "50")
      assert.equal((await state(id))[0], "overdue")
      await save("invoice", "invoices", id, { total_amount: "50" })
      assert.equal((await state(id))[0], "paid")
    })

    it("counts each currency on its own and leaves cancelled invoices out", async () => {
      await newInvoice({ currency: "NOK", total_amount: "0.1" })
      await newInvoice({ currency: "NOK", total_amount: "0.2" })
      const cancelled = await newInvoice({ currency: "NOK", total_amount: "500" })
      await as("alice", "select public.set_invoice_cancelled($1, true)", [cancelled])
      await newInvoice({ currency: "DKK", total_amount: "7" })
      const { rows } = await as("alice", "select currency, invoices, total, outstanding from public.invoice_totals($1, null, null) where currency in ('NOK', 'DKK') order by currency", [org])
      assert.deepEqual(rows, [{ currency: "DKK", invoices: 1, total: "7.0000", outstanding: "7.0000" }, { currency: "NOK", invoices: 3, total: "0.3000", outstanding: "0.3000" }])
    })
  })

  describe("access", () => {
    it("outsiders see nothing and can change nothing", async () => {
      const doc = await fromAi(invoice())
      const { id, updated_at } = await row("invoices", "document_id", doc)
      await pay(id, "1")
      for (const t of ["invoices", "invoice_line_items", "invoice_payments", "receipts", "purchase_orders", "purchase_order_line_items", "expenses", "general_documents", "document_extraction_history", "invoice_list", "expense_list"]) {
        const { rows } = await as("bob", `select * from public.${t} t`)
        assert.ok(rows.every((r) => !r.organization_id || r.organization_id === bobOrg), t)
        if (t.includes("line_items") || t === "invoice_payments") assert.equal(rows.length, 0, t)
        await fails(runAs(db, { role: "anon" }, `select * from public.${t}`), "42501")
      }
      assert.deepEqual((await as("bob", "select * from public.invoice_totals($1, null, null)", [org])).rows, [])
      assert.deepEqual((await as("bob", "select * from public.record_filter_options('invoice', $1)", [org])).rows, [])
      await fails(as("bob", "select public.save_record('invoice', $1, null, $2, '{\"notes\":\"x\"}', null)", [id, updated_at]), "DF026")
      await fails(create("invoice", { notes: "x" }, { name: "bob" }), "42501")
      await fails(pay(id, "1", { name: "bob" }), "DF026")
      for (const call of ["public.delete_record('invoice', $1)", "public.mark_reviewed('invoice', $1)", "public.remove_payments($1, null)", "public.set_invoice_cancelled($1, true)"]) await fails(as("bob", `select ${call}`, [id]), "DF026")
      await fails(as("bob", "select public.apply_extraction($1)", [doc]), "DF013")
    })

    it("nobody writes to the tables directly", async () => {
      const id = await create("invoice", { vendor_name: "Direct" })
      for (const sql of ["update public.invoices set amount_paid = 9 where id = $1", "delete from public.invoices where id = $1", "insert into public.invoice_line_items (invoice_id, position) values ($1, 1)", "select private.sync_record(null, $1, true)", "select private.open_record('invoice', $1)"]) await fails(as("alice", sql, [id]), "42501")
    })

    it("members delete only what they created", async () => {
      const hers = await create("expense", { merchant_name: "Mia's" }, { name: "mia" })
      const owners = await create("expense", { merchant_name: "Alice's" })
      await as("mia", "select public.delete_record('expense', $1)", [hers])
      await fails(as("mia", "select public.delete_record('expense', $1)", [owners]), "42501")
      assert.deepEqual(await actions(hers), ["expense.created", "expense.deleted"])
    })

    it("a record outlives its deleted document", async () => {
      const doc = await fromAi(invoice())
      const { id } = await row("invoices", "document_id", doc)
      await as("alice", "update public.documents set deletion_requested_at = now() where id = $1", [doc])
      await as("alice", "delete from storage.objects where name like $1", [`%${doc}%`])
      await as("alice", "delete from public.documents where id = $1", [doc])
      const saved = await row("invoices", "id", id)
      assert.equal(saved.document_id, null)
      assert.equal(saved.total_amount, "108.2500")
    })
  })

  it("totals expenses by category and currency, with the list's filters", async () => {
    await create("expense", { merchant_name: "Totals", amount: "0.1", currency: "CHF", expense_category: "food", expense_date: "2026-05-01" })
    await create("expense", { merchant_name: "Totals", amount: "0.2", currency: "CHF", expense_category: "food", expense_date: "2026-05-02" })
    await create("expense", { merchant_name: "Totals", amount: "4", currency: "EUR", expense_category: "travel", expense_date: "2026-06-01" })
    const totals = async (...filters) => (await as("alice", "select currency, expense_category, expenses, total from public.expense_totals($1, $2, $3, $4, $5, $6, $7, null, null, $8, $9, $10) order by 1", [org, ...filters])).rows
    assert.deepEqual(await totals(null, null, null, "Totals", null, null, null, null, null), [{ currency: "CHF", expense_category: "food", expenses: 2, total: "0.3000" }, { currency: "EUR", expense_category: "travel", expenses: 1, total: "4.0000" }])
    assert.equal((await totals("2026-05-02", "2026-05-31", null, null, null, "processed", "0.2", "0.2", "%totals%"))[0].total, "0.2000")
  })
})
