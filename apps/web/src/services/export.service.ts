import { periodRange, sumTotals, todayIn, type AnalyticsReport } from "@docuflow/shared"
import { describeReasons, DUPLICATE_STATUSES, isChecked, MATCH_TYPES, REVIEW_DECISIONS, SEVERITIES, VALIDATION_STATUSES, type CheckedKind } from "@/lib/checks"
import { activeFilters, DATE_RANGES, dateBounds } from "@/lib/document-filters"
import { STATUS_LABELS, TYPE_LABELS } from "@/lib/documents"
import { AppError, toAppError } from "@/lib/errors"
import { checkStatuses, choiceParams, EXPORT_CATEGORIES, isRecordCategory, MAX_RECORDS, type ExportCategory, type ExportChoices } from "@/lib/export/choices"
import { buildFile, saveFile } from "@/lib/export/files"
import { column, totalsBy, type Column, type Report, type Row, type Sheet } from "@/lib/export/report"
import { formatDay } from "@/lib/format"
import { currentTimeZone } from "@/lib/preferences"
import { activeRecordFilters, DEFAULT_RECORD_FILTERS } from "@/lib/record-filters"
import { EXPENSE_CATEGORIES, fieldsOf, ORDER_STATUSES, PAYMENT_STATUSES, recordName, RECORDS, REVIEW_STATUSES, type RecordKind } from "@/lib/records"
import { getSupabase } from "@/lib/supabase"
import type { ExportRow, Organization } from "@/types/database.types"
import { getReport } from "./assistant.service"
import { applyDocumentFilters, listPeople } from "./document.service"
import { applyRecordFilters } from "./record.service"

const PAGE = 500
/** Ids per request, so the address stays short enough for every server on the way. */
const IDS = 120
const CHECKED: Record<CheckedKind, string> = { invoice: "Invoice", receipt: "Receipt", purchase_order: "Purchase order", expense: "Expense" }

type Data = Record<string, unknown>
type Progress = (done: number) => void
interface Context {
  organization: Organization
  choices: ExportChoices
  /** Exactly these records, whatever the filters say. */
  selected: string[] | null
  progress: Progress
}
/** Table and columns are chosen while running, so the client can't work out the row types itself. */
const from = (table: string, columns: string, count = false) => getSupabase().from(table as "invoices").select(columns as "*", count ? { count: "exact", head: true } : undefined)
type Query = ReturnType<typeof from>

/** Reads everything a query matches, a page at a time and in id order, so nothing is repeated or skipped while others work. */
async function readAll(start: () => Query, limit: number, progress: Progress): Promise<Data[]> {
  const rows: Data[] = []
  for (;;) {
    const last = rows.at(-1)?.id as string | undefined
    const { data, error } = await (last ? start().gt("id", last) : start()).order("id").limit(PAGE)
    if (error) throw toAppError(error)
    rows.push(...(data as unknown as Data[]))
    if (rows.length > limit) throw tooMany(limit)
    progress(rows.length)
    if (data.length < PAGE) return rows
  }
}
const tooMany = (limit: number) => new AppError(`One file can hold ${limit.toLocaleString("en-US")} records in this format. Narrow the filters, for example by date.`, "too_many")

async function readByIds(table: string, columns: string, key: string, ids: string[]): Promise<Data[]> {
  const chunks = Array.from({ length: Math.ceil(ids.length / IDS) }, (_, i) => ids.slice(i * IDS, (i + 1) * IDS))
  const rows: Data[] = []
  for (const chunk of chunks) rows.push(...(await readAll(() => from(table, columns).in(key as "id", chunk), 1_000_000, () => undefined)))
  return rows
}

// records ------------------------------------------------------------------------------

const STATE = { invoice: ["payment_status", "Payment status", PAYMENT_STATUSES], purchase_order: ["order_status", "Order status", ORDER_STATUSES] } as const

const recordQuery = (kind: RecordKind, { organization, choices }: Context, columns: string, count = false) => applyRecordFilters(from(RECORDS[kind].list, columns, count).eq("organization_id", organization.id), kind, choices.records)

