import assert from "node:assert/strict"
import { before, describe, it } from "node:test"
import { createDatabase, runAs, signUp } from "./harness.mjs"

describe("validation and duplicates", () => {
  let db
  // Alice owns an organization with Mia (member). Bob is an outsider.
  const u = {}
  let org
  let bobOrg
  const as = (name, sql, params) => runAs(db, { userId: u[name] }, sql, params)
  const fails = (promise, ...codes) => assert.rejects(promise, (error) => codes.includes(error.code) || assert.fail(`${error.code}: ${error.message}`))
  const all = (sql, params) => db.query(sql, params).then(({ rows }) => rows)
  const TABLE = { invoice: "invoices", receipt: "receipts", purchase_order: "purchase_orders", expense: "expenses" }
  let n = 0

  const invoice = (changes = {}) => ({
    document_type: "invoice", invoice_number: `N-${++n}`, invoice_date: "2026-11-03", due_date: "2026-12-03", vendor_name: `Vendor ${n}`, currency: "USD",
    subtotal: 100, tax: 8.25, total_amount: 108.25, line_items: [{ description: "Paper", quantity: 2, unit_price: 50, total: 100 }], ...changes,
  })
  /** Saves an AI result for a new document, as finishing a job does. Returns the record's id. */
  const fromAi = async (data, { text = null, into = org, user = u.alice } = {}) => {
    const id = crypto.randomUUID()
    const path = `${into}/${user}/${id}/a.pdf`
    await db.query("insert into storage.objects (bucket_id, name, metadata) values ('docuflow-documents', $1, '{\"size\": 1, \"mimetype\": \"application/pdf\"}')", [path])
    await db.query("insert into public.documents (id, organization_id, uploaded_by, file_name, original_file_name, file_path, file_type, file_size) values ($1, $2, $3, 'scan.pdf', 'scan.pdf', $4, 'application/pdf', 1)", [id, into, user, path])
    if (text) await db.query("insert into public.document_texts (document_id, organization_id, pages) values ($1, $2, $3)", [id, into, JSON.stringify([{ page: 1, text }])])
    await db.query("insert into public.document_extracted_data (document_id, organization_id, document_type, detected_type, extracted_data, ai_model) values ($1, $2, $3, $3, $4, 'test')", [id, into, data.document_type, JSON.stringify(data)])
    return { doc: id, id: (await all(`select id from public.${TABLE[data.document_type]} where document_id = $1`, [id]))[0].id }
  }
  const version = async (kind, id) => (await all(`select updated_at::text as v from public.${TABLE[kind]} where id = $1`, [id]))[0].v
  const save = async (kind, id, changes, items = null, name = "alice") =>
    as(name, "select public.save_record($1, $2, null, $3, $4, $5)", [kind, id, await version(kind, id), JSON.stringify(changes), items && JSON.stringify(items)])
  const create = async (kind, changes, { items = null, name = "alice", into = org } = {}) => {
    const id = crypto.randomUUID()
    await as(name, "select public.save_record($1, $2, $3, null, $4, $5)", [kind, id, into, JSON.stringify(changes), items && JSON.stringify(items)])
    return id
  }
  /** The current result: its status and [field, severity, code] for each issue. */
  const check = async (id, name = "alice") => {
    const [v] = (await as(name, "select id, status from public.document_validations where record_id = $1 and superseded_at is null", [id])).rows
    if (!v) return null
    const { rows } = await as(name, "select field, severity, code from public.document_validation_issues where validation_id = $1 order by position", [v.id])
    return { status: v.status, issues: rows.map((r) => [r.field, r.severity, r.code]) }
  }
  const matches = async (id) => all("select id, match_record_id, match_type, matching_reasons, review_status, excluded from public.duplicate_detection_results where record_id = $1 order by created_at", [id])
  const type = async (id) => (await matches(id)).map((m) => m.match_type)
  const decide = (result, decision, seen = "pending", name = "alice") => as(name, "select public.review_duplicate($1, $2, $3)", [result, decision, seen])

  before(async () => {
    db = await createDatabase()
    for (const name of ["alice", "bob", "mia"]) u[name] = await signUp(db, `${name}@example.test`, { full_name: name })
    org = (await all("select id from public.organizations where owner_id = $1", [u.alice]))[0].id
    bobOrg = (await all("select id from public.organizations where owner_id = $1", [u.bob]))[0].id
    await db.query("insert into public.organization_members (organization_id, user_id, role) values ($1, $2, 'member')", [org, u.mia])
  })

  describe("invoices", () => {
    it("passes a complete invoice that adds up", async () => {
      assert.deepEqual(await check((await fromAi(invoice())).id), { status: "valid", issues: [] })
    })

    it("reports missing required values, but not optional ones", async () => {
      assert.deepEqual(await check((await fromAi(invoice({ invoice_number: null }))).id), { status: "invalid", issues: [["invoice_number", "error", "missing"]] })
      const bare = await check((await fromAi({ document_type: "invoice" })).id)
      assert.equal(bare.status, "invalid")
      assert.deepEqual(bare.issues.filter(([, severity]) => severity === "error").map(([field]) => field).sort(), ["invoice_date", "invoice_number", "total_amount", "vendor_name"])
      assert.deepEqual(await check((await fromAi(invoice({ due_date: null, subtotal: null, tax: null, total_amount: 100 }))).id), { status: "valid", issues: [["due_date", "info", "missing"]] })
    })

    it("finds totals that don't add up, and says what they come to", async () => {
      const { id } = await fromAi(invoice({ total_amount: 180.25 }))
      assert.deepEqual(await check(id), { status: "invalid", issues: [["total_amount", "error", "total_mismatch"]] })
      const [issue] = await all("select message, suggestion from public.document_validation_issues i join public.document_validations v on v.id = i.validation_id where v.record_id = $1", [id])
      assert.equal(issue.message, "Subtotal plus tax is 108.25, but the total is 180.25.")
      assert.match(issue.suggestion, /should be 108\.25/)
      // Nothing was changed.
      assert.equal((await all("select total_amount from public.invoices where id = $1", [id]))[0].total_amount, "180.2500")
      assert.equal((await check((await fromAi(invoice({ discount: 8.25, total_amount: 100 }))).id)).status, "valid")
    })

    it("allows a cent of rounding, whole units for yen, and tax already included", async () => {
      assert.equal((await check((await fromAi(invoice({ total_amount: 108.26 }))).id)).status, "valid")
      assert.equal((await check((await fromAi(invoice({ total_amount: 108.27 }))).id)).status, "invalid")
      assert.equal((await check((await fromAi(invoice({ currency: "JPY", subtotal: 100, tax: null, total_amount: 100, line_items: [{ description: "x", quantity: 3, unit_price: 33.3, total: 100 }] }))).id)).status, "valid")
      assert.deepEqual((await check((await fromAi(invoice({ total_amount: 100 }))).id)).issues, [["tax", "info", "tax_included"]])
    })

    it("checks line items", async () => {
      const codes = async (line_items, rest = {}) => (await check((await fromAi(invoice({ line_items, ...rest }))).id)).issues.map((i) => i[2])
      assert.deepEqual(await codes([{ description: "a", quantity: 3, unit_price: 50, total: 100 }]), ["line_mismatch"])
      assert.deepEqual(await codes([{ description: "a", quantity: 1, unit_price: 90, total: 90 }]), ["lines_mismatch"])
      assert.deepEqual(await codes([{ description: "a", quantity: 1, unit_price: 120, total: 120 }, { description: "return", quantity: 1, unit_price: -20, total: -20 }]), ["line_not_positive"])
      assert.deepEqual(await codes([{ description: "a", quantity: 1, unit_price: 100, total: null }]), ["line_without_total"])
      assert.deepEqual(await codes([{ description: "a", quantity: 1, unit_price: 40, total: 40 }], { subtotal: null, tax: null }), ["lines_mismatch"])
    })

    it("finds impossible, reversed and future dates", async () => {
      assert.deepEqual((await check((await fromAi(invoice({ invoice_date: "2026-02-31" }))).id)).issues, [["invoice_date", "error", "unreadable"]])
      assert.deepEqual((await check((await fromAi(invoice({ due_date: "2026-10-01" }))).id)).issues, [["due_date", "error", "before_start"]])
      const future = await check((await fromAi(invoice({ invoice_date: "2190-01-01", due_date: null }))).id)
      assert.deepEqual([future.status, future.issues[1]], ["needs_review", ["invoice_date", "warning", "future"]])
    })

    it("tells a missing, ambiguous and unknown currency apart", async () => {
      assert.deepEqual(await check((await fromAi(invoice({ currency: null }))).id), { status: "needs_review", issues: [["currency", "warning", "missing"]] })
      assert.deepEqual(await check((await fromAi(invoice({ currency: "$" }))).id), { status: "needs_review", issues: [["currency", "warning", "unreadable"]] })
      assert.deepEqual(await check((await fromAi(invoice({ currency: "XYZ" }))).id), { status: "invalid", issues: [["currency", "error", "invalid"]] })
    })

    it("survives malformed AI answers", async () => {
      const result = await check((await fromAi({ document_type: "invoice", invoice_number: ["a"], invoice_date: 5, vendor_name: {}, total_amount: -5, line_items: ["x", null, { quantity: "many", total: 1e30 }], currency: 7 })).id)
      assert.equal(result.status, "invalid")
      assert.ok(result.issues.some(([field, , code]) => field === "total_amount" && code === "unreadable"))
    })
  })

  describe("other kinds", () => {
    it("checks receipts", async () => {
      const receipt = { document_type: "receipt", merchant_name: "Cafe", receipt_date: "2026-10-01", currency: "USD", subtotal: 10, tax: 1, total_amount: 11 }
      assert.equal((await check((await fromAi(receipt)).id)).status, "valid")
      assert.deepEqual(await check((await fromAi({ ...receipt, receipt_date: "2026-10-05", total_amount: 13 })).id), { status: "needs_review", issues: [["total_amount", "warning", "total_mismatch"]] })
      assert.deepEqual((await check((await fromAi({ document_type: "receipt", total_amount: 3, currency: "USD" })).id)).issues.map((i) => i[0]), ["merchant_name", "receipt_date"])
    })

    it("checks purchase orders", async () => {
      const order = { document_type: "purchase_order", purchase_order_number: "PO-9", supplier_name: "Tools", order_date: "2026-09-01", delivery_date: "2026-09-30", currency: "EUR", total_amount: 128, items: [{ description: "Clamp", quantity: 20, unit_price: 6.4, total: 128 }] }
      assert.equal((await check((await fromAi(order)).id)).status, "valid")
      assert.deepEqual(await check((await fromAi({ ...order, purchase_order_number: "PO-10", total_amount: 100 })).id), { status: "invalid", issues: [["total_amount", "error", "lines_mismatch"]] })
      assert.equal((await check((await fromAi({ ...order, purchase_order_number: "PO-11", total_amount: 150 })).id)).status, "needs_review")
      assert.deepEqual((await check((await fromAi({ ...order, purchase_order_number: null, supplier_name: null, delivery_date: "2026-08-01" })).id)).issues.map((i) => i[0]), ["purchase_order_number", "supplier_name", "delivery_date"])
    })

    it("checks expenses, including ones typed in by hand", async () => {
      assert.deepEqual(await check(await create("expense", { merchant_name: "Rail", expense_date: "2026-10-02", expense_category: "travel", amount: "40", currency: "GBP" })), { status: "valid", issues: [] })
      assert.deepEqual((await check(await create("expense", { expense_date: "2026-10-03", amount: "4", tax: "5", currency: "GBP" }))).issues, [["expense_category", "warning", "missing"], ["merchant_name", "warning", "missing"], ["tax", "error", "tax_too_high"]])
      assert.equal((await check(await create("expense", { description: "Taxi", expense_date: "2026-10-04", expense_category: "travel", amount: "4", currency: "GBP" }))).status, "valid")
    })
  })

  describe("checking again", () => {
    it("replaces the result after an edit and keeps the earlier one", async () => {
      const { id } = await fromAi(invoice({ total_amount: 180.25 }))
      await save("invoice", id, { total_amount: "108.25" })
      assert.deepEqual(await check(id), { status: "valid", issues: [] })
      await save("invoice", id, { invoice_number: "" })
      assert.equal((await check(id)).status, "invalid")
      const history = await all("select status, superseded_at is null as current from public.document_validations where record_id = $1 order by created_at", [id])
      assert.deepEqual(history, [{ status: "invalid", current: false }, { status: "valid", current: false }, { status: "invalid", current: true }])
    })

    it("follows edits to line items", async () => {
      const { id } = await fromAi(invoice())
      await save("invoice", id, {}, [{ description: "Paper", quantity: "1", unit_price: "50", total: "50" }])
      assert.deepEqual((await check(id)).issues, [["line_items", "warning", "lines_mismatch"]])
    })

    it("does nothing for notes, and adds no history when nothing changed", async () => {
      const { id } = await fromAi(invoice())
      const [before] = await all("select id, checked_at::text from public.document_validations where record_id = $1", [id])
      await save("invoice", id, { notes: "Called them" })
      assert.deepEqual(await all("select id, checked_at::text from public.document_validations where record_id = $1", [id]), [before])
      await save("invoice", id, { vendor_name: "Renamed vendor" })
      const after = await all("select id, checked_at::text from public.document_validations where record_id = $1", [id])
      assert.deepEqual([after.length, after[0].id, after[0].checked_at !== before.checked_at], [1, before.id, true])
    })

    it("stays separate from processing and payment status", async () => {
      const { id } = await fromAi(invoice({ total_amount: 1 }))
      const [row] = (await as("alice", "select processing_status, payment_status, validation_status from public.invoice_list where id = $1", [id])).rows
      assert.deepEqual(row, { processing_status: "processed", payment_status: "overdue", validation_status: "invalid" })
    })
  })

  describe("finding duplicates", () => {
    it("matches the same invoice exactly, whatever the punctuation and capitals", async () => {
      const data = invoice({ invoice_number: "RW-001", vendor_name: "Rowan & Sons, Ltd." })
      const first = await fromAi(data)
      const second = await fromAi({ ...data, invoice_number: "rw 001", vendor_name: "ROWAN AND SONS  LIMITED" })
      const [match, ...rest] = await matches(second.id)
      assert.deepEqual([match.match_record_id, match.match_type, match.review_status, match.excluded, rest.length], [first.id, "exact", "pending", true, 0])
      assert.deepEqual(match.matching_reasons, ["number", "party", "date", "amount", "line_items"])
      assert.deepEqual(await matches(first.id), [])
    })

    it("asks about similar names, and leaves clearly different ones alone", async () => {
      const data = invoice({ invoice_number: "SIM-1", vendor_name: "Birchwood Paper Supply" })
      await fromAi(data)
      const misread = await fromAi({ ...data, vendor_name: "Birchwod Paper Suply" })
      assert.deepEqual([await type(misread.id), (await matches(misread.id))[0].excluded, (await matches(misread.id))[0].matching_reasons.includes("party_similar")], [["similar"], false, true])
      assert.ok((await type((await fromAi({ ...data, vendor_name: "Birchwood" })).id)).includes("similar"))
      const [names] = await all("select private.name_similarity('store 12', 'store 13') as a, private.name_similarity('rowan foods', 'rowan food') > 0.75 as b, private.norm_name('The Rowan Co.') as c, private.norm_name('شركة النور') as d")
      assert.deepEqual(names, { a: "0", b: true, c: "rowan", d: "شركة النور" })
      assert.deepEqual(await type((await fromAi({ ...data, vendor_name: "Quartz Legal", total_amount: 50, subtotal: 50, tax: null })).id), [])
    })

    it("never matches on the amount alone", async () => {
      const base = invoice({ vendor_name: "Steady Rent", invoice_number: "SR-1" })
      await fromAi(base)
      // Another vendor; next month from the same vendor; the same day with another number.
      assert.deepEqual(await type((await fromAi({ ...base, vendor_name: "Moss Catering", invoice_number: "77" })).id), [])
      assert.deepEqual(await type((await fromAi({ ...base, invoice_number: "SR-2", invoice_date: "2026-12-03", due_date: null })).id), [])
      assert.deepEqual(await type((await fromAi({ ...base, invoice_number: "SR-3" })).id), [])
      assert.deepEqual(await type((await fromAi({ ...base, invoice_number: null, invoice_date: "2026-12-20", due_date: null })).id), [])
    })

    it("matches without a number when everything else agrees", async () => {
      const base = invoice({ vendor_name: "Numberless", invoice_number: null })
      await fromAi(base)
      assert.deepEqual(await type((await fromAi({ ...base, invoice_date: "2026-11-05" })).id), ["similar"])
    })

    it("matches the same number with another amount or currency, as likely", async () => {
      const base = invoice({ vendor_name: "Revised", invoice_number: "RV-1" })
      await fromAi(base)
      const other = await fromAi({ ...base, currency: "EUR" })
      assert.deepEqual([await type(other.id), (await matches(other.id))[0].matching_reasons], [["likely"], ["number", "party", "date", "line_items"]])
    })

    it("recognizes the same file by its text, even when nothing could be read from it", async () => {
      const text = "A page about something the AI could not make sense of. ".repeat(5)
      await fromAi({ document_type: "invoice" }, { text })
      const again = await fromAi({ document_type: "invoice" }, { text })
      assert.deepEqual((await matches(again.id)).map((m) => [m.match_type, m.matching_reasons]), [["likely", ["text"]]])
      assert.deepEqual(await type((await fromAi({ document_type: "invoice" }, { text: `${text}!` })).id), [])
    })

    it("covers receipts, purchase orders and expenses", async () => {
      const receipt = { document_type: "receipt", merchant_name: "Dup Cafe", receipt_number: "9", receipt_date: "2026-10-01", currency: "USD", total_amount: 7 }
      await fromAi(receipt)
      assert.deepEqual(await type((await fromAi(receipt)).id), ["exact"])
      const order = { document_type: "purchase_order", purchase_order_number: "DUP-1", supplier_name: "Dup Tools", order_date: "2026-09-01", currency: "EUR", total_amount: 5, items: [] }
      await fromAi(order)
      assert.deepEqual(await type((await fromAi(order)).id), ["exact"])
      const taxi = { merchant_name: "Dup Taxi", expense_date: "2026-10-02", expense_category: "travel", amount: "12", currency: "USD" }
      await create("expense", taxi)
      const again = await create("expense", taxi)
      assert.deepEqual((await matches(again)).map((m) => [m.match_type, m.excluded]), [["similar", false]])
      // The same fare the next day is its own expense.
      assert.deepEqual(await type(await create("expense", { ...taxi, expense_date: "2026-10-03" })), [])
    })
  })

  describe("deciding", () => {
    const pair = async (changes = {}) => {
      const data = invoice({ currency: "SEK", ...changes })
      const first = await fromAi(data)
      const second = await fromAi(data)
      return { first, second, match: (await matches(second.id))[0] }
    }
    const listed = async (id) => (await as("alice", "select is_duplicate, duplicate_status from public.invoice_list where id = $1", [id])).rows[0]

    it("confirms, once, and records who decided", async () => {
      const { second, match } = await pair()
      await decide(match.id, "confirmed", "pending", "mia")
      await decide(match.id, "confirmed", "pending", "mia")
      const [row] = await all("select review_status, reviewed_by, reviewed_at is not null as dated from public.duplicate_detection_results where id = $1", [match.id])
      assert.deepEqual(row, { review_status: "confirmed", reviewed_by: u.mia, dated: true })
      assert.deepEqual(await all("select action, previous_status, user_id from public.duplicate_review_actions where result_id = $1", [match.id]), [{ action: "confirmed", previous_status: "pending", user_id: u.mia }])
      assert.equal((await all("select 1 from public.activity_logs where record_id = $1 and action = 'invoice.duplicate_confirmed'", [second.id])).length, 1)
      assert.deepEqual(await listed(second.id), { is_duplicate: true, duplicate_status: "confirmed" })
      // Nothing is deleted.
      assert.equal((await all("select 1 from public.invoices where id = $1", [second.id])).length, 1)
    })

    it("counts an invoice again once someone says it isn't a duplicate", async () => {
      const { second, match } = await pair({ currency: "NOK" })
      const total = async () => (await as("alice", "select total from public.invoice_totals($1, null, null) where currency = 'NOK'", [org])).rows[0].total
      assert.equal(await total(), "108.2500")
      await decide(match.id, "dismissed")
      assert.equal(await total(), "216.5000")
      assert.deepEqual(await listed(second.id), { is_duplicate: false, duplicate_status: null })
    })

    it("keeps the decision through later edits, and asks again only if the match gets stronger", async () => {
      const data = invoice({ invoice_number: "KEEP-1", vendor_name: "Hollow Oak Printing" })
      await fromAi(data)
      const second = await fromAi({ ...data, vendor_name: "Holow Oak Printing" })
      await decide((await matches(second.id))[0].id, "dismissed")
      await save("invoice", second.id, { due_date: "2026-12-20" })
      await save("invoice", second.id, { total_amount: "109" })
      assert.deepEqual((await matches(second.id)).map((m) => [m.match_type, m.review_status]), [["similar", "dismissed"]])
      await save("invoice", second.id, { total_amount: "108.25", vendor_name: "Hollow Oak Printing" })
      assert.deepEqual((await matches(second.id)).map((m) => [m.match_type, m.review_status]), [["exact", "pending"]])
      assert.deepEqual((await all("select action from public.duplicate_review_actions where record_id = $1 order by created_at", [second.id])).map((a) => a.action), ["dismissed", "reopened"])
    })

    it("drops an undecided match when an edit clears it up, from either side", async () => {
      const { second } = await pair()
      await save("invoice", second.id, { invoice_number: `N-${++n}` })
      assert.deepEqual(await matches(second.id), [])
      const other = await pair()
      await save("invoice", other.first.id, { invoice_number: `N-${++n}` })
      assert.deepEqual(await matches(other.second.id), [])
    })

    it("stops asking about a record's other matches once it's a confirmed duplicate", async () => {
      const data = invoice({ invoice_number: "TRIO", vendor_name: "Trio" })
      await fromAi(data)
      await fromAi(data)
      const third = await fromAi(data)
      const [match] = await matches(third.id)
      const settled = async () => (await as("alice", "select settled from public.duplicate_list where record_id = $1 order by settled", [third.id])).rows.map((r) => r.settled)
      assert.deepEqual(await settled(), [false, false])
      await decide(match.id, "confirmed")
      assert.deepEqual(await settled(), [false, true])
    })

    it("can wait, and can be changed later", async () => {
      const { second, match } = await pair()
      await decide(match.id, "later")
      assert.deepEqual(await listed(second.id), { is_duplicate: true, duplicate_status: "possible" })
      await decide(match.id, "confirmed", "later")
      await decide(match.id, "dismissed", "confirmed")
      assert.deepEqual(await listed(second.id), { is_duplicate: false, duplicate_status: null })
    })

    it("refuses to overrule a colleague unseen, and unknown decisions", async () => {
      const { match } = await pair()
      await decide(match.id, "confirmed")
      await fails(decide(match.id, "dismissed", "pending", "mia"), "DF027")
      await fails(decide(match.id, "deleted", "confirmed"), "22023")
    })

    it("keeps the decision on record after the invoice is deleted", async () => {
      const { first, second, match } = await pair()
      await decide(match.id, "confirmed")
      await as("alice", "select public.delete_record('invoice', $1)", [first.id])
      assert.deepEqual([await matches(second.id), await listed(second.id)], [[], { is_duplicate: false, duplicate_status: null }])
      assert.deepEqual(await all("select action, result_id from public.duplicate_review_actions where record_id = $1", [second.id]), [{ action: "confirmed", result_id: null }])
      assert.equal(await check(first.id), null)
    })

    it("lets a misread number be corrected even when that reveals a duplicate", async () => {
      const data = invoice({ invoice_number: "FIX-1", vendor_name: "Correctable" })
      await fromAi(data)
      const second = await fromAi({ ...data, invoice_number: "F1X-I" })
      assert.deepEqual(await type(second.id), [])
      await save("invoice", second.id, { invoice_number: "FIX-1" })
      assert.deepEqual(await type(second.id), ["exact"])
    })
  })

  describe("access", () => {
    it("keeps organizations apart", async () => {
      const data = invoice({ invoice_number: "ISO-1", vendor_name: "Shared vendor" })
      const mine = await fromAi(data)
      const theirs = await fromAi(data, { into: bobOrg, user: u.bob })
      assert.deepEqual(await matches(theirs.id), [])
      const copy = await fromAi(data)
      const [match] = await matches(copy.id)
      await fails(decide(match.id, "dismissed", "pending", "bob"), "DF026")
      assert.equal(await check(mine.id, "bob"), null)
      for (const table of ["document_validations", "document_validation_issues", "duplicate_detection_results", "duplicate_review_actions", "duplicate_list"]) {
        assert.equal((await as("bob", `select 1 from public.${table} where organization_id = $1`, [org])).rows.length, 0, table)
      }
      const { rows } = await as("bob", "select validated::int, potential_duplicates::int from public.check_totals($1)", [org])
      assert.deepEqual(rows, [{ validated: 0, potential_duplicates: 0 }])
    })

    it("takes no results from the browser", async () => {
      const { id } = await fromAi(invoice({ total_amount: 1 }))
      await fails(as("alice", "update public.document_validations set status = 'valid' where record_id = $1", [id]), "42501")
      await fails(as("alice", "insert into public.document_validations (organization_id, kind, record_id, status) values ($1, 'invoice', $2, 'valid')", [org, id]), "42501")
      await fails(as("alice", "delete from public.document_validation_issues"), "42501")
      await fails(as("alice", "update public.duplicate_detection_results set review_status = 'dismissed'"), "42501")
      await fails(as("alice", "delete from public.duplicate_review_actions"), "42501")
      await fails(as("alice", "select private.check_record('invoice', $1, true)", [id]), "42501")
      await fails(as("alice", "select private.find_issues('invoice', '{}', '[]')"), "42501")
      await fails(runAs(db, { role: "anon" }, "select public.review_duplicate($1, 'confirmed', 'pending')", [id]), "42501")
    })
  })

  it("counts for the dashboard", async () => {
    const mia = await signUp(db, "solo@example.test", { full_name: "Solo" })
    u.solo = mia
    const own = (await all("select id from public.organizations where owner_id = $1", [mia]))[0].id
    const at = { into: own, user: mia }
    const same = invoice()
    await fromAi(same, at)
    const second = await fromAi(same, at)
    await fromAi(same, at)
    await fromAi(invoice({ currency: null }), at)
    await fromAi(invoice({ invoice_number: null }), at)
    await fromAi(invoice(), at)
    await decide((await matches(second.id))[0].id, "confirmed", "pending", "solo")
    await db.query("delete from public.document_validations where record_id = $1", [second.id])
    const { rows } = await as("solo", "select validated::int, valid::int, needs_review::int, invalid::int, not_validated::int, potential_duplicates::int, confirmed_duplicates::int from public.check_totals($1)", [own])
    assert.deepEqual(rows[0], { validated: 5, valid: 3, needs_review: 1, invalid: 1, not_validated: 1, potential_duplicates: 1, confirmed_duplicates: 1 })
  })

  it("never logged a failure of its own", async () => {
    const { rows } = await db.query("select count(*)::int as n from public.invoices i where not exists (select 1 from public.document_validations v where v.record_id = i.id and v.superseded_at is null)")
    // Only the one the dashboard test removed.
    assert.equal(rows[0].n, 1)
  })
})
