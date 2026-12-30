import { z } from "zod"

// Fields default to null, so an answer that leaves one out means "not in the document".
const text = (max: number, description?: string) => {
  const field = z.string().trim().max(max).transform((value) => value || null).pipe(z.string().nullable()).nullable().default(null)
  return description ? field.describe(description) : field
}
const date = (description?: string) => z.iso.date().nullable().default(null).describe(description ?? "YYYY-MM-DD")
const amount = (description?: string) => {
  const field = z.number().min(-1e12).max(1e12).nullable().default(null)
  return description ? field.describe(description) : field
}
const list = <T extends z.ZodType>(item: T, max: number) => z.array(item).max(max).default([])

const currency = text(10, "Exactly as printed: the ISO code if there is one, otherwise the symbol. Don't turn $ into USD.")

export const EXTRACTION_SCHEMAS = {
  invoice: z.object({
    document_type: z.literal("invoice"),
    invoice_number: text(100),
    invoice_date: date(),
    due_date: date("YYYY-MM-DD. Only if a date is printed; don't work it out from payment terms."),
    vendor_name: text(300, "Who issued the invoice"),
    vendor_address: text(500),
    vendor_email: text(320),
    customer_name: text(300, "Who is being billed"),
    customer_address: text(500),
    currency,
    subtotal: amount(),
    tax: amount("The tax amount, not the rate"),
    discount: amount(),
    total_amount: amount("The invoice total"),
    payment_status: text(50, "Only if the document states it, such as Paid"),
    line_items: list(z.object({ description: text(500), quantity: amount(), unit_price: amount(), total: amount() }), 200),
  }),
  receipt: z.object({
    document_type: z.literal("receipt"),
    merchant_name: text(300),
    receipt_number: text(100),
    receipt_date: date(),
    currency,
    subtotal: amount(),
    tax: amount("The tax amount, not the rate"),
    total_amount: amount(),
    payment_method: text(100),
    items: list(z.object({ description: text(500), quantity: amount(), amount: amount() }), 200),
  }),
  purchase_order: z.object({
    document_type: z.literal("purchase_order"),
    purchase_order_number: text(100),
    supplier_name: text(300),
    customer_name: text(300, "Who placed the order"),
    order_date: date(),
    delivery_date: date(),
    currency,
    total_amount: amount(),
    items: list(z.object({ description: text(500), quantity: amount(), unit_price: amount(), total: amount() }), 200),
  }),
  expense: z.object({
    document_type: z.literal("expense"),
    merchant_name: text(300),
    expense_date: date(),
    expense_category: text(100, "Only if the document states it"),
    currency,
    amount: amount(),
    tax: amount("The tax amount, not the rate"),
    payment_method: text(100),
    description: text(1000),
  }),
  general: z.object({
    document_type: z.literal("general"),
    document_title: text(300),
    document_date: date(),
    organization_names: list(z.string().trim().min(1).max(300), 50),
    people_names: list(z.string().trim().min(1).max(200), 50),
    important_dates: list(z.object({ date: date(), description: text(300) }), 50),
    key_information: list(z.object({ label: text(100), value: text(1000) }), 50),
    summary: text(2000, "Two or three plain sentences"),
  }),
} as const

export const EXTRACTABLE_TYPES = ["invoice", "receipt", "purchase_order", "expense", "general"] as const
export type ExtractableType = (typeof EXTRACTABLE_TYPES)[number]
export type DetectedType = ExtractableType | "unknown"
export type ExtractedData = { [T in ExtractableType]: z.infer<(typeof EXTRACTION_SCHEMAS)[T]> }[ExtractableType]

/** Without these, the result is incomplete and someone should look at it. */
const KEY_FIELDS: Record<ExtractableType, string[]> = {
  invoice: ["invoice_number", "invoice_date", "vendor_name", "currency", "total_amount"],
  receipt: ["merchant_name", "receipt_date", "currency", "total_amount"],
  purchase_order: ["purchase_order_number", "supplier_name", "order_date"],
  expense: ["merchant_name", "expense_date", "currency", "amount"],
  general: ["summary"],
}

const classificationSchema = z.object({
  document_type: z.enum([...EXTRACTABLE_TYPES, "unknown"]),
  confidence: z.number().min(0).max(1),
  reason: z.string().trim().max(500),
})

const answerFor = <T extends z.ZodType>(data: T) =>
  z.object({
    classification: classificationSchema,
    // Generated after the classification, so the model picks the matching shape.
    data,
    uncertain_fields: z.array(z.string().max(100)).max(50).default([]).describe("Names of fields in data that are ambiguous or hard to read"),
  })

/** Keywords that Gemini ignores or that only matter to our own validation. */
const UNSUPPORTED = new Set(["$schema", "default", "pattern", "maxLength", "minLength"])
export function simplify(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(simplify)
  if (typeof node !== "object" || node === null) return node
  return Object.fromEntries(
    Object.entries(node)
      .filter(([key, value]) => !(UNSUPPORTED.has(key) && typeof value !== "object") && key !== "default")
      .map(([key, value]) => [key === "const" ? "enum" : key, key === "const" ? [value] : simplify(value)]),
  )
}

/**
 * The JSON Schema sent with a request. When a person chose the category, only that
 * shape is allowed, but the model still says what it thinks the document is.
 */
export function answerJsonSchema(chosenType: ExtractableType | null): Record<string, unknown> {
  const data = chosenType ? EXTRACTION_SCHEMAS[chosenType] : z.union([...EXTRACTABLE_TYPES.map((type) => EXTRACTION_SCHEMAS[type]), z.null()])
  return simplify(z.toJSONSchema(answerFor(data), { io: "output", unrepresentable: "any" })) as Record<string, unknown>
}

