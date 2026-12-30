import type { CheckedKind, MatchType, ReviewDecision, Severity, ValidationStatus } from "@/lib/checks"
import { toAppError } from "@/lib/errors"
import { getSupabase } from "@/lib/supabase"

export interface Issue {
  field: string
  severity: Severity
  code: string
  message: string
  suggestion: string | null
}
export interface Validation {
  id: string
  status: Exclude<ValidationStatus, "not_validated">
  checked_at: string
  superseded_at: string | null
  issues: Issue[]
}

/** A record's results, newest first. The first is current unless it has been superseded. */
export async function listValidations(recordId: string): Promise<Validation[]> {
  const db = getSupabase()
  const { data, error } = await db.from("document_validations").select("id, status, checked_at, superseded_at").eq("record_id", recordId).order("created_at", { ascending: false }).limit(10)
  if (error) throw toAppError(error)
  if (data.length === 0) return []
  const issues = await db.from("document_validation_issues").select("validation_id, field, severity, code, message, suggestion").in("validation_id", data.map((row) => row.id)).order("position")
  if (issues.error) throw toAppError(issues.error)
  return data.map((row) => ({ ...row, issues: issues.data.filter((issue) => issue.validation_id === row.id) }))
}

/** The current status of each document that has one. */
export async function documentValidations(documentIds: string[]): Promise<Map<string, ValidationStatus>> {
  if (documentIds.length === 0) return new Map()
  const { data, error } = await getSupabase().from("document_validations").select("document_id, status").in("document_id", documentIds).is("superseded_at", null)
  if (error) throw toAppError(error)
  return new Map(data.map((row) => [row.document_id!, row.status]))
}

interface Side {
  number: string | null
  party: string | null
  day: string | null
  currency: string | null
  total: string | null
  file_name: string | null
  record_id: string
  document_id: string | null
}
export interface DuplicatePair {
  id: string
  kind: CheckedKind
  match_type: MatchType
  matching_reasons: string[]
  review_status: ReviewDecision
  reviewed_by: string | null
  reviewed_at: string | null
  /** The newer record is left out of totals. */
  excluded: boolean
  older: Side
  newer: Side
}

const side = (name: "new" | "old") => `${name}_number, ${name}_party, ${name}_day::text, ${name}_currency, ${name}_total::text, ${name}_file_name`
const PAIR = `id, kind, record_id, document_id, match_record_id, match_document_id, match_type, matching_reasons, review_status, reviewed_by, reviewed_at, excluded, ${side("new")}, ${side("old")}`

function toPair(row: Record<string, unknown>): DuplicatePair {
  const read = (name: "new" | "old", record_id: unknown, document_id: unknown) =>
    ({ ...Object.fromEntries(["number", "party", "day", "currency", "total", "file_name"].map((key) => [key, row[`${name}_${key}`]])), record_id, document_id }) as unknown as Side
  return { ...(row as unknown as DuplicatePair), newer: read("new", row.record_id, row.document_id), older: read("old", row.match_record_id, row.match_document_id) }
}

export type DuplicateFilter = "open" | "later" | "confirmed" | "dismissed"
export const DUPLICATES_PER_PAGE = 10

export async function listDuplicates(organizationId: string, filter: DuplicateFilter, kind: CheckedKind | null, page: number): Promise<{ pairs: DuplicatePair[]; total: number; page: number }> {
  let query = getSupabase().from("duplicate_list").select(PAIR as "*", { count: "exact" }).eq("organization_id", organizationId)
  query = filter === "open" ? query.in("review_status", ["pending", "later"]).eq("settled", false) : query.eq("review_status", filter)
  if (kind) query = query.eq("kind", kind)
  const start = (page - 1) * DUPLICATES_PER_PAGE
  // Put off ones go last, because "pending" sorts after "later".
  const { data, count, error } = await query.order("review_status", { ascending: false }).order("match_score", { ascending: false }).order("created_at", { ascending: false }).order("id").range(start, start + DUPLICATES_PER_PAGE - 1)
  // Deciding on the last pair of the last page leaves that page empty.
  if (page > 1 && (error?.code === "PGRST103" || (!error && data.length === 0))) return listDuplicates(organizationId, filter, kind, page - 1)
  if (error) throw toAppError(error)
  return { pairs: (data as unknown as Record<string, unknown>[]).map(toPair), total: count ?? 0, page }
}

/** Every pair a record is part of, except ones that need no decision any more. */
export async function duplicatesOf(recordId: string): Promise<DuplicatePair[]> {
  const { data, error } = await getSupabase().from("duplicate_list").select(PAIR as "*").or(`record_id.eq.${recordId},match_record_id.eq.${recordId}`).in("review_status", ["pending", "later", "confirmed"]).eq("settled", false).order("match_score", { ascending: false }).order("id").limit(20)
  if (error) throw toAppError(error)
  return (data as unknown as Record<string, unknown>[]).map(toPair)
}

export async function getDuplicate(id: string): Promise<DuplicatePair | null> {
  const { data, error } = await getSupabase().from("duplicate_list").select(PAIR as "*").eq("id", id).maybeSingle()
  if (error) throw toAppError(error)
  return data && toPair(data as unknown as Record<string, unknown>)
}

/** The database refuses it if someone else decided first. Sending the same decision twice records it once. */
export async function reviewDuplicate(pair: DuplicatePair, decision: Exclude<ReviewDecision, "pending">) {
  const { error } = await getSupabase().rpc("review_duplicate", { result_id: pair.id, decision, seen_status: pair.review_status })
  if (error) throw toAppError(error)
}

export async function checkTotals(organizationId: string) {
  const { data, error } = await getSupabase().rpc("check_totals", { organization_id: organizationId })
  if (error) throw toAppError(error)
  return data[0]!
}