async function records(kind: RecordKind, context: Context, limit: number): Promise<{ sheets: Sheet[]; notes: string[]; count: number }> {
  const { table, items, itemsParent, dateKey, amountKey } = RECORDS[kind]
  const { selected, organization, choices, progress } = context
  const checked = isChecked(kind)
  const listColumns = ["id", "file_name", "processing_status", "created_at", ...(checked ? ["validation_status", "duplicate_status", "is_duplicate"] : []), ...(kind === "invoice" ? ["payment_status", "amount_paid::text", "balance::text"] : [])].join(", ")
  const listed = selected
    ? (await readByIds(RECORDS[kind].list, `${listColumns}, organization_id`, "id", selected)).filter((row) => row.organization_id === organization.id)
    : await readAll(() => recordQuery(kind, context, listColumns), limit, progress)
  const fields = fieldsOf(kind).filter((field) => field.type !== "document" && field.key !== "order_status")
  const detailColumns = ["id", ...fields.map(({ key, type }) => (type === "money" || type === "date" ? `${key}::text` : key)), ...(kind === "purchase_order" ? ["order_status"] : []), ...(kind === "general" ? ["extracted_data"] : [])].join(", ")
  const ids = listed.map((row) => String(row.id))
  const details = new Map((await readByIds(table, detailColumns, "id", ids)).map((row) => [row.id, row]))
  const state = kind === "invoice" || kind === "purchase_order" ? STATE[kind] : null

  const raw = listed
    .map((row) => ({ ...details.get(row.id), ...row }) as Data)
    .sort((a, b) => String(b[dateKey] ?? "").localeCompare(String(a[dateKey] ?? "")) || String(b.created_at).localeCompare(String(a.created_at)))
  const rows: Row[] = raw.map((row) => ({
    ...(row as Row),
    ...(row.expense_category ? { expense_category: EXPENSE_CATEGORIES[row.expense_category as keyof typeof EXPENSE_CATEGORIES] } : {}),
    ...(state ? { [state[0]]: state[2][row[state[0]] as keyof (typeof state)[2]] } : {}),
    processing_status: REVIEW_STATUSES[row.processing_status as keyof typeof REVIEW_STATUSES],
    ...(checked
      ? {
          validation_status: VALIDATION_STATUSES[row.validation_status as keyof typeof VALIDATION_STATUSES],
          duplicate_status: row.duplicate_status ? DUPLICATE_STATUSES[row.duplicate_status as keyof typeof DUPLICATE_STATUSES] : null,
          in_totals: counts(row) ? "Yes" : "No",
        }
      : {}),
    ...(kind === "general" ? generalDetails(row.extracted_data) : {}),
  }))

  const main = new Set(["invoice_number", "vendor_name", "invoice_date", "due_date", "customer_name", "currency", "total_amount", "merchant_name", "receipt_number", "receipt_date", "payment_method", "purchase_order_number", "supplier_name", "order_date", "delivery_date", "expense_date", "expense_category", "description", "amount", "tax", "document_title", "document_date", "summary"])
  if (kind === "invoice") main.delete("tax")
  const columns: Column[] = [
    ...fields.filter((field) => field.key !== "notes").map(({ key, label, type }) => column(key, label, type === "money" ? "money" : type === "date" ? "day" : "text", !main.has(key))),
    ...(kind === "invoice" ? [column("amount_paid", "Paid", "money"), column("balance", "Balance", "money")] : []),
    ...(state ? [column(state[0], state[1])] : []),
    ...(kind === "general" ? [column("organizations", "Organizations"), column("people", "People", "text", true), column("dates", "Important dates", "text", true), column("facts", "Key information", "text", true)] : []),
    ...(checked ? [column("validation_status", "Validation"), column("duplicate_status", "Duplicate", "text", true), column("in_totals", "In totals")] : []),
    column("processing_status", "Processing", "text", true), column("notes", "Notes", "text", true), column("file_name", "Document", "text", true), column("created_at", "Added", "time", true), column("id", "Record ID", "text", true),
  ]
  const { title } = RECORDS[kind]
  const sheets: Sheet[] = [{ key: table, title, columns, rows }]
  const notes: string[] = []
  if (amountKey) {
    const left = rows.filter((row) => row.in_totals === "No").length
    notes.push("Totals are per currency. Different currencies are never added together or converted.")
    if (left > 0) notes.push(`${left} ${left === 1 ? "record is" : "records are"} listed but left out of totals, because ${left === 1 ? "it's" : "they're"} cancelled or marked as a duplicate.`)
  }
  if (choices.extras && amountKey) {
    const sums = kind === "invoice" ? ["total_amount", "amount_paid", "balance"] : kind === "purchase_order" ? ["total_amount"] : [amountKey, "tax"]
    const labels: Record<string, string> = { total_amount: "Total", amount_paid: "Paid", balance: "Outstanding", tax: "Tax", amount: "Total" }
    const totals = (key: string, name: string, group?: [string, string]): Sheet => ({
      key, title: name,
      columns: [column("currency", "Currency"), ...(group ? [column(...group)] : []), column("records", kind === "purchase_order" ? "Orders" : title, "number"), ...sums.map((sum) => column(sum, labels[sum]!, "money")), column("left_out", "Left out", "number")],
      rows: totalsBy(rows, sums, (row) => row.in_totals === "Yes", group?.[0]),
    })
    // First, so a PDF opens with them.
    sheets.unshift(totals("totals", "Totals"), ...(kind === "expense" ? [totals("totals_by_category", "Totals by category", ["expense_category", "Category"])] : []))
    if (items && itemsParent) {
      const names = new Map(raw.map((row, i) => [row.id, { name: recordName(kind, row), currency: rows[i]!.currency, order: i }]))
      const lines = await readByIds(items, `id, ${itemsParent}, position, description, quantity::text, unit_price::text, total::text`, itemsParent, ids)
      lines.sort((a, b) => names.get(a[itemsParent])!.order - names.get(b[itemsParent])!.order || Number(a.position) - Number(b.position))
      sheets.push({
        key: "line_items", title: "Line items",
        columns: [column("record", kind === "invoice" ? "Invoice" : "Order"), column("line", "Line", "number"), column("description", "Description"), column("quantity", "Quantity", "number"), column("currency", "Currency"), column("unit_price", "Unit price", "money"), column("total", "Total", "money"), column("record_id", "Record ID", "text", true)],
        rows: lines.map((line) => ({ ...(line as Row), quantity: line.quantity === null ? null : String(line.quantity).replace(/\.0+$|(\.\d*?)0+$/, "$1"), line: Number(line.position), record: names.get(line[itemsParent])!.name, currency: names.get(line[itemsParent])!.currency, record_id: String(line[itemsParent]) })),
      })
    }
  }
  return { sheets, notes, count: rows.length }
}
/** The same rule as everywhere else in the app: duplicates and cancelled records don't count. */
const counts = (row: Data) => !row.is_duplicate && row.payment_status !== "cancelled" && row.order_status !== "cancelled"