export interface Warning {
  code: "missing" | "uncertain" | "not_in_text" | "low_confidence" | "low_scan_quality" | "unknown_type" | "type_mismatch"
  field: string | null
}

export interface ExtractionResult {
  /** What the data was extracted as. */
  type: DetectedType
  detected: DetectedType
  reason: string
  confidence: number
  data: ExtractedData | Record<string, never>
  warnings: Warning[]
  needsReview: boolean
}

export class InvalidAnswer extends Error {}

/**
 * Turns the model's raw answer into something safe to save, or throws InvalidAnswer.
 * Anything the schemas don't name is dropped. Values are never corrected, only flagged.
 */
export function readAnswer(raw: string, { chosenType, pages }: { chosenType: ExtractableType | null; pages: { text: string; source: string; confidence: number | null }[] }): ExtractionResult {
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    throw new InvalidAnswer("The answer isn't JSON")
  }
  const envelope = answerFor(z.unknown()).safeParse(json)
  if (!envelope.success) throw new InvalidAnswer(z.prettifyError(envelope.error))
  const { classification, uncertain_fields } = envelope.data
  const { document_type: detected, confidence, reason } = classification
  const type = chosenType ?? detected
  const base = { type, detected, reason, confidence }
  if (type === "unknown") return { ...base, data: {}, warnings: [{ code: "unknown_type", field: null }], needsReview: true }

  const parsed = EXTRACTION_SCHEMAS[type].safeParse(envelope.data.data)
  if (!parsed.success) throw new InvalidAnswer(z.prettifyError(parsed.error))
  const data: ExtractedData = parsed.data
  const values = data as Record<string, unknown>

  const warnings: Warning[] = []
  if (chosenType && detected !== chosenType) warnings.push({ code: "type_mismatch", field: null })
  if (confidence < 0.7) warnings.push({ code: "low_confidence", field: null })
  const scans = pages.flatMap((page) => (page.confidence === null ? [] : [page.confidence]))
  if (scans.some((score) => score < 70)) warnings.push({ code: "low_scan_quality", field: null })
  for (const field of KEY_FIELDS[type]) if (values[field] === null) warnings.push({ code: "missing", field })

  const known = new Set(Object.keys(values))
  for (const field of new Set(uncertain_fields.map((name) => name.split(/[.[]/)[0]!))) if (known.has(field) && field !== "document_type") warnings.push({ code: "uncertain", field })
  for (const field of fieldsNotInText(data, pages.map((page) => page.text).join("\n"))) warnings.push({ code: "not_in_text", field })

  return { ...base, data, warnings, needsReview: warnings.length > 0 }
}

// checking values against the document ----------------------------------------

const squash = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")

/** Every number in the text, read both as 1,234.50 and as 1.234,50, since either may be meant. */
function numbersIn(text: string): Set<number> {
  const found = new Set<number>()
  for (const [token] of text.matchAll(/\d(?:[\d.,'\u00a0\u202f ]*\d)?/g)) {
    // A run with spaces may be one number (1 234,50) or several beside each other.
    for (const part of [token, ...token.split(/[\u00a0\u202f ]+/)]) {
      const compact = part.replace(/['\u00a0\u202f ]/g, "")
      for (const candidate of [compact.replace(/,/g, ""), compact.replace(/\./g, "").replace(",", ".")]) {
        const number = Number(candidate)
        if (Number.isFinite(number)) found.add(number)
      }
    }
  }
  return found
}

/** Dates are rewritten as YYYY-MM-DD, so only the day and the year can be looked for. */
function hasDate(iso: string, digitRuns: Set<string>, source: string): boolean {
  const [year, , day] = iso.split("-") as [string, string, string]
  // A short year counts only inside a date such as 04/03/26, or the cents of an amount would match.
  const hasYear = digitRuns.has(year) || new RegExp(`\\d[./-]\\d{1,2}[./-]${year.slice(2)}(?!\\d)|\\p{L}[./'\u2019-]{1,2}${year.slice(2)}(?!\\d)`, "u").test(source)
  return hasYear && (digitRuns.has(day) || digitRuns.has(String(Number(day))))
}

/**
 * Fields whose value can't be found in the document, which is how invented values show up.
 * Free-form fields such as a summary are written by the model, so they aren't checked.
 */
function fieldsNotInText(data: ExtractedData, source: string): string[] {
  const words = squash(source)
  const numbers = numbersIn(source)
  const digitRuns = new Set(source.match(/\d+/g) ?? [])
  // Compact dates such as 20260331.
  for (const run of [...digitRuns]) if (run.length === 8) [run.slice(0, 4), run.slice(6), run.slice(0, 2), run.slice(4)].forEach((part) => digitRuns.add(part))

  const isMissing = (key: string, value: unknown): boolean => {
    if (value === null || ["document_type", "summary", "key_information", "important_dates", "document_title", "expense_category", "payment_status", "payment_method"].includes(key)) return false
    // Expense descriptions are written by the model; line item descriptions are copied.
    if (key === "description" && data.document_type === "expense") return false
    if (Array.isArray(value)) return value.some((item) => (typeof item === "object" && item !== null ? Object.entries(item).some(([k, v]) => isMissing(k, v)) : isMissing(key, item)))
    if (typeof value === "number") return !numbers.has(Math.abs(value))
    if (typeof value !== "string") return false
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return !hasDate(value, digitRuns, source)
    // Currency symbols have no letters or digits.
    return squash(value) ? !words.includes(squash(value)) : !source.includes(value)
  }
  return Object.entries(data).filter(([key, value]) => isMissing(key, value)).map(([key]) => key)
}
