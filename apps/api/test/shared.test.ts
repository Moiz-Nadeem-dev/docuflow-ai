import { answerIsSupported, bucketsOf, findInsights, percentOf, periodRange, previousRange, resultsAsMarkdown, todayIn, unsupportedFigures, type AnalyticsReport, type ResultTable, type TotalsRow } from "@docuflow/shared"
import { describe, expect, it } from "vitest"

const table = (extra: Partial<ResultTable> = {}): ResultTable => ({
  title: "Invoices", scope: "Invoices, this month (Nov 1, 2026 to Nov 20, 2026)", columns: ["Number", "Currency", "Total"], notes: [],
  rows: [{ cells: ["BW-2041", "USD", "$1,240.50"], link: { ref: 1, kind: "invoice", id: "x", label: "BW-2041" } }, { cells: ["AM-7", "EUR", "€90.00"], link: null }], ...extra,
})

describe("periods", () => {
  it("has the right first and last day", () => {
    const of = (period: Parameters<typeof periodRange>[0], today: string) => Object.values(periodRange(period, today)!)
    expect(of("today", "2026-03-01")).toEqual(["2026-03-01", "2026-03-01"])
    expect(of("7d", "2026-03-01")).toEqual(["2026-02-23", "2026-03-01"])
    expect(of("30d", "2026-01-05")).toEqual(["2025-12-07", "2026-01-05"])
    expect(of("month", "2026-03-31")).toEqual(["2026-03-01", "2026-03-31"])
    expect(of("last_month", "2026-01-31")).toEqual(["2025-12-01", "2025-12-31"])
    expect(of("last_month", "2028-03-31")).toEqual(["2028-02-01", "2028-02-29"])
    expect(of("year", "2026-03-31")).toEqual(["2026-01-01", "2026-03-31"])
  })
  it("accepts only usable custom ranges", () => {
    const custom = (from: string | null, to: string | null) => periodRange("custom", "2026-01-01", { from, to })
    expect(custom("2026-02-01", "2026-02-28")).toEqual({ from: "2026-02-01", to: "2026-02-28" })
    for (const [from, to] of [["2026-02-30", "2026-03-01"], ["2026-03-02", "2026-03-01"], [null, "2026-03-01"], ["0001-01-01", "2026-01-01"], ["x", "y"]] as const) expect(custom(from, to)).toBeNull()
  })
  it("compares matching stretches of time", () => {
    const before = (from: string, to: string) => Object.values(previousRange({ from, to }))
    expect(before("2026-11-01", "2026-11-20")).toEqual(["2026-10-01", "2026-10-20"])
    expect(before("2026-03-01", "2026-03-31")).toEqual(["2026-02-01", "2026-02-28"])
    expect(before("2026-02-01", "2026-02-28")).toEqual(["2026-01-01", "2026-01-31"])
    expect(before("2026-03-01", "2026-03-30")).toEqual(["2026-02-01", "2026-02-28"])
    expect(before("2026-01-01", "2026-06-10")).toEqual(["2025-01-01", "2025-06-10"])
    expect(before("2026-11-14", "2026-11-20")).toEqual(["2026-11-07", "2026-11-13"])
  })
  it("knows today in someone's own time zone", () => {
    const now = new Date("2026-11-30T21:00:00Z")
    expect([todayIn("Asia/Karachi", now), todayIn("America/New_York", now), todayIn("Not/AZone", now)]).toEqual(["2026-12-01", "2026-11-30", "2026-11-30"])
  })
  it("lists empty days, months and years too", () => {
    expect(bucketsOf({ from: "2026-11-29", to: "2026-12-01" }, "day")).toEqual(["2026-11-29", "2026-11-30", "2026-12-01"])
    expect(bucketsOf({ from: "2025-11-15", to: "2026-01-02" }, "month")).toEqual(["2025-11", "2025-12", "2026-01"])
    expect(bucketsOf({ from: "2024-05-01", to: "2026-01-02" }, "year")).toEqual(["2024", "2025", "2026"])
  })
})

it("rounds percentages from exact amounts", () => {
  expect([percentOf("1", "3"), percentOf("0.125", "1"), percentOf("-0.125", "1"), percentOf("5", "0"), percentOf("999999999999.99", "999999999999.99")]).toEqual([33, 13, -13, null, 100])
})

describe("checking an answer's figures", () => {
  it("accepts figures, dates and links from the results, however they're written", () => {
    for (const text of ["You have 2 invoices: [BW-2041](#1) for **$1,240.50** and AM-7 for €90.", "Two invoices.\n\n1. BW-2041: $1240.50\n2. AM-7: €90.00", "Covers Nov 1 to Nov 20, 2026."]) expect(answerIsSupported(text, [table()]), text).toBe(true)
  })
  it("catches invented, rounded, added-up and wrongly labeled ones", () => {
    for (const text of ["The total is $1,330.50.", "About $1,240.", "You have 3 invoices.", "Eight invoices.", "BW-2041 is £1,240.50.", "That's up 12%."]) expect(answerIsSupported(text, [table()]), text).toBe(false)
  })
  it("lets an answer repeat how many were asked for, but not a claim in the question", () => {
    expect(answerIsSupported("Only 2 of the latest 5 exist.", [table()], "Show the latest five invoices")).toBe(true)
    expect(answerIsSupported("Yes, you owe $9,999.", [table()], "Do we owe $9,999?")).toBe(false)
  })
  it("names what's unsupported", () => expect(unsupportedFigures("Pay 10.00 or 12", "10")).toEqual(["12"]))
})