/** Details of a general document that have no field of their own. */
function generalDetails(data: unknown): Row {
  const read = (data ?? {}) as { organization_names?: string[]; people_names?: string[]; important_dates?: { date: string | null; description: string | null }[]; key_information?: { label: string | null; value: string | null }[] }
  return {
    organizations: read.organization_names?.join("; "),
    people: read.people_names?.join("; "),
    dates: read.important_dates?.map(({ date, description }) => [date, description].filter(Boolean).join(": ")).join("; "),
    facts: read.key_information?.map(({ label, value }) => [label, value].filter(Boolean).join(": ")).join("; "),
  }
}

// documents and checks -----------------------------------------------------------------

const documentQuery = ({ organization, choices }: Context, columns: string, count = false) => applyDocumentFilters(from("documents", columns, count).eq("organization_id", organization.id).is("deletion_requested_at" as "id", null), choices.documents)

async function documents(context: Context, limit: number) {
  const listed = await readAll(() => documentQuery(context, "id, file_name, file_type, file_size, document_category, processing_status, uploaded_at, uploaded_by"), limit, context.progress)
  const ids = listed.map((row) => String(row.id))
  const [people, extracted, validated] = await Promise.all([listPeople(context.organization.id), readByIds("document_extracted_data", "id, document_id, detected_type, extraction_confidence, warnings, created_at", "document_id", ids), readByIds("document_validations", "id, document_id, status, superseded_at", "document_id", ids)])
  const names = new Map(people)
  const found = new Map(extracted.map((row) => [row.document_id, row]))
  const status = new Map(validated.filter((row) => row.superseded_at === null).map((row) => [row.document_id, row.status as keyof typeof VALIDATION_STATUSES]))
  const rows: Row[] = listed.sort((a, b) => String(b.uploaded_at).localeCompare(String(a.uploaded_at))).map((row) => {
    const extraction = found.get(row.id)
    return {
      ...(row as Row),
      document_category: TYPE_LABELS[row.document_category as keyof typeof TYPE_LABELS],
      processing_status: STATUS_LABELS[row.processing_status as keyof typeof STATUS_LABELS],
      uploaded_by: names.get(String(row.uploaded_by)) ?? null,
      detected_type: extraction ? (TYPE_LABELS[extraction.detected_type as keyof typeof TYPE_LABELS] ?? "Not recognized") : null,
      confidence: extraction?.extraction_confidence == null ? null : Math.round(Number(extraction.extraction_confidence) * 100),
      warnings: extraction ? (extraction.warnings as unknown[]).length : null,
      extracted_at: extraction?.created_at as string | undefined,
      validation: status.has(row.id) ? VALIDATION_STATUSES[status.get(row.id)!] : null,
    }
  })
  const sheet: Sheet = {
    key: "documents", title: "Uploaded documents", rows,
    columns: [column("file_name", "File name"), column("document_category", "Type"), column("processing_status", "Processing"), column("validation", "Validation"), column("uploaded_at", "Uploaded", "time"), column("uploaded_by", "Uploaded by"), column("detected_type", "Type found by AI", "text", true), column("confidence", "AI confidence (%)", "number", true), column("warnings", "Extraction warnings", "number", true), column("extracted_at", "Extracted", "time", true), column("file_type", "File type", "text", true), column("file_size", "Size (bytes)", "number", true), column("id", "Document ID", "text", true)],
  }
  return { sheets: [sheet], notes: [], count: rows.length }
}

