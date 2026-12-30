import { ChevronLeft, ChevronRight } from "lucide-react"
import { useCallback } from "react"
import { useSearchParams } from "react-router"
import { DuplicateCard } from "@/components/checks/DuplicateCard"
import { Notice } from "@/components/common/notice"
import { ChoiceSelect } from "@/components/documents/ChoiceSelect"
import { Button } from "@/components/ui/button"
import { useAccount } from "@/hooks/useAuth"
import { useLoaded, usePeople } from "@/hooks/useDocuments"
import type { CheckedKind } from "@/lib/checks"
import { DUPLICATES_PER_PAGE, listDuplicates, type DuplicateFilter } from "@/services/check.service"

const FILTERS: Record<DuplicateFilter, string> = { open: "To review", later: "Kept for later", confirmed: "Duplicates", dismissed: "Not duplicates" }
const KINDS: Record<CheckedKind | "all", string> = { all: "All kinds", invoice: "Invoices", receipt: "Receipts", purchase_order: "Purchase orders", expense: "Expenses" }
const NOTHING: Record<DuplicateFilter, [string, string]> = {
  open: ["No duplicates to review", "New and edited records are compared with the ones you already have. Anything that looks like a copy shows up here."],
  later: ["Nothing kept for later", "Choose “Review later” on a possible duplicate to keep it here."],
  confirmed: ["No confirmed duplicates", "Records you mark as duplicates are listed here. They aren't deleted."],
  dismissed: ["Nothing here", "Pairs you mark as not duplicates are listed here, in case you change your mind."],
}

/** Every pair of records that may be the same one. The address bar holds the filters. */
export default function DuplicatesPage() {
  const organizationId = useAccount().organization.id
  const { nameById } = usePeople()
  const [params, setParams] = useSearchParams()
  const read = <T extends string>(key: string, options: Record<T, string>, fallback: NoInfer<T>) => (Object.hasOwn(options, params.get(key) ?? "") ? params.get(key) : fallback) as T
  const filter = read("show", FILTERS, "open")
  const kind = read("kind", KINDS, "all")
  const page = Math.max(1, Math.floor(Number(params.get("page"))) || 1)
  const { data, error, loading, reload } = useLoaded(useCallback(() => listDuplicates(organizationId, filter, kind === "all" ? null : kind, page), [organizationId, filter, kind, page]))
  const go = (next: { show?: string; kind?: string; page?: number }) => setParams({ show: filter, kind, page: "1", ...Object.fromEntries(Object.entries(next).map(([key, value]) => [key, String(value)])) }, { replace: true })
  const pages = data ? Math.max(1, Math.ceil(data.total / DUPLICATES_PER_PAGE)) : 1

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <p role="status" className="mr-auto text-sm text-muted-foreground">{data ? `${data.total} ${data.total === 1 ? "pair" : "pairs"}` : "Loading duplicates"}</p>
        <ChoiceSelect label="Show" className="w-44" value={filter} options={FILTERS} onChange={(show) => go({ show })} />
        <ChoiceSelect label="Kind" className="w-44" value={kind} options={KINDS} onChange={(next) => go({ kind: next })} />
      </div>
      {error && <Notice tone="error">{error} <button type="button" className="font-medium underline underline-offset-2" onClick={reload}>Try again</button></Notice>}
      {!data && !error && <div aria-hidden className="grid gap-4 xl:grid-cols-2">{[0, 1].map((i) => <div key={i} className="h-72 animate-pulse rounded-xl border bg-card" />)}</div>}
      {data && data.total === 0 && !loading && (
        <section className="rounded-xl border border-dashed px-6 py-16 text-center">
          <h2 className="text-card-title">{kind === "all" ? NOTHING[filter][0] : `No ${KINDS[kind].toLowerCase()} here`}</h2>
          <p className="mx-auto mt-1.5 max-w-md text-muted-foreground">{NOTHING[filter][1]}</p>
        </section>
      )}
      {data && data.pairs.length > 0 && (
        <div aria-busy={loading} className={`grid items-start gap-4 transition-opacity xl:grid-cols-2 ${loading ? "opacity-60" : ""}`}>
          {data.pairs.map((pair) => <DuplicateCard key={pair.id} pair={pair} nameById={nameById} />)}
        </div>
      )}
      {data && pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
          <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={data.page <= 1 || loading} onClick={() => go({ page: data.page - 1 })}><ChevronLeft /></Button>
          <span className="tabular-nums">Page {data.page} of {pages}</span>
          <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={data.page >= pages || loading} onClick={() => go({ page: data.page + 1 })}><ChevronRight /></Button>
        </nav>
      )}
    </div>
  )
}
