import { EXTRACTION_SCHEMAS, type DocumentPage, type ExtractedData, type Warning } from "@docuflow/shared"
import { AppError, toAppError } from "@/lib/errors"
import { getSupabase } from "@/lib/supabase"
import type { ExtractionRow, ProcessingJobRow, ProcessingLogRow } from "@/types/database.types"
import type { StoredDocument } from "@/types/document.types"
import { isApiConfigured, postToApi } from "./api"
import { DOCUMENT_COLUMNS } from "./document.service"

export const isProcessingConfigured = isApiConfigured

export async function hasAcceptedAi(userId: string): Promise<boolean> {
  const { data, error } = await getSupabase().from("user_preferences").select("ai_processing_accepted_at").eq("user_id", userId).maybeSingle()
  if (error) throw toAppError(error)
  return Boolean(data?.ai_processing_accepted_at)
}

export async function setAiAccepted(userId: string, accepted: boolean) {
  const { error } = await getSupabase().from("user_preferences").update({ ai_processing_accepted_at: accepted ? new Date().toISOString() : null }).eq("user_id", userId)
  if (error) throw toAppError(error)
}

/** Creates the job. The database refuses if one is already running or the limit is reached. */
export async function startProcessing(documentId: string): Promise<{ jobId: string; hasText: boolean }> {
  const { data, error } = await getSupabase().rpc("start_processing", { document_id: documentId })
  if (error) throw toAppError(error)
  return { jobId: data.job_id, hasText: data.has_text }
}

/** Says which step the reading has reached and that this tab is still open. False means the job has ended. */
export async function reportReading(jobId: string, step: "reading" | "ocr"): Promise<boolean> {
  const { data, error } = await getSupabase().rpc("report_reading", { job_id: jobId, step })
  if (error) throw toAppError(error)
  return data
}

export async function failReading(jobId: string, code: string) {
  // The database only takes reasons a browser can know for itself.
  const { error } = await getSupabase().rpc("fail_reading", { job_id: jobId, code: code === "ai_not_configured" ? "api_unavailable" : code })
  if (error) throw toAppError(error)
}

/** Hands the text to the API, which checks it and queues the AI step. */
export async function submitText(jobId: string, pages: DocumentPage[] | null, signal: AbortSignal) {
  const response = await postToApi(`/jobs/${jobId}/submit`, { pages }, { signal, unreachable: "The processing service couldn't be reached. Try again in a moment." })
  if (response.ok) return
  const body = (await response.json().catch(() => ({}))) as { code?: string }
  // The API has already closed the job with this reason.
  if (body.code === "unsupported_file" || body.code === "job_not_active") throw new AppError("", "job_closed")
  throw new AppError("", body.code === "too_long" || body.code === "file_unavailable" || body.code === "ai_not_configured" ? body.code : "api_unavailable")
}

export type JobState = Pick<ProcessingJobRow, "job_status" | "processing_step" | "error_code">

export async function getJob(jobId: string): Promise<JobState | null> {
  const { data, error } = await getSupabase().from("document_processing_jobs").select("job_status, processing_step, error_code").eq("id", jobId).maybeSingle()
  if (error) throw toAppError(error)
  return data
}

export interface Extraction extends Omit<ExtractionRow, "extracted_data" | "warnings"> {
  extracted_data: ExtractedData | Record<string, never>
  warnings: Warning[]
}
export interface DocumentResults {
  document: StoredDocument
  extraction: Extraction | null
  jobs: ProcessingJobRow[]
  logs: ProcessingLogRow[]
}

/** Postgres stores JSON with its keys sorted by length. The schema puts them back in reading order. */
function toExtraction(row: ExtractionRow): Extraction {
  const parsed = row.document_type === "unknown" ? null : EXTRACTION_SCHEMAS[row.document_type].safeParse(row.extracted_data)
  return { ...row, extracted_data: parsed?.success ? parsed.data : (row.extracted_data as ExtractedData), warnings: row.warnings as unknown as Warning[] }
}

/** Everything the document page shows. Null when the document is gone or belongs to someone else. */
export async function getDocumentResults(documentId: string): Promise<DocumentResults | null> {
  const db = getSupabase()
  const [document, extraction, jobs, logs] = await Promise.all([
    db.from("documents").select(DOCUMENT_COLUMNS).eq("id", documentId).is("deletion_requested_at", null).maybeSingle(),
    db.from("document_extracted_data").select("*").eq("document_id", documentId).maybeSingle(),
    db.from("document_processing_jobs").select("*").eq("document_id", documentId).order("created_at", { ascending: false }).limit(10),
    db.from("document_processing_logs").select("*").eq("document_id", documentId).order("created_at", { ascending: false }).limit(200),
  ])
  const error = document.error ?? extraction.error ?? jobs.error ?? logs.error
  if (error) throw toAppError(error)
  if (!document.data) return null
  return { document: document.data, extraction: extraction.data && toExtraction(extraction.data), jobs: jobs.data ?? [], logs: (logs.data ?? []).reverse() }
}
