import { SlidersHorizontal, X } from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import { ChoiceSelect } from "@/components/documents/ChoiceSelect"
import { DocumentSearch } from "@/components/documents/DocumentSearch"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useLoaded } from "@/hooks/useDocuments"
import { useAccount } from "@/hooks/useAuth"
import { DUPLICATE_STATUSES, isChecked, VALIDATION_STATUSES } from "@/lib/checks"
import { parseAmount } from "@/lib/money"
import { activeRecordFilters, DUE_DATES, RECORD_DATES, sortOptions, stateOptions, type RecordFilters } from "@/lib/record-filters"
import { RECORDS, REVIEW_STATUSES, type RecordKind } from "@/lib/records"
import { filterOptions } from "@/services/record.service"

interface Props {
  kind: RecordKind
  filters: RecordFilters
  onChange: (changes: Partial<RecordFilters>) => void
  onReset: () => void
  /** Off where the order doesn't matter, such as an export. */
  sortable?: boolean
  startOpen?: boolean
}

/** Names come from documents, so they're prefixed to stay clear of our own "all" key. */
const asOptions = (all: string, values: string[]) => Object.fromEntries([["all", all], ...values.map((value) => [`=${value}`, value])]) as Record<string, string>

export function RecordFilterBar({ kind, filters, onChange, onReset, sortable = true, startOpen = false }: Props) {
  const organizationId = useAccount().organization.id
  const { data: options } = useLoaded(useCallback(() => filterOptions(kind, organizationId), [kind, organizationId]))
  const chips = activeRecordFilters(kind, filters)
  const [open, setOpen] = useState(startOpen || chips.some((chip) => !("search" in chip.clear)))
  const { party, amountKey, dateLabel, search: placeholder, many } = RECORDS[kind]
  const state = stateOptions(kind)
  const search = useCallback((value: string) => onChange({ search: value }), [onChange])
  const withCurrent = (values: string[], current: string) => (current && !values.includes(current) ? [current, ...values] : values)

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <DocumentSearch value={filters.search} onChange={search} label={`Search ${many}`} placeholder={placeholder} />
        {sortable && <ChoiceSelect label="Sort" className="w-44" value={filters.sort} options={sortOptions(kind) as Record<typeof filters.sort, string>} onChange={(sort) => onChange({ sort })} />}
        <Button variant="outline" aria-expanded={open} onClick={() => setOpen((value) => !value)}><SlidersHorizontal /> Filters</Button>
      </div>
      {open && (
        <div className="space-y-3 rounded-xl border bg-card p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {state && <ChoiceSelect label={state.label} className="w-full" value={filters.state || "all"} options={{ all: `Any ${state.label.toLowerCase()}`, ...state.options } as Record<string, string>} onChange={(value) => onChange({ state: value === "all" ? "" : value })} />}
            <ChoiceSelect label="Processing status" className="w-full" value={filters.review || "all"} options={{ all: "Any processing status", ...REVIEW_STATUSES } as Record<string, string>} onChange={(value) => onChange({ review: value === "all" ? "" : value })} />
            {isChecked(kind) && <ChoiceSelect label="Validation" className="w-full" value={filters.validation || "all"} options={{ all: "Any validation status", ...VALIDATION_STATUSES } as Record<string, string>} onChange={(value) => onChange({ validation: value === "all" ? "" : value })} />}
            {isChecked(kind) && <ChoiceSelect label="Duplicates" className="w-full" value={filters.duplicates || "all"} options={{ all: "Duplicates and others", ...DUPLICATE_STATUSES } as Record<string, string>} onChange={(value) => onChange({ duplicates: value === "all" ? "" : value })} />}
            {party && <ChoiceSelect label={party.label} className="w-full" value={filters.party ? `=${filters.party}` : "all"} options={asOptions(`Any ${party.label.toLowerCase()}`, withCurrent(options?.parties ?? [], filters.party))} onChange={(value) => onChange({ party: value === "all" ? "" : value.slice(1) })} />}
            {amountKey && <ChoiceSelect label="Currency" className="w-full" value={filters.currency ? `=${filters.currency}` : "all"} options={asOptions("Any currency", withCurrent(options?.currencies ?? [], filters.currency))} onChange={(value) => onChange({ currency: value === "all" ? "" : value.slice(1) })} />}
            <ChoiceSelect label={dateLabel} className="w-full" value={filters.date} options={{ ...RECORD_DATES, all: `Any ${dateLabel.toLowerCase()}` }} onChange={(date) => onChange({ date, ...(date === "custom" ? {} : { from: "", to: "" }) })} />
            {kind === "invoice" && <ChoiceSelect label="Due date" className="w-full" value={filters.due} options={DUE_DATES} onChange={(due) => onChange({ due, ...(due === "custom" ? {} : { dueFrom: "", dueTo: "" }) })} />}
          </div>
          {filters.date === "custom" && <Days label={dateLabel} from={filters.from} to={filters.to} onChange={(from, to) => onChange({ from, to })} />}
          {filters.due === "custom" && <Days label="Due date" from={filters.dueFrom} to={filters.dueTo} onChange={(dueFrom, dueTo) => onChange({ dueFrom, dueTo })} />}
          {amountKey && <Amounts key={`${filters.min}:${filters.max}`} min={filters.min} max={filters.max} onChange={(min, max) => onChange({ min, max })} />}
        </div>
      )}
      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm" aria-label="Active filters" role="group">
          {chips.map(({ label, clear }) => (
            <button key={label} type="button" onClick={() => onChange(clear)} aria-label={`Remove filter ${label}`} className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full bg-secondary pr-2 pl-3 hover:bg-secondary/70 focus-visible:outline-2 focus-visible:outline-ring">
              <span className="truncate">{label}</span> <X className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          ))}
          <Button variant="ghost" size="sm" onClick={onReset}>Reset filters</Button>
        </div>
      )}
    </div>
  )
}

