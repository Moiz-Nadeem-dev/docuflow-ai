import { LoaderCircle } from "lucide-react"
import { useState } from "react"
import { Notice } from "@/components/common/notice"
import { Button } from "@/components/ui/button"
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@/components/ui/dialog"
import { notifyDocumentsChanged } from "@/lib/document-events"
import { toAppError } from "@/lib/errors"
import { showToast } from "@/lib/toast"
import { deleteDocument } from "@/services/document.service"
import type { StoredDocument } from "@/types/document.types"

export function DeleteDocumentDialog({ document, onClose, onDeleted }: { document: StoredDocument | null; onClose: () => void; onDeleted: () => void }) {
  return (
    <AlertDialog open={document !== null}>
      <AlertDialogContent onEscapeKeyDown={onClose}>{document && <Confirm document={document} onClose={onClose} onDeleted={onDeleted} />}</AlertDialogContent>
    </AlertDialog>
  )
}

function Confirm({ document, onClose, onDeleted }: { document: StoredDocument; onClose: () => void; onDeleted: () => void }) {
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const confirm = async () => {
    setDeleting(true)
    setError(null)
    try {
      await deleteDocument(document)
      showToast("success", "Document deleted.")
    } catch (reason) {
      const { code, message } = toAppError(reason)
      if (code !== "deletion_unfinished") {
        setError(message)
        setDeleting(false)
        return
      }
      showToast("error", message)
    }
    onDeleted()
    notifyDocumentsChanged()
  }

  return (
    <>
      <AlertDialogTitle>Delete this document?</AlertDialogTitle>
      <AlertDialogDescription>
        <span className="font-medium break-words text-foreground">{document.file_name}</span> and its stored file will be permanently deleted for everyone in your organization. Any record made from it, such as an invoice, stays. This can't be undone.
      </AlertDialogDescription>
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
      <div className="mt-6 flex justify-end gap-2">
        <AlertDialogCancel asChild><Button variant="outline" disabled={deleting} onClick={onClose}>Cancel</Button></AlertDialogCancel>
        <Button variant="destructive" disabled={deleting} onClick={() => void confirm()}>{deleting ? <><LoaderCircle className="animate-spin" /> Deleting</> : "Delete document"}</Button>
      </div>
    </>
  )
}
