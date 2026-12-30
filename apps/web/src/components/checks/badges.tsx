import { CircleCheck, CircleDashed, CircleX, Copy, Info, TriangleAlert, type LucideIcon } from "lucide-react"
import { DUPLICATE_STATUSES, SEVERITIES, VALIDATION_STATUSES, type DuplicateStatus, type Severity, type ValidationStatus } from "@/lib/checks"

const GOOD = "text-[#07851a] dark:text-(--status-good)"
const WARN = "text-[#a86c00] dark:text-(--status-warning)"
const QUIET = "text-muted-foreground"

const VALIDATION: Record<ValidationStatus, [LucideIcon, string]> = { valid: [CircleCheck, GOOD], needs_review: [TriangleAlert, WARN], invalid: [CircleX, "text-destructive"], not_validated: [CircleDashed, QUIET] }
export function ValidationBadge({ status }: { status: ValidationStatus }) {
  const [Icon, color] = VALIDATION[status]
  return <span className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap"><Icon className={`size-4 ${color}`} aria-hidden />{VALIDATION_STATUSES[status]}</span>
}

export const SEVERITY_STYLE: Record<Severity, [LucideIcon, string]> = { error: [CircleX, "text-destructive"], warning: [TriangleAlert, WARN], info: [Info, QUIET] }
export function SeverityLabel({ severity }: { severity: Severity }) {
  const [Icon, color] = SEVERITY_STYLE[severity]
  return <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground"><Icon className={`size-4 ${color}`} aria-hidden />{SEVERITIES[severity]}</span>
}

export function DuplicateBadge({ status }: { status: DuplicateStatus }) {
  return <span className={`flex items-center gap-1 text-xs ${WARN}`}><Copy className="size-3" aria-hidden /> {DUPLICATE_STATUSES[status]}</span>
}
