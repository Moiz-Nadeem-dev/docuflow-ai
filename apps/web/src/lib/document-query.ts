import type { DocumentRecord, DocumentStatus, DocumentType } from "./documents"

export const SORT_LABELS = {
  newest: "Newest first",
  oldest: "Oldest first",
  highest: "Highest amount",
  lowest: "Lowest amount",
} as const
export type DocumentSort = keyof typeof SORT_LABELS

export interface DocumentQuery {
  search: string
  type: DocumentType | "all"
  status: DocumentStatus | "all"
  sort: DocumentSort
  page: number
  pageSize: number
}

export function queryDocuments(documents: DocumentRecord[], query: DocumentQuery) {
  const needle = query.search.trim().toLowerCase()
  const matches = documents
    .filter((d) => query.type === "all" || d.type === query.type)
    .filter((d) => query.status === "all" || d.status === query.status)
    .filter((d) => !needle || [d.fileName, d.party, d.reference].some((v) => v?.toLowerCase().includes(needle)))
    .sort((a, b) => compare(a, b, query.sort))

  const pageCount = Math.max(1, Math.ceil(matches.length / query.pageSize))
  const page = Math.min(Math.max(1, query.page), pageCount)
  return {
    items: matches.slice((page - 1) * query.pageSize, page * query.pageSize),
    total: matches.length,
    page,
    pageCount,
  }
}

function compare(a: DocumentRecord, b: DocumentRecord, sort: DocumentSort): number {
  if (sort === "newest" || sort === "oldest") {
    const diff = a.uploadedAt.getTime() - b.uploadedAt.getTime()
    return sort === "newest" ? -diff : diff
  }
  // Documents without an amount go last in both directions.
  if (a.amount === null || b.amount === null) return Number(a.amount === null) - Number(b.amount === null)
  return sort === "highest" ? b.amount - a.amount : a.amount - b.amount
}
