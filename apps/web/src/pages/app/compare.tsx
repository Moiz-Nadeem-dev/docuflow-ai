import { ArrowLeft, ExternalLink, Equal, TriangleAlert } from "lucide-react"
import { useCallback, type ReactNode } from "react"
import { Link, useParams } from "react-router"
import { DuplicateActions, DuplicateOutcome } from "@/components/checks/DuplicateActions"
import { Notice } from "@/components/common/notice"
import { Button } from "@/components/ui/button"
import { useLoaded, usePeople } from "@/hooks/useDocuments"
import { compareItems, compareRecords, describeReasons, MATCH_TYPES, REVIEW_DECISIONS, type ComparedItem, type ComparedRow } from "@/lib/checks"
import { formatDay } from "@/lib/format"
import { amountInput, formatAmount } from "@/lib/money"
import { EXPENSE_CATEGORIES, recordName, RECORDS } from "@/lib/records"
import { getDuplicate, type DuplicatePair } from "@/services/check.service"
import { getRecord, type BusinessRecord } from "@/services/record.service"

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

async function load(id: string) {
  const pair = UUID.test(id) ? await getDuplicate(id) : null
  if (!pair) return { found: null }
  const [older, newer] = await Promise.all([getRecord(pair.kind, pair.older.record_id), getRecord(pair.kind, pair.newer.record_id)])
  return { found: older && newer ? { pair, older, newer } : null }
}

export default function ComparePage() {
  const { resultId = "" } = useParams()
  const { data, error, reload } = useLoaded(useCallback(() => load(resultId), [resultId]))
  if (!data) {
    if (error) return <Notice tone="error">{error} <button type="button" className="font-medium underline underline-offset-2" onClick={reload}>Try again</button></Notice>
    return <div role="status" className="h-96 animate-pulse rounded-xl border bg-card"><span className="sr-only">Opening comparison</span></div>
  }
  if (!data.found) {
    return (
      <section className="rounded-xl border border-dashed px-6 py-16 text-center">
        <h2 className="text-card-title">This comparison isn't available</h2>
        <p className="mt-1.5 text-muted-foreground">One of the records may have been deleted, or changed so that they no longer match.</p>
        <Button asChild variant="outline" className="mt-6"><Link to="/duplicates">Back to duplicates</Link></Button>
      </section>
    )
  }
  return <Comparison {...data.found} />
}

const COLUMNS = "grid grid-cols-2 gap-x-4 sm:grid-cols-[10rem_minmax(0,1fr)_minmax(0,1fr)]"

