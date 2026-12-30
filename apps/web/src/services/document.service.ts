import { dateBounds, searchCondition, type LibraryFilters } from "@/lib/document-filters"
import type { DocumentStatus, DocumentType } from "@/lib/documents"
import { AppError, toAppError } from "@/lib/errors"
import { getSupabase } from "@/lib/supabase"
import type { StoredDocument } from "@/types/document.types"
import { storageFileName } from "@/validations/document.schema"
import { fetchFile, isAbort, removeFiles, uploadFile } from "./storage.service"

export const DOCUMENT_COLUMNS = "id, organization_id, uploaded_by, file_name, original_file_name, file_path, file_type, file_size, document_category, processing_status, uploaded_at, category_confirmed"

const SORTS = {
  newest: ["uploaded_at", false],
  oldest: ["uploaded_at", true],
  name_asc: ["sort_name", true],
  name_desc: ["sort_name", false],
  largest: ["file_size", false],
  smallest: ["file_size", true],
} as const

export interface DocumentPage {
  documents: StoredDocument[]
  total: number
  /** The page actually returned, which is lower than asked for if the list has shrunk. */
  page: number
}

type ListQuery = ReturnType<typeof startList>
const startList = (columns: string) => getSupabase().from("documents").select(columns as "*", { count: "exact" }).is("deletion_requested_at", null)

/** Shared with the exports, so an export holds exactly what the library shows. */
export function applyDocumentFilters<Q>(start: Q, filters: LibraryFilters): Q {
  let query = start as unknown as ListQuery
  if (filters.category !== "all") query = query.eq("document_category", filters.category)
  if (filters.status !== "all") query = query.eq("processing_status", filters.status)
  if (filters.file === "pdf") query = query.eq("file_type", "application/pdf")
  if (filters.file === "image") query = query.in("file_type", ["image/png", "image/jpeg", "image/webp"])
  const { from, before } = dateBounds(filters, new Date())
  if (from) query = query.gte("uploaded_at", from.toISOString())
  if (before) query = query.lt("uploaded_at", before.toISOString())
  const search = searchCondition(filters.search)
  if (search) query = query.or(search)
  return query as unknown as Q
}

/** One page of the organization's documents. Searching, filtering and sorting all happen in the database. */
export async function listDocuments(organizationId: string, filters: LibraryFilters, signal: AbortSignal): Promise<DocumentPage> {
  const [column, ascending] = SORTS[filters.sort]
  const start = (filters.page - 1) * filters.size
  let query = startList(DOCUMENT_COLUMNS).eq("organization_id", organizationId)
  query = applyDocumentFilters(query, filters)

  // The id settles ties, so a document can't appear on two pages.
  const { data, count, error } = await query.order(column, { ascending }).order("id").range(start, start + filters.size - 1).abortSignal(signal)
  const pastTheEnd = error?.code === "PGRST103" || (!error && data.length === 0 && filters.page > 1)
  if (pastTheEnd) return listDocuments(organizationId, { ...filters, page: Math.min(filters.page - 1, Math.max(1, Math.ceil((count ?? 0) / filters.size))) }, signal)
  if (error) throw toAppError(error)
  return { documents: data, total: count ?? 0, page: filters.page }
}

export async function listRecentDocuments(organizationId: string, limit: number): Promise<StoredDocument[]> {
  const { data, error } = await getSupabase()
    .from("documents")
    .select(DOCUMENT_COLUMNS)
    .eq("organization_id", organizationId)
    .is("deletion_requested_at", null)
    .order("uploaded_at", { ascending: false })
    .limit(limit)
  if (error) throw toAppError(error)
  return data
}

export interface DocumentCount {
  category: DocumentType
  status: DocumentStatus
  documents: number
  bytes: number
}

export async function countDocuments(organizationId: string): Promise<DocumentCount[]> {
  const { data, error } = await getSupabase().rpc("document_counts", { organization_id: organizationId })
  if (error) throw toAppError(error)
  return data
}

/** Names of the organization's people, by user id. */
export async function listPeople(organizationId: string): Promise<Map<string, string>> {
  const { data, error } = await getSupabase().rpc("organization_people", { organization_id: organizationId })
  if (error) throw toAppError(error)
  return new Map(data.map((person) => [person.user_id, person.full_name]))
}

export interface UploadInput {
  /** Chosen before the upload and kept for retries, so repeating one never makes a second document. */
  id: string
  file: File
  type: string
  /** "auto" leaves the category to be detected when the document is processed. */
  category: DocumentType | "auto"
  organizationId: string
  userId: string
}

