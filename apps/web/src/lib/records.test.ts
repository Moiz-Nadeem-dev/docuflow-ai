import { describe, expect, it } from "vitest"
import { add, amountInput, compare, differs, formatAmount, leadCurrency, multiply, parseAmount, subtract } from "./money"
import { findDiscrepancies, lineTotalMismatch } from "./record-checks"
import { activeRecordFilters, DEFAULT_RECORD_FILTERS, dayRange, parseRecordFilters, recordFilterParams, recordSearchPattern } from "./record-filters"

describe("money", () => {
  it("adds and subtracts exactly", () => {
    expect(add("0.1", "0.2")).toBe("0.3")
    expect(subtract("100.10", "33.37")).toBe("66.73")
    expect(subtract("1", "1.5")).toBe("-0.5")
    expect(add("99999999999999.9999", "0.0001")).toBe("100000000000000")
    expect(compare("10", "9.99")).toBe(1)
  })
  it("multiplies and rounds to the cent", () => {
    expect(multiply("3", "9.99")).toBe("29.97")
    expect(multiply("1.5", "0.33")).toBe("0.5")
    expect(multiply("-1.5", "0.33")).toBe("-0.5")
    expect(multiply("1.005", "1")).toBe("1.01")
  })
  it("allows a cent of rounding", () => {
    expect(differs("10.00", "10.01")).toBe(false)
    expect(differs("10.00", "10.02")).toBe(true)
  })
  it("reads what people type", () => {
    expect(parseAmount(" 1,234.50 ")).toBe("1234.5")
    expect(parseAmount("007")).toBe("7")
    expect(parseAmount("0.00")).toBe("0")
    for (const bad of ["", "abc", "1.234,50", "1,23", "-5", "1e5", "1.23456", ".5", "1234567890123"]) expect(parseAmount(bad)).toBeNull()
    expect(parseAmount("-5", { negative: true })).toBe("-5")
  })
  it("shows every digit, with the currency's own decimals", () => {
    expect(formatAmount("108.2500", "USD")).toBe("$108.25")
    expect(formatAmount("0.1250", "USD")).toBe("$0.125")
    expect(formatAmount("5000", "JPY")).toBe("¥5,000")
    expect(formatAmount("5000", "JPY", true)).toBe("5,000")
    expect(formatAmount("12345678901234.5600", null)).toBe("12,345,678,901,234.56")
    expect(amountInput("108.2500")).toBe("108.25")
    expect(amountInput("2.000000", 0)).toBe("2")
    expect(amountInput(null)).toBe("")
  })
  it("leads with the preferred currency only if it's used", () => {
    const rows = [{ currency: "EUR", n: 2 }, { currency: "GBP", n: 5 }, { currency: null, n: 9 }]
    expect(leadCurrency(rows, "EUR", (r) => r.n)).toBe("EUR")
    expect(leadCurrency(rows, "USD", (r) => r.n)).toBe("GBP")
    expect(leadCurrency([], "USD", () => 0)).toBe("USD")
  })
})

describe("record checks", () => {
  const item = { description: "Paper", quantity: "2", unit_price: "50", total: "100" }
  const fields = { currency: "USD", subtotal: "100", tax: "8.25", discount: "", total_amount: "108.25", invoice_date: "2026-01-02", due_date: "2026-02-02" }
  it("is quiet when everything adds up", () => expect(findDiscrepancies("invoice", fields, [item])).toEqual([]))
  it("points out what doesn't", () => {
    expect(findDiscrepancies("invoice", { ...fields, total_amount: "118.25" }, [])[0]).toBe("Subtotal plus tax is 108.25, but the total is 118.25.")
    expect(findDiscrepancies("invoice", { ...fields, discount: "8.25", total_amount: "100" }, [])).toEqual([])
    expect(findDiscrepancies("invoice", fields, [{ ...item, total: "90" }])).toHaveLength(2)
    expect(findDiscrepancies("invoice", { ...fields, due_date: "2026-01-01", currency: "" }, [])).toHaveLength(2)
  })
  it("works out a line's total", () => {
    expect(lineTotalMismatch(item)).toBeNull()
    expect(lineTotalMismatch({ ...item, total: "" })).toBe("100")
    expect(lineTotalMismatch({ ...item, quantity: "" })).toBeNull()
  })
})

describe("record filters", () => {
  it("survive a trip through the address bar", () => {
    const filters = { ...DEFAULT_RECORD_FILTERS, search: "birch", state: "overdue", party: "Birch & Co", currency: "EUR", due: "next7" as const, min: "10", sort: "due" as const, page: 3 }
    expect(parseRecordFilters("invoice", new URLSearchParams(recordFilterParams(filters)))).toEqual(filters)
    expect(recordFilterParams(DEFAULT_RECORD_FILTERS)).toEqual({})
  })
  it("ignore values that don't fit the kind", () => {
    const params = new URLSearchParams("state=overdue&due=past&sort=due&min=-4&from=2026-13-45&page=-1&size=7&currency=x")
    expect(parseRecordFilters("receipt", params)).toEqual(DEFAULT_RECORD_FILTERS)
  })
  it("turn presets into days", () => {
    const now = new Date(2026, 0, 15)
    expect(dayRange("7d", "", "", now)).toEqual({ from: "2026-01-09", to: "2026-01-15" })
    expect(dayRange("last_month", "", "", now)).toEqual({ from: "2025-12-01", to: "2025-12-31" })
    expect(dayRange("month", "", "", now)).toEqual({ from: "2026-01-01", to: "2026-01-31" })
    expect(dayRange("past", "", "", now)).toEqual({ from: null, to: "2026-01-14" })
    expect(dayRange("custom", "2026-01-01", "", now)).toEqual({ from: "2026-01-01", to: null })
  })
  it("escape searches and read amounts", () => {
    expect(recordSearchPattern("1,234.50")).toBe("%1234.50%")
    expect(recordSearchPattern("50%_*")).toBe("%50\\%\\__%")
    expect(recordSearchPattern("  ")).toBeNull()
  })
  it("name each active filter", () => {
    const chips = activeRecordFilters("invoice", { ...DEFAULT_RECORD_FILTERS, state: "paid", date: "custom", from: "2026-01-01", max: "50" })
    expect(chips.map((chip) => chip.label)).toEqual(["Paid", "Invoice date from 2026-01-01", "Amount until 50"])
  })
})
