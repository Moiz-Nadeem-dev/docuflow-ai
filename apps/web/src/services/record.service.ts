import type { DayRange, Warning } from "@docuflow/shared"
import type { DuplicateStatus, ValidationStatus } from "@/lib/checks"
import { dayRange, recordSearchPattern, stateOptions, type RecordFilters } from "@/lib/record-filters"
import { AppError, toAppError } from "@/lib/errors"
import { amountInput, parseAmount } from "@/lib/money"
import { fieldsOf, RECORDS, type ExpenseCategory, type InvoicePaymentStatus, type OrderStatus, type RecordKind, type ReviewStatus } from "@/lib/records"
import { zonedNow } from "@/lib/preferences"
import { getSupabase } from "@/lib/supabase"
import type { ActivityLogRow, Json, PaymentRow } from "@/types/database.types"
import type { StoredDocument } from "@/types/document.types"
import type { RecordFormValues } from "@/validations/record.schema"
import { DOCUMENT_COLUMNS } from "./document.service"

// Amounts are asked for as text, because JSON numbers would lose digits on the way.

/** One line of a list. Only the columns of its own kind are present. */
export interface RecordRow {
  id: string
  document_id: string | null
  created_by: string | null
  processing_status: ReviewStatus
  file_name: string | null
  created_at: string
  currency?: string | null
  invoice_number?: string | null
  vendor_name?: string | null
  customer_name?: string | null
  invoice_date?: string | null
  due_date?: string | null
  total_amount?: string | null
  balance?: string | null
  payment_status?: InvoicePaymentStatus
  validation_status?: ValidationStatus
  duplicate_status?: DuplicateStatus | null
  merchant_name?: string | null
  receipt_number?: string | null
  receipt_date?: string | null
  payment_method?: string | null
  purchase_order_number?: string | null
  supplier_name?: string | null
  order_date?: string | null
  delivery_date?: string | null
  order_status?: OrderStatus
  expense_date?: string | null
  expense_category?: ExpenseCategory | null
  description?: string | null
  amount?: string | null
  tax?: string | null
  document_title?: string | null
  document_date?: string | null
  summary?: string | null
  organization_names?: string[]
}

const SHARED = "id, document_id, created_by, processing_status, file_name, created_at"
const CHECKS = "validation_status, duplicate_status"
const LIST_COLUMNS: Record<RecordKind, string> = {
  invoice: `${SHARED}, currency, invoice_number, vendor_name, customer_name, invoice_date::text, due_date::text, total_amount::text, balance::text, payment_status, ${CHECKS}`,
  receipt: `${SHARED}, currency, merchant_name, receipt_number, receipt_date::text, tax::text, total_amount::text, payment_method, ${CHECKS}`,
  purchase_order: `${SHARED}, currency, purchase_order_number, supplier_name, customer_name, order_date::text, delivery_date::text, total_amount::text, order_status, ${CHECKS}`,
  expense: `${SHARED}, currency, merchant_name, expense_date::text, expense_category, description, amount::text, tax::text, payment_method, ${CHECKS}`,
  general: `${SHARED}, document_title, document_date::text, summary, organization_names`,
}

export interface RecordPage {
  rows: RecordRow[]
  total: number
  /** The page actually returned, which is lower than asked for if the list has shrunk. */
  page: number
}

type ListQuery = ReturnType<typeof startList>
const startList = (kind: RecordKind, columns: string) => getSupabase().from(RECORDS[kind].list as "invoice_list").select(columns as "*", { count: "exact" })

/** The lists, the counts and the exports all filter here, so an export holds exactly what the list shows. */
export function applyRecordFilters<Q>(start: Q, kind: RecordKind, filters: RecordFilters): Q {
  const { dateKey, party, amountKey } = RECORDS[kind]
  const column = (name: string) => name as "invoice_date"
  let query = start as unknown as ListQuery
  if (filters.state) query = query.eq(column(stateOptions(kind)!.column), filters.state)
  if (filters.review) query = query.eq("processing_status", filters.review as ReviewStatus)
  if (filters.validation) query = query.eq("validation_status", filters.validation as ValidationStatus)
  if (filters.duplicates) query = query.eq("duplicate_status", filters.duplicates as DuplicateStatus)
  if (filters.party && party) query = query.eq(column(party.key), filters.party)
  if (filters.currency) query = query.eq("currency", filters.currency)
  const now = zonedNow()
  const dates = dayRange(filters.date, filters.from, filters.to, now)
  if (dates.from) query = query.gte(column(dateKey), dates.from)
  if (dates.to) query = query.lte(column(dateKey), dates.to)
  const due = dayRange(filters.due, filters.dueFrom, filters.dueTo, now)
  if (due.from) query = query.gte("due_date", due.from)
  if (due.to) query = query.lte("due_date", due.to)
  if (filters.min && amountKey) query = query.gte(column(amountKey), filters.min)
  if (filters.max && amountKey) query = query.lte(column(amountKey), filters.max)
  const pattern = recordSearchPattern(filters.search)
  if (pattern) query = query.like("search_text", pattern)
  return query as unknown as Q
}

