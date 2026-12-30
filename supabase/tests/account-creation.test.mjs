import assert from "node:assert/strict"
import { before, describe, it } from "node:test"
import { createDatabase, runAs, signUp } from "./harness.mjs"

describe("account creation", () => {
  let db
  before(async () => {
    db = await createDatabase()
  })

  it("creates a profile, organization, owner membership and preferences", async () => {
    const id = await signUp(db, "ada@example.test", { full_name: "  Ada Byron " })
    const { rows } = await db.query(
      `select p.full_name, p.email, o.name, o.slug, m.role, u.theme, u.default_currency
       from public.profiles p
       join public.organizations o on o.owner_id = p.id
       join public.organization_members m on m.organization_id = o.id and m.user_id = p.id
       join public.user_preferences u on u.user_id = p.id
       where p.id = $1`,
      [id],
    )
    assert.equal(rows.length, 1)
    const { slug, ...rest } = rows[0]
    assert.deepEqual(rest, {
      full_name: "Ada Byron",
      email: "ada@example.test",
      name: "Ada Byron's workspace",
      role: "owner",
      theme: null,
      default_currency: null,
    })
    assert.match(slug, /^ada-byron-[0-9a-f]{12}$/)
  })

  it("copes with missing, non-Latin, oversized and hostile names", async () => {
    const names = [undefined, "", "محمد علی", "x".repeat(5000), "'); drop table public.profiles; --", "---"]
    for (const [i, full_name] of names.entries()) {
      const id = await signUp(db, `name${i}@example.test`, { full_name })
      const { rows } = await db.query("select full_name from public.profiles where id = $1", [id])
      assert.ok(rows[0].full_name.length >= 1 && rows[0].full_name.length <= 100)
    }
  })

  it("gives two people with the same name different slugs", async () => {
    await signUp(db, "sam1@example.test", { full_name: "Sam Lee" })
    await signUp(db, "sam2@example.test", { full_name: "Sam Lee" })
    const { rows } = await db.query("select distinct slug from public.organizations where slug like 'sam-lee-%'")
    assert.equal(rows.length, 2)
  })

  it("leaves nothing behind when any step fails", async () => {
    await db.exec("alter table public.user_preferences add constraint force_failure check (page_size <> 10) not valid")
    await assert.rejects(signUp(db, "partial@example.test", { full_name: "Partial" }))
    await db.exec("alter table public.user_preferences drop constraint force_failure")
    const { rows } = await db.query(
      `select (select count(*)::int from auth.users where email = 'partial@example.test') as users,
              (select count(*)::int from public.profiles where email = 'partial@example.test') as profiles,
              (select count(*)::int from public.organizations where name like 'Partial%') as organizations`,
    )
    assert.deepEqual(rows[0], { users: 0, profiles: 0, organizations: 0 })
  })

  it("keeps the profile email in step with the sign-in email", async () => {
    const id = await signUp(db, "old@example.test", { full_name: "Mover" })
    await runAs(db, { role: "supabase_auth_admin" }, "update auth.users set email = 'new@example.test' where id = $1", [id])
    const { rows } = await db.query("select email from public.profiles where id = $1", [id])
    assert.equal(rows[0].email, "new@example.test")
  })

  it("refuses to delete a user who still owns an organization", async () => {
    const id = await signUp(db, "owner@example.test", { full_name: "Owner" })
    await assert.rejects(db.query("delete from auth.users where id = $1", [id]), /violates/)
    await db.query("delete from public.organizations where owner_id = $1", [id])
    await db.query("delete from auth.users where id = $1", [id])
    const { rows } = await db.query("select count(*)::int as n from public.profiles where id = $1", [id])
    assert.equal(rows[0].n, 0)
  })
})
