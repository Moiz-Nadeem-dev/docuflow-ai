import { Download, Eye, Pencil, ScanText, Sparkles, Trash2 } from "lucide-react"
import { useState } from "react"
import { Notice } from "@/components/common/notice"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { useAccount } from "@/hooks/useAuth"
import { notifyDocumentsChanged } from "@/lib/document-events"
import { TYPE_LABELS, type DocumentType } from "@/lib/documents"
import { toAppError } from "@/lib/errors"
import { formatDate, formatFileSize, formatTime } from "@/lib/format"
import { changeCategory } from "@/services/document.service"
import type { StoredDocument } from "@/types/document.types"
import { fileTypeLabel } from "@/validations/document.schema"
import { ChoiceSelect } from "./ChoiceSelect"
import { isActive, ProcessingStatus } from "./ProcessingStatus"
import type { DocumentAction } from "./useDocumentDialogs"

interface Props {
  document: StoredDocument | null
  uploader: string
  canDelete: boolean
  onClose: () => void
  onChange: (document: StoredDocument) => void
  onAction: (action: DocumentAction, document: StoredDocument) => void
}

export function DocumentDetails({ document, onClose, ...props }: Props) {
  return (
    <Sheet open={document !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">{document && <Details key={document.id} document={document} {...props} />}</SheetContent>
    </Sheet>
  )
}

function Details({ document, uploader, canDelete, onChange, onAction }: Omit<Props, "document" | "onClose"> & { document: StoredDocument }) {
  const { organization } = useAccount()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const uploaded = new Date(document.uploaded_at)

  const setCategory = async (category: DocumentType) => {
    setSaving(true)
    setError(null)
    try {
      onChange(await changeCategory(document.id, category))
      notifyDocumentsChanged()
    } catch (reason) {
      setError(toAppError(reason).message)
    }
    setSaving(false)
  }

  const fields: [string, string][] = [
    ["Original file name", document.original_file_name],
    ["File type", fileTypeLabel(document.file_type)],
    ["File size", formatFileSize(document.file_size)],
    ["Uploaded", `${formatDate(uploaded)}, ${formatTime(uploaded)}`],
    ["Uploaded by", uploader],
    ["Organization", organization.name],
  ]
  return (
    <>
      <SheetHeader className="pr-12">
        <SheetTitle className="text-lg break-words">{document.file_name}</SheetTitle>
        <SheetDescription asChild><div><ProcessingStatus id={document.id} status={document.processing_status} /></div></SheetDescription>
      </SheetHeader>
      <div className="space-y-6 px-4 pb-6">
        <div className="flex flex-wrap gap-2">
          {document.processing_status === "uploaded" ? (
            <Button onClick={() => onAction("process", document)}><Sparkles /> Process document</Button>
          ) : (
            <Button onClick={() => onAction("open", document)}><ScanText /> {isActive(document.processing_status) ? "Follow progress" : "Extracted data"}</Button>
          )}
          <Button variant="outline" onClick={() => onAction("preview", document)}><Eye /> Preview</Button>
          <Button variant="outline" onClick={() => onAction("download", document)}><Download /> Download</Button>
          <Button variant="outline" onClick={() => onAction("rename", document)}><Pencil /> Rename</Button>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="text-sm">
          <p className="mb-1.5 font-medium">Category</p>
          <ChoiceSelect label="Document category" className="w-full" value={document.document_category} options={TYPE_LABELS} onChange={(category) => void setCategory(category)} disabled={saving} />
        </div>
        <dl>
          {fields.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-6 border-t py-3 text-sm">
              <dt className="shrink-0 text-muted-foreground">{label}</dt>
              <dd className="min-w-0 text-right break-words">{value}</dd>
            </div>
          ))}
        </dl>
        {canDelete && <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={() => onAction("delete", document)}><Trash2 /> Delete document</Button>}
      </div>
    </>
  )
}
