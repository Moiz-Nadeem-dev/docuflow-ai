export const DOCUMENT_TYPES = ["invoice", "receipt", "purchase_order", "expense", "general"] as const
export type DocumentType = (typeof DOCUMENT_TYPES)[number]

export const DOCUMENT_STATUSES = ["uploaded", "pending", "processing", "processed", "needs_review", "failed"] as const
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number]

export type PaymentStatus = "paid" | "unpaid"

export const TYPE_LABELS: Record<DocumentType, string> = {
  invoice: "Invoice",
  receipt: "Receipt",
  purchase_order: "Purchase order",
  expense: "Expense",
  general: "General",
}

export const STATUS_LABELS: Record<DocumentStatus, string> = {
  uploaded: "Uploaded",
  pending: "Pending",
  processing: "Processing",
  processed: "Processed",
  needs_review: "Needs review",
  failed: "Failed",
}

export interface DocumentRecord {
  id: string
  fileName: string
  type: DocumentType
  status: DocumentStatus
  uploadedAt: Date
  /** Set once extraction has finished, successfully or not. */
  processedAt: Date | null
  party: string | null
  reference: string | null
  documentDate: Date | null
  currency: string
  amount: number | null
  paymentStatus: PaymentStatus | null
  /** Validation notes shown to the reviewer. */
  issues: string[]
  /** Why processing failed, in words a user can act on. */
  error: string | null
}
