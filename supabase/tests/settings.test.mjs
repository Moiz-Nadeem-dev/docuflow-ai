import assert from "node:assert/strict"
import { before, describe, it } from "node:test"
import { createDatabase, runAs, signUp, storeFile } from "./harness.mjs"

describe("exports, settings and notifications", () => {
  let db
  // Alice owns an organization with Adam, an admin, and Mia, a member. Bob is an outsider.
  const u = {}
  let org
  let bobOrg
  const as = (name, sql, params) => runAs(db, { userId: u[name] }, sql, params)
  const server = (sql, params) => runAs(db, { role: "service_role" }, sql, params)
  const fails = (promise, code) => assert.rejects(promise, (error) => error.code === code || assert.fail(`${error.code}: ${error.message}`))
  const uuid = () => crypto.randomUUID()
  const changed = async (name, sql, params) => (await as(name, sql, params)).affectedRows
  const notes = async (name, type) => (await as(name, "select type, subject_id, kind, name, read_at from public.notifications where type = $1", [type])).rows
  const save = async (name, kind, changes) => {
    const id = uuid()
    await as(name, "select public.save_record($1, $2, $3, null, $4, null)", [kind, id, org, JSON.stringify(changes)])
    return id
  }

  before(async () => {
    db = await createDatabase()
    for (const name of ["alice", "bob", "mia", "adam"]) u[name] = await signUp(db, `${name}@example.test`, { full_name: name })
    org = (await db.query("select id from public.organizations where owner_id = $1", [u.alice])).rows[0].id
    bobOrg = (await db.query("select id from public.organizations where owner_id = $1", [u.bob])).rows[0].id
    await db.query("insert into public.organization_members (organization_id, user_id, role) values ($1, $2, 'member'), ($1, $3, 'admin')", [org, u.mia, u.adam])
  })

  describe("organization", () => {
    const set = "update public.organizations set business_email = $2, country = 'PK', time_zone = 'Asia/Karachi', default_currency = 'PKR' where id = $1"
    it("is changed by owners and admins only", async () => {
      assert.equal(await changed("alice", set, [org, "hello@example.test"]), 1)
      assert.equal(await changed("adam", set, [org, "office@example.test"]), 1)
      assert.equal(await changed("mia", set, [org, "mia@example.test"]), 0)
      assert.equal(await changed("bob", set, [org, "bob@example.test"]), 0)
      await fails(as("alice", "update public.organizations set owner_id = $1", [u.bob]), "42501")
    })
    it("refuses values that aren't usable", async () => {
      for (const change of ["business_email = 'nope'", "business_phone = 'call me'", "country = 'pk'", "time_zone = 'Mars/Base'", "default_currency = 'x'", "date_format = 'x'", "name = ' '", `logo_path = 'organization/${bobOrg}/${bobOrg}.png'`])
        await fails(as("alice", `update public.organizations set ${change} where id = $1`, [org]), "23514")
    })
  })

  describe("images", () => {
    const path = (folder, owner) => `${folder}/${owner}/${uuid()}.png`
    const add = (name, file, mimetype = "image/png") => storeFile(db, u[name], file, { bucket: "docuflow-images", mimetype })
    const sees = async (name, file) => (await as(name, "select 1 from storage.objects where name = $1", [file])).rows.length
    it("lets admins manage the logo, members see it, and outsiders do neither", async () => {
      const logo = path("organization", org)
      await add("adam", logo)
      assert.equal(await sees("mia", logo), 1)
      assert.equal(await sees("bob", logo), 0)
      await fails(add("mia", path("organization", org)), "42501")
      await fails(add("bob", path("organization", org)), "42501")
      assert.equal(await changed("mia", "delete from storage.objects where name = $1", [logo]), 0)
      assert.equal(await changed("alice", "delete from storage.objects where name = $1", [logo]), 1)
    })
    it("keeps a profile picture to its owner, and refuses odd paths", async () => {
      const picture = path("user", u.mia)
      await add("mia", picture)
      assert.equal(await sees("alice", picture), 0)
      await fails(add("bob", path("user", u.mia)), "42501")
      await fails(add("mia", `user/${u.mia}/../x.png`), "42501")
      assert.equal((await db.query("select public from storage.buckets where id = 'docuflow-images'")).rows[0].public, false)
    })
  })

  describe("preferences", () => {
    it("follow the organization until chosen, and are your own", async () => {
      const { rows } = await as("mia", "select default_currency, date_format, theme, page_size, dashboard_period, notify_overdue from public.user_preferences")
      assert.deepEqual(rows, [{ default_currency: null, date_format: null, theme: null, page_size: 10, dashboard_period: "all", notify_overdue: true }])
      assert.equal(await changed("mia", "update public.user_preferences set page_size = 25, theme = 'light', dashboard_period = 'year'"), 1)
      assert.equal(await changed("mia", "update public.user_preferences set page_size = 50 where user_id = $1", [u.alice]), 0)
      await fails(as("mia", "update public.user_preferences set page_size = 9999"), "23514")
    })
  })

  describe("export history", () => {
    const start = (name, into = org, by = u[name]) => {
      const id = uuid()
      return as(name, "insert into public.export_history (id, organization_id, name, format, category) values ($1, $2, 'Invoices', 'csv', 'invoice')", [id, into]).then(() => id, (error) => { throw Object.assign(error, { by }) })
    }
    const finish = (name, id, status = "completed") => changed(name, "update public.export_history set status = $2, record_count = 3 where id = $1", [id, status])
    it("is shared in the organization, finished once and only by its maker, and never erased", async () => {
      const id = await start("mia")
      assert.equal(await finish("alice", id), 0)
      assert.equal(await finish("mia", id), 1)
      assert.equal(await finish("mia", id, "failed"), 0)
      const { rows } = await as("alice", "select created_by, status, record_count, finished_at is not null as finished from public.export_history where id = $1", [id])
      assert.deepEqual(rows, [{ created_by: u.mia, status: "completed", record_count: 3, finished: true }])
      assert.equal((await as("bob", "select 1 from public.export_history")).rows.length, 0)
      await fails(as("mia", "delete from public.export_history"), "42501")
    })
    it("can't be written for another organization or person", async () => {
      await fails(start("bob"), "42501")
      await fails(as("mia", "insert into public.export_history (organization_id, name, format, category, created_by) values ($1, 'x', 'csv', 'invoice', $2)", [org, u.alice]), "42501")
    })
  })

  describe("notifications", () => {
    it("tell the person who asked how processing ended, showing only the latest outcome", async () => {
      const doc = uuid()
      const path = `${org}/${u.mia}/${doc}/a.pdf`
      await storeFile(db, u.mia, path)
      await as("mia", "insert into public.documents (id, organization_id, uploaded_by, file_name, original_file_name, file_path, file_type, file_size) values ($1, $2, $3, 'a.pdf', 'a.pdf', $4, 'application/pdf', 1)", [doc, org, u.mia, path])
      const run = async (status) => {
        const job = (await server("insert into public.document_processing_jobs (document_id, organization_id, requested_by) values ($1, $2, $3) returning id", [doc, org, u.mia])).rows[0].id
        await server("update public.document_processing_jobs set job_status = $2 where id = $1", [job, status])
      }
      await run("failed")
      assert.deepEqual((await notes("mia", "failed")).map((n) => [n.subject_id, n.name]), [[doc, "a.pdf"]])
      await run("completed")
      assert.equal((await notes("mia", "failed")).length, 0)
      assert.equal((await notes("mia", "processed")).length, 1)
      assert.equal((await notes("alice", "processed")).length, 0)
      await as("mia", "update public.user_preferences set notify_processed = false")
      await run("completed")
      assert.equal((await notes("mia", "processed")).length, 0)
    })

    it("tell about validation problems and duplicates found by someone else, not your own edits", async () => {
      const fine = { invoice_number: "V-1", vendor_name: "Fern Ltd", invoice_date: "2026-05-01", due_date: "2026-05-31", total_amount: "10.00", currency: "USD" }
      const id = await save("mia", "invoice", fine)
      assert.equal((await notes("mia", "validation")).length, 0)
      await save("mia", "invoice", { ...fine, invoice_number: "V-2", due_date: "2026-04-01", total_amount: "31.00" })
      assert.equal((await notes("mia", "validation")).length, 0)
      const version = (await db.query("select updated_at::text as v from public.invoices where id = $1", [id])).rows[0].v
      await as("alice", "select public.save_record('invoice', $1, $2, $3, '{\"due_date\":\"2026-03-01\"}', null)", [id, org, version])
      assert.deepEqual((await notes("mia", "validation")).map((n) => [n.subject_id, n.kind, n.name]), [[id, "invoice", "V-1"]])
      await db.query("insert into public.duplicate_detection_results (organization_id, kind, record_id, match_record_id, match_type, match_score, matching_reasons) values ($1, 'invoice', $2, $3, 'similar', 60, '{total}')", [org, id, await save("alice", "invoice", { ...fine, invoice_number: "Z-9", vendor_name: "Other", total_amount: "77.00" })])
      assert.equal((await notes("mia", "duplicates")).length, 1)
    })

    it("list overdue invoices until they're paid, without repeating or unreading them", async () => {
      const id = await save("alice", "invoice", { invoice_number: "OD-1", vendor_name: "Moss", invoice_date: "2026-01-01", due_date: "2026-01-31", total_amount: "50.00", currency: "USD" })
      const refresh = (name, into = org) => as(name, "select public.refresh_notifications($1)", [into])
      const mine = async (name) => (await notes(name, "overdue")).filter((n) => n.subject_id === id)
      await refresh("adam")
      assert.equal((await mine("adam")).length, 1)
      assert.equal(await changed("adam", "update public.notifications set read_at = now()") > 0, true)
      await refresh("adam")
      assert.notEqual((await mine("adam"))[0].read_at, null)
      await as("alice", "select public.record_payment($1, $2, '50.00', '2026-02-01', '', '', false)", [id, uuid()])
      await refresh("adam")
      assert.equal((await mine("adam")).length, 0)
      await fails(refresh("bob"), "42501")
      await fails(runAs(db, { role: "anon" }, "select public.refresh_notifications($1)", [org]), "42501")
    })

    it("report password and role changes, and stay private and unforgeable", async () => {
      await db.query("update auth.users set encrypted_password = 'x' where id = $1", [u.mia])
      assert.equal((await notes("mia", "password_changed")).length, 1)
      await as("alice", "update public.organization_members set role = 'admin' where user_id = $1", [u.mia])
      assert.deepEqual((await notes("mia", "role_changed")).map((n) => n.name), ["admin"])
      assert.equal((await as("bob", "select 1 from public.notifications where user_id <> $1", [u.bob])).rows.length, 0)
      assert.equal(await changed("bob", "delete from public.notifications where user_id = $1", [u.mia]), 0)
      await fails(as("bob", "insert into public.notifications (user_id, organization_id, type, subject_id) values ($1, $2, 'failed', $1)", [u.mia, org]), "42501")
      await fails(as("bob", "select private.notify($1, $2, 'failed', $1, null, 'x')", [u.mia, org]), "42501")
      await fails(as("mia", "update public.notifications set name = 'x'"), "42501")
    })
  })

  it("records a deletion request with the server's time, and lets it be cancelled", async () => {
    await as("mia", "update public.profiles set deletion_requested_at = '2001-01-01' where id = $1", [u.mia])
    const at = async () => (await as("mia", "select deletion_requested_at as at from public.profiles")).rows[0].at
    assert.ok(Date.now() - new Date(await at()).getTime() < 60_000)
    assert.equal(await changed("bob", "update public.profiles set deletion_requested_at = now() where id = $1", [u.mia]), 0)
    await as("mia", "update public.profiles set deletion_requested_at = null where id = $1", [u.mia])
    assert.equal(await at(), null)
  })
})

