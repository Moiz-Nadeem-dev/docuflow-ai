import { ValidationBadge } from "@/components/checks/badges"
import { useDocumentValidations } from "@/hooks/useDocumentValidations"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { TYPE_LABELS } from "@/lib/documents"
import { formatDate, formatFileSize } from "@/lib/format"
import type { StoredDocument } from "@/types/document.types"
import { fileTypeLabel } from "@/validations/document.schema"
import { DocumentActions } from "./DocumentActions"
import { DocumentIcon } from "./DocumentIcon"
import { ProcessingStatus } from "./ProcessingStatus"
import type { DocumentAction } from "./useDocumentDialogs"

export interface DocumentListProps {
  documents: StoredDocument[]
  /** Null when only one person uses the organization. */
  nameOf: ((document: StoredDocument) => string) | null
  canDelete: (document: StoredDocument) => boolean
  onAction: (action: DocumentAction, document: StoredDocument) => void
}

export function DocumentTable({ documents, nameOf, canDelete, onAction }: DocumentListProps) {
  const validationOf = useDocumentValidations(documents)
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Document</TableHead>
          <TableHead className="hidden md:table-cell">Category</TableHead>
          <TableHead className="hidden xl:table-cell">Type</TableHead>
          <TableHead className="hidden text-right xl:table-cell">Size</TableHead>
          <TableHead className="hidden sm:table-cell">Uploaded</TableHead>
          {nameOf && <TableHead className="hidden xl:table-cell">Uploaded by</TableHead>}
          <TableHead className="hidden sm:table-cell">Status</TableHead>
          <TableHead className="hidden lg:table-cell">Validation</TableHead>
          <TableHead><span className="sr-only">Actions</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {documents.map((d) => (
          <TableRow key={d.id} className="relative">
            <TableCell className="w-full max-w-0 py-2.5">
              <div className="flex items-center gap-3">
                <DocumentIcon type={d.file_type} />
                <div className="min-w-0">
                  {/* The button's overlay makes the whole row clickable while staying one keyboard stop. */}
                  <button type="button" title={d.file_name} onClick={() => onAction("details", d)} className="block w-full truncate rounded-sm text-left font-medium after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-ring">
                    {d.file_name}
                  </button>
                  <span className="block truncate text-muted-foreground md:hidden">{TYPE_LABELS[d.document_category]}, {formatFileSize(d.file_size)}</span>
                  <span className="mt-0.5 block sm:hidden"><ProcessingStatus id={d.id} status={d.processing_status} /></span>
                </div>
              </div>
            </TableCell>
            <TableCell className="hidden md:table-cell">{TYPE_LABELS[d.document_category]}</TableCell>
            <TableCell className="hidden xl:table-cell">{fileTypeLabel(d.file_type)}</TableCell>
            <TableCell className="hidden text-right tabular-nums xl:table-cell">{formatFileSize(d.file_size)}</TableCell>
            <TableCell className="hidden sm:table-cell">{formatDate(new Date(d.uploaded_at))}</TableCell>
            {nameOf && <TableCell className="hidden max-w-40 truncate xl:table-cell">{nameOf(d)}</TableCell>}
            <TableCell className="hidden sm:table-cell"><ProcessingStatus id={d.id} status={d.processing_status} /></TableCell>
            <TableCell className="hidden lg:table-cell"><ValidationBadge status={validationOf(d.id)} /></TableCell>
            <TableCell className="text-right"><DocumentActions document={d} canDelete={canDelete(d)} onAction={onAction} /></TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
