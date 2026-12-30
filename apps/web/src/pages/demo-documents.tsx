import { ChevronLeft, ChevronRight, Search } from "lucide-react"
import { useState } from "react"
import { DocumentSheet } from "@/components/dashboard/document-sheet"
import { DocumentTable } from "@/components/dashboard/document-table"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { DEMO_DOCUMENTS } from "@/demo/data"
import { queryDocuments, SORT_LABELS, type DocumentQuery } from "@/lib/document-query"
import { STATUS_LABELS, TYPE_LABELS, type DocumentRecord } from "@/lib/documents"

const INITIAL: DocumentQuery = { search: "", type: "all", status: "all", sort: "newest", page: 1, pageSize: 10 }

function Filter({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (value: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="w-full sm:w-44"><SelectValue /></SelectTrigger>
      <SelectContent>
        {options.map(([key, text]) => <SelectItem key={key} value={key}>{text}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

export default function DemoDocuments() {
  const [query, setQuery] = useState(INITIAL)
  const [selected, setSelected] = useState<DocumentRecord | null>(null)
  const result = queryDocuments(DEMO_DOCUMENTS, query)
  // Any new filter starts again from the first page.
  const update = (patch: Partial<DocumentQuery>) => setQuery((q) => ({ ...q, page: 1, ...patch }))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <div className="relative w-full lg:w-auto lg:flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" aria-label="Search documents" placeholder="Search file, vendor, or number" className="pl-9" value={query.search} onChange={(e) => update({ search: e.target.value })} />
        </div>
        <Filter label="Document type" value={query.type} options={[["all", "All types"], ...Object.entries(TYPE_LABELS)]} onChange={(v) => update({ type: v as DocumentQuery["type"] })} />
        <Filter label="Status" value={query.status} options={[["all", "All statuses"], ...Object.entries(STATUS_LABELS)]} onChange={(v) => update({ status: v as DocumentQuery["status"] })} />
        <Filter label="Sort" value={query.sort} options={Object.entries(SORT_LABELS)} onChange={(v) => update({ sort: v as DocumentQuery["sort"] })} />
      </div>

      <section className="rounded-xl border bg-card p-3" aria-label="Documents">
        {result.total > 0 ? (
          <DocumentTable documents={result.items} onSelect={setSelected} />
        ) : (
          <div className="py-16 text-center">
            <p className="font-medium">No documents match</p>
            <p className="mt-1 text-sm text-muted-foreground">Try a different search, or clear the filters.</p>
            <Button variant="outline" className="mt-5" onClick={() => setQuery(INITIAL)}>Clear filters</Button>
          </div>
        )}
      </section>

      <div className="flex items-center justify-between gap-4 text-sm text-muted-foreground">
        <p role="status">{result.total} {result.total === 1 ? "document" : "documents"}</p>
        {result.pageCount > 1 && (
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={result.page === 1} onClick={() => update({ page: result.page - 1 })}><ChevronLeft /></Button>
            <span>Page {result.page} of {result.pageCount}</span>
            <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={result.page === result.pageCount} onClick={() => update({ page: result.page + 1 })}><ChevronRight /></Button>
          </div>
        )}
      </div>
      <DocumentSheet document={selected} onClose={() => setSelected(null)} />
    </div>
  )
}
