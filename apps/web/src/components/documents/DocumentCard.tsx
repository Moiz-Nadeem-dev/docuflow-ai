import { motion } from "framer-motion"
import { ValidationBadge } from "@/components/checks/badges"
import { useDocumentValidations } from "@/hooks/useDocumentValidations"
import type { ValidationStatus } from "@/lib/checks"
import { TYPE_LABELS } from "@/lib/documents"
import { formatDate, formatFileSize } from "@/lib/format"
import type { StoredDocument } from "@/types/document.types"
import { DocumentActions } from "./DocumentActions"
import { DocumentIcon } from "./DocumentIcon"
import { ProcessingStatus } from "./ProcessingStatus"
import type { DocumentListProps } from "./DocumentTable"

export function DocumentGrid({ documents, ...props }: DocumentListProps) {
  const validationOf = useDocumentValidations(documents)
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {documents.map((document) => <DocumentCard key={document.id} document={document} validation={validationOf(document.id)} {...props} />)}
    </ul>
  )
}

function DocumentCard({ document: d, validation, nameOf, canDelete, onAction }: Omit<DocumentListProps, "documents"> & { document: StoredDocument; validation: ValidationStatus }) {
  return (
    <motion.li layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }} className="relative flex min-w-0 flex-col rounded-xl border bg-card transition-colors hover:border-input">
      <div className="grid h-32 place-items-center rounded-t-xl border-b bg-muted/60"><DocumentIcon type={d.file_type} large /></div>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start gap-1">
          <button type="button" title={d.file_name} onClick={() => onAction("details", d)} className="line-clamp-2 min-w-0 flex-1 rounded-sm text-left text-sm font-medium break-words after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-ring">
            {d.file_name}
          </button>
          <span className="-mt-1.5 -mr-2"><DocumentActions document={d} canDelete={canDelete(d)} onAction={onAction} /></span>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{TYPE_LABELS[d.document_category]}, {formatFileSize(d.file_size)}</p>
        <p className="truncate text-sm text-muted-foreground">{formatDate(new Date(d.uploaded_at))}{nameOf && `, ${nameOf(d)}`}</p>
        <div className="mt-auto flex flex-wrap gap-x-4 gap-y-1 pt-3">
          <ProcessingStatus id={d.id} status={d.processing_status} />
          {validation !== "not_validated" && <span className="flex items-center gap-1.5 text-sm">Validation: <ValidationBadge status={validation} /></span>}
        </div>
      </div>
    </motion.li>
  )
}
