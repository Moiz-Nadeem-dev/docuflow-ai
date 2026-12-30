import { LoaderCircle } from "lucide-react"
import { StatusBadge } from "@/components/dashboard/status-badge"
import { useProcessing } from "@/contexts/processing-context"
import type { DocumentStatus } from "@/lib/documents"
import type { ProcessingItem } from "@/lib/processing-queue"

export const isActive = (status: DocumentStatus) => status === "pending" || status === "processing"

/** Only what is actually known. There's no percentage, because nothing can measure one. */
export function stepLabel({ step, page, pages }: Pick<ProcessingItem, "step" | "page" | "pages">): string {
  const of = pages > 1 ? ` page ${page} of ${pages}` : ""
  if (step === "queued") return "Waiting its turn"
  if (step === "starting") return "Starting"
  if (step === "reading") return `Reading${of || " document"}`
  if (step === "ocr") return `Reading scan${of && `,${of}`}`
  if (step === "waiting_for_ai") return "Waiting for AI"
  return "Extracting with AI"
}

/** A document's status, or the exact step when this tab is processing it. */
export function ProcessingStatus({ id, status }: { id: string; status: DocumentStatus }) {
  const item = useProcessing().items.find(({ documentId }) => documentId === id)
  if (!item) return <StatusBadge status={status} />
  return (
    <span className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap" role="status">
      <LoaderCircle className="size-4 animate-spin text-(--chart-1)" aria-hidden /> {stepLabel(item)}
    </span>
  )
}
