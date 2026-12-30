import { lazy, Suspense, useState } from "react"
import { useNavigate } from "react-router"
import { useProcessing } from "@/contexts/processing-context"
import { useAccount } from "@/hooks/useAuth"
import { usePeople } from "@/hooks/useDocuments"
import { notifyDocumentsChanged } from "@/lib/document-events"
import { toAppError } from "@/lib/errors"
import { showToast } from "@/lib/toast"
import { downloadDocument } from "@/services/document.service"
import type { StoredDocument } from "@/types/document.types"
import { DeleteDocumentDialog } from "./DeleteDocumentDialog"
import { DocumentDetails } from "./DocumentDetails"
import { RenameDocumentDialog } from "./RenameDocumentDialog"

// The PDF viewer is large, so it loads when a document is first opened.
const DocumentPreview = lazy(() => import("./DocumentPreview"))

export type DocumentAction = "preview" | "download" | "details" | "rename" | "delete" | "open" | "process"

/** Everything a list needs to act on its documents: one handler, and the dialogs it opens. */
export function useDocumentDialogs() {
  const { profile, role } = useAccount()
  const { process } = useProcessing()
  const navigate = useNavigate()
  const { isTeam, nameOf } = usePeople()
  const [details, setDetails] = useState<StoredDocument | null>(null)
  const [open, setOpen] = useState<{ action: "preview" | "rename" | "delete"; document: StoredDocument } | null>(null)
  const target = (action: DocumentAction) => (open?.action === action ? open.document : null)
  const close = () => setOpen(null)

  // The database applies the same rule. This only hides a button that would fail.
  const canDelete = (document: Pick<StoredDocument, "uploaded_by">) => role !== "member" || document.uploaded_by === profile.id

  const onAction = (action: DocumentAction, document: StoredDocument) => {
    if (action === "details") setDetails(document)
    else if (action === "open") void navigate(`/documents/${document.id}`)
    else if (action === "process") {
      // The panel would keep showing the old status.
      setDetails(null)
      void process([document])
    } else if (action === "download") downloadDocument(document).catch((error: unknown) => showToast("error", toAppError(error).message))
    else setOpen({ action, document })
  }

  const dialogs = (
    <>
      <DocumentDetails document={details} uploader={details ? nameOf(details) : ""} canDelete={details !== null && canDelete(details)} onClose={() => setDetails(null)} onChange={setDetails} onAction={onAction} />
      {open?.action === "preview" && (
        <Suspense fallback={null}><DocumentPreview document={open.document} onClose={close} onDownload={() => onAction("download", open.document)} /></Suspense>
      )}
      <RenameDocumentDialog
        document={target("rename")}
        onClose={close}
        onRenamed={(document) => {
          close()
          setDetails((current) => (current?.id === document.id ? document : current))
          showToast("success", "Name saved.")
          notifyDocumentsChanged()
        }}
      />
      <DeleteDocumentDialog document={target("delete")} onClose={close} onDeleted={() => { close(); setDetails(null) }} />
    </>
  )
  return { onAction, canDelete, nameOf: isTeam ? nameOf : null, dialogs }
}