/** One page of records. Searching, filtering and sorting all happen in the database. */
export async function listRecords(kind: RecordKind, organizationId: string, filters: RecordFilters, signal?: AbortSignal): Promise<RecordPage> {
  const { dateKey, party, amountKey } = RECORDS[kind]
  // The columns are chosen while running, so the client can't work out the row type itself.
  let query = startList(kind, LIST_COLUMNS[kind]).eq("organization_id", organizationId)
  const column = (name: string) => name as "invoice_date"
  query = applyRecordFilters(query, kind, filters)
  const [sort, ascending] = {
    newest: [dateKey, false],
    oldest: [dateKey, true],
    highest: [amountKey ?? dateKey, false],
    lowest: [amountKey ?? dateKey, true],
    due: ["due_date", true],
    party: [party?.key ?? dateKey, true],
  }[filters.sort] as [string, boolean]
  const start = (filters.page - 1) * filters.size
  // Records without the value come last either way. The id settles ties, so nothing appears on two pages.
  let sorted = query.order(column(sort), { ascending, nullsFirst: false }).order("created_at", { ascending: false }).order("id").range(start, start + filters.size - 1)
  if (signal) sorted = sorted.abortSignal(signal)
  const { data, count, error } = await sorted
  const pastTheEnd = error?.code === "PGRST103" || (!error && data.length === 0 && filters.page > 1)
  if (pastTheEnd) return listRecords(kind, organizationId, { ...filters, page: Math.min(filters.page - 1, Math.max(1, Math.ceil((count ?? 0) / filters.size))) }, signal)
  if (error) throw toAppError(error)
  return { rows: data as unknown as RecordRow[], total: count ?? 0, page: filters.page }
}

export async function filterOptions(kind: RecordKind, organizationId: string): Promise<{ parties: string[]; currencies: string[] }> {
  const { data, error } = await getSupabase().rpc("record_filter_options", { kind, organization_id: organizationId })
  if (error) throw toAppError(error)
  const pick = (option: string) => data.filter((row) => row.option === option).map((row) => row.value)
  return { parties: pick("party"), currencies: pick("currency") }
}

// totals: always one row per currency ------------------------------------------

async function rows<T>(request: PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const { data, error } = await request
  if (error) throw toAppError(error)
  return data ?? []
}
export const invoiceTotals = (organizationId: string, range: DayRange | null = null) => rows(getSupabase().rpc("invoice_totals", { organization_id: organizationId, date_from: range?.from ?? null, date_to: range?.to ?? null }))
export const receiptTotals = (organizationId: string, range: DayRange | null = null) => rows(getSupabase().rpc("receipt_totals", { organization_id: organizationId, date_from: range?.from ?? null, date_to: range?.to ?? null }))
export const monthlyTotals = (organizationId: string) => rows(getSupabase().rpc("monthly_totals", { organization_id: organizationId }))
/** Expense totals for exactly what the list shows. */
export function expenseTotals(organizationId: string, filters: RecordFilters) {
  const { from, to } = dayRange(filters.date, filters.from, filters.to, zonedNow())
  return rows(
    getSupabase().rpc("expense_totals", {
      organization_id: organizationId, date_from: from, date_to: to, category: filters.state || null, merchant: filters.party || null, only_currency: filters.currency || null,
      only_status: filters.review || null, only_validation: filters.validation || null, only_duplicates: filters.duplicates || null, amount_min: filters.min || null, amount_max: filters.max || null, search: recordSearchPattern(filters.search),
    }),
  )
}

// one record ---------------------------------------------------------------------

