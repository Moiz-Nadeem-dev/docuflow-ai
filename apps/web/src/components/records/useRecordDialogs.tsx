import { lazy, Suspense, useState } from "react"
import { useAccount } from "@/hooks/useAuth"
import { AppError, toAppError } from "@/lib/errors"
import { recordName, type RecordKind } from "@/lib/records"
import { showToast } from "@/lib/toast"
import { downloadDocument } from "@/services/document.service"
import { getDocument, type RecordRow } from "@/services/record.service"
import type { StoredDocument } from "@/types/document.types"
import { DeleteRecordDialog } from "./DeleteRecordDialog"

const DocumentPreview = lazy(() => import("@/components/documents/DocumentPreview"))

const complain = (error: unknown) => showToast("error", toAppError(error).message)
const download = (document: StoredDocument) => void downloadDocument(document).catch(complain)

/** What a list of records can do with one of them, and the dialogs that takes. */
export function useRecordDialogs() {
  const { profile, role } = useAccount()
  const [preview, setPreview] = useState<StoredDocument | null>(null)
  const [deleting, setDeleting] = useState<{ kind: RecordKind; row: RecordRow } | null>(null)

  const withOriginal = async (row: RecordRow, act: (document: StoredDocument) => void) => {
    try {
      const document = row.document_id && (await getDocument(row.document_id))
      if (!document) throw new AppError("The original document has been deleted.", "document_missing")
      act(document)
    } catch (error) {
      complain(error)
    }
  }
  return {
    // The database applies the same rule. This only hides a button that would fail.
    canDelete: (record: { created_by: string | null }) => role !== "member" || record.created_by === profile.id,
    view: (row: RecordRow) => void withOriginal(row, setPreview),
    download: (row: RecordRow) => void withOriginal(row, download),
    remove: (kind: RecordKind, row: RecordRow) => setDeleting({ kind, row }),
    dialogs: (
      <>
        {preview && <Suspense fallback={null}><DocumentPreview document={preview} onClose={() => setPreview(null)} onDownload={() => download(preview)} /></Suspense>}
        {deleting && (
          <DeleteRecordDialog
            kind={deleting.kind}
            record={{ id: deleting.row.id, name: recordName(deleting.kind, { ...deleting.row }), hasDocument: deleting.row.document_id !== null, payments: deleting.row.balance !== undefined && deleting.row.balance !== null && deleting.row.balance !== deleting.row.total_amount }}
            onClose={() => setDeleting(null)}
          />
        )}
      </>
    ),
  }
}
export type RecordDialogs = ReturnType<typeof useRecordDialogs>
