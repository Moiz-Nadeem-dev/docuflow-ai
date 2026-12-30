import assert from "node:assert/strict"
import { before, describe, it } from "node:test"
import { createDatabase, runAs, signUp } from "./harness.mjs"

const TABLES = ["profiles", "organizations", "organization_members", "user_preferences", "documents", "document_processing_jobs", "activity_logs", "document_texts", "document_extracted_data", "document_processing_logs",
  "document_extraction_history", "invoices", "invoice_line_items", "invoice_payments", "receipts", "purchase_orders", "purchase_order_line_items", "expenses", "general_documents", "export_history", "notifications",
  "document_validations", "document_validation_issues", "duplicate_detection_results", "duplicate_review_actions",
  "ai_conversations", "ai_messages", "ai_insights", "ai_usage"]
// Only the server reads these.
const HIDDEN = ["ai_usage"]

describe("row level security", () => {
  let db
  // Alice and Bob each own an organization. Adam is an admin and Mia and Max are members in Alice's.
  const u = {}
  const org = {}
  const doc = {}

  const as = (name, sql, params) => runAs(db, { userId: u[name] }, sql, params)
  const denied = (promise) => assert.rejects(promise, /permission denied|row-level security/)
  const affects = async (n, promise) => assert.equal((await promise).affectedRows, n)

  const insertDocument = async (name, { organization = org.alice, uploader = u[name], folder = organization } = {}) => {
    const id = crypto.randomUUID()
    const path = `${folder}/${uploader}/${id}/a.pdf`
    // Stored directly, so these tests reach the documents rules rather than the storage ones.
    await db.query("insert into storage.objects (bucket_id, name, metadata) values ('docuflow-documents', $1, '{\"size\": 1000, \"mimetype\": \"application/pdf\"}')", [path])
    return as(
      name,
      `insert into public.documents (id, organization_id, uploaded_by, file_name, original_file_name, file_path, file_type, file_size)
       values ($1, $2, $3, 'a.pdf', 'a.pdf', $4, 'application/pdf', 1000) returning id`,
      [id, organization, uploader, path],
    )
  }
  const removeFile = (id) => db.query("delete from storage.objects where name = (select file_path from public.documents where id = $1)", [id])

  before(async () => {
    db = await createDatabase()
    for (const name of ["alice", "bob", "adam", "mia", "max"]) u[name] = await signUp(db, `${name}@example.test`, { full_name: name })
    for (const name of ["alice", "bob"]) {
      org[name] = (await db.query("select id from public.organizations where owner_id = $1", [u[name]])).rows[0].id
      doc[name] = (await insertDocument(name, { organization: org[name] })).rows[0].id
      const { rows } = await db.query("insert into public.document_processing_jobs (document_id, organization_id) values ($1, $2) returning id", [doc[name], org[name]])
      await db.query("insert into public.document_processing_logs (document_id, organization_id, job_id, processing_step, status) values ($1, $2, $3, 'queued', 'completed')", [doc[name], org[name], rows[0].id])
      await db.query("insert into public.document_texts (document_id, organization_id, pages) values ($1, $2, '[{}]')", [doc[name], org[name]])
      await db.query("insert into public.document_extracted_data (document_id, organization_id, document_type, detected_type, extracted_data, ai_model) values ($1, $2, 'invoice', 'invoice', '{}', 'test')", [doc[name], org[name]])
      // The invoice itself is made by the trigger on the line above. A new version archives the first.
      await db.query("update public.document_extracted_data set extraction_version = 2 where document_id = $1", [doc[name]])
      const invoice = (await db.query("select id from public.invoices where document_id = $1", [doc[name]])).rows[0].id
      await db.query("insert into public.invoice_line_items (invoice_id, position) values ($1, 1)", [invoice])
      await db.query("insert into public.invoice_payments (id, invoice_id, organization_id, amount, payment_date) values (gen_random_uuid(), $1, $2, 1, now())", [invoice, org[name]])
      for (const table of ["receipts", "expenses", "general_documents"]) await db.query(`insert into public.${table} (organization_id) values ($1)`, [org[name]])
      await db.query("with o as (insert into public.purchase_orders (organization_id) values ($1) returning id) insert into public.purchase_order_line_items (purchase_order_id, position) select id, 1 from o", [org[name]])
      // The trigger validated the invoice too. A match between it and a second one:
      const copy = (await db.query("insert into public.invoices (organization_id) values ($1) returning id", [org[name]])).rows[0].id
      const match = (await db.query("insert into public.duplicate_detection_results (organization_id, kind, record_id, match_record_id, match_type, match_score, matching_reasons) values ($1, 'invoice', $2, $3, 'similar', 40, '{amount}') returning id", [org[name], copy, invoice])).rows[0].id
      await db.query("insert into public.duplicate_review_actions (organization_id, result_id, record_id, match_record_id, action, previous_status) values ($1, $2, $3, $4, 'later', 'pending')", [org[name], match, copy, invoice])
      const chat = (await db.query("insert into public.ai_conversations (id, organization_id, user_id, title) values (gen_random_uuid(), $1, $2, 'x') returning id", [org[name], u[name]])).rows[0].id
      await db.query("insert into public.ai_messages (conversation_id, organization_id, user_id, role, content) values ($1, $2, $3, 'user', 'x')", [chat, org[name], u[name]])
      await db.query("insert into public.ai_insights (organization_id, date_from, date_to, currency, items, ai_model) values ($1, now(), now(), 'USD', '[]', 'x')", [org[name]])
      await db.query("insert into public.export_history (organization_id, created_by, name, format, category) values ($1, $2, 'x', 'csv', 'invoice')", [org[name], u[name]])
      await db.query("insert into public.notifications (user_id, organization_id, type, subject_id) values ($2, $1, 'overdue', gen_random_uuid())", [org[name], u[name]])
    }
    for (const [name, role] of [["adam", "admin"], ["mia", "member"], ["max", "member"]]) {
      await db.query("insert into public.organization_members (organization_id, user_id, role) values ($1, $2, $3)", [org.alice, u[name], role])
    }
  })

  it("is enabled on every public table", async () => {
    const { rows } = await db.query("select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1")
    assert.deepEqual(rows.map((r) => r.relname), [...TABLES].sort())
    assert.ok(rows.every((r) => r.relrowsecurity))
  })

  for (const table of TABLES) {
    it(`${table}: signed-out visitors can't read, change or delete`, async () => {
      await denied(runAs(db, { role: "anon" }, `select * from public.${table}`))
      await denied(runAs(db, { role: "anon" }, `delete from public.${table}`))
      await denied(runAs(db, { role: "anon" }, `insert into public.${table} default values`))
    })

    if (HIDDEN.includes(table)) {
      it(`${table}: signed-in users can't read it either`, () => denied(as("alice", `select * from public.${table}`)))
      continue
    }

    it(`${table}: two users never see each other's rows`, async () => {
      const [alice, bob] = await Promise.all(["alice", "bob"].map((name) => as(name, `select md5(t::text) as id from public.${table} t`)))
      assert.ok(alice.rows.length > 0 && bob.rows.length > 0, "both users see their own rows")
      const bobs = new Set(bob.rows.map((r) => r.id))
      assert.ok(alice.rows.every((r) => !bobs.has(r.id)))
    })
  }

  it("profiles: users change only their own name, never their email or id", async () => {
    await affects(1, as("alice", "update public.profiles set full_name = 'Alice B' where id = $1", [u.alice]))
    await affects(0, as("alice", "update public.profiles set full_name = 'hacked' where id = $1", [u.bob]))
    await affects(1, as("alice", "update public.profiles set full_name = 'Alice C'"))
    await denied(as("alice", "update public.profiles set email = 'x@example.test'"))
    await denied(as("alice", "update public.profiles set id = gen_random_uuid()"))
    await denied(as("alice", "delete from public.profiles"))
  })

  it("preferences: users change only their own", async () => {
    await affects(1, as("alice", "update public.user_preferences set theme = 'light'"))
    await affects(0, as("alice", "update public.user_preferences set theme = 'light' where user_id = $1", [u.bob]))
    await denied(as("alice", "update public.user_preferences set user_id = $1", [u.bob]))
  })

  it("organizations: owners and admins rename, members and outsiders can't", async () => {
    const rename = (name) => as(name, "update public.organizations set name = 'Renamed' where id = $1", [org.alice])
    await affects(1, rename("alice"))
    await affects(1, rename("adam"))
    await affects(0, rename("mia"))
    await affects(0, rename("bob"))
    await denied(as("adam", "update public.organizations set owner_id = $1 where id = $2", [u.adam, org.alice]))
    await denied(as("alice", "delete from public.organizations where id = $1", [org.alice]))
    await denied(as("bob", "insert into public.organizations (name, slug, owner_id) values ('x', 'x', $1)", [u.bob]))
  })

  it("members: nobody can change their own role", async () => {
    for (const name of ["alice", "adam", "mia"]) {
      await affects(0, as(name, "update public.organization_members set role = 'admin' where user_id = $1 and organization_id = $2", [u[name], org.alice]))
    }
  })

  it("members: only owners change roles, and never to owner", async () => {
    const setRole = (name, target, role) =>
      as(name, "update public.organization_members set role = $1 where user_id = $2 and organization_id = $3", [role, u[target], org.alice])
    await affects(0, setRole("adam", "mia", "admin"))
    await affects(0, setRole("mia", "max", "admin"))
    await affects(0, setRole("bob", "mia", "admin"))
    await denied(setRole("alice", "mia", "owner"))
    await affects(1, setRole("alice", "max", "admin"))
    await affects(1, setRole("alice", "max", "member"))
  })

  it("members: users can't add themselves or move a membership", async () => {
    await denied(as("bob", "insert into public.organization_members (organization_id, user_id, role) values ($1, $2, 'admin')", [org.alice, u.bob]))
    await denied(as("alice", "update public.organization_members set organization_id = $1", [org.bob]))
  })

  it("members: admins remove members but not admins or the owner", async () => {
    const remove = (name, target) => as(name, "delete from public.organization_members where user_id = $1 and organization_id = $2", [u[target], org.alice])
    await affects(0, remove("mia", "max"))
    await affects(0, remove("bob", "max"))
    await affects(0, remove("adam", "alice"))
    await affects(0, remove("adam", "adam"))
    await affects(1, remove("adam", "max"))
  })

  it("documents: a member sees shared documents and loses access when removed", async () => {
    const see = async () => (await as("mia", "select id from public.documents where id = $1", [doc.alice])).rows.length
    assert.equal(await see(), 1)
    await as("alice", "delete from public.organization_members where user_id = $1 and organization_id = $2", [u.mia, org.alice])
    assert.equal(await see(), 0)
    await db.query("insert into public.organization_members (organization_id, user_id) values ($1, $2)", [org.alice, u.mia])
  })

  it("documents: can't be added to another organization, folder or name", async () => {
    await denied(insertDocument("bob", { organization: org.alice }))
    await denied(insertDocument("mia", { uploader: u.alice }))
    await assert.rejects(insertDocument("bob", { organization: org.bob, folder: org.alice }), /organization\/user\/document/)
  })

  it("documents: status, path and organization are server-controlled", async () => {
    await affects(1, as("mia", "update public.documents set document_category = 'invoice' where id = $1", [doc.alice]))
    await affects(0, as("bob", "update public.documents set document_category = 'invoice' where id = $1", [doc.alice]))
    await denied(as("alice", "update public.documents set processing_status = 'processed'"))
    await denied(as("alice", "update public.documents set organization_id = $1", [org.bob]))
    await denied(as("alice", "update public.documents set file_path = 'x'"))
  })

  it("documents: members delete their own uploads, admins delete any", async () => {
    const remove = (name, id) => as(name, "delete from public.documents where id = $1", [id])
    const first = (await insertDocument("mia")).rows[0].id
    const second = (await insertDocument("mia")).rows[0].id
    await removeFile(first)
    await removeFile(second)
    await affects(0, remove("bob", first))
    await affects(0, remove("mia", doc.alice))
    await affects(1, remove("mia", first))
    await affects(1, remove("adam", second))
  })

  it("jobs and activity: users can't write, forge or erase", async () => {
    for (const table of ["document_processing_jobs", "activity_logs"]) await denied(as("alice", `delete from public.${table}`))
    await denied(as("alice", "update public.document_processing_jobs set job_status = 'completed'"))
    await denied(as("alice", "insert into public.activity_logs (organization_id, action) values ($1, 'fake')", [org.alice]))
  })

  it("jobs: can't link a document to another organization or run twice", async () => {
    const insert = (d, o, status) => db.query("insert into public.document_processing_jobs (document_id, organization_id, job_status) values ($1, $2, $3)", [d, o, status])
    await assert.rejects(insert(doc.alice, org.bob, "completed"), /foreign key/)
    await assert.rejects(insert(doc.alice, org.alice, "queued"), /one_active/)
    await insert(doc.alice, org.alice, "completed")
  })

  it("activity survives the deletion of its document", async () => {
    await removeFile(doc.bob)
    await db.query("delete from public.documents where id = $1", [doc.bob])
    const { rows } = await as("bob", "select document_id, organization_id, action from public.activity_logs where action like 'document.%' order by action")
    assert.deepEqual(rows, ["document.deleted", "document.uploaded"].map((action) => ({ document_id: null, organization_id: org.bob, action })))
  })

  it("private trigger functions can't be run by users", async () => {
    await denied(as("alice", "select private.handle_new_user()"))
    await denied(runAs(db, { role: "anon" }, "select private.has_org_role($1, '{owner}')", [org.alice]))
  })
})
