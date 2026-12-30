import { cn } from "cn"
import { passwordStrength, STRENGTH_LABELS } from "@/validations/auth.schema"

const COLORS = ["", "bg-(--status-critical)", "bg-(--status-warning)", "bg-(--status-good)", "bg-(--status-good)"]

export function PasswordStrength({ password }: { password: string }) {
  if (!password) return null
  const strength = passwordStrength(password)
  return (
    <div className="flex items-center gap-3 text-sm">
      <div className="flex flex-1 gap-1" aria-hidden>
        {[1, 2, 3, 4].map((step) => (
          <span key={step} className={cn("h-1.5 flex-1 rounded-full transition-colors", step <= strength ? COLORS[strength] : "bg-secondary")} />
        ))}
      </div>
      <p aria-live="polite" className="w-20 text-right text-muted-foreground"><span className="sr-only">Password strength: </span>{STRENGTH_LABELS[strength]}</p>
    </div>
  )
}
