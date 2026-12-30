import { DUPLICATE_STATUSES, isChecked, VALIDATION_STATUSES } from "./checks"
import { PAGE_SIZES } from "./document-filters"
import { parseAmount } from "./money"
import { displayPreferences } from "./preferences"
import { EXPENSE_CATEGORIES, ORDER_STATUSES, PAYMENT_STATUSES, RECORDS, REVIEW_STATUSES, type RecordKind } from "./records"

export const RECORD_DATES = { all: "Any date", today: "Today", "7d": "Last 7 days", "30d": "Last 30 days", month: "This month", last_month: "Previous month", custom: "Custom range" } as const
export const DUE_DATES = { all: "Any due date", past: "Before today", today: "Today", next7: "Next 7 days", next30: "Next 30 days", month: "This month", custom: "Custom range" } as const
export const RECORD_SORTS = { newest: "Newest first", oldest: "Oldest first", highest: "Highest amount", lowest: "Lowest amount", due: "Due date", party: "Name A–Z" } as const
export type RecordSort = keyof typeof RECORD_SORTS

/** Payment status, order status or expense category, depending on the kind. */
export function stateOptions(kind: RecordKind): { label: string; column: string; options: Record<string, string> } | null {
  if (kind === "invoice") return { label: "Payment status", column: "payment_status", options: PAYMENT_STATUSES }
  if (kind === "purchase_order") return { label: "Order status", column: "order_status", options: ORDER_STATUSES }
  if (kind === "expense") return { label: "Category", column: "expense_category", options: EXPENSE_CATEGORIES }
  return null
}

export interface RecordFilters {
  search: string
  state: string
  review: string
  validation: string
  duplicates: string
  party: string
  currency: string
  date: keyof typeof RECORD_DATES
  from: string
  to: string
  due: keyof typeof DUE_DATES
  dueFrom: string
  dueTo: string
  min: string
  max: string
  sort: RecordSort
  page: number
  size: number
}

export const DEFAULT_RECORD_FILTERS: RecordFilters = { search: "", state: "", review: "", validation: "", duplicates: "", party: "", currency: "", date: "all", from: "", to: "", due: "all", dueFrom: "", dueTo: "", min: "", max: "", sort: "newest", page: 1, size: 10 }

export function sortOptions(kind: RecordKind): Partial<Record<RecordSort, string>> {
  const { newest, oldest, highest, lowest, due } = RECORD_SORTS
  const { party, amountKey } = RECORDS[kind]
  return { newest, oldest, ...(amountKey ? { highest, lowest } : {}), ...(kind === "invoice" ? { due } : {}), ...(party ? { party: `${party.label} A–Z` } : {}) }
}

/** Reads filters from the address bar, ignoring anything that isn't valid for this kind. */
export function parseRecordFilters(kind: RecordKind, params: URLSearchParams): RecordFilters {
  const get = (key: string) => params.get(key) ?? ""
  const oneOf = <T extends string>(key: string, options: object, fallback: T) => (Object.hasOwn(options, get(key)) ? get(key) : fallback) as T
  const day = (key: string) => (/^\d{4}-\d{2}-\d{2}$/.test(get(key)) && !Number.isNaN(Date.parse(get(key))) ? get(key) : "")
  const { party, amountKey } = RECORDS[kind]
  const amount = (key: string) => (amountKey && parseAmount(get(key))) || ""
  const page = Number(get("page"))
  const isInvoice = kind === "invoice"
  return {
    search: get("search").slice(0, 100),
    state: oneOf("state", stateOptions(kind)?.options ?? {}, ""),
    review: oneOf("review", REVIEW_STATUSES, ""),
    validation: isChecked(kind) ? oneOf("validation", VALIDATION_STATUSES, "") : "",
    duplicates: isChecked(kind) ? oneOf("duplicates", DUPLICATE_STATUSES, "") : "",
    party: party ? get("party").slice(0, 300) : "",
    currency: amountKey && /^[A-Z]{3}$/.test(get("currency")) ? get("currency") : "",
    date: oneOf("date", RECORD_DATES, "all"),
    from: day("from"),
    to: day("to"),
    due: isInvoice ? oneOf("due", DUE_DATES, "all") : "all",
    dueFrom: isInvoice ? day("dueFrom") : "",
    dueTo: isInvoice ? day("dueTo") : "",
    min: amount("min"),
    max: amount("max"),
    sort: oneOf("sort", sortOptions(kind), "newest"),
    page: Number.isInteger(page) && page > 0 && page < 100_000 ? page : 1,
    size: PAGE_SIZES.find((size) => size === Number(get("size"))) ?? displayPreferences().pageSize,
  }
}

