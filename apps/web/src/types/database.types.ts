/**
 * Mirrors supabase/migrations. Update it with every schema change, or regenerate it:
 *   npx supabase gen types typescript --linked > apps/web/src/types/database.types.ts
 */
import type { AnalyticsReport, RecordLink } from "@docuflow/shared"

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

type Table<Row, Insert, Update, Relationships extends Relationship[] = []> = {
  Row: Row
  Insert: Insert
  Update: Update
  Relationships: Relationships
}
type Relationship = {
  foreignKeyName: string
  columns: string[]
  isOneToOne: boolean
  referencedRelation: string
  referencedColumns: string[]
}

type ProfileRow = {
  id: string
  full_name: string
  email: string
  avatar_url: string | null
  avatar_path: string | null
  deletion_requested_at: string | null
  created_at: string
  updated_at: string
}
type OrganizationRow = {
  id: string
  name: string
  slug: string
  owner_id: string
  logo_path: string | null
  business_email: string | null
  business_phone: string | null
  business_address: string | null
  country: string | null
  default_currency: string
  time_zone: string | null
  date_format: string
  created_at: string
  updated_at: string
}
type OrganizationMemberRow = {
  id: string
  organization_id: string
  user_id: string
  role: Database["public"]["Enums"]["organization_role"]
  created_at: string
}
type UserPreferencesRow = {
  id: string
  user_id: string
  /** Null: as set on this device. */
  theme: string | null
  /** Null, here and below: same as the organization. */
  default_currency: string | null
  date_format: string | null
  default_document_category: Database["public"]["Enums"]["document_category"]
  ai_processing_accepted_at: string | null
  ai_assistant_accepted_at: string | null
  page_size: number
  dashboard_period: "all" | "30d" | "month" | "last_month" | "year"
  notify_processed: boolean
  notify_failed: boolean
  notify_validation: boolean
  notify_duplicates: boolean
  notify_overdue: boolean
  notify_account: boolean
  created_at: string
  updated_at: string
}
type DocumentRow = {
  id: string
  organization_id: string
  uploaded_by: string | null
  file_name: string
  original_file_name: string
  file_path: string
  file_type: string
  file_size: number
  document_category: Database["public"]["Enums"]["document_category"]
  processing_status: Database["public"]["Enums"]["document_status"]
  uploaded_at: string
  updated_at: string
  deletion_requested_at: string | null
  sort_name: string
  category_confirmed: boolean
}
export type ProcessingJobRow = {
  id: string
  document_id: string
  organization_id: string
  job_status: Database["public"]["Enums"]["job_status"]
  attempts: number
  error_message: string | null
  started_at: string | null
  completed_at: string | null
  created_at: string
  updated_at: string
  requested_by: string | null
  processing_step: "queued" | "reading" | "ocr" | "waiting_for_ai" | "analyzing" | "done"
  error_code: string | null
  retryable: boolean
  next_attempt_at: string | null
  ai_model: string | null
}
export type ExtractionRow = {
  id: string
  document_id: string
  organization_id: string
  job_id: string | null
  document_type: Database["public"]["Enums"]["document_category"] | "unknown"
  detected_type: Database["public"]["Enums"]["document_category"] | "unknown"
  detection_reason: string | null
  extracted_data: Json
  extraction_confidence: number | null
  warnings: Json
  extraction_version: number
  ai_model: string
  created_at: string
  updated_at: string
}
export type ProcessingLogRow = {
  id: string
  document_id: string
  organization_id: string
  job_id: string
  processing_step: string
  status: "started" | "completed" | "retrying" | "failed"
  message: string | null
  created_at: string
}
export type ActivityLogRow = {
  id: string
  organization_id: string
  user_id: string | null
  document_id: string | null
  record_id: string | null
  action: string
  details: Json
  created_at: string
}

