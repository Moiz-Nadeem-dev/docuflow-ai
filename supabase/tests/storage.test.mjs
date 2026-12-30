import assert from "node:assert/strict"
import { before, describe, it } from "node:test"
import { createDatabase, runAs, signUp, storeFile } from "./harness.mjs"

describe("document storage", () => {
  let db
  // Alice owns an organization with Adam (admin), Mia and Max (members). Bob is an outsider.
  const u = {}
  const org = {}

  const as = (name, sql, params) => runAs(db, { userId: u[name] }, sql, params)
  const denied = (promise) => assert.rejects(promise, /permission denied|row-level security|cannot delete/)
  const affects = async (n, promise) => assert.equal((await promise).affectedRows, n)
  const pathFor = (name, { organization = org.alice, id = crypto.randomUUID(), file = "a.pdf" } = {}) => ({ id, path: `${organization}/${u[name]}/${id}/${file}` })

  const addRecord = (name, { id, path }, { organization = org.alice, size = 1, type = "image/png", display = "Invoice.pdf" } = {}) =>
    as(
      name,
      `insert into public.documents (id, organization_id, uploaded_by, file_name, original_file_name, file_path, file_type, file_size)
       values ($1, $2, $3, $4, 'Invoice.pdf', $5, $6, $7) returning *`,
      [id, organization, u[name], display, path, type, size],
    )
  const upload = async (name, options) => {
    const file = pathFor(name, options)
    await storeFile(db, u[name], file.path)
    return (await addRecord(name, file, options)).rows[0]
  }
  const mark = (name, id) => as(name, "update public.documents set deletion_requested_at = now() where id = $1", [id])
  const removeFile = (name, path) => as(name, "delete from storage.objects where name = $1", [path])
  const removeRecord = (name, id) => as(name, "delete from public.documents where id = $1", [id])
  const actions = async (id) =>
    (await db.query("select action from public.activity_logs where document_id = $1 or details ->> 'document_id' = $1::text order by created_at", [id])).rows.map((r) => r.action)

  before(async () => {
    db = await createDatabase()
    for (const name of ["alice", "bob", "adam", "mia", "max"]) u[name] = await signUp(db, `${name}@example.test`, { full_name: name })
    for (const name of ["alice", "bob"]) org[name] = (await db.query("select id from public.organizations where owner_id = $1", [u[name]])).rows[0].id
    for (const [name, role] of [["adam", "admin"], ["mia", "member"], ["max", "member"]]) {
      await db.query("insert into public.organization_members (organization_id, user_id, role) values ($1, $2, $3)", [org.alice, u[name], role])
    }
  })

  it("the bucket is private, with size and type limits", async () => {
    const { rows } = await db.query("select public, file_size_limit::int as max, allowed_mime_types as types from storage.buckets where id = 'docuflow-documents'")
    assert.deepEqual(rows, [{ public: false, max: 10485760, types: ["application/pdf", "image/png", "image/jpeg", "image/webp"] }])
  })

  it("uploads go only to your own folder in your own organization", async () => {
    await storeFile(db, u.mia, pathFor("mia").path)
    await denied(storeFile(db, u.bob, pathFor("bob", { organization: org.alice }).path))
    await denied(storeFile(db, u.mia, pathFor("alice").path))
    await denied(storeFile(db, null, pathFor("alice").path, { role: "anon" }))
  })

  it("odd paths and file types are refused", async () => {
    for (const file of ["../a.pdf", "a.exe", "a.svg", ".pdf", "a b.pdf", "x/y.pdf", "a.pdf.html"]) await denied(storeFile(db, u.mia, pathFor("mia", { file }).path))
    await denied(storeFile(db, u.mia, "a.pdf"))
    await denied(storeFile(db, u.mia, `not-a-uuid/${u.mia}/x/a.pdf`))
  })

  it("files are visible to the organization only, and never replaceable", async () => {
    const { file_path } = await upload("mia")
    const see = async (name) => (await as(name, "select 1 from storage.objects where name = $1", [file_path])).rows.length
    assert.deepEqual([await see("alice"), await see("mia"), await see("max"), await see("bob")], [1, 1, 1, 0])
    assert.equal((await runAs(db, { role: "anon" }, "select 1 from storage.objects")).rows.length, 0)
    await affects(0, as("mia", "update storage.objects set metadata = '{}' where name = $1", [file_path]))
  })

  it("a removed member loses access to files", async () => {
    const { file_path } = await upload("alice")
    await db.query("delete from public.organization_members where user_id = $1", [u.max])
    assert.equal((await as("max", "select 1 from storage.objects where name = $1", [file_path])).rows.length, 0)
    await db.query("insert into public.organization_members (organization_id, user_id) values ($1, $2)", [org.alice, u.max])
  })

  it("a record needs its file, and takes size and type from storage", async () => {
    await assert.rejects(addRecord("mia", pathFor("mia")), /not found/)
    const row = await upload("mia", { size: 5, type: "image/webp" })
    assert.equal(Number(row.file_size), 1000)
    assert.equal(row.file_type, "application/pdf")
    assert.equal(row.processing_status, "uploaded")
  })

  it("a record can't point at someone else's file", async () => {
    const mias = pathFor("mia")
    await storeFile(db, u.mia, mias.path)
    await assert.rejects(addRecord("alice", mias), /organization\/user\/document/)
    await assert.rejects(addRecord("bob", mias, { organization: org.bob }), /organization\/user\/document/)
  })

  it("names can't be blank or hold control characters, and renaming keeps the original", async () => {
    const { id } = await upload("mia")
    for (const name of ["", "   ", "a\nb"]) await assert.rejects(as("mia", "update public.documents set file_name = $1 where id = $2", [name, id]), /check constraint/)
    await affects(1, as("mia", "update public.documents set file_name = 'Renamed' where id = $1", [id]))
    await denied(as("mia", "update public.documents set original_file_name = 'x' where id = $1", [id]))
    const { rows } = await as("mia", "select file_name, original_file_name from public.documents where id = $1", [id])
    assert.deepEqual(rows, [{ file_name: "Renamed", original_file_name: "Invoice.pdf" }])
  })

  it("only the uploader, an admin or the owner can start a deletion", async () => {
    const doc = await upload("mia")
    await denied(mark("max", doc.id))
    await affects(0, mark("bob", doc.id))
    await affects(1, mark("mia", doc.id))
    await affects(1, mark("adam", (await upload("mia")).id))
  })

  it("a deletion can't be undone or backdated", async () => {
    const { id } = await upload("mia")
    await as("mia", "update public.documents set deletion_requested_at = '2001-01-01' where id = $1", [id])
    await as("mia", "update public.documents set deletion_requested_at = null where id = $1", [id])
    const { rows } = await db.query("select deletion_requested_at > now() - interval '1 minute' as recent from public.documents where id = $1", [id])
    assert.equal(rows[0].recent, true)
  })

  it("files and records only go in the safe order", async () => {
    const { id, file_path } = await upload("mia")
    await affects(0, removeFile("mia", file_path))
    await assert.rejects(removeRecord("mia", id), /must be removed first/)
    await mark("mia", id)
    await affects(0, removeFile("max", file_path))
    await affects(0, removeFile("bob", file_path))
    await affects(1, removeFile("mia", file_path))
    await affects(1, removeRecord("mia", id))
    // Repeating an interrupted deletion does no harm.
    await affects(0, removeFile("mia", file_path))
    await affects(0, removeRecord("mia", id))
  })

  it("abandoned uploads are listed for their owner after an hour and can be removed", async () => {
    const old = pathFor("mia")
    const fresh = pathFor("mia")
    for (const { path } of [old, fresh]) await storeFile(db, u.mia, path)
    await db.query("update storage.objects set created_at = now() - interval '2 hours' where name = $1 or name = $2", [old.path, (await upload("mia")).file_path])
    const list = async (name) => (await as(name, "select * from public.orphaned_uploads() as name")).rows.map((r) => r.name)
    assert.deepEqual(await list("mia"), [old.path])
    assert.deepEqual(await list("alice"), [])
    await affects(0, removeFile("alice", old.path))
    await affects(1, removeFile("mia", old.path))
  })

  it("every change is logged with who did it", async () => {
    const { id, file_path } = await upload("mia")
    await as("alice", "update public.documents set file_name = 'B', document_category = 'invoice' where id = $1", [id])
    await as("alice", "select public.log_document_download($1)", [id])
    await as("bob", "select public.log_document_download($1)", [id])
    assert.deepEqual((await actions(id)).sort(), ["document.category_changed", "document.downloaded", "document.renamed", "document.uploaded"])
    const who = await db.query("select user_id from public.activity_logs where document_id = $1 and action = 'document.renamed'", [id])
    assert.equal(who.rows[0].user_id, u.alice)
    await mark("mia", id)
    await removeFile("mia", file_path)
    await removeRecord("mia", id)
    assert.deepEqual(await actions(id), ["document.deleted"])
  })

  it("counts and names cover the caller's organization only", async () => {
    const total = async (name) => (await as(name, "select coalesce(sum(documents), 0)::int as n from public.document_counts($1)", [org.alice])).rows[0].n
    const live = (await db.query("select count(*)::int as n from public.documents where organization_id = $1 and deletion_requested_at is null", [org.alice])).rows[0].n
    assert.ok(live > 0)
    assert.equal(await total("alice"), live)
    assert.equal(await total("bob"), 0)
    const people = async (name) => (await as(name, "select full_name from public.organization_people($1) order by 1", [org.alice])).rows.map((r) => r.full_name)
    assert.deepEqual(await people("mia"), ["adam", "alice", "max", "mia"])
    assert.deepEqual(await people("bob"), [])
  })

  it("one organization can't fill the shared storage", async () => {
    const own = (await as("bob", "select organization_id from public.organization_members where user_id = $1", [u.bob])).rows[0].organization_id
    const upload = (size) => storeFile(db, u.bob, pathFor("bob", { organization: own }).path, { size })
    const limit = 200 * 1024 * 1024
    await upload(limit - 1)
    await upload(1)
    await denied(upload(1))
    // Others aren't affected, and an outsider learns nothing.
    await storeFile(db, u.mia, pathFor("mia").path, { size: 1 })
    const room = async (name, organization) => (await as(name, "select private.has_storage_room($1) as ok", [organization])).rows[0].ok
    assert.equal(await room("bob", own), false)
    assert.equal(await room("alice", own), true)
    assert.equal(await room("bob", org.alice), true)
    await denied(runAs(db, { role: "anon" }, "select private.has_storage_room($1)", [own]))
  })

  it("signed-out visitors can't call any function", async () => {
    for (const call of ["document_counts(gen_random_uuid())", "organization_people(gen_random_uuid())", "orphaned_uploads()", "log_document_download(gen_random_uuid())"]) {
      await denied(runAs(db, { role: "anon" }, `select * from public.${call}`))
    }
    await denied(as("bob", "select private.log_document_activity()"))
  })
})
