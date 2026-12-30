import { PERIODS } from "@docuflow/shared"
import { Download, FileSpreadsheet, LoaderCircle, RotateCcw } from "lucide-react"
import { useCallback, useMemo, useState } from "react"
import { Link, useLocation, useNavigate, useSearchParams } from "react-router"
import { Notice } from "@/components/common/notice"
import { ChoiceSelect } from "@/components/documents/ChoiceSelect"
import { DocumentFilters } from "@/components/documents/DocumentFilters"
import { DocumentSearch } from "@/components/documents/DocumentSearch"
import { ExportHistory } from "@/components/exports/ExportHistory"
import { RecordFilterBar } from "@/components/records/RecordFilterBar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useAccount } from "@/hooks/useAuth"
import { useLoaded } from "@/hooks/useDocuments"
import { DATE_RANGES, DEFAULT_FILTERS, type LibraryFilters } from "@/lib/document-filters"
import { toAppError } from "@/lib/errors"
import { checkStatuses, choiceParams, EXPORT_CATEGORIES, formatsFor, isRecordCategory, MAX_RECORDS, parseChoices, type CheckFilters, type ExportCategory, type ExportChoices } from "@/lib/export/choices"
import { EXPORT_FORMATS, type ExportFormat } from "@/lib/export/report"
import { DEFAULT_RECORD_FILTERS, type RecordFilters } from "@/lib/record-filters"
import { RECORDS } from "@/lib/records"
import { showToast } from "@/lib/toast"
import { analyticsRange, countMatches, runExport } from "@/services/export.service"

const KINDS = { all: "All types", invoice: "Invoices", receipt: "Receipts", purchase_order: "Purchase orders", expense: "Expenses" }