// Business records. Nobody writes to these tables directly: see Functions below.
type RecordMeta = {
  id: string
  organization_id: string
  document_id: string | null
  created_by: string | null
  source: "extraction" | "manual"
  processing_status: "processed" | "needs_review"
  edited_fields: string[]
  extracted_data: Json
  extraction_warnings: Json
  reviewed_at: string | null
  reviewed_by: string | null
  notes: string | null
  created_at: string
  updated_at: string
}
type InvoiceRow = RecordMeta & {
  invoice_number: string | null
  invoice_date: string | null
  due_date: string | null
  vendor_name: string | null
  vendor_address: string | null
  vendor_email: string | null
  customer_name: string | null
  customer_address: string | null
  currency: string | null
  subtotal: number | null
  tax: number | null
  discount: number | null
  total_amount: number | null
  amount_paid: number
  cancelled_at: string | null
  payment_status: "unpaid" | "partially_paid" | "paid" | "cancelled"
}
type LineItemRow = { id: string; position: number; description: string | null; quantity: number | null; unit_price: number | null; total: number | null; created_at: string; updated_at: string }
export type PaymentRow = {
  id: string
  invoice_id: string
  organization_id: string
  amount: number
  payment_date: string
  payment_reference: string | null
  notes: string | null
  created_by: string | null
  created_at: string
}
type ReceiptRow = RecordMeta & { merchant_name: string | null; receipt_number: string | null; receipt_date: string | null; currency: string | null; subtotal: number | null; tax: number | null; total_amount: number | null; payment_method: string | null }
type PurchaseOrderRow = RecordMeta & {
  purchase_order_number: string | null
  supplier_name: string | null
  customer_name: string | null
  order_date: string | null
  delivery_date: string | null
  currency: string | null
  total_amount: number | null
  order_status: "draft" | "pending" | "approved" | "completed" | "cancelled"
}
type ExpenseRow = RecordMeta & {
  merchant_name: string | null
  expense_date: string | null
  expense_category: "office_supplies" | "travel" | "software" | "marketing" | "utilities" | "food" | "equipment" | "other" | null
  description: string | null
  amount: number | null
  tax: number | null
  currency: string | null
  payment_method: string | null
}
type GeneralDocumentRow = RecordMeta & { document_title: string | null; document_date: string | null; summary: string | null }
type ExtractionHistoryRow = Pick<ExtractionRow, "id" | "document_id" | "organization_id" | "extraction_version" | "extracted_data" | "warnings" | "ai_model"> & { document_type: string; extracted_at: string }

type ValidationRow = {
  id: string
  organization_id: string
  kind: "invoice" | "receipt" | "purchase_order" | "expense"
  record_id: string
  document_id: string | null
  status: "valid" | "needs_review" | "invalid"
  checked_at: string
  superseded_at: string | null
  created_at: string
}
type ValidationIssueRow = { id: string; validation_id: string; organization_id: string; position: number; field: string; severity: "error" | "warning" | "info"; code: string; message: string; suggestion: string | null }
/** record_id is the newer of the two. */
type DuplicateRow = {
  id: string
  organization_id: string
  kind: ValidationRow["kind"]
  record_id: string
  document_id: string | null
  match_record_id: string
  match_document_id: string | null
  match_type: "exact" | "likely" | "similar"
  match_score: number
  matching_reasons: string[]
  review_status: "pending" | "later" | "confirmed" | "dismissed"
  reviewed_by: string | null
  reviewed_at: string | null
  excluded: boolean
  created_at: string
  updated_at: string
}
type DuplicateActionRow = { id: string; organization_id: string; result_id: string | null; record_id: string; match_record_id: string; action: "confirmed" | "dismissed" | "later" | "reopened"; previous_status: string; user_id: string | null; created_at: string }
/** Added to the lists of the four kinds that are checked. */
type Checks = { validation_status: ValidationRow["status"] | "not_validated"; is_duplicate: boolean; duplicate_status: "possible" | "confirmed" | null }

type ConversationRow = { id: string; organization_id: string; user_id: string; title: string; created_at: string; last_message_at: string }
export type MessageRow = {
  id: string
  conversation_id: string
  organization_id: string
  user_id: string
  role: "user" | "assistant"
  content: string
  reply_to: string | null
  status: "pending" | "answered" | "failed"
  error_code: string | null
  record_links: RecordLink[]
  based_on: string[]
  ai_model: string | null
  created_at: string
  updated_at: string
}
export type ExportRow = {
  id: string
  organization_id: string
  created_by: string | null
  name: string
  format: "csv" | "xlsx" | "json" | "pdf"
  category: "invoice" | "receipt" | "purchase_order" | "expense" | "general" | "documents" | "validation" | "duplicates" | "analytics" | "everything"
  filters: string
  record_count: number
  status: "started" | "completed" | "failed"
  created_at: string
  finished_at: string | null
}
export type NotificationRow = {
  id: string
  user_id: string
  organization_id: string
  type: "processed" | "failed" | "validation" | "duplicates" | "overdue" | "password_changed" | "role_changed"
  subject_id: string
  kind: ValidationRow["kind"] | null
  name: string | null
  read_at: string | null
  created_at: string
}
type InsightRow = { id: string; organization_id: string; created_by: string | null; date_from: string; date_to: string; currency: string; items: { code: string; fact: string; explanation: string; suggestion: string }[]; ai_model: string; created_at: string }