export interface LineItem {
  description: string | null
  quantity: string | null
  unit_price: string | null
  total: string | null
}
export type Payment = Omit<PaymentRow, "amount"> & { amount: string }

export interface BusinessRecord {
  id: string
  document_id: string | null
  created_by: string | null
  source: "extraction" | "manual"
  processing_status: "processed" | "needs_review"
  edited_fields: string[]
  /** What the AI read, never changed by editing. Null when typed in by hand. */
  extracted_data: Record<string, unknown> | null
  extraction_warnings: Warning[]
  /** The moment of the last change. Saving is refused if it has moved on. */
  updated_at: string
  values: Record<string, string | null>
  items: LineItem[]
  invoice: { amount_paid: string; payment_status: InvoicePaymentStatus; payments: Payment[] } | null
  document: StoredDocument | null
  history: ActivityLogRow[]
}

const META = "id, document_id, created_by, source, processing_status, edited_fields, extracted_data, extraction_warnings, updated_at::text"

/** Everything the record page shows. Null when it's gone or belongs to someone else. */
export async function getRecord(kind: RecordKind, id: string): Promise<BusinessRecord | null> {
  const db = getSupabase()
  const { table, items: itemTable, itemsParent } = RECORDS[kind]
  const columns = fieldsOf(kind).filter((field) => field.key !== "document_id").map((field) => (field.type === "money" || field.type === "date" ? `${field.key}::text` : field.key))
  const isInvoice = kind === "invoice"
  const none = Promise.resolve({ data: [], error: null })
  const [record, items, payments, status, history] = await Promise.all([
    db.from(table as "invoices").select([META, ...columns, ...(isInvoice ? ["amount_paid::text"] : [])].join(", ") as "*").eq("id", id).maybeSingle(),
    itemTable ? db.from(itemTable as "invoice_line_items").select("description, quantity::text, unit_price::text, total::text").eq(itemsParent as "invoice_id", id).order("position") : none,
    isInvoice ? db.from("invoice_payments").select("id, invoice_id, organization_id, amount::text, payment_date::text, payment_reference, notes, created_by, created_at").eq("invoice_id", id).order("payment_date").order("created_at") : none,
    // "Overdue" depends on today, so it comes from the list.
    isInvoice ? db.from("invoice_list").select("payment_status").eq("id", id) : none,
    db.from("activity_logs").select("*").eq("record_id", id).order("created_at", { ascending: false }).limit(100),
  ])
  const error = record.error ?? items.error ?? payments.error ?? status.error ?? history.error
  if (error) throw toAppError(error)
  if (!record.data) return null
  const row = record.data as unknown as Record<string, unknown> & BusinessRecord & { amount_paid: string }
  const document = row.document_id ? await getDocument(row.document_id) : null
  return {
    id: row.id,
    document_id: row.document_id,
    created_by: row.created_by,
    source: row.source,
    processing_status: row.processing_status,
    edited_fields: row.edited_fields,
    extracted_data: row.extracted_data,
    extraction_warnings: row.extraction_warnings,
    updated_at: row.updated_at,
    values: Object.fromEntries(fieldsOf(kind).map(({ key }) => [key, (row[key] as string | null) ?? null])),
    items: items.data as LineItem[],
    invoice: isInvoice ? { amount_paid: row.amount_paid, payment_status: (status.data as { payment_status: InvoicePaymentStatus }[])[0]?.payment_status ?? "unpaid", payments: payments.data as Payment[] } : null,
    document,
    history: history.data as ActivityLogRow[],
  }
}

export async function getDocument(id: string): Promise<StoredDocument | null> {
  const { data, error } = await getSupabase().from("documents").select(DOCUMENT_COLUMNS).eq("id", id).is("deletion_requested_at", null).maybeSingle()
  if (error) throw toAppError(error)
  return data
}

/** Records made from a document or linked to it. */
export async function findRecords(documentId: string): Promise<{ kind: RecordKind; id: string }[]> {
  const found = await Promise.all(
    (Object.keys(RECORDS) as RecordKind[]).map(async (kind) => {
      const { data, error } = await getSupabase().from(RECORDS[kind].table as "invoices").select("id").eq("document_id", documentId)
      if (error) throw toAppError(error)
      return data.map(({ id }) => ({ kind, id }))
    }),
  )
  return found.flat()
}

