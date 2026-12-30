import { EXPENSE_CATEGORIES, ORDER_STATUSES, PAYMENT_STATUSES } from "@docuflow/shared"
import type { DocumentType } from "./documents"

export { EXPENSE_CATEGORIES, ORDER_STATUSES, PAYMENT_STATUSES }

/** The five kinds of business record, one for each document category. */
export type RecordKind = DocumentType

export type InvoicePaymentStatus = keyof typeof PAYMENT_STATUSES
export type OrderStatus = keyof typeof ORDER_STATUSES
export type ExpenseCategory = keyof typeof EXPENSE_CATEGORIES
/** Whether the values still need a person to check them. Nothing to do with payment. */
export const REVIEW_STATUSES = { processed: "Processed", needs_review: "Needs review", failed: "Failed" } as const
export type ReviewStatus = keyof typeof REVIEW_STATUSES

export interface FieldDef {
  key: string
  label: string
  type: "text" | "email" | "multiline" | "date" | "money" | "currency" | "expense_category" | "order_status" | "document"
  max?: number
}
const text = (key: string, label: string, max = 300): FieldDef => ({ key, label, type: "text", max })
const long = (key: string, label: string, max: number): FieldDef => ({ key, label, type: "multiline", max })
const date = (key: string, label: string): FieldDef => ({ key, label, type: "date" })
const money = (key: string, label: string): FieldDef => ({ key, label, type: "money" })
const CURRENCY: FieldDef = { key: "currency", label: "Currency", type: "currency" }
const NOTES = long("notes", "Notes", 5000)

export interface KindConfig {
  path: string
  title: string
  one: string
  many: string
  table: "invoices" | "receipts" | "purchase_orders" | "expenses" | "general_documents"
  list: "invoice_list" | "receipt_list" | "purchase_order_list" | "expense_list" | "general_document_list"
  sections: { title: string; fields: FieldDef[] }[]
  items: "invoice_line_items" | "purchase_order_line_items" | null
  itemsParent: "invoice_id" | "purchase_order_id" | null
  /** What names the record, best first. */
  nameKeys: string[]
  dateKey: string
  dateLabel: string
  party: { key: string; label: string } | null
  amountKey: string | null
  canCreate: boolean
  search: string
  empty: string
}