function checkQuery(table: string, dateKey: string, statusKey: string, { organization, choices: { checks } }: Context, columns: string, count = false) {
  let query = from(table, columns, count).eq("organization_id", organization.id)
  if (checks.kind) query = query.eq("kind" as "id", checks.kind)
  if (checks.status) query = query.eq(statusKey as "id", checks.status)
  const bounds = dateBounds(checks, new Date())
  if (bounds.from) query = query.gte(dateKey as "id", bounds.from.toISOString())
  if (bounds.before) query = query.lt(dateKey as "id", bounds.before.toISOString())
  return query
}
const validationQuery = (context: Context, columns: string, count = false) => checkQuery("document_validations", "checked_at", "status", context, columns, count).is("superseded_at" as "id", null)
const duplicateQuery = (context: Context, columns: string, count = false) => checkQuery("duplicate_list", "created_at", "review_status", context, columns, count)

async function validation(context: Context, limit: number) {
  const listed = await readAll(() => validationQuery(context, "id, kind, record_id, status, checked_at"), limit, context.progress)
  const names = new Map<unknown, string>()
  for (const kind of Object.keys(CHECKED) as CheckedKind[]) {
    const ids = listed.filter((row) => row.kind === kind).map((row) => String(row.record_id))
    for (const row of await readByIds(RECORDS[kind].list, ["id", "file_name", ...RECORDS[kind].nameKeys].join(", "), "id", ids)) names.set(row.id, recordName(kind, row))
  }
  const issues = await readByIds("document_validation_issues", "id, validation_id, position, severity, field, message, suggestion", "validation_id", listed.map((row) => String(row.id)))
  const byResult = Map.groupBy(issues, (issue) => issue.validation_id)
  listed.sort((a, b) => String(b.checked_at).localeCompare(String(a.checked_at)))
  const rows: Row[] = listed.map((row) => {
    const found = byResult.get(row.id) ?? []
    const of = (severity: string) => found.filter((issue) => issue.severity === severity).length
    return { kind: CHECKED[row.kind as CheckedKind], record: names.get(row.record_id), status: VALIDATION_STATUSES[row.status as keyof typeof VALIDATION_STATUSES], errors: of("error"), warnings: of("warning"), checked_at: String(row.checked_at), record_id: String(row.record_id) }
  })
  const sheets: Sheet[] = [{ key: "validation_results", title: "Validation results", rows, columns: [column("kind", "Type"), column("record", "Record"), column("status", "Result"), column("errors", "Errors", "number"), column("warnings", "Warnings", "number"), column("checked_at", "Checked", "time"), column("record_id", "Record ID", "text", true)] }]
  if (context.choices.extras)
    sheets.push({
      key: "issues", title: "Issues found",
      columns: [column("kind", "Type"), column("record", "Record"), column("severity", "Severity"), column("message", "Issue"), column("suggestion", "Suggestion"), column("record_id", "Record ID", "text", true)],
      rows: listed.flatMap((row) => (byResult.get(row.id) ?? []).sort((a, b) => Number(a.position) - Number(b.position)).map((issue) => ({ kind: CHECKED[row.kind as CheckedKind], record: names.get(row.record_id), severity: SEVERITIES[issue.severity as keyof typeof SEVERITIES], message: String(issue.message), suggestion: issue.suggestion as string | null, record_id: String(row.record_id) }))),
    })
  return { sheets, notes: ["Results are automatic checks. They don't prove that a document is genuine or its figures are right."], count: rows.length }
}

