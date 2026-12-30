import { answerJsonSchema, InvalidAnswer, readAnswer, submissionSchema } from "@docuflow/shared"
import { describe, expect, it } from "vitest"

const INVOICE_TEXT = `HARBORLINE FREIGHT CO.  billing@harborline.example
INVOICE  No. HF-2041   Date: March 4, 2026   Due 03/04/2026
Bill to: Copper Kettle Cafe
Pallet delivery   2   $600.25   $1,200.50
Subtotal $1,200.50  Tax $96.04  Total $1,296.54`

const answer = (data: unknown, extra: object = {}) =>
  JSON.stringify({ classification: { document_type: "invoice", confidence: 0.97, reason: "Has an invoice number." }, data, uncertain_fields: [], ...extra })
const good = {
  document_type: "invoice", invoice_number: "HF-2041", invoice_date: "2026-03-04", due_date: null, vendor_name: "Harborline Freight Co.", vendor_address: null,
  vendor_email: "billing@harborline.example", customer_name: "Copper Kettle Cafe", customer_address: null, currency: "$", subtotal: 1200.5, tax: 96.04, discount: null,
  total_amount: 1296.54, payment_status: null, line_items: [{ description: "Pallet delivery", quantity: 2, unit_price: 600.25, total: 1200.5 }],
}
const read = (raw: string, text = INVOICE_TEXT, chosenType: "receipt" | "invoice" | null = null, confidence: number | null = null) =>
  readAnswer(raw, { chosenType, pages: [{ text, source: "pdf", confidence }] })

describe("readAnswer", () => {
  it("accepts a complete answer that matches the document", () => {
    const result = read(answer(good))
    expect(result).toMatchObject({ type: "invoice", detected: "invoice", warnings: [], needsReview: false })
    expect(result.data).toEqual(good)
  })
  it("treats fields left out as missing, and drops ones it doesn't know", () => {
    const { invoice_number, ...rest } = good
    expect(invoice_number).toBeTruthy()
    const result = read(answer({ ...rest, is_admin: true, line_items: [{ description: "Pallet delivery", note: "x" }] }))
    expect(result.data).toMatchObject({ invoice_number: null, line_items: [{ description: "Pallet delivery", quantity: null, unit_price: null, total: null }] })
    expect(result.data).not.toHaveProperty("is_admin")
    expect(result.warnings).toEqual([{ code: "missing", field: "invoice_number" }])
    expect(result.needsReview).toBe(true)
  })
  it("flags values that aren't in the document, without changing them", () => {
    const result = read(answer({ ...good, invoice_number: "INV-0001", total_amount: 1300, invoice_date: "2025-12-25", line_items: [{ description: "Pallet delivery", quantity: 7, unit_price: null, total: null }] }))
    expect(result.data).toMatchObject({ invoice_number: "INV-0001", total_amount: 1300 })
    expect(result.warnings.map((w) => `${w.code}:${w.field}`)).toEqual(["not_in_text:invoice_number", "not_in_text:invoice_date", "not_in_text:total_amount", "not_in_text:line_items"])
  })
  it("finds European and spaced amounts, and compact dates", () => {
    const text = "Rechnung 77 Kunde A Datum 20260331 Netto 1.234,50 Steuer 1 000,25 Gesamt 12.345.678,90 EUR Verkäufer Müller GmbH"
    const result = read(answer({ ...good, invoice_number: "77", invoice_date: "2026-03-31", vendor_name: "Müller GmbH", vendor_email: null, customer_name: null, currency: "EUR", subtotal: 1234.5, tax: 1000.25, total_amount: 12345678.9, line_items: [] }), text)
    expect(result.warnings).toEqual([])
  })
  it("reports uncertain fields once, and ignores made-up names", () => {
    expect(read(answer(good, { uncertain_fields: ["due_date", "line_items[0].total", "line_items.1", "password"] })).warnings).toEqual([
      { code: "uncertain", field: "due_date" },
      { code: "uncertain", field: "line_items" },
    ])
  })
  it("low confidence and poor scans need review", () => {
    const low = answer(good, { classification: { document_type: "invoice", confidence: 0.4, reason: "" } })
    expect(read(low, INVOICE_TEXT, null, 55).warnings.map((w) => w.code)).toEqual(["low_confidence", "low_scan_quality"])
  })
  it("an unknown document saves no data", () => {
    const raw = JSON.stringify({ classification: { document_type: "unknown", confidence: 0.2, reason: "Too short." }, data: null })
    expect(read(raw)).toMatchObject({ type: "unknown", data: {}, needsReview: true })
  })
  it("a chosen category wins, and a disagreement is flagged", () => {
    const receipt = { document_type: "receipt", merchant_name: "Harborline Freight Co.", receipt_number: null, receipt_date: "2026-03-04", currency: "$", subtotal: null, tax: null, total_amount: 1296.54, payment_method: null, items: [] }
    expect(read(answer(receipt), INVOICE_TEXT, "receipt")).toMatchObject({ type: "receipt", detected: "invoice", warnings: [{ code: "type_mismatch", field: null }] })
    expect(() => read(answer(good), INVOICE_TEXT, "receipt")).toThrow(InvalidAnswer)
  })
  it.each([
    ["not JSON", "Here is your data: {"],
    ["an empty object", "{}"],
    ["an array", "[]"],
    ["no data", answer(null)],
    ["an amount as text", answer({ ...good, total_amount: "1,296.54" })],
    ["an impossible date", answer({ ...good, invoice_date: "2026-02-30" })],
    ["a date in another format", answer({ ...good, invoice_date: "03/04/2026" })],
    ["line items that aren't a list", answer({ ...good, line_items: "none" })],
    ["data for another type", answer({ ...good, document_type: "receipt" })],
    ["an unlisted type", answer(good, { classification: { document_type: "contract", confidence: 1, reason: "" } })],
    ["confidence above 1", answer(good, { classification: { document_type: "invoice", confidence: 97, reason: "" } })],
  ])("refuses %s", (_, raw) => {
    expect(() => read(raw)).toThrow(InvalidAnswer)
  })
})