function Comparison({ pair, older, newer }: { pair: DuplicatePair; older: BusinessRecord; newer: BusinessRecord }) {
  const { nameById } = usePeople()
  const { kind } = pair
  const { path, one, items } = RECORDS[kind]
  const rows = compareRecords(kind, older, newer)
  const lines = items ? compareItems(older, newer) : []
  const different = [...rows.filter((row) => row.different).map((row) => row.label.toLowerCase()), ...(lines.some((line) => line.different) ? ["line items"] : [])]
  const show = (row: ComparedRow, record: BusinessRecord, value: string | null) => {
    if (value === null) return <span className="text-muted-foreground">Missing</span>
    if (row.type === "money") return <span className="tabular-nums">{formatAmount(value, record.values.currency ?? null)}</span>
    if (row.type === "date") return formatDay(value)
    return row.key === "expense_category" ? ((EXPENSE_CATEGORIES as Record<string, string>)[value] ?? value) : value
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Button asChild variant="ghost" size="icon-sm" aria-label="Back to duplicates"><Link to="/duplicates"><ArrowLeft /></Link></Button>
        <div className="min-w-0 flex-1 basis-60">
          <h2 className="text-card-title">Compare {RECORDS[kind].many}</h2>
          <p className="text-sm text-muted-foreground">{REVIEW_DECISIONS[pair.review_status]}. {MATCH_TYPES[pair.match_type]}. {describeReasons(kind, pair.matching_reasons)}.</p>
        </div>
      </div>

      <section aria-label="Decision" className="rounded-xl border bg-card p-5">
        <p className="flex items-start gap-2 font-medium">
          {different.length ? <TriangleAlert className="mt-0.5 size-5 shrink-0 text-[#a86c00] dark:text-(--status-warning)" aria-hidden /> : <Equal className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />}
          {different.length ? `Different: ${different.join(", ")}.` : "No differences found."}
        </p>
        <div className="mt-2"><DuplicateOutcome pair={pair} nameById={nameById} /></div>
        <div className="mt-4 flex flex-wrap gap-2"><DuplicateActions pair={pair} /></div>
        <p className="mt-3 text-sm text-muted-foreground">Nothing is deleted either way, and you can change your mind.</p>
      </section>

      <section aria-label="Side by side" className="rounded-xl border bg-card">
        <div className={`${COLUMNS} sticky top-16 z-10 rounded-t-xl border-b bg-card px-5 py-4`}>
          <span className="max-sm:hidden" />
          {([["Original", older], ["New", newer]] as const).map(([label, record]) => (
            <div key={label} className="min-w-0">
              <p className="text-sm text-muted-foreground">{label}</p>
              <Link to={`${path}/${record.id}`} className="inline-flex max-w-full items-center gap-1.5 rounded-sm font-medium underline decoration-border underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-ring" aria-label={`Open the ${label.toLowerCase()} ${one}`}>
                <span className="truncate">{recordName(kind, record.values)}</span><ExternalLink className="size-3.5 shrink-0" aria-hidden />
              </Link>
            </div>
          ))}
        </div>
        <dl>
          <Row label="Document" old={<File record={older} />} new={<File record={newer} />} />
          {rows.map((row) => <Row key={row.key} label={row.label} different={row.different} old={show(row, older, row.old)} new={show(row, newer, row.new)} />)}
          {lines.map((line, i) => <Row key={i} label={`Line ${i + 1}`} different={line.different} old={<Line item={line.old} currency={older.values.currency ?? null} />} new={<Line item={line.new} currency={newer.values.currency ?? null} />} />)}
        </dl>
      </section>
    </div>
  )
}

function Row({ label, different = false, old, new: next }: { label: string; different?: boolean; old: ReactNode; new: ReactNode }) {
  return (
    <div className={`${COLUMNS} border-t px-5 py-3 text-sm first:border-t-0 last:rounded-b-xl ${different ? "bg-(--status-warning)/12" : ""}`}>
      <dt className="text-muted-foreground max-sm:col-span-2 max-sm:mb-1">
        {label}
        {different && <span className="ml-2 inline-flex items-center gap-1 text-xs whitespace-nowrap text-foreground sm:ml-0 sm:flex"><TriangleAlert className="size-3.5 text-[#a86c00] dark:text-(--status-warning)" aria-hidden /> Different</span>}
      </dt>
      <dd className="min-w-0 break-words">{old}</dd>
      <dd className="min-w-0 break-words">{next}</dd>
    </div>
  )
}

function File({ record: { document } }: { record: BusinessRecord }) {
  if (!document) return <span className="text-muted-foreground">No document</span>
  return <Link to={`/documents/${document.id}`} className="rounded-sm underline decoration-border underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-ring">{document.file_name}</Link>
}

function Line({ item, currency }: { item: ComparedItem | null; currency: string | null }) {
  if (!item) return <span className="text-muted-foreground">No such line</span>
  const sum = item.quantity && item.unit_price ? `${amountInput(item.quantity, 0)} × ${formatAmount(item.unit_price, currency)}` : null
  return (
    <>
      <span className="block">{item.description ?? "No description"}</span>
      <span className="block text-muted-foreground tabular-nums">{[sum, item.total && formatAmount(item.total, currency)].filter(Boolean).join(" is ")}</span>
    </>
  )
}