async function duplicates(context: Context, limit: number) {
  const sides = (["new", "old"] as const).flatMap((side) => [`${side}_number`, `${side}_party`, `${side}_day::text`, `${side}_currency`, `${side}_total::text`])
  const [listed, people] = await Promise.all([readAll(() => duplicateQuery(context, ["id, kind, record_id, match_record_id, match_type, matching_reasons, review_status, reviewed_by, reviewed_at, excluded, created_at", ...sides].join(", ")), limit, context.progress), listPeople(context.organization.id)])
  const names = new Map(people)
  const rows: Row[] = listed.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).map((row) => ({
    ...(row as Row),
    kind: CHECKED[row.kind as CheckedKind],
    match: MATCH_TYPES[row.match_type as keyof typeof MATCH_TYPES],
    reasons: describeReasons(row.kind as CheckedKind, row.matching_reasons as string[]),
    decision: REVIEW_DECISIONS[row.review_status as keyof typeof REVIEW_DECISIONS],
    reviewer: names.get(String(row.reviewed_by)) ?? null,
    counted: row.excluded ? "Left out of totals" : "Counted",
  }))
  const side = (key: string, label: string, detail: boolean) => [column(`${key}_number`, `${label}: number`), column(`${key}_party`, `${label}: name`, "text", detail), column(`${key}_day`, `${label}: date`, "day", detail), column(`${key}_currency`, `${label}: currency`, "text", detail), column(`${key}_total`, `${label}: amount`, "money", detail)]
  const sheet: Sheet = {
    key: "duplicates", title: "Duplicate results", rows,
    columns: [column("kind", "Type"), column("match", "Match"), column("reasons", "Why"), ...side("new", "Newer record", false), ...side("old", "Older record", true), column("decision", "Decision"), column("counted", "Newer record in totals"), column("reviewer", "Decided by", "text", true), column("reviewed_at", "Decided", "time", true), column("record_id", "Newer record ID", "text", true), column("match_record_id", "Older record ID", "text", true)],
  }
  return { sheets: [sheet], notes: ["Each row is a pair of records. A record can be in more than one pair."], count: rows.length }
}

// analytics ----------------------------------------------------------------------------

export const analyticsRange = ({ period, from, to }: Pick<ExportChoices, "period" | "from" | "to">) => periodRange(period, todayIn(currentTimeZone(), new Date()), { from, to })