/** Matches private.has_storage_room, which is what refuses the upload. */
const MAX_ORGANIZATION_BYTES = 200 * 1024 * 1024
async function isStorageFull(organizationId: string): Promise<boolean> {
  const { data } = await getSupabase().rpc("document_counts", { organization_id: organizationId })
  return (data ?? []).reduce((sum, row) => sum + row.bytes, 0) >= MAX_ORGANIZATION_BYTES
}

/** Stores the file, then its record. If the record is refused, the file is removed again. */
export async function uploadDocument(input: UploadInput, options: { onProgress: (fraction: number) => void; onSaving: () => void; signal: AbortSignal }): Promise<void> {
  const { id, file, type, category, organizationId, userId } = input
  const path = `${organizationId}/${userId}/${id}/${storageFileName(file.name)}`
  // If this fails too, the file is picked up later by finishInterruptedWork.
  const undo = () => removeFiles([path]).catch(() => undefined)

  try {
    await uploadFile(path, file, type, options)
    options.signal.throwIfAborted()
  } catch (error) {
    if (isAbort(error)) await undo()
    if (toAppError(error).code === "forbidden" && (await isStorageFull(organizationId))) throw new AppError("Your organization has used its 200 MB of storage. Delete documents you no longer need, then try again.", "storage_full")
    throw error
  }

  options.onSaving()
  const { error } = await getSupabase().from("documents").insert({
    id,
    organization_id: organizationId,
    uploaded_by: userId,
    file_name: file.name.trim(),
    original_file_name: file.name.trim(),
    file_path: path,
    file_type: type,
    file_size: file.size,
    document_category: category === "auto" ? "general" : category,
    category_confirmed: category !== "auto",
  })
  // 23505: this record was saved by an earlier try whose answer was lost.
  if (!error || error.code === "23505") return
  const reason = toAppError(error)
  // Offline, the record may or may not have been saved. Keep the file; a retry settles it.
  if (reason.code !== "offline") await undo()
  throw reason
}

async function updateDocument(id: string, changes: { file_name?: string; document_category?: DocumentType }): Promise<StoredDocument> {
  const { data, error } = await getSupabase().from("documents").update(changes).eq("id", id).select(DOCUMENT_COLUMNS).maybeSingle()
  if (error) throw toAppError(error)
  if (!data) throw new AppError("This document no longer exists, or you can't change it.", "document_missing")
  return data
}

export const renameDocument = (id: string, fileName: string) => updateDocument(id, { file_name: fileName })
export const changeCategory = (id: string, category: DocumentType) => updateDocument(id, { document_category: category })

/** Saves the file to the person's device under its original name. */
export async function downloadDocument(document: StoredDocument) {
  const blob = await fetchFile(document.file_path, document.file_type)
  const url = URL.createObjectURL(blob)
  const link = window.document.createElement("a")
  link.href = url
  link.download = document.original_file_name
  link.click()
  // Some browsers read the link after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  // The person has their file either way, so a missing log entry shouldn't look like a failed download.
  await getSupabase().rpc("log_document_download", { document_id: document.id })
}

/**
 * Marks the record, removes the file, then removes the record. The database checks
 * permission at each step and refuses to drop a record whose file still exists, so
 * success here means both are gone. Every step can be repeated.
 */
export async function deleteDocument(document: Pick<StoredDocument, "id" | "file_path">) {
  const documents = () => getSupabase().from("documents")
  const marked = await documents().update({ deletion_requested_at: new Date().toISOString() }).eq("id", document.id).select("id")
  if (marked.error) throw toAppError(marked.error)
  // Someone else already deleted it.
  if (marked.data.length === 0) return
  try {
    await removeFiles([document.file_path])
    const { error } = await documents().delete().eq("id", document.id)
    if (error) throw error
  } catch {
    throw new AppError("The document was removed from your library, but its file isn't fully deleted yet. We'll try again next time you open Documents.", "deletion_unfinished")
  }
}

/**
 * Finishes deletions and clears uploads that were cut off, for example by a closed tab.
 * Returns how many deletions are still waiting.
 */
export async function finishInterruptedWork(organizationId: string, canDelete: (document: Pick<StoredDocument, "uploaded_by">) => boolean): Promise<number> {
  const orphans = await getSupabase().rpc("orphaned_uploads")
  if (orphans.data?.length) await removeFiles(orphans.data).catch(() => undefined)

  const { data, error } = await getSupabase().from("documents").select("id, file_path, uploaded_by").eq("organization_id", organizationId).not("deletion_requested_at", "is", null).limit(50)
  if (error) throw toAppError(error)
  const results = await Promise.allSettled(data.filter(canDelete).map(deleteDocument))
  return results.filter((result) => result.status === "rejected").length
}
