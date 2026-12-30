import { notifyDocumentsChanged } from "@/lib/document-events"
import { RECORDS, type RecordKind } from "@/lib/records"
import { showToast } from "@/lib/toast"
import { deleteRecord } from "@/services/record.service"
import { ConfirmDialog } from "./ConfirmDialog"

interface Props {
  kind: RecordKind
  record: { id: string; name: string; hasDocument: boolean; payments: boolean }
  onClose: () => void
  onDeleted?: () => void
}

export function DeleteRecordDialog({ kind, record, onClose, onDeleted }: Props) {
  const { one, items } = RECORDS[kind]
  const label = kind === "general" ? "document record" : one
  const also = [items && "line items", record.payments && "recorded payments"].filter(Boolean).join(" and ")
  return (
    <ConfirmDialog
      title={`Delete this ${label}?`}
      confirm={`Delete ${label}`}
      pending="Deleting"
      onClose={onClose}
      onConfirm={async () => {
        await deleteRecord(kind, record.id)
        showToast("success", `${label[0]!.toUpperCase()}${label.slice(1)} deleted.`)
        onDeleted?.()
        notifyDocumentsChanged()
      }}
    >
      <span className="font-medium break-words text-foreground">{record.name}</span>{also && `, with its ${also},`} will be permanently deleted for everyone in your organization. This can't be undone.
      {record.hasDocument && " The original file stays in All Documents."}
    </ConfirmDialog>
  )
}