describe("the whole schema", () => {
  it("has RLS everywhere, nothing for signed-out visitors, and a fixed search path in every privileged function", async () => {
    const db = await createDatabase()
    const list = async (sql) => (await db.query(sql)).rows.map((row) => row.name)
    assert.deepEqual(await list("select relname as name from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity"), [])
    assert.deepEqual(await list("select relname as name from pg_class where relnamespace = 'public'::regnamespace and relkind = 'v' and not coalesce(reloptions @> '{security_invoker=true}', false)"), [])
    assert.deepEqual(await list("select relname as name from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v') and has_any_column_privilege('anon', oid, 'select, insert, update')"), [])
    assert.deepEqual(await list("select proname as name from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace) and has_function_privilege('anon', oid, 'execute') and has_schema_privilege('anon', pronamespace, 'usage')"), [])
    assert.deepEqual(await list("select proname as name from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace) and prosecdef and not coalesce(array_to_string(proconfig, ',') like '%search_path=%', false)"), [])
    // Only what the assistant and the queue need is reserved for the server; no privileged function sits in the public schema.
    assert.deepEqual(await list("select proname as name from pg_proc where pronamespace = 'public'::regnamespace and prosecdef and has_function_privilege('authenticated', oid, 'execute')"), [])
  })
})
