import type { Period } from "@docuflow/shared"
import { isDay, PERIODS } from "@docuflow/shared"
import { REVIEW_DECISIONS, VALIDATION_STATUSES, type CheckedKind } from "@/lib/checks"
import { DATE_RANGES, filterParams, parseFilters, type LibraryFilters } from "@/lib/document-filters"
import { parseRecordFilters, recordFilterParams, type RecordFilters } from "@/lib/record-filters"
import { RECORDS, type RecordKind } from "@/lib/records"
import type { ExportRow } from "@/types/database.types"
import { EXPORT_FORMATS, type ExportFormat } from "./report"

export type ExportCategory = ExportRow["category"]
export const EXPORT_CATEGORIES: Record<ExportCategory, { label: string; text: string }> = {
  invoice: { label: "Invoices", text: "Amounts, payments, line items, and checks" },
  receipt: { label: "Receipts", text: "Merchants, amounts, and payment methods" },
  purchase_order: { label: "Purchase orders", text: "Suppliers, line items, and order status" },
  expense: { label: "Expenses", text: "Categories, amounts, and tax" },
  general: { label: "General documents", text: "Titles, summaries, and extracted details" },
  documents: { label: "Uploaded documents", text: "Every file, with its type and processing result" },
  validation: { label: "Validation results", text: "What was checked, and what was found" },
  duplicates: { label: "Duplicate results", text: "Matching records, and what you decided" },
  analytics: { label: "Financial summary", text: "Totals for a period, one currency at a time" },
  everything: { label: "Everything", text: "All records and documents in one file" },
}
export const isRecordCategory = (category: ExportCategory): category is RecordKind => Object.hasOwn(RECORDS, category)

/** Most records one file may hold, so a browser tab can always build it. */
export const MAX_RECORDS: Record<ExportFormat, number> = { csv: 10_000, xlsx: 10_000, json: 10_000, pdf: 1_000 }

/** For the results of checks, which have fewer things to filter by. */
export interface CheckFilters {
  kind: CheckedKind | ""
  status: string
  date: keyof typeof DATE_RANGES
  from: string
  to: string
}
export interface ExportChoices {
  category: ExportCategory
  format: ExportFormat
  /** Totals and line items, as extra tables. */
  extras: boolean
  records: RecordFilters
  documents: LibraryFilters
  checks: CheckFilters
  period: Period
  from: string
  to: string
}
export const checkStatuses = (category: ExportCategory): Record<string, string> => {
  if (category === "duplicates") return REVIEW_DECISIONS
  const { valid, needs_review, invalid } = VALIDATION_STATUSES
  return { valid, needs_review, invalid }
}
export const formatsFor = (category: ExportCategory): Partial<Record<ExportFormat, string>> => {
  const { csv, xlsx, json, pdf } = EXPORT_FORMATS
  return category === "everything" ? { xlsx, csv, json } : { xlsx, csv, json, pdf }
}

/** Reads the choices from the address, ignoring anything that isn't valid. */
export function parseChoices(params: URLSearchParams): ExportChoices {
  const get = (key: string) => params.get(key) ?? ""
  const oneOf = <T extends string>(key: string, options: object, fallback: T) => (Object.hasOwn(options, get(key)) ? get(key) : fallback) as T
  const day = (key: string) => (isDay(get(key)) ? get(key) : "")
  const category = oneOf<ExportCategory>("export", EXPORT_CATEGORIES, "invoice")
  return {
    category,
    format: oneOf<ExportFormat>("format", formatsFor(category), "xlsx"),
    extras: get("extras") ? get("extras") === "yes" : get("format") !== "csv",
    records: parseRecordFilters(isRecordCategory(category) ? category : "general", params),
    documents: parseFilters(params),
    checks: { kind: oneOf("kind", { invoice: 1, receipt: 1, purchase_order: 1, expense: 1 }, ""), status: oneOf("status", checkStatuses(category), ""), date: oneOf("date", DATE_RANGES, "all"), from: day("from"), to: day("to") },
    period: oneOf<Period>("period", PERIODS, "year"),
    from: day("from"),
    to: day("to"),
  }
}

/** The filters alone, as they go in the address and the history. Sorting and paging don't affect an export. */
export function choiceParams(choices: ExportChoices): Record<string, string> {
  const { category } = choices
  const drop = (params: Record<string, string>) => Object.fromEntries(Object.entries(params).filter(([key, value]) => value && value !== "all" && !["page", "size", "sort"].includes(key)))
  if (isRecordCategory(category)) return drop(recordFilterParams(choices.records))
  if (category === "documents") return drop(filterParams(choices.documents))
  if (category === "analytics") return { period: choices.period, ...(choices.period === "custom" ? { from: choices.from, to: choices.to } : {}) }
  return category === "everything" ? {} : drop({ ...choices.checks })
}
export const exportLink = (category: ExportCategory, params: Record<string, string>) => `/exports?${new URLSearchParams({ export: category, ...params })}`
