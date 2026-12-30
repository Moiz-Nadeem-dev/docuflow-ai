import { Download, Eye, Info, MoreHorizontal, Pencil, ScanText, Sparkles, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import type { StoredDocument } from "@/types/document.types"
import { isActive } from "./ProcessingStatus"
import type { DocumentAction } from "./useDocumentDialogs"

interface Props {
  document: StoredDocument
  canDelete: boolean
  onAction: (action: DocumentAction, document: StoredDocument) => void
}

export function DocumentActions({ document, canDelete, onAction }: Props) {
  const status = document.processing_status
  const hasRun = status !== "uploaded" && !isActive(status)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="relative z-10 text-muted-foreground" aria-label={`Actions for ${document.file_name}`}><MoreHorizontal /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {hasRun && <DropdownMenuItem onSelect={() => onAction("open", document)}><ScanText /> {status === "failed" ? "What went wrong" : "Extracted data"}</DropdownMenuItem>}
        {(status === "uploaded" || status === "failed") && <DropdownMenuItem onSelect={() => onAction("process", document)}><Sparkles /> {status === "failed" ? "Try again" : "Process document"}</DropdownMenuItem>}
        {!isActive(status) && <DropdownMenuSeparator />}
        <DropdownMenuItem onSelect={() => onAction("preview", document)}><Eye /> Preview</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction("download", document)}><Download /> Download</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction("details", document)}><Info /> Details</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction("rename", document)}><Pencil /> Rename</DropdownMenuItem>
        {canDelete && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => onAction("delete", document)}><Trash2 /> Delete</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