function analyticsSheets(report: AnalyticsReport): Sheet[] {
  const summary = ([["Invoices", report.invoices], ["Receipts", report.receipts], ["Purchase orders", report.orders], ["Expenses", report.expenses]] as const).flatMap(([type, rows]) =>
    [...Map.groupBy(rows, (row) => row.currency)].sort(([a], [b]) => String(a).localeCompare(String(b))).map(([currency, group]) => {
      const { records, total, paid, outstanding, overdue, overdue_amount, duplicates, cancelled } = sumTotals(group)
      const invoices = type === "Invoices"
      return { type, currency: currency ?? "No currency", records, total, paid: invoices ? paid : null, outstanding: invoices ? outstanding : null, overdue: invoices ? overdue : null, overdue_amount: invoices ? overdue_amount : null, left_out: duplicates + cancelled }
    }),
  )
  const stats = report.documents
  return [
    { key: "summary", title: "Summary", rows: summary, columns: [column("type", "Type"), column("currency", "Currency"), column("records", "Records", "number"), column("total", "Total", "money"), column("paid", "Paid", "money"), column("outstanding", "Outstanding", "money"), column("overdue", "Overdue", "number"), column("overdue_amount", "Overdue amount", "money"), column("left_out", "Left out", "number")] },
    { key: "expenses_by_category", title: "Expenses by category", rows: report.expenses.map((row) => ({ ...row, currency: row.currency ?? "No currency", category: row.label ? (EXPENSE_CATEGORIES[row.label as keyof typeof EXPENSE_CATEGORIES] ?? row.label) : "No category" })), columns: [column("currency", "Currency"), column("category", "Category"), column("records", "Expenses", "number"), column("total", "Total", "money")] },
    { key: "largest_vendors", title: "Largest vendors", rows: report.vendors.map(({ currency, label, records, total, paid, outstanding }) => ({ currency: currency ?? "No currency", label, records, total, paid, outstanding })), columns: [column("currency", "Currency"), column("label", "Vendor"), column("records", "Invoices", "number"), column("total", "Total", "money"), column("paid", "Paid", "money"), column("outstanding", "Outstanding", "money")] },
    { key: "documents", title: "Documents uploaded", rows: [["Uploaded", stats.documents], ["Processed", stats.processed], ["Needs review", stats.needs_review], ["Failed", stats.failed], ["Not processed", stats.not_processed], ["Failed validation", stats.invalid]].map(([label, value]) => ({ label: String(label), value: Number(value) })), columns: [column("label", "Documents"), column("value", "Count", "number")] },
  ]
}

async function analytics({ organization, choices }: Context) {
  const range = analyticsRange(choices)
  if (!range) throw new AppError("Choose a start and an end date first.", "no_range")
  const report = await getReport(organization.id, range)
  const sheets = analyticsSheets(report)
  const notes = ["Totals are per currency, by the date on each record. Duplicates and cancelled records are left out."]
  if (report.undated > 0) notes.push(`${report.undated} ${report.undated === 1 ? "record has" : "records have"} no date, so ${report.undated === 1 ? "it isn't" : "they aren't"} in any period.`)
  return { sheets, notes, count: sheets[0]!.rows.reduce((sum, row) => sum + Number(row.records), 0) }
}

// the export itself --------------------------------------------------------------------

/** How many records the choices match, before anything is exported. Null for a summary, which has no list. */
export async function countMatches(organization: Organization, choices: ExportChoices): Promise<number | null> {
  const context: Context = { organization, choices, selected: null, progress: () => undefined }
  const { category } = choices
  if (category === "analytics") return null
  const queries =
    category === "everything" ? [...(Object.keys(RECORDS) as RecordKind[]).map((kind) => from(RECORDS[kind].list, "id", true).eq("organization_id", organization.id)), documentQuery(context, "id", true)]
    : isRecordCategory(category) ? [recordQuery(category, context, "id", true)]
    : [category === "documents" ? documentQuery(context, "id", true) : category === "validation" ? validationQuery(context, "id", true) : duplicateQuery(context, "id", true)]
  const found = await Promise.all(queries)
  return found.reduce((sum, { count, error }) => {
    if (error) throw toAppError(error)
    return sum + (count ?? 0)
  }, 0)
}

async function collect(context: Context, limit: number): Promise<{ sheets: Sheet[]; notes: string[]; count: number }> {
  const { category } = context.choices
  if (isRecordCategory(category)) return records(category, context, limit)
  if (category === "documents") return documents(context, limit)
  if (category === "validation") return validation(context, limit)
  if (category === "duplicates") return duplicates(context, limit)
  if (category === "analytics") return analytics(context)
  const parts = []
  let done = 0
  for (const next of [...(Object.keys(RECORDS) as RecordKind[]), "documents", "validation", "duplicates"] as ExportCategory[]) {
    const base = done
    const part = await collect({ ...context, choices: { ...context.choices, category: next, records: DEFAULT_RECORD_FILTERS, extras: true }, progress: (n) => context.progress(base + n) }, limit)
    // Results of checks are about these records, so they don't count as more of them.
    if (next !== "validation" && next !== "duplicates") done += part.count
    // Each kind has its own totals and line items, so their names say whose they are.
    const { table, title } = isRecordCategory(next) ? RECORDS[next] : { table: "", title: "" }
    parts.push({ ...part, sheets: part.sheets.map((sheet) => (/^(totals|line_items)/.test(sheet.key) ? { ...sheet, key: `${table}_${sheet.key}`, title: `${title}, ${sheet.title.toLowerCase()}` } : sheet)) })
  }
  return { sheets: parts.flatMap((part) => part.sheets), notes: ["Totals are per currency. Duplicates and cancelled records are listed, but left out of totals."], count: done }
}