/** Recent documents an expense can be linked to. */
export async function listDocumentNames(organizationId: string): Promise<{ id: string; file_name: string }[]> {
  const { data, error } = await getSupabase().from("documents").select("id, file_name").eq("organization_id", organizationId).is("deletion_requested_at", null).order("uploaded_at", { ascending: false }).limit(200)
  if (error) throw toAppError(error)
  return data
}

// changes ------------------------------------------------------------------------

/** A record as text boxes show it. */
export function toFormValues(kind: RecordKind, record: Pick<BusinessRecord, "values" | "items">): RecordFormValues {
  return {
    fields: Object.fromEntries(fieldsOf(kind).map(({ key, type }) => [key, type === "money" ? amountInput(record.values[key] ?? null) : (record.values[key] ?? "")])),
    items: record.items.map((item) => ({ description: item.description ?? "", quantity: amountInput(item.quantity, 0), unit_price: amountInput(item.unit_price), total: amountInput(item.total) })),
  }
}

/** What was typed, as the database takes it: amounts without commas, empty as null. */
function toChanges(kind: RecordKind, values: RecordFormValues) {
  const fields = Object.fromEntries(
    fieldsOf(kind).map(({ key, type }) => {
      const value = (values.fields[key] ?? "").trim()
      return [key, value === "" ? null : type === "money" ? parseAmount(value) : type === "currency" ? value.toUpperCase() : value]
    }),
  )
  const number = (value: string) => (value.trim() ? parseAmount(value, { decimals: 6, negative: true }) : null)
  return { fields, items: values.items.map((item) => ({ description: item.description.trim(), quantity: number(item.quantity), unit_price: number(item.unit_price), total: number(item.total) })) }
}

async function call(request: PromiseLike<{ error: unknown }>) {
  const { error } = await request
  if (error) throw toAppError(error)
}

export async function createRecord(kind: RecordKind, id: string, organizationId: string, values: RecordFormValues) {
  const { fields, items } = toChanges(kind, values)
  await save(kind, { record_id: id, organization_id: organizationId, version: null, changes: fields, items: RECORDS[kind].items ? items : null })
}

/** Sends only what changed, so fields nobody touched aren't marked as edited. */
export async function saveRecord(kind: RecordKind, record: BusinessRecord, values: RecordFormValues) {
  const before = toChanges(kind, toFormValues(kind, record))
  const after = toChanges(kind, values)
  const changes = Object.fromEntries(Object.entries(after.fields).filter(([key, value]) => value !== before.fields[key]))
  const itemsChanged = JSON.stringify(after.items) !== JSON.stringify(before.items)
  await save(kind, { record_id: record.id, organization_id: null, version: record.updated_at, changes, items: itemsChanged ? after.items : null })
}

async function save(kind: RecordKind, args: { record_id: string; organization_id: string | null; version: string | null; changes: Json; items: Json }) {
  const { error } = await getSupabase().rpc("save_record", { kind, ...args })
  if (error?.code === "23505") throw new AppError("That document is already linked to another expense.", "already_linked")
  if (error) throw toAppError(error)
}

export const markReviewed = (kind: RecordKind, id: string) => call(getSupabase().rpc("mark_reviewed", { kind, record_id: id }))
export const deleteRecord = (kind: RecordKind, id: string) => call(getSupabase().rpc("delete_record", { kind, record_id: id }))
/** Files the saved AI result as it is, replacing corrections. The AI isn't called again. */
export const applyExtraction = (documentId: string) => call(getSupabase().rpc("apply_extraction", { document_id: documentId }))
export const removePayments = (invoiceId: string, paymentId: string | null) => call(getSupabase().rpc("remove_payments", { invoice_id: invoiceId, payment_id: paymentId }))
export const setInvoiceCancelled = (invoiceId: string, cancelled: boolean) => call(getSupabase().rpc("set_invoice_cancelled", { invoice_id: invoiceId, cancelled }))

export interface PaymentInput {
  /** Chosen when the form opens, so sending it twice records one payment. */
  id: string
  amount: string
  date: string
  reference: string
  notes: string
  allowOverpayment: boolean
}
export const recordPayment = (invoiceId: string, payment: PaymentInput) =>
  call(getSupabase().rpc("record_payment", { invoice_id: invoiceId, payment_id: payment.id, amount: parseAmount(payment.amount) ?? "", payment_date: payment.date, payment_reference: payment.reference, notes: payment.notes, allow_overpayment: payment.allowOverpayment }))
