import { ChevronLeft, ChevronRight, Download, Plus, Upload } from "lucide-react"
import { useCallback, useMemo, useState } from "react"
import { Link, useSearchParams } from "react-router"
import { Notice } from "@/components/common/notice"
import { ChoiceSelect } from "@/components/documents/ChoiceSelect"
import { RecordFilterBar } from "@/components/records/RecordFilterBar"
import { RecordStats } from "@/components/records/RecordStats"
import { RecordTable } from "@/components/records/RecordTable"
import { useRecordDialogs } from "@/components/records/useRecordDialogs"
import { Button } from "@/components/ui/button"
import { useAccount } from "@/hooks/useAuth"
import { useLoaded } from "@/hooks/useDocuments"
import { exportLink } from "@/lib/export/choices"
import { PAGE_SIZES } from "@/lib/document-filters"
import { activeRecordFilters, DEFAULT_RECORD_FILTERS, parseRecordFilters, recordFilterParams, type RecordFilters } from "@/lib/record-filters"
import { RECORDS, withArticle, type RecordKind } from "@/lib/records"
import { listRecords } from "@/services/record.service"

/** The list of one kind of record. The address bar holds the filters, so a filtered list can be reloaded or shared. */
export function RecordsPage({ kind }: { kind: RecordKind }) {
  const { path, one, many, canCreate, empty } = RECORDS[kind]
  const organizationId = useAccount().organization.id
  const [params, setParams] = useSearchParams()
  const filters = useMemo(() => parseRecordFilters(kind, params), [kind, params])
  const { data, error, loading, reload } = useLoaded(useCallback((signal: AbortSignal) => listRecords(kind, organizationId, filters, signal), [kind, organizationId, filters]))
  const actions = useRecordDialogs()
  // Kept while paging and filtering, so records from several pages can be exported together.
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const toggle = (ids: string[], on: boolean) => setSelected((current) => (on ? new Set([...current, ...ids]) : new Set([...current].filter((id) => !ids.includes(id)))))

  // Any new filter starts again from the first page.
  const update = useCallback(
    (changes: Partial<RecordFilters>) => setParams((current) => recordFilterParams({ ...parseRecordFilters(kind, current), page: 1, ...changes }), { replace: true, preventScrollReset: true }),
    [kind, setParams],
  )
  const reset = () => update({ ...DEFAULT_RECORD_FILTERS, sort: filters.sort, size: filters.size })
  const filtered = activeRecordFilters(kind, filters).length > 0
  const isEmpty = data !== null && data.total === 0 && !filtered && !loading
  const pageCount = data ? Math.max(1, Math.ceil(data.total / filters.size)) : 1

  if (isEmpty) {
    return (
      <section className="rounded-xl border border-dashed px-6 py-16 text-center">
        <h2 className="text-card-title">No {many} yet</h2>
        <p className="mx-auto mt-1.5 max-w-md text-muted-foreground">{empty}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button asChild variant={canCreate ? "outline" : "default"}><Link to="/documents"><Upload /> Upload documents</Link></Button>
          {canCreate && <Button asChild><Link to={`${path}/new`}><Plus /> Add {withArticle(kind)}</Link></Button>}
        </div>
      </section>
    )
  }
  return (
    <div className="space-y-5">
      <RecordStats kind={kind} filters={filters} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-sm text-muted-foreground">{data ? `${data.total} ${data.total === 1 ? one : many}${filtered ? " match" + (data.total === 1 ? "es" : "") : ""}` : `Loading ${many}`}</p>
        <div className="flex flex-wrap items-center gap-2">
          {selected.size > 0 && <Button variant="ghost" onClick={() => setSelected(new Set())}>Clear selection</Button>}
          {selected.size > 0 ? (
            <Button asChild variant="outline"><Link to={exportLink(kind, {})} state={{ selected: [...selected] }}><Download /> Export {selected.size} selected</Link></Button>
          ) : (
            <Button asChild variant="outline"><Link to={exportLink(kind, recordFilterParams({ ...filters, page: 1, sort: "newest" }))}><Download /> Export {filtered ? "this view" : "all"}</Link></Button>
          )}
          {canCreate && <Button asChild><Link to={`${path}/new`}><Plus /> Add {one}</Link></Button>}
        </div>
      </div>
      <RecordFilterBar kind={kind} filters={filters} onChange={update} onReset={reset} />

      {error && <Notice tone="error">{error} <button type="button" className="font-medium underline underline-offset-2" onClick={reload}>Try again</button></Notice>}
      {!data && loading && (
        <div aria-hidden className="space-y-2 rounded-xl border bg-card p-4">
          {[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-12 animate-pulse rounded-md bg-muted" style={{ opacity: 1 - i * 0.18 }} />)}
        </div>
      )}
      {data && data.rows.length > 0 && (
        <section aria-label={RECORDS[kind].title} aria-busy={loading} className={`rounded-xl border bg-card p-2 transition-opacity ${loading ? "opacity-60" : ""}`}>
          <RecordTable kind={kind} rows={data.rows} actions={actions} selection={{ ids: selected, toggle }} />
        </section>
      )}
      {data && data.total === 0 && filtered && !error && (
        <section className="rounded-xl border border-dashed px-6 py-16 text-center">
          <p className="text-card-title">No {many} match</p>
          <p className="mt-1 text-sm text-muted-foreground">Try a different search, or remove a filter.</p>
          <Button variant="outline" className="mt-5" onClick={reset}>Reset filters</Button>
        </section>
      )}
      {data && data.total > 0 && (
        <nav aria-label="Pages" className="flex flex-wrap items-center justify-end gap-3 text-sm text-muted-foreground">
          <ChoiceSelect label="Per page" value={String(filters.size)} options={Object.fromEntries(PAGE_SIZES.map((n) => [n, `${n} per page`]))} onChange={(size) => update({ size: Number(size) })} />
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={data.page <= 1 || loading} onClick={() => update({ page: data.page - 1 })}><ChevronLeft /></Button>
            <span className="tabular-nums">Page {data.page} of {pageCount}</span>
            <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={data.page >= pageCount || loading} onClick={() => update({ page: data.page + 1 })}><ChevronRight /></Button>
          </div>
        </nav>
      )}
      {actions.dialogs}
    </div>
  )
}
