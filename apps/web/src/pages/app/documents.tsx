import { ChevronLeft, ChevronRight, Download, LayoutGrid, List, Sparkles } from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { Link, useSearchParams } from "react-router"
import { Notice } from "@/components/common/notice"
import { ChoiceSelect } from "@/components/documents/ChoiceSelect"
import { DocumentGrid } from "@/components/documents/DocumentCard"
import { DocumentFilters } from "@/components/documents/DocumentFilters"
import { DocumentSearch } from "@/components/documents/DocumentSearch"
import { DocumentTable } from "@/components/documents/DocumentTable"
import { DocumentUploader } from "@/components/documents/DocumentUploader"
import { isActive } from "@/components/documents/ProcessingStatus"
import { useDocumentDialogs } from "@/components/documents/useDocumentDialogs"
import { Button } from "@/components/ui/button"
import { useProcessing } from "@/contexts/processing-context"
import { useAccount } from "@/hooks/useAuth"
import { useDocuments, useRefreshWhile } from "@/hooks/useDocuments"
import { notifyDocumentsChanged } from "@/lib/document-events"
import { choiceParams, exportLink, parseChoices } from "@/lib/export/choices"
import { activeFilters, DEFAULT_FILTERS, filterParams, PAGE_SIZES, parseFilters, type LibraryFilters } from "@/lib/document-filters"
import { finishInterruptedWork } from "@/services/document.service"

const VIEW_KEY = "docuflow-library-view"
type View = "list" | "grid"

function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === "grid" ? "grid" : "list"
  } catch {
    return "list"
  }
}

export default function Documents() {
  const [params, setParams] = useSearchParams()
  const filters = useMemo(() => parseFilters(params), [params])
  const { data, error, loading, reload } = useDocuments(filters)
  const { onAction, canDelete, nameOf, dialogs } = useDocumentDialogs()
  const [view, setView] = useState(readView)
  const unfinished = useInterruptedWork()
  const { items, process } = useProcessing()
  useRefreshWhile(data?.documents.some((d) => isActive(d.processing_status)) ?? false, reload)
  // Only what's on this page, so one click can't use up the day's AI quota.
  const unprocessed = data?.documents.filter((d) => d.processing_status === "uploaded" && !items.some((item) => item.documentId === d.id)) ?? []

  // Any new filter starts again from the first page.
  const update = useCallback(
    (changes: Partial<LibraryFilters>) => setParams((current) => filterParams({ ...parseFilters(current), page: 1, ...changes }), { replace: true, preventScrollReset: true }),
    [setParams],
  )
  const search = useCallback((value: string) => update({ search: value }), [update])
  const reset = () => update({ ...DEFAULT_FILTERS, sort: filters.sort, size: filters.size })
  const chooseView = (next: View) => {
    setView(next)
    try {
      localStorage.setItem(VIEW_KEY, next)
    } catch {
      // Storage blocked: the choice lasts until the page is closed.
    }
  }

  const filtered = activeFilters(filters).length > 0
  const isEmpty = data !== null && data.total === 0 && !filtered && !loading
  const pageCount = data ? Math.max(1, Math.ceil(data.total / filters.size)) : 1
  const List_ = view === "grid" ? DocumentGrid : DocumentTable

  return (
    <div className="space-y-5">
      {unfinished.count > 0 && (
        <Notice tone="error">
          {unfinished.count === 1 ? "1 deleted document still has" : `${unfinished.count} deleted documents still have`} a stored file.{" "}
          <button type="button" className="font-medium underline underline-offset-2" onClick={unfinished.retry}>Finish deleting</button>
        </Notice>
      )}
      <DocumentUploader isFirst={isEmpty} />

      {!isEmpty && (
        <>
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <DocumentSearch value={filters.search} onChange={search} />
              <div role="group" aria-label="View" className="flex rounded-md border p-0.5">
                {([["list", "List view", List], ["grid", "Grid view", LayoutGrid]] as const).map(([value, label, Icon]) => (
                  <Button key={value} variant={view === value ? "secondary" : "ghost"} size="icon-sm" aria-label={label} aria-pressed={view === value} onClick={() => chooseView(value)}><Icon /></Button>
                ))}
              </div>
              <Button asChild variant="outline"><Link to={exportLink("documents", choiceParams({ ...parseChoices(new URLSearchParams({ export: "documents" })), documents: filters }))}><Download /> Export {filtered ? "this view" : "list"}</Link></Button>
            </div>
            <DocumentFilters filters={filters} onChange={update} onReset={reset} />
          </div>

          {error && <Notice tone="error">{error} <button type="button" className="font-medium underline underline-offset-2" onClick={reload}>Try again</button></Notice>}
          {!data && loading && <Skeleton />}
          {data && data.documents.length > 0 && (
            <section aria-label="Documents" aria-busy={loading} className={`transition-opacity ${loading ? "opacity-60" : ""} ${view === "list" ? "rounded-xl border bg-card p-2" : ""}`}>
              <List_ documents={data.documents} nameOf={nameOf} canDelete={canDelete} onAction={onAction} />
            </section>
          )}
          {data && data.total === 0 && filtered && !error && (
            <section className="rounded-xl border border-dashed px-6 py-16 text-center">
              <p className="text-card-title">No documents match</p>
              <p className="mt-1 text-sm text-muted-foreground">Try a different search, or remove a filter.</p>
              <Button variant="outline" className="mt-5" onClick={reset}>Reset filters</Button>
            </section>
          )}

          {data && data.total > 0 && (
            <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
              <div className="flex flex-wrap items-center gap-3">
                <p role="status">{data.total} {data.total === 1 ? "document" : "documents"}</p>
                {unprocessed.length > 1 && <Button variant="outline" size="sm" onClick={() => void process(unprocessed)}><Sparkles /> Process {unprocessed.length} new on this page</Button>}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <ChoiceSelect label="Documents per page" value={String(filters.size)} options={Object.fromEntries(PAGE_SIZES.map((n) => [n, `${n} per page`]))} onChange={(size) => update({ size: Number(size) })} />
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={data.page <= 1 || loading} onClick={() => update({ page: data.page - 1 })}><ChevronLeft /></Button>
                  <span className="tabular-nums">Page {data.page} of {pageCount}</span>
                  <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={data.page >= pageCount || loading} onClick={() => update({ page: data.page + 1 })}><ChevronRight /></Button>
                </div>
              </div>
            </nav>
          )}
        </>
      )}
      {dialogs}
    </div>
  )
}

/** Finishes anything a closed tab or lost connection interrupted, once per visit. */
function useInterruptedWork() {
  const { organization, profile, role } = useAccount()
  const [count, setCount] = useState(0)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    // The page works without this, so a failure just waits for the next visit.
    finishInterruptedWork(organization.id, ({ uploaded_by }) => role !== "member" || uploaded_by === profile.id).then(
      (remaining) => {
        if (!current) return
        setCount(remaining)
        if (attempt > 0) notifyDocumentsChanged()
      },
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [organization.id, profile.id, role, attempt])
  return { count, retry: () => setAttempt((n) => n + 1) }
}

function Skeleton() {
  return (
    <div role="status" className="space-y-2 rounded-xl border bg-card p-4">
      <span className="sr-only">Loading your documents</span>
      {[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-12 animate-pulse rounded-md bg-muted" style={{ opacity: 1 - i * 0.18 }} />)}
    </div>
  )
}
