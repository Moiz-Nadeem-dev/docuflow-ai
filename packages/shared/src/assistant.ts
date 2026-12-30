import { z } from "zod"
import { EXPENSE_CATEGORIES, ORDER_STATUSES, PAYMENT_STATUSES } from "./business"
import { simplify } from "./extraction"
import { isDay } from "./periods"

export const MAX_QUESTION_CHARS = 1000

const day = z.string().refine(isDay)
const timeZone = z.string().min(1).max(64)
export const askSchema = z.strictObject({ conversation_id: z.uuid(), organization_id: z.uuid(), message_id: z.uuid(), question: z.string().trim().min(1).max(MAX_QUESTION_CHARS), time_zone: timeZone })
export const insightsSchema = z.strictObject({ organization_id: z.uuid(), date_from: day, date_to: day, currency: z.string().regex(/^[A-Z]{3}$/), time_zone: timeZone }).refine(({ date_from, date_to }) => date_from <= date_to)

/** A record an answer links to, as [label](#ref). */
export interface RecordLink {
  ref: number
  kind: "invoice" | "receipt" | "purchase_order" | "expense" | "document" | "duplicate"
  id: string
  label: string
}

export const MONEY_KINDS = ["invoice", "receipt", "purchase_order", "expense"] as const
export type MoneyKind = (typeof MONEY_KINDS)[number]
export const DOCUMENT_STATES = { uploaded: "Uploaded", pending: "Pending", processing: "Processing", processed: "Processed", needs_review: "Needs review", failed: "Failed" } as const

/** Which statuses each kind can be narrowed to. "open" is any invoice not paid in full. */
export const STATUSES_OF: Record<MoneyKind | "document", Record<string, string>> = {
  invoice: { open: "Not fully paid", ...PAYMENT_STATUSES }, receipt: {}, purchase_order: ORDER_STATUSES, expense: EXPENSE_CATEGORIES, document: DOCUMENT_STATES,
}

/**
 * Everything the assistant can look up. The model chooses from this list and fills in the
 * blanks. It can't write SQL, name a table, or say whose records to read.
 */
export const LOOKUPS = {
  totals: "Counts and sums for one kind, per currency: how many, total value, paid, outstanding, overdue. For expenses also per category, for purchase orders per order status.",
  list: "Single records of one kind, such as the latest, largest or overdue ones, or ones from a named vendor.",
  by_party: "Totals per vendor, merchant or supplier for one kind, largest first.",
  compare_periods: "Totals of one kind for a period next to the period before it. Set period to the later one.",
  trend: "Totals of one kind month by month.",
  payment_speed: "How long invoices took to be paid, and how many were paid late.",
  document_counts: "How many documents were uploaded, processed, need review, are invalid, or failed. Use it for how many receipts or invoices were UPLOADED, with category set.",
  document_list: "Single uploaded documents, for example those that failed or need review. Failed ones come with the reason.",
  missing_information: "Records with required information missing, and which fields.",
  duplicates: "Pairs of records that may be duplicates and wait for a decision.",
} as const
export const PLAN_PERIODS = ["all", "today", "7d", "30d", "month", "last_month", "year", "last_year", "custom"] as const

const optional = <T extends z.ZodType>(schema: T, description: string) => schema.nullable().default(null).describe(description)
export const lookupSchema = z.object({
  lookup: z.enum(Object.keys(LOOKUPS) as [keyof typeof LOOKUPS]),
  kind: optional(z.enum(MONEY_KINDS), "Needed for totals, list, by_party, compare_periods and trend. Optional for missing_information and duplicates."),
  category: optional(z.enum(["invoice", "receipt", "purchase_order", "expense", "general"]), "Only for document_counts and document_list."),
  period: z.enum(PLAN_PERIODS).default("all").describe("By invoice, receipt, order or expense date. By upload date for documents. Use all unless the question names a time."),
  date_from: optional(z.string().max(10), "YYYY-MM-DD, only when period is custom."),
  date_to: optional(z.string().max(10), "YYYY-MM-DD, only when period is custom."),
  status: optional(z.string().max(30), "One of the statuses listed for the kind."),
  party: optional(z.string().trim().max(100), "Part of a vendor, merchant or supplier name the question mentions."),
  currency: optional(z.string().regex(/^[A-Z]{3}$/), "Three-letter code, only if the question names a currency."),
  sort: z.enum(["newest", "oldest", "highest", "lowest", "due"]).default("newest"),
  limit: z.int().min(1).max(10).default(10),
})
export type Lookup = z.infer<typeof lookupSchema>

export const planSchema = z.object({
  intent: z.enum(["records", "change_request", "greeting", "off_topic", "unclear"]),
  lookups: z.array(lookupSchema).max(4).default([]),
})
export type Plan = z.infer<typeof planSchema>

export const wordingSchema = z.object({
  items: z.array(z.object({ code: z.string().max(40), explanation: z.string().trim().min(1).max(500), suggestion: z.string().trim().min(1).max(400) })).max(12),
})

