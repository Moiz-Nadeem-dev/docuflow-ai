import { describe, expect, it } from "vitest"
import { createDemoDocuments } from "@/demo/data"
import { computeOverview } from "./analytics"
import { queryDocuments, type DocumentQuery } from "./document-query"

const now = new Date(2026, 11, 29, 15, 0)
const docs = createDemoDocuments(now)
const base: DocumentQuery = { search: "", type: "all", status: "all", sort: "newest", page: 1, pageSize: 10 }

describe("computeOverview", () => {
  const overview = computeOverview(docs, now)

  it("accounts for every document exactly once", () => {
    expect(overview.processed + overview.pending + overview.failed).toBe(docs.length)
    expect(overview.byType.reduce((n, t) => n + t.count, 0)).toBe(docs.length)
  })

  it("keeps currencies separate", () => {
    expect(overview.invoiceValue.map((v) => v.currency)).toEqual(["USD", "EUR"])
    expect(overview.invoiceValue[1]?.amount).toBe(12090)
  })

  it("sums without floating point drift", () => {
    const one = docs.find((d) => d.type === "invoice")!
    const result = computeOverview([{ ...one, amount: 0.1 }, { ...one, amount: 0.2 }], now)
    expect(result.invoiceValue[0]?.amount).toBe(0.3)
  })

  it("puts today in the last week and never counts a boundary day twice", () => {
    const one = docs.find((d) => d.status === "processed")!
    const at = (day: number) => computeOverview([{ ...one, processedAt: new Date(2026, 11, day, 0, 0) }], now).weekly
    expect(at(29).at(-1)?.count).toBe(1)
    expect(at(23).at(-1)?.count).toBe(1)
    expect(at(22).at(-2)?.count).toBe(1)
    expect(at(22).reduce((n, w) => n + w.count, 0)).toBe(1)
  })

  it("returns zeros for an empty account", () => {
    const empty = computeOverview([], now)
    expect(empty.total).toBe(0)
    expect(empty.invoiceValue).toEqual([])
    expect(empty.monthly).toHaveLength(6)
  })
})

describe("queryDocuments", () => {
  it("searches vendor, reference and file name without case", () => {
    expect(queryDocuments(docs, { ...base, search: "TW-3307" }).total).toBe(1)
    expect(queryDocuments(docs, { ...base, search: "fennel" }).total).toBe(5)
    expect(queryDocuments(docs, { ...base, search: "img_2291" }).total).toBe(1)
  })

  it("combines filters", () => {
    const result = queryDocuments(docs, { ...base, type: "invoice", status: "needs_review" })
    expect(result.items.map((d) => d.reference).sort()).toEqual(["FS-0211", "TW-3307"])
  })

  it("sorts missing amounts last in both directions", () => {
    for (const sort of ["highest", "lowest"] as const) {
      expect(queryDocuments(docs, { ...base, sort, pageSize: 100 }).items.at(-1)?.amount).toBeNull()
    }
  })

  it("clamps the page to the available range", () => {
    const result = queryDocuments(docs, { ...base, page: 99 })
    expect(result.page).toBe(result.pageCount)
    expect(result.items.length).toBeGreaterThan(0)
  })
})
