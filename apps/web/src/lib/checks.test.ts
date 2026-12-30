import { describe, expect, it } from "vitest"
import { compareItems, compareRecords, describeReasons, fieldLabel } from "./checks"

const line = (description: string, total: string) => ({ description, quantity: "1.000000", unit_price: total, total })
const record = (values: Record<string, string | null>, items: ReturnType<typeof line>[] = []) => ({ values, items })

describe("comparing records", () => {
  it("marks only real differences", () => {
    const rows = compareRecords("invoice", record({ vendor_name: "Rowan  Ltd", total_amount: "10.5000", tax: null, invoice_date: "2026-11-03" }), record({ vendor_name: "ROWAN ltd", total_amount: "10.50", tax: "1.00", invoice_date: "2026-11-04" }))
    expect(rows.filter((row) => row.different).map((row) => row.key)).toEqual(["invoice_date", "tax"])
  })
  it("doesn't confuse 100 with 1", () => {
    expect(compareRecords("receipt", record({ total_amount: "100" }), record({ total_amount: "1" })).find((row) => row.key === "total_amount")!.different).toBe(true)
  })
  it("leaves out fields that say nothing about being the same", () => {
    expect(compareRecords("purchase_order", record({}), record({})).map((row) => row.key)).not.toContain("order_status")
  })
  it("pairs lines and shows ones that only one side has", () => {
    const result = compareItems(record({}, [line("Paper", "10.0000"), line("Ink", "5.0000")]), record({}, [line("paper", "10")]))
    expect(result.map((row) => [row.different, row.new === null])).toEqual([[false, false], [true, true]])
  })
})

it("explains a match in the words of its kind", () => {
  expect(describeReasons("purchase_order", ["number", "party_similar", "date_near", "unheard_of"])).toBe("Same order number, similar supplier name, dates within 3 days")
  expect(fieldLabel("invoice", "line_items")).toBe("Line items")
  expect(fieldLabel("invoice", "due_date")).toBe("Due date")
})