function describe({ category, records: filters, documents: library, checks, ...choices }: ExportChoices, selected: string[] | null): { period: string; filters: string[] } {
  if (selected) return { period: "Selected records", filters: [`${selected.length} chosen by hand`] }
  if (category === "analytics") {
    const range = analyticsRange(choices)
    return { period: range ? `${formatDay(range.from)} to ${formatDay(range.to)}` : "", filters: [] }
  }
  const dates = (label: string, date: string, from: string, to: string) => (date === "all" ? "All dates" : date !== "custom" ? `${DATE_RANGES[date as keyof typeof DATE_RANGES] ?? { month: "This month", last_month: "Previous month" }[date]}, by ${label}` : from || to ? `${from ? formatDay(from) : "Start"} to ${to ? formatDay(to) : "today"}, by ${label}` : "All dates")
  if (isRecordCategory(category)) return { period: dates(RECORDS[category].dateLabel.toLowerCase(), filters.date, filters.from, filters.to), filters: activeRecordFilters(category, filters).filter((chip) => !("date" in chip.clear)).map((chip) => chip.label) }
  if (category === "documents") return { period: dates("upload date", library.date, library.from, library.to), filters: activeFilters(library).filter((chip) => !("date" in chip.clear)).map((chip) => chip.label) }
  if (category === "everything") return { period: "All dates", filters: [] }
  return { period: dates(category === "validation" ? "check date" : "date found", checks.date, checks.from, checks.to), filters: [checks.kind && CHECKED[checks.kind], checks.status && checkStatuses(category)[checks.status]!].filter((text): text is string => Boolean(text)) }
}

/** Collects the records, makes the file, and starts its download. The history keeps what was exported, never the file. */
export async function runExport(organization: Organization, choices: ExportChoices, selected: string[] | null, progress: Progress): Promise<{ count: number; file: string }> {
  const { category, format } = choices
  const { label } = EXPORT_CATEGORIES[category]
  const limit = MAX_RECORDS[format]
  if (selected && selected.length > limit) throw tooMany(limit)
  const { period, filters } = describe(choices, selected)
  const now = new Date()
  const file = `docuflow-${category === "analytics" ? "financial-summary" : label.toLowerCase().replaceAll(" ", "-")}-${todayIn(currentTimeZone(), now)}`
  const id = crypto.randomUUID()
  const db = getSupabase()
  const { error } = await db.from("export_history").insert({ id, organization_id: organization.id, name: `${label}, ${[period, ...filters].filter(Boolean).join(", ")}`.slice(0, 200), format, category, filters: selected ? "" : new URLSearchParams(choiceParams(choices)).toString().slice(0, 2000) })
  if (error) throw toAppError(error)
  const finish = (status: "completed" | "failed", record_count: number) => db.from("export_history").update({ status, record_count }).eq("id", id)
  try {
    const { sheets, notes, count } = await collect({ organization, choices, selected, progress }, limit)
    if (count === 0) throw new AppError("There's nothing to export for these choices.", "nothing")
    const title = category === "analytics" ? "Financial summary" : category === "everything" ? "All data" : label
    const report: Report = { title, organization: organization.name, period, filters, generatedAt: now, notes, sheets }
    const made = await buildFile(report, format, file)
    saveFile(made)
    // The file is already on its way, so a history that can't be updated isn't the person's problem.
    await finish("completed", count).then(undefined, () => undefined)
    return { count, file: made.name }
  } catch (reason) {
    await finish("failed", 0).then(undefined, () => undefined)
    throw toAppError(reason)
  }
}

export const HISTORY_PAGE = 10
export async function listExports(organizationId: string, page: number): Promise<{ rows: ExportRow[]; total: number }> {
  const { data, count, error } = await getSupabase().from("export_history").select("*", { count: "exact" }).eq("organization_id", organizationId).order("created_at", { ascending: false }).order("id").range((page - 1) * HISTORY_PAGE, page * HISTORY_PAGE - 1)
  if (error) throw toAppError(error)
  return { rows: data, total: count ?? 0 }
}