function Days({ label, from, to, onChange }: { label: string; from: string; to: string; onChange: (from: string, to: string) => void }) {
  return (
    <fieldset className="flex flex-wrap items-center gap-3 text-sm">
      <legend className="sr-only">{label} range</legend>
      <span className="w-24 text-muted-foreground">{label}</span>
      <label className="flex items-center gap-2">From <Input type="date" className="w-40" value={from} max={to || undefined} onChange={(event) => onChange(event.target.value, to)} /></label>
      <label className="flex items-center gap-2">To <Input type="date" className="w-40" value={to} min={from || undefined} onChange={(event) => onChange(from, event.target.value)} /></label>
    </fieldset>
  )
}

/** Applies shortly after typing pauses, and says when something isn't an amount. */
function Amounts({ min, max, onChange }: { min: string; max: string; onChange: (min: string, max: string) => void }) {
  const [text, setText] = useState({ min, max })
  const read = (value: string) => (value.trim() === "" ? "" : parseAmount(value))
  const next = { min: read(text.min), max: read(text.max) }
  const invalid = next.min === null || next.max === null
  useEffect(() => {
    if (next.min === null || next.max === null || (next.min === min && next.max === max)) return
    const timer = setTimeout(() => onChange(next.min!, next.max!), 600)
    return () => clearTimeout(timer)
  }, [next.min, next.max, min, max, onChange])
  return (
    <fieldset className="flex flex-wrap items-center gap-3 text-sm">
      <legend className="sr-only">Amount range</legend>
      <span className="w-24 text-muted-foreground">Amount</span>
      <label className="flex items-center gap-2">From <Input inputMode="decimal" className="w-40" aria-invalid={next.min === null} value={text.min} onChange={(event) => setText({ ...text, min: event.target.value })} /></label>
      <label className="flex items-center gap-2">To <Input inputMode="decimal" className="w-40" aria-invalid={next.max === null} value={text.max} onChange={(event) => setText({ ...text, max: event.target.value })} /></label>
      {invalid && <p role="alert" className="text-destructive">Enter amounts like 1234.50.</p>}
    </fieldset>
  )
}