export const recordFilterParams = (filters: RecordFilters): Record<string, string> =>
  Object.fromEntries(Object.entries(filters).filter(([key, value]) => value !== (key === "size" ? displayPreferences().pageSize : DEFAULT_RECORD_FILTERS[key as keyof RecordFilters])).map(([key, value]) => [key, String(value)]))

/** A calendar day as yyyy-mm-dd in the viewer's own time zone. */
export function dayString(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

/** First and last day of a range, both included. Null means open. */
export function dayRange(range: RecordFilters["date"] | RecordFilters["due"], from: string, to: string, now: Date): { from: string | null; to: string | null } {
  const day = (days: number) => dayString(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days))
  const month = (offset: number) => ({ from: dayString(new Date(now.getFullYear(), now.getMonth() + offset, 1)), to: dayString(new Date(now.getFullYear(), now.getMonth() + offset + 1, 0)) })
  switch (range) {
    case "today": return { from: day(0), to: day(0) }
    case "7d": return { from: day(-6), to: day(0) }
    case "30d": return { from: day(-29), to: day(0) }
    case "next7": return { from: day(0), to: day(7) }
    case "next30": return { from: day(0), to: day(30) }
    case "past": return { from: null, to: day(-1) }
    case "month": return month(0)
    case "last_month": return month(-1)
    case "custom": return { from: from || null, to: to || null }
    default: return { from: null, to: null }
  }
}

/** A LIKE pattern for the lists' lowercase search text, or null when there is nothing to search. */
export function recordSearchPattern(search: string): string | null {
  const text = search.trim().toLowerCase()
  if (!text) return null
  // "1,234.50" is stored as 1234.50.
  const term = parseAmount(text) !== null ? text.replaceAll(",", "") : text
  // PostgREST also reads * as a wildcard and can't escape it, so match any single character there.
  return `%${term.replace(/[\\%_]/g, "\\$&").replace(/\*/g, "_")}%`
}

/** Chips for what is narrowing the list, each with the change that removes it. */
export function activeRecordFilters(kind: RecordKind, filters: RecordFilters): { label: string; clear: Partial<RecordFilters> }[] {
  const chips: { label: string; clear: Partial<RecordFilters> }[] = []
  const range = (name: string, from: string, to: string) => (from && to ? `${name} ${from} to ${to}` : from ? `${name} from ${from}` : to ? `${name} until ${to}` : "")
  if (filters.search.trim()) chips.push({ label: `“${filters.search.trim()}”`, clear: { search: "" } })
  if (filters.state) chips.push({ label: stateOptions(kind)!.options[filters.state]!, clear: { state: "" } })
  if (filters.review) chips.push({ label: REVIEW_STATUSES[filters.review as keyof typeof REVIEW_STATUSES], clear: { review: "" } })
  if (filters.validation) chips.push({ label: `Validation: ${VALIDATION_STATUSES[filters.validation as keyof typeof VALIDATION_STATUSES].toLowerCase()}`, clear: { validation: "" } })
  if (filters.duplicates) chips.push({ label: DUPLICATE_STATUSES[filters.duplicates as keyof typeof DUPLICATE_STATUSES], clear: { duplicates: "" } })
  if (filters.party) chips.push({ label: filters.party, clear: { party: "" } })
  if (filters.currency) chips.push({ label: filters.currency, clear: { currency: "" } })
  const { dateLabel } = RECORDS[kind]
  if (filters.date !== "all") {
    const label = filters.date === "custom" ? range(dateLabel, filters.from, filters.to) : `${dateLabel}: ${RECORD_DATES[filters.date].toLowerCase()}`
    if (label) chips.push({ label, clear: { date: "all", from: "", to: "" } })
  }
  if (filters.due !== "all") {
    const label = filters.due === "custom" ? range("Due", filters.dueFrom, filters.dueTo) : `Due: ${DUE_DATES[filters.due].toLowerCase()}`
    if (label) chips.push({ label, clear: { due: "all", dueFrom: "", dueTo: "" } })
  }
  const amounts = range("Amount", filters.min, filters.max)
  if (amounts) chips.push({ label: amounts, clear: { min: "", max: "" } })
  return chips
}