/** The lists add the document's name, its failures, and one string to search. */
type ListRow<Row, Hidden extends string = never> = {
  Row: Omit<Row, Hidden | "processing_status" | "edited_fields" | "extracted_data" | "extraction_warnings" | "reviewed_at" | "reviewed_by" | "notes" | "updated_at"> & {
    processing_status: "processed" | "needs_review" | "failed"
    file_name: string | null
    search_text: string
  }
  Relationships: []
}

// Insert and Update list only what the signed-in role is granted, so code that
// the database would refuse doesn't compile either.
export type Database = {
  public: {
    Tables: {
      profiles: Table<ProfileRow, never, Partial<Pick<ProfileRow, "full_name" | "avatar_path" | "deletion_requested_at">>>
      organizations: Table<OrganizationRow, never, Partial<Omit<OrganizationRow, "id" | "slug" | "owner_id" | "created_at" | "updated_at">>>
      organization_members: Table<
        OrganizationMemberRow,
        never,
        Partial<Pick<OrganizationMemberRow, "role">>,
        [
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      >
      user_preferences: Table<
        UserPreferencesRow,
        never,
        Partial<Omit<UserPreferencesRow, "id" | "user_id" | "created_at" | "updated_at">>
      >
      ai_conversations: Table<ConversationRow, never, Pick<ConversationRow, "title">>
      ai_messages: Table<MessageRow, never, never>
      ai_insights: Table<InsightRow, never, never>
      export_history: Table<ExportRow, Pick<ExportRow, "id" | "organization_id" | "name" | "format" | "category" | "filters">, Pick<ExportRow, "status" | "record_count">>
      notifications: Table<NotificationRow, never, Pick<NotificationRow, "read_at">>
      documents: Table<
        DocumentRow,
        Pick<DocumentRow, "organization_id" | "uploaded_by" | "file_name" | "original_file_name" | "file_path" | "file_type" | "file_size"> &
          Partial<Pick<DocumentRow, "id" | "document_category" | "category_confirmed">>,
        Partial<Pick<DocumentRow, "file_name" | "document_category" | "deletion_requested_at">>
      >
      document_processing_jobs: Table<ProcessingJobRow, never, never>
      document_extracted_data: Table<ExtractionRow, never, never>
      document_processing_logs: Table<ProcessingLogRow, never, never>
      activity_logs: Table<ActivityLogRow, never, never>
      document_extraction_history: Table<ExtractionHistoryRow, never, never>
      invoices: Table<InvoiceRow, never, never>
      invoice_line_items: Table<LineItemRow & { invoice_id: string }, never, never>
      invoice_payments: Table<PaymentRow, never, never>
      receipts: Table<ReceiptRow, never, never>
      purchase_orders: Table<PurchaseOrderRow, never, never>
      purchase_order_line_items: Table<LineItemRow & { purchase_order_id: string }, never, never>
      expenses: Table<ExpenseRow, never, never>
      general_documents: Table<GeneralDocumentRow, never, never>
      document_validations: Table<ValidationRow, never, never>
      document_validation_issues: Table<ValidationIssueRow, never, never>
      duplicate_detection_results: Table<DuplicateRow, never, never>
      duplicate_review_actions: Table<DuplicateActionRow, never, never>
    }
    Views: {
      invoice_list: ListRow<Omit<InvoiceRow, "payment_status"> & { payment_status: InvoiceRow["payment_status"] | "overdue"; balance: number | null } & Checks, "vendor_address" | "vendor_email" | "customer_address" | "subtotal" | "tax" | "discount" | "cancelled_at">
      receipt_list: ListRow<ReceiptRow & Checks>
      purchase_order_list: ListRow<PurchaseOrderRow & Checks>
      expense_list: ListRow<ExpenseRow & Checks>
      general_document_list: ListRow<GeneralDocumentRow & { organization_names: string[]; important_dates: Json }>
      duplicate_list: { Row: Omit<DuplicateRow, "updated_at"> & { settled: boolean } & Record<`${"new" | "old"}_${"number" | "party" | "day" | "currency" | "file_name"}`, string | null> & { new_total: number | null; old_total: number | null }; Relationships: [] }
    }
    Functions: {
      document_counts: {
        Args: { organization_id: string }
        Returns: { category: DocumentRow["document_category"]; status: DocumentRow["processing_status"]; documents: number; bytes: number }[]
      }
      organization_people: { Args: { organization_id: string }; Returns: { user_id: string; full_name: string }[] }
      orphaned_uploads: { Args: Record<never, never>; Returns: string[] }
      start_processing: { Args: { document_id: string }; Returns: { job_id: string; has_text: boolean } }
      report_reading: { Args: { job_id: string; step: string }; Returns: boolean }
      fail_reading: { Args: { job_id: string; code: string }; Returns: undefined }
      // Amounts are text both ways. "version" is the updated_at the person was looking at.
      save_record: { Args: { kind: string; record_id: string; organization_id: string | null; version: string | null; changes: Json; items: Json }; Returns: undefined }
      mark_reviewed: { Args: { kind: string; record_id: string }; Returns: undefined }
      delete_record: { Args: { kind: string; record_id: string }; Returns: undefined }
      apply_extraction: { Args: { document_id: string }; Returns: undefined }
      record_payment: { Args: { invoice_id: string; payment_id: string; amount: string; payment_date: string; payment_reference: string; notes: string; allow_overpayment: boolean }; Returns: undefined }
      remove_payments: { Args: { invoice_id: string; payment_id: string | null }; Returns: undefined }
      review_duplicate: { Args: { result_id: string; decision: string; seen_status: string }; Returns: undefined }
      check_totals: { Args: { organization_id: string }; Returns: { validated: number; valid: number; needs_review: number; invalid: number; not_validated: number; potential_duplicates: number; confirmed_duplicates: number }[] }
      set_invoice_cancelled: { Args: { invoice_id: string; cancelled: boolean }; Returns: undefined }
      invoice_totals: {
        Args: { organization_id: string; date_from: string | null; date_to: string | null }
        Returns: { currency: string | null; invoices: number; paid: number; unpaid: number; partially_paid: number; overdue: number; cancelled: number; duplicates: number; total: string; amount_paid: string; outstanding: string }[]
      }
      receipt_totals: { Args: { organization_id: string; date_from: string | null; date_to: string | null }; Returns: { currency: string | null; receipts: number; duplicates: number; total: string }[] }
      expense_totals: {
        Args: { organization_id: string; date_from: string | null; date_to: string | null; category: string | null; merchant: string | null; only_currency: string | null; only_status: string | null; only_validation: string | null; only_duplicates: string | null; amount_min: string | null; amount_max: string | null; search: string | null }
        Returns: { currency: string | null; expense_category: string | null; expenses: number; duplicates: number; total: string }[]
      }
      analytics_report: { Args: { organization_id: string; date_from: string; date_to: string; time_zone: string }; Returns: AnalyticsReport }
      monthly_totals: { Args: { organization_id: string }; Returns: { month: string; currency: string; invoiced: string; spent: string }[] }
      record_filter_options: { Args: { kind: string; organization_id: string }; Returns: { option: string; value: string }[] }
      refresh_notifications: { Args: { organization_id: string }; Returns: undefined }
      log_document_download: { Args: { document_id: string }; Returns: undefined }
    }
    Enums: {
      organization_role: "owner" | "admin" | "member"
      document_category: "invoice" | "receipt" | "purchase_order" | "expense" | "general"
      document_status: "uploaded" | "pending" | "processing" | "processed" | "needs_review" | "failed"
      job_status: "queued" | "processing" | "completed" | "failed"
    }
    CompositeTypes: Record<never, never>
  }
}

export type Profile = ProfileRow
export type Organization = OrganizationRow
export type Preferences = UserPreferencesRow
export type OrganizationRole = Database["public"]["Enums"]["organization_role"]
