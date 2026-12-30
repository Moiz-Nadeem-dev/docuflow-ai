import { X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { activeFilters, DATE_RANGES, FILE_GROUPS, LIBRARY_SORTS, type LibraryFilters } from "@/lib/document-filters"
import { STATUS_LABELS, TYPE_LABELS } from "@/lib/documents"
import { ChoiceSelect } from "./ChoiceSelect"

interface Props {
  filters: LibraryFilters
  onChange: (changes: Partial<LibraryFilters>) => void
  onReset: () => void
  sortable?: boolean
}

const CATEGORIES = { all: "All documents", invoice: "Invoices", receipt: "Receipts", purchase_order: "Purchase orders", expense: "Expenses", general: "General documents" } satisfies Record<keyof typeof TYPE_LABELS | "all", string>

export function DocumentFilters({ filters, onChange, onReset, sortable = true }: Props) {
  const chips = activeFilters(filters)
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <ChoiceSelect label="Category" className="w-full" value={filters.category} options={CATEGORIES} onChange={(category) => onChange({ category })} />
        <ChoiceSelect label="Status" className="w-full" value={filters.status} options={{ all: "All statuses", ...STATUS_LABELS }} onChange={(status) => onChange({ status })} />
        <ChoiceSelect label="File type" className="w-full" value={filters.file} options={FILE_GROUPS} onChange={(file) => onChange({ file })} />
        <ChoiceSelect label="Upload date" className="w-full" value={filters.date} options={DATE_RANGES} onChange={(date) => onChange({ date, ...(date === "custom" ? {} : { from: "", to: "" }) })} />
        {sortable && <ChoiceSelect label="Sort" className="w-full" value={filters.sort} options={LIBRARY_SORTS} onChange={(sort) => onChange({ sort })} />}
      </div>
      {filters.date === "custom" && (
        <fieldset className="flex flex-wrap items-center gap-3 text-sm">
          <legend className="sr-only">Custom upload dates</legend>
          <label className="flex items-center gap-2">From <Input type="date" className="w-40" value={filters.from} max={filters.to || undefined} onChange={(event) => onChange({ from: event.target.value })} /></label>
          <label className="flex items-center gap-2">To <Input type="date" className="w-40" value={filters.to} min={filters.from || undefined} onChange={(event) => onChange({ to: event.target.value })} /></label>
        </fieldset>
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
