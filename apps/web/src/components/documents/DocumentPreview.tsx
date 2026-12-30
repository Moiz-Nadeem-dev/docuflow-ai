import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import type { StoredDocument } from "@/types/document.types"
import DocumentViewer from "./DocumentViewer"

export default function DocumentPreview({ document, onClose, onDownload }: { document: StoredDocument; onClose: () => void; onDownload: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex h-[calc(100dvh-2rem)] max-w-5xl flex-col p-0">
        <div className="border-b py-4 pr-14 pl-5">
          <DialogTitle className="truncate" title={document.file_name}>{document.file_name}</DialogTitle>
          <DialogDescription className="sr-only">Document preview</DialogDescription>
        </div>
        <DocumentViewer document={document} onDownload={onDownload} />
      </DialogContent>
    </Dialog>
  )
}
