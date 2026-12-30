import { describe, expect, it } from "vitest"
import { activeFilters, dateBounds, DEFAULT_FILTERS, filterParams, parseFilters, searchCondition } from "./document-filters"
import { formatFileSize } from "./format"

describe("filters in the address bar", () => {
  it("survive a round trip and leave defaults out", () => {
    const filters = { ...DEFAULT_FILTERS, search: "a&b", status: "failed" as const, date: "custom" as const, from: "2026-01-02", page: 3, size: 25 }
    expect(parseFilters(new URLSearchParams(filterParams(filters)))).toEqual(filters)
    expect(filterParams(DEFAULT_FILTERS)).toEqual({})
  })
  it("ignore invalid values", () => {
    expect(parseFilters(new URLSearchParams("category=x&status=toString&sort=1&page=-2&size=9999&from=soon&date=__proto__"))).toEqual(DEFAULT_FILTERS)
  })
  it("are listed as removable chips", () => {
    expect(activeFilters(DEFAULT_FILTERS)).toEqual([])
    expect(activeFilters({ ...DEFAULT_FILTERS, category: "invoice", date: "custom", to: "2026-01-02" }).map((c) => c.label)).toEqual(["Invoice", "Until 2026-01-02"])
  })
})

describe("dateBounds", () => {
  const now = new Date(2026, 2, 3, 15)
  it("counts today as one of the days", () => {
    expect(dateBounds({ ...DEFAULT_FILTERS, date: "today" }, now).from).toEqual(new Date(2026, 2, 3))
    expect(dateBounds({ ...DEFAULT_FILTERS, date: "7d" }, now).from).toEqual(new Date(2026, 1, 25))
  })
  it("includes the whole last day of a custom range", () => {
    expect(dateBounds({ date: "custom", from: "2026-02-28", to: "2026-02-28" }, now)).toEqual({ from: new Date(2026, 1, 28), before: new Date(2026, 2, 1) })
  })
})

describe("searchCondition", () => {
  it("searches both names, and category and file type by word", () => {
    expect(searchCondition("  ")).toBeNull()
    expect(searchCondition("Invoices")).toBe('file_name.ilike."%invoices%",original_file_name.ilike."%invoices%",document_category.in.(invoice)')
    expect(searchCondition("order")).toContain("document_category.in.(purchase_order)")
    expect(searchCondition("pdf")).toContain('file_type.in.("application/pdf")')
  })
  it("treats wildcards, quotes and filter syntax as plain text", () => {
    expect(searchCondition("50%_x")).toContain('"%50\\\\%\\\\_x%"')
    expect(searchCondition('a",id.eq.1')).toContain('"%a\\",id.eq.1%"')
    expect(searchCondition("a*b")).toContain('"%a_b%"')
  })
})

it("formatFileSize picks a readable unit", () => {
  expect([0, 1023, 1024, 1048000, 1048576, 10485760, 2 ** 30].map(formatFileSize)).toEqual(["0 B", "1023 B", "1 KB", "1023 KB", "1.0 MB", "10.0 MB", "1.0 GB"])
})