export const RECORDS: Record<RecordKind, KindConfig> = {
  invoice: {
    path: "/invoices", title: "Invoices", one: "invoice", many: "invoices", table: "invoices", list: "invoice_list",
    sections: [
      { title: "Invoice", fields: [text("invoice_number", "Invoice number", 100), CURRENCY, date("invoice_date", "Invoice date"), date("due_date", "Due date")] },
      { title: "Vendor", fields: [text("vendor_name", "Vendor name"), { key: "vendor_email", label: "Vendor email", type: "email", max: 320 }, long("vendor_address", "Vendor address", 500)] },
      { title: "Customer", fields: [text("customer_name", "Customer name"), long("customer_address", "Customer address", 500)] },
      { title: "Amounts", fields: [money("subtotal", "Subtotal"), money("tax", "Tax"), money("discount", "Discount"), money("total_amount", "Total")] },
      { title: "Notes", fields: [NOTES] },
    ],
    items: "invoice_line_items", itemsParent: "invoice_id", nameKeys: ["invoice_number", "vendor_name"], dateKey: "invoice_date", dateLabel: "Invoice date",
    party: { key: "vendor_name", label: "Vendor" }, amountKey: "total_amount", canCreate: true,
    search: "Search number, vendor, customer, amount, or document", empty: "Process an invoice document and it's filed here, or add one yourself.",
  },
  receipt: {
    path: "/receipts", title: "Receipts", one: "receipt", many: "receipts", table: "receipts", list: "receipt_list",
    sections: [
      { title: "Receipt", fields: [text("merchant_name", "Merchant"), text("receipt_number", "Receipt number", 100), date("receipt_date", "Date"), text("payment_method", "Payment method", 100)] },
      { title: "Amounts", fields: [CURRENCY, money("subtotal", "Subtotal"), money("tax", "Tax"), money("total_amount", "Total")] },
      { title: "Notes", fields: [NOTES] },
    ],
    items: null, itemsParent: null, nameKeys: ["merchant_name", "receipt_number"], dateKey: "receipt_date", dateLabel: "Receipt date",
    party: { key: "merchant_name", label: "Merchant" }, amountKey: "total_amount", canCreate: true,
    search: "Search merchant, number, amount, or document", empty: "Process a receipt and it's filed here, or add one yourself.",
  },
  purchase_order: {
    path: "/purchase-orders", title: "Purchase Orders", one: "purchase order", many: "purchase orders", table: "purchase_orders", list: "purchase_order_list",
    sections: [
      { title: "Order", fields: [text("purchase_order_number", "Order number", 100), { key: "order_status", label: "Order status", type: "order_status" }, date("order_date", "Order date"), date("delivery_date", "Delivery date")] },
      { title: "Supplier and customer", fields: [text("supplier_name", "Supplier"), text("customer_name", "Customer")] },
      { title: "Amounts", fields: [CURRENCY, money("total_amount", "Total")] },
      { title: "Notes", fields: [NOTES] },
    ],
    items: "purchase_order_line_items", itemsParent: "purchase_order_id", nameKeys: ["purchase_order_number", "supplier_name"], dateKey: "order_date", dateLabel: "Order date",
    party: { key: "supplier_name", label: "Supplier" }, amountKey: "total_amount", canCreate: true,
    search: "Search number, supplier, customer, amount, or document", empty: "Process a purchase order and it's filed here, or add one yourself.",
  },
  expense: {
    path: "/expenses", title: "Expenses", one: "expense", many: "expenses", table: "expenses", list: "expense_list",
    sections: [
      { title: "Expense", fields: [text("merchant_name", "Merchant"), date("expense_date", "Date"), { key: "expense_category", label: "Category", type: "expense_category" }, text("payment_method", "Payment method", 100), long("description", "Description", 1000)] },
      { title: "Amounts", fields: [CURRENCY, money("amount", "Amount"), money("tax", "Tax included")] },
      { title: "More", fields: [{ key: "document_id", label: "Linked document", type: "document" }, NOTES] },
    ],
    items: null, itemsParent: null, nameKeys: ["merchant_name", "description"], dateKey: "expense_date", dateLabel: "Expense date",
    party: { key: "merchant_name", label: "Merchant" }, amountKey: "amount", canCreate: true,
    search: "Search merchant, description, amount, or document", empty: "Add an expense yourself, or process an expense document.",
  },
  general: {
    path: "/general-documents", title: "General Documents", one: "document", many: "documents", table: "general_documents", list: "general_document_list",
    sections: [{ title: "Document", fields: [text("document_title", "Title"), date("document_date", "Date"), long("summary", "Summary", 2000), NOTES] }],
    items: null, itemsParent: null, nameKeys: ["document_title"], dateKey: "document_date", dateLabel: "Document date",
    party: null, amountKey: null, canCreate: false,
    search: "Search title, summary, organization, or notes", empty: "Letters, notices, and anything else that isn't a financial document are filed here once processed.",
  },
}

export const fieldsOf = (kind: RecordKind) => RECORDS[kind].sections.flatMap((section) => section.fields)

/** "an invoice", "a receipt". */
export const withArticle = (kind: RecordKind) => `${/^[aeiou]/.test(RECORDS[kind].one) ? "an" : "a"} ${RECORDS[kind].one}`

/** What to call a record on screen. */
export function recordName(kind: RecordKind, values: Record<string, unknown>): string {
  for (const key of RECORDS[kind].nameKeys) if (typeof values[key] === "string" && values[key]) return values[key]
  return `Untitled ${RECORDS[kind].one}`
}
