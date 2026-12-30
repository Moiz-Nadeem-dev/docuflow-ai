import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { TYPE_LABELS, type DocumentRecord } from "@/lib/documents"
import { formatDate, formatMoney } from "@/lib/format"
import { StatusBadge } from "./status-badge"

export function DocumentTable({ documents, onSelect }: { documents: DocumentRecord[]; onSelect: (document: DocumentRecord) => void }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Document</TableHead>
          <TableHead className="hidden md:table-cell">Type</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="hidden lg:table-cell">Uploaded</TableHead>
          <TableHead className="hidden text-right sm:table-cell">Amount</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {documents.map((d) => (
          <TableRow key={d.id} className="relative">
            <TableCell className="max-w-44 py-3 sm:max-w-64">
              {/* The button's overlay makes the whole row clickable while staying one keyboard stop. */}
              <button type="button" onClick={() => onSelect(d)} className="block w-full truncate rounded-sm text-left font-medium after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-ring">
                {d.fileName}
              </button>
              <span className="block truncate text-muted-foreground">{d.party ?? "Vendor not available"}</span>
            </TableCell>
            <TableCell className="hidden md:table-cell">{TYPE_LABELS[d.type]}</TableCell>
            <TableCell><StatusBadge status={d.status} /></TableCell>
            <TableCell className="hidden lg:table-cell">{formatDate(d.uploadedAt)}</TableCell>
            <TableCell className="hidden text-right tabular-nums sm:table-cell">
              {d.amount === null ? <span className="text-muted-foreground">None</span> : formatMoney(d.amount, d.currency)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