/** The address holds every choice, so a list can send its filters here and an old export can be repeated. */
export default function ExportsPage() {
  const { organization } = useAccount()
  const [params, setParams] = useSearchParams()
  const { state } = useLocation() as { state: { selected?: string[] } | null }
  const navigate = useNavigate()
  const choices = useMemo(() => parseChoices(params), [params])
  const { category, format, extras } = choices
  const selected = isRecordCategory(category) && state?.selected?.length ? state.selected : null
  const [progress, setProgress] = useState<number | null>(null)
  const [problem, setProblem] = useState<{ search: string; message: string } | null>(null)
  const [version, setVersion] = useState(0)
  // The format doesn't change what matches, so it doesn't count again.
  const matching = new URLSearchParams({ export: category, ...choiceParams(choices) }).toString()
  const { data: counted, error: countError, loading, reload } = useLoaded(useCallback(async () => ({ total: await countMatches(organization, parseChoices(new URLSearchParams(matching))) }), [organization, matching]))
  // Belongs to the choices it happened with, so it goes when they change.
  const error = problem?.search === params.toString() ? problem.message : null
  const total = selected ? selected.length : (counted?.total ?? null)

  const apply = (next: ExportChoices, keepSelection = false) => {
    setParams({ export: next.category, ...choiceParams(next), format: next.format, extras: next.extras ? "yes" : "no" }, { replace: true, preventScrollReset: true, state: keepSelection ? state : null })
  }
  const pick = (next: ExportCategory) => navigate(`/exports?${new URLSearchParams({ export: next, ...(Object.hasOwn(formatsFor(next), format) ? { format } : {}), extras: extras ? "yes" : "no" })}`, { replace: true, preventScrollReset: true })
  const range = analyticsRange(choices)
  const tooMany = total !== null && total > MAX_RECORDS[format]
  const ready = category === "analytics" ? range !== null : total !== null && total > 0 && !tooMany && (selected !== null || !loading)

  const run = async () => {
    setProblem(null)
    setProgress(0)
    try {
      const { count, file } = await runExport(organization, choices, selected, setProgress)
      showToast("success", `${file} is downloading, with ${count.toLocaleString("en-US")} ${count === 1 ? "record" : "records"}.`)
    } catch (reason) {
      setProblem({ search: params.toString(), message: toAppError(reason).message })
    }
    setProgress(null)
    setVersion((n) => n + 1)
  }

  const summary = category === "analytics" ? (range ? "Totals for the chosen period" : "Choose a start and an end date")
    : selected ? `${selected.length} selected ${selected.length === 1 ? RECORDS[category as keyof typeof RECORDS].one : RECORDS[category as keyof typeof RECORDS].many}`
    : total === null || loading ? "Counting records" : total === 0 ? "Nothing matches these filters" : `${total.toLocaleString("en-US")} ${total === 1 ? "record matches" : "records match"}`

  return (
    <div className="space-y-8">
      <div className="grid gap-6 lg:grid-cols-[15rem_1fr]">
        <fieldset disabled={progress !== null}>
          <legend className="text-card-title">What to export</legend>
          <div className="mt-3 grid grid-cols-2 gap-1 lg:grid-cols-1">
            {(Object.keys(EXPORT_CATEGORIES) as ExportCategory[]).map((key) => (
              <label key={key} className="block cursor-pointer rounded-md px-3 py-2 text-sm hover:bg-secondary/60 has-checked:bg-secondary has-focus-visible:outline-2 has-focus-visible:outline-ring">
                <input type="radio" name="category" className="sr-only" checked={category === key} onChange={() => void pick(key)} />
                <span className="font-medium">{EXPORT_CATEGORIES[key].label}</span>
                <span className="hidden text-muted-foreground lg:block">{EXPORT_CATEGORIES[key].text}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <section aria-label="Export options" className="min-w-0 space-y-6">
          <div className="space-y-3">
            <h2 className="text-card-title">Which records</h2>
            {selected ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 text-sm">
                <p>Only the {selected.length} you selected.</p>
                <Button variant="outline" size="sm" onClick={() => apply(choices)}>Use filters instead</Button>
              </div>
            ) : (
              <Filters choices={choices} apply={apply} />
            )}
          </div>

          <div className="space-y-4 rounded-xl border bg-card p-5">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="mr-auto text-card-title">File</h2>
              <ChoiceSelect label="File format" className="w-36" value={format} options={formatsFor(category) as Record<ExportFormat, string>} onChange={(next) => apply({ ...choices, format: next }, true)} disabled={progress !== null} />
            </div>
            {(isRecordCategory(category) && category !== "general") || category === "validation" ? (
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={extras} disabled={progress !== null} onChange={(event) => apply({ ...choices, extras: event.target.checked }, true)} />
                <span>{category === "validation" ? "Include every issue found" : RECORDS[category as keyof typeof RECORDS].items ? "Include totals and line items" : "Include totals"}{format === "csv" && <span className="block text-muted-foreground">You get a .zip with one CSV file per table.</span>}</span>
              </label>
            ) : null}
            {format === "csv" && ["analytics", "everything"].includes(category) && <p className="text-sm text-muted-foreground">You get a .zip with one CSV file per table.</p>}
            {format === "pdf" && category !== "analytics" && <p className="text-sm text-muted-foreground">A PDF shows the main columns. Choose Excel, CSV, or JSON for all of them.</p>}
            {tooMany && <Notice tone="info">{EXPORT_FORMATS[format]} files can hold {MAX_RECORDS[format].toLocaleString("en-US")} records. Narrow the filters{format === "pdf" ? ", or choose another format" : ", for example by date"}.</Notice>}
            {countError && !selected && <Notice tone="error">{countError} <button type="button" className="font-medium underline underline-offset-2" onClick={reload}>Try again</button></Notice>}
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <p role="status" className="text-sm text-muted-foreground">{progress === null ? summary : progress === 0 ? "Collecting records" : `Collected ${progress.toLocaleString("en-US")}${total ? ` of ${Math.max(total, progress).toLocaleString("en-US")}` : ""}`}</p>
              <Button disabled={!ready || progress !== null} onClick={() => void run()}>{progress !== null ? <><LoaderCircle className="animate-spin" /> Exporting</> : <><Download /> Export {EXPORT_FORMATS[format]}</>}</Button>
            </div>
          </div>
          <p className="flex gap-2 text-sm text-muted-foreground"><FileSpreadsheet className="mt-0.5 size-4 shrink-0" aria-hidden /> Files are made on this device and downloaded straight away. DocuFlow doesn't keep a copy.</p>
        </section>
      </div>
      <ExportHistory key={version} />
    </div>
  )
}

function Filters({ choices, apply }: { choices: ExportChoices; apply: (next: ExportChoices) => void }) {
  const { category, records, documents, checks } = choices
  const [, setParams] = useSearchParams()
  // Search boxes call this after a pause, so it starts from the address as it is by then.
  const change = useCallback(
    (update: (current: ExportChoices) => Partial<ExportChoices>) =>
      setParams((current) => {
        const now = parseChoices(current)
        const next = { ...now, ...update(now) }
        return { export: next.category, ...choiceParams(next), format: next.format, extras: next.extras ? "yes" : "no" }
      }, { replace: true, preventScrollReset: true }),
    [setParams],
  )
  const changeRecords = useCallback((changes: Partial<RecordFilters>) => change((now) => ({ records: { ...now.records, ...changes } })), [change])
  const changeDocuments = useCallback((changes: Partial<LibraryFilters>) => change((now) => ({ documents: { ...now.documents, ...changes } })), [change])
  const search = useCallback((value: string) => changeDocuments({ search: value }), [changeDocuments])

  if (isRecordCategory(category)) return <RecordFilterBar key={category} kind={category} filters={records} onChange={changeRecords} onReset={() => apply({ ...choices, records: DEFAULT_RECORD_FILTERS })} sortable={false} startOpen />
  if (category === "documents")
    return (
      <div className="space-y-3">
        <DocumentSearch value={documents.search} onChange={search} label="Search documents" placeholder="Search by file name" />
        <DocumentFilters filters={documents} onChange={changeDocuments} onReset={() => apply({ ...choices, documents: DEFAULT_FILTERS })} sortable={false} />
      </div>
    )
  if (category === "everything") return <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">Every invoice, receipt, purchase order, expense, general document, uploaded file, validation result, and duplicate result of your organization. The uploaded files themselves aren't included.</p>
  if (category === "analytics")
    return (
      <div className="flex flex-wrap items-center gap-3">
        <ChoiceSelect label="Period" className="w-44" value={choices.period} options={PERIODS} onChange={(period) => apply({ ...choices, period, from: "", to: "" })} />
        {choices.period === "custom" && <Days from={choices.from} to={choices.to} onChange={(from, to) => apply({ ...choices, from, to })} />}
      </div>
    )
  const set = (changes: Partial<CheckFilters>) => apply({ ...choices, checks: { ...checks, ...changes } })
  return (
    <div className="flex flex-wrap items-center gap-3">
      <ChoiceSelect label="Type" className="w-44" value={checks.kind || "all"} options={KINDS} onChange={(kind) => set({ kind: kind === "all" ? "" : kind })} />
      <ChoiceSelect label={category === "validation" ? "Result" : "Decision"} className="w-44" value={checks.status || "all"} options={{ all: category === "validation" ? "All results" : "All decisions", ...checkStatuses(category) } as Record<string, string>} onChange={(status) => set({ status: status === "all" ? "" : status })} />
      <ChoiceSelect label={category === "validation" ? "Date checked" : "Date found"} className="w-44" value={checks.date} options={DATE_RANGES} onChange={(date) => set({ date, from: "", to: "" })} />
      {checks.date === "custom" && <Days from={checks.from} to={checks.to} onChange={(from, to) => set({ from, to })} />}
      {(checks.kind || checks.status || checks.date !== "all") && <Button variant="ghost" size="sm" onClick={() => set({ kind: "", status: "", date: "all", from: "", to: "" })}><RotateCcw /> Reset filters</Button>}
      {category === "duplicates" && <Link to="/duplicates" className="text-sm font-medium underline underline-offset-4">Review duplicates</Link>}
    </div>
  )
}

function Days({ from, to, onChange }: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  return (
    <>
      <Input type="date" aria-label="From" className="w-40" value={from} max={to || undefined} onChange={(event) => onChange(event.target.value, to)} />
      <Input type="date" aria-label="To" className="w-40" value={to} min={from || undefined} onChange={(event) => onChange(from, event.target.value)} />
    </>
  )
}
