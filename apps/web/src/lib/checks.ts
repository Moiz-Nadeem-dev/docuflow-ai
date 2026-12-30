import { fieldsOf, type RecordKind } from "./records"

/** What the database's checks found. Nothing to do with AI processing or payment. */
export const VALIDATION_STATUSES = { valid: "Valid", needs_review: "Needs review", invalid: "Invalid", not_validated: "Not validated" } as const
export type ValidationStatus = keyof typeof VALIDATION_STATUSES
export const SEVERITIES = { error: "Error", warning: "Warning", info: "Information" } as const
export type Severity = keyof typeof SEVERITIES

/** The kinds that have rules and can have duplicates. */
export type CheckedKind = Exclude<RecordKind, "general">
export const isChecked = (kind: RecordKind): kind is CheckedKind => kind !== "general"

export const MATCH_TYPES = { exact: "Exact match", likely: "Likely duplicate", similar: "Similar" } as const
export type MatchType = keyof typeof MATCH_TYPES
export const REVIEW_DECISIONS = { pending: "To review", later: "Review later", confirmed: "Duplicate", dismissed: "Not a duplicate" } as const
export type ReviewDecision = keyof typeof REVIEW_DECISIONS
/** Whether a record may be a copy of an older one, as the lists show it. */
export const DUPLICATE_STATUSES = { possible: "Possible duplicate", confirmed: "Duplicate" } as const
export type DuplicateStatus = keyof typeof DUPLICATE_STATUSES

const NUMBER: Record<CheckedKind, string> = { invoice: "invoice number", receipt: "receipt number", purchase_order: "order number", expense: "number" }
const PARTY: Record<CheckedKind, string> = { invoice: "vendor", receipt: "merchant", purchase_order: "supplier", expense: "merchant" }
export const numberLabel = (kind: CheckedKind) => capitalize(NUMBER[kind])
export const partyLabel = (kind: CheckedKind) => capitalize(PARTY[kind])
export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** Why two records matched, such as "Same invoice number, same vendor, dates within 3 days". */
export function describeReasons(kind: CheckedKind, reasons: string[]): string {
  const words: Record<string, string> = {
    number: `same ${NUMBER[kind]}`,
    party: `same ${PARTY[kind]}`,
    party_similar: `similar ${PARTY[kind]} name`,
    date: "same date",
    date_near: "dates within 3 days",
    amount: "same amount",
    line_items: "same line items",
    text: "same text in both documents",
  }
  return capitalize(reasons.map((reason) => words[reason]).filter(Boolean).join(", "))
}

export function fieldLabel(kind: RecordKind, field: string): string {
  return field === "line_items" ? "Line items" : (fieldsOf(kind).find(({ key }) => key === field)?.label ?? capitalize(field.replaceAll("_", " ")))
}

export interface ComparedRow {
  key: string
  label: string
  type: "text" | "date" | "money"
  old: string | null
  new: string | null
  different: boolean
}
interface Comparable {
  values: Record<string, string | null>
  items: { description: string | null; quantity: string | null; unit_price: string | null; total: string | null }[]
}

const plain = (value: string | null) => (value ?? "").trim().replace(/\s+/g, " ").toLowerCase()
/** Amounts arrive as 12.5000 or 12.50 and mean the same. */
const number = (value: string | null) => (value === null ? "" : value.includes(".") ? value.replace(/\.?0+$/, "") : value)

const HIDDEN = new Set(["notes", "order_status", "document_id", "vendor_address", "vendor_email", "customer_address"])

/** Two records side by side, field by field. Capitals and spacing don't count as differences. */
export function compareRecords(kind: CheckedKind, older: Comparable, newer: Comparable): ComparedRow[] {
  return fieldsOf(kind)
    .filter(({ key }) => !HIDDEN.has(key))
    .map(({ key, label, type }) => {
      const [a, b] = [older.values[key] ?? null, newer.values[key] ?? null]
      const money = type === "money"
      return { key, label, type: money ? "money" : type === "date" ? "date" : "text", old: a, new: b, different: money ? number(a) !== number(b) : plain(a) !== plain(b) } as const
    })
}

export type ComparedItem = Comparable["items"][number]
/** Lines in the order they're printed. A line only one record has is a difference. */
export function compareItems(older: Comparable, newer: Comparable): { old: ComparedItem | null; new: ComparedItem | null; different: boolean }[] {
  return Array.from({ length: Math.max(older.items.length, newer.items.length) }, (_, i) => {
    const [a, b] = [older.items[i] ?? null, newer.items[i] ?? null]
    const same = a !== null && b !== null && plain(a.description) === plain(b.description) && (["quantity", "unit_price", "total"] as const).every((key) => number(a[key]) === number(b[key]))
    return { old: a, new: b, different: !same }
  })
}
