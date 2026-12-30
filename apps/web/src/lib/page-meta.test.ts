import { expect, it } from "vitest"
import { pageMeta } from "./page-meta"
import { RECORDS } from "./records"

it("lists only public pages", () => {
  for (const path of ["/", "/demo/", "/privacy", "/terms"]) expect(pageMeta(path).description).toBeTruthy()
  for (const path of ["/dashboard", "/invoices/abc", "/login", "/settings/profile", "/nope", "/constructor"]) expect(pageMeta(path).description).toBeNull()
})

it("names every page", () => {
  expect(pageMeta("/").title).toMatch(/^DocuFlow AI/)
  expect(pageMeta("/invoices/abc").title).toBe("Invoices | DocuFlow AI")
  expect(pageMeta("/constructor").title).toBe("Page not found | DocuFlow AI")
  for (const { path } of Object.values(RECORDS)) expect(pageMeta(path).title).not.toContain("not found")
})
