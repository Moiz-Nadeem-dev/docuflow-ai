import { CircleCheck, CircleDashed, CircleX, Clock, LoaderCircle, TriangleAlert, type LucideIcon } from "lucide-react"
import { STATUS_LABELS, type DocumentStatus } from "@/lib/documents"

const STYLES: Record<DocumentStatus, { icon: LucideIcon; color: string }> = {
  uploaded: { icon: CircleDashed, color: "text-muted-foreground" },
  pending: { icon: Clock, color: "text-muted-foreground" },
  processing: { icon: LoaderCircle, color: "text-(--chart-1)" },
  processed: { icon: CircleCheck, color: "text-[#07851a] dark:text-(--status-good)" },
  needs_review: { icon: TriangleAlert, color: "text-[#a86c00] dark:text-(--status-warning)" },
  failed: { icon: CircleX, color: "text-destructive" },
}

export function StatusBadge({ status }: { status: DocumentStatus }) {
  const { icon: Icon, color } = STYLES[status]
  return (
    <span className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap">
      <Icon className={`size-4 ${color}`} aria-hidden />
      {STATUS_LABELS[status]}
    </span>
  )
}