it("shows results as a table that names can't break out of", () => {
  const text = resultsAsMarkdown([table({ rows: [{ cells: ["a|b [x](http://evil.test)\n# hi", "USD", null], link: null }], notes: ["1 duplicate left out."] }), table({ title: "Empty", rows: [] })])
  expect(text).toContain("| a\\|b \\[x\\](http://evil.test) # hi | USD |  |")
  expect(text).toContain("1 duplicate left out.")
  expect(text).toContain("**Empty**\n\nNothing found.")
})

describe("insights", () => {
  const row = (extra: Partial<TotalsRow>): TotalsRow => ({ currency: "USD", label: null, records: 1, total: "0", paid: "0", outstanding: "0", overdue: 0, overdue_amount: "0", duplicates: 0, cancelled: 0, without_amount: 0, ...extra })
  const report = (extra: Partial<AnalyticsReport> = {}): AnalyticsReport => ({
    bucket: "month", invoices: [], invoice_trend: [], receipts: [], orders: [], expenses: [], expense_trend: [], payments: [], vendors: [], largest_expenses: [], overdue_invoices: [], undated: 0,
    documents: { documents: 0, processed: 0, needs_review: 0, failed: 0, not_processed: 0, by_category: {}, invalid: 0, possible_duplicates: 0, finished_jobs: 0, failed_jobs: 0, average_seconds: null }, ...extra,
  })
  const range = { from: "2026-11-01", to: "2026-11-30" }
  const before = { from: "2026-10-01", to: "2026-10-31" }
  const find = (now: AnalyticsReport, then: AnalyticsReport | null = report()) => findInsights(now, then, range, before, "USD")

  it("says nothing when there's nothing to say", () => expect(find(report())).toEqual([]))
  it("compares exact totals in one currency only", () => {
    const now = report({ expenses: [row({ label: "travel", records: 2, total: "60.10" }), row({ label: "software", total: "59.90" }), row({ currency: "EUR", total: "9999" })] })
    const [finding] = find(now, report({ expenses: [row({ records: 3, total: "100" }), row({ currency: "EUR", total: "1" })] }))
    expect(finding).toMatchObject({ code: "expense_change", title: "Expenses went up 20%", period: "Nov 1, 2026 to Nov 30, 2026", fact: "Expenses came to $120.00, up 20% from $100.00 in Oct 1, 2026 to Oct 31, 2026." })
  })
  it("draws no conclusion from too little", () => {
    const codes = (now: AnalyticsReport, then: AnalyticsReport | null = report()) => find(now, then).map(({ code }) => code)
    const spent = (records: number, total: string) => report({ expenses: [row({ records, total })] })
    expect(codes(spent(3, "105"), spent(3, "100"))).toEqual([])
    expect(codes(spent(2, "900"), spent(3, "100"))).toEqual([])
    expect(codes(spent(3, "900"), spent(2, "100"))).toEqual([])
    expect(codes(report({ expenses: [row({ total: "105" })] }))).toEqual([])
    const paid = (settled: number, average_days: number) => report({ payments: [{ currency: "USD", settled, on_time: 0, late: settled, average_days }] })
    expect(codes(paid(2, 40), paid(2, 10))).toEqual([])
    expect(codes(paid(3, 40), paid(3, 10))).toEqual(["slower_payments"])
    const vendor = (vendors: number) => report({ invoices: [row({ records: 3, total: "10" })], vendors: [{ currency: "USD", label: "A & B", records: 1, total: "10", paid: "0", outstanding: "10", vendors }] })
    expect(codes(vendor(1))).toEqual([])
    expect(find(vendor(2))[0]!.links[0]!.to).toBe("/invoices?party=A+%26+B")
  })
  it("states overdue invoices and problem documents with their figures", () => {
    const base = report()
    const found = find(report({ invoices: [row({ label: "overdue", records: 2, total: "50", outstanding: "30", overdue: 2, overdue_amount: "30" })], documents: { ...base.documents, documents: 9, needs_review: 2, failed: 1, possible_duplicates: 1 } }))
    expect(found.map(({ code }) => code)).toEqual(["overdue", "documents_to_check", "failed_documents", "duplicates"])
    expect(found[0]!.fact).toBe("Of 2 invoices in USD, 2 are past the due date, with $30.00 still to pay.")
    expect(found.every(({ figures, action }) => figures.length > 0 && action !== "")).toBe(true)
  })
})