const jsonSchema = (schema: z.ZodType) => simplify(z.toJSONSchema(schema, { io: "output", unrepresentable: "any" })) as Record<string, unknown>
export const planJsonSchema = () => jsonSchema(planSchema)
export const wordingJsonSchema = () => jsonSchema(wordingSchema)

/** The outcome of one lookup. Every value is already formatted, so nobody has to calculate or convert. */
export interface ResultTable {
  title: string
  /** What was looked at, such as "Invoices, this year (Jan 1, 2026 to Dec 30, 2026)". */
  scope: string
  columns: string[]
  rows: { cells: (string | null)[]; link: RecordLink | null }[]
  notes: string[]
}

const WORDS: Record<string, string> = { two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10", eleven: "11", twelve: "12" }
const numbersIn = (text: string) => (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((raw) => {
  const [whole = "", fraction = ""] = raw.replaceAll(",", "").split(".")
  const rest = fraction.replace(/0+$/, "")
  return `${whole.replace(/^0+(?=\d)/, "")}${rest && `.${rest}`}`
})
const SYMBOLS = /[$\u00a2-\u00a5\u20a0-\u20cf]/g

/**
 * Figures in a text that its source doesn't contain, exactly. Rounded, added-up and invented
 * numbers all show up here, and so does the wrong currency symbol.
 */
export function unsupportedFigures(text: string, source: string, alsoAllowed: number[] = []): string[] {
  const allowed = new Set([...numbersIn(source), ...alsoAllowed.map(String)])
  const symbols = new Set(source.match(SYMBOLS))
  // Link targets and list numbering aren't figures.
  const prose = text.replace(/\]\(#\d+\)/g, "]").replace(/^\s*\d+[.)]\s/gm, "")
  const words = (prose.toLowerCase().match(/\b[a-z]+\b/g) ?? []).flatMap((word) => (Object.hasOwn(WORDS, word) ? [WORDS[word]!] : []))
  return [...new Set([...[...numbersIn(prose), ...words].filter((value) => !allowed.has(value)), ...(prose.match(SYMBOLS) ?? []).filter((symbol) => !symbols.has(symbol))])]
}

/** The results in a form the figure check and the model both read. */
export const resultsAsData = (tables: ResultTable[]) =>
  tables.map(({ title, scope, columns, rows, notes }) => ({
    title, scope, notes,
    ...(rows.length ? { rows: rows.map(({ cells, link }) => ({ ...Object.fromEntries(columns.map((column, i) => [column, cells[i]]).filter(([, value]) => value !== null)), ...(link ? { link: `#${link.ref}` } : {}) })) } : { rows: "none found" }),
  }))

/** "the latest five" or "top 5": how many were asked for, which an answer may repeat. Any other figure in a question is only a claim. */
const askedFor = (question: string) =>
  [...question.toLowerCase().matchAll(/\b(?:last|latest|newest|recent|oldest|first|top|largest|biggest|highest|lowest|smallest)\s+(\d{1,2}|[a-z]+)\b/g)].flatMap(([, n]) => { const value = Number(WORDS[n!] ?? n); return Number.isInteger(value) ? [value] : [] })

/** Does an answer say only what the results say? Counting the rows of a table is allowed. */
export function answerIsSupported(answer: string, tables: ResultTable[], question = ""): boolean {
  const counts = tables.flatMap(({ rows, columns }) => [rows.length, new Set(rows.map(({ cells }) => cells[columns.indexOf("Currency")])).size])
  const source = JSON.stringify(tables.map(({ title, scope, rows, notes }) => [title, scope, notes, rows.map(({ cells }) => cells)]))
  return unsupportedFigures(answer, source, [...counts, ...askedFor(question)]).length === 0
}

const cell = (text: string) => text.replace(/[\\|[\]*_`]/g, "\\$&").replace(/\s+/g, " ")
/** Markdown for the results themselves, for when the model's wording can't be used. */
export function resultsAsMarkdown(tables: ResultTable[]): string {
  return tables.map(({ title, columns, rows, notes }) => {
    const table = (head: string[], body: string[][]) => [`| ${head.join(" | ")} |`, `|${head.map(() => " --- |").join("")}`, ...body.map((row) => `| ${row.join(" | ")} |`)].join("\n")
    const show = (value: string | null | undefined) => (value === null || value === undefined ? "" : cell(value))
    const named = ({ cells, link }: ResultTable["rows"][number]) => (link ? `[${show(cells[0])}](#${link.ref})` : show(cells[0]))
    let content = "Nothing found."
    if (rows.length > 0 && rows.length <= 3 && columns.length > 5) {
      // Wide and short, so it reads better turned on its side.
      const [first, ...others] = columns
      content = table([first!, ...rows.map(named)], others.map((name, i) => [name, ...rows.map((row) => show(row.cells[i + 1]))]))
    } else if (rows.length > 0) {
      content = table(columns, rows.map((row) => [named(row), ...row.cells.slice(1).map(show)]))
    }
    return [`**${title}**`, content, ...notes].join("\n\n")
  }).join("\n\n")
}
