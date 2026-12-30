import { CircleCheck, CircleX, Info } from "lucide-react"
import type { ReactNode } from "react"
import { cn } from "cn"

const TONES = {
  error: { icon: CircleX, box: "bg-destructive/10", color: "text-destructive" },
  success: { icon: CircleCheck, box: "bg-(--status-good)/12", color: "text-[#07851a] dark:text-(--status-good)" },
  info: { icon: Info, box: "bg-muted", color: "text-muted-foreground" },
} as const

/** Inline message. Errors interrupt screen readers; the rest wait their turn. */
export function Notice({ tone, children, className }: { tone: keyof typeof TONES; children: ReactNode; className?: string }) {
  const { icon: Icon, box, color } = TONES[tone]
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("flex gap-2.5 rounded-lg p-3.5 text-sm leading-relaxed", box, className)}>
      <Icon className={cn("mt-0.5 size-4 shrink-0", color)} aria-hidden />
      <div>{children}</div>
    </div>
  )
}
