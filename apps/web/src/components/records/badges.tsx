import { Ban, CircleCheck, CircleDashed, CircleDot, CircleX, Clock, FilePen, TriangleAlert, type LucideIcon } from "lucide-react"
import { ORDER_STATUSES, PAYMENT_STATUSES, REVIEW_STATUSES, type InvoicePaymentStatus, type OrderStatus, type ReviewStatus } from "@/lib/records"

const GOOD = "text-[#07851a] dark:text-(--status-good)"
const WARN = "text-[#a86c00] dark:text-(--status-warning)"
const QUIET = "text-muted-foreground"

function Badge({ icon: Icon, color, label }: { icon: LucideIcon; color: string; label: string }) {
  return <span className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap"><Icon className={`size-4 ${color}`} aria-hidden />{label}</span>
}

const PAYMENT: Record<InvoicePaymentStatus, [LucideIcon, string]> = { paid: [CircleCheck, GOOD], unpaid: [CircleDashed, QUIET], partially_paid: [CircleDot, "text-(--chart-1)"], overdue: [Clock, "text-destructive"], cancelled: [Ban, QUIET] }
export function PaymentBadge({ status }: { status: InvoicePaymentStatus }) {
  const [icon, color] = PAYMENT[status]
  return <Badge icon={icon} color={color} label={PAYMENT_STATUSES[status]} />
}

const ORDER: Record<OrderStatus, [LucideIcon, string]> = { draft: [FilePen, QUIET], pending: [Clock, QUIET], approved: [CircleDot, "text-(--chart-1)"], completed: [CircleCheck, GOOD], cancelled: [Ban, QUIET] }
export function OrderBadge({ status }: { status: OrderStatus }) {
  const [icon, color] = ORDER[status]
  return <Badge icon={icon} color={color} label={ORDER_STATUSES[status]} />
}

const REVIEW: Record<ReviewStatus, [LucideIcon, string]> = { processed: [CircleCheck, GOOD], needs_review: [TriangleAlert, WARN], failed: [CircleX, "text-destructive"] }
export function ReviewBadge({ status }: { status: ReviewStatus }) {
  const [icon, color] = REVIEW[status]
  return <Badge icon={icon} color={color} label={REVIEW_STATUSES[status]} />
}