describe("answerJsonSchema", () => {
  it("uses only keywords Gemini supports", () => {
    const text = JSON.stringify([answerJsonSchema(null), answerJsonSchema("invoice")])
    for (const keyword of ['"$schema"', '"default":', '"pattern"', '"maxLength"', '"const"', '"$ref"', '"allOf"']) expect(text).not.toContain(keyword)
  })
  it("offers every type, or only the chosen one", () => {
    const data = (schema: Record<string, unknown>) => (schema.properties as Record<string, { anyOf?: unknown[]; properties?: object }>).data!
    expect(data(answerJsonSchema(null)).anyOf).toHaveLength(6)
    expect(Object.keys(data(answerJsonSchema("invoice")).properties!)).toEqual(Object.keys(good))
  })
})

describe("submissionSchema", () => {
  const page = (over = {}) => ({ page: 1, text: "Invoice number 12345", source: "pdf", confidence: null, ...over })
  it("accepts pages and strips control characters", () => {
    expect(submissionSchema.parse({ pages: [page({ text: "Invoice\u0000 number\n12345\u0007" })] }).pages![0]!.text).toBe("Invoice number\n12345")
    expect(submissionSchema.parse({ pages: null })).toEqual({ pages: null })
  })
  it.each([
    ["nothing readable", { pages: [page({ text: " . , " })] }],
    ["no pages", { pages: [] }],
    ["pages out of order", { pages: [page({ page: 2 }), page()] }],
    ["31 pages", { pages: Array.from({ length: 31 }, (_, i) => page({ page: i + 1 })) }],
    ["too much text in total", { pages: [page({ text: "a".repeat(60_000) }), page({ page: 2, text: "a".repeat(60_000) })] }],
    ["extra fields", { pages: null, organization_id: "x" }],
  ])("refuses %s", (_, value) => expect(submissionSchema.safeParse(value).success).toBe(false))
})
