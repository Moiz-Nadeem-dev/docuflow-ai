import { Eye, EyeOff, LoaderCircle } from "lucide-react"
import { useId, useState, type ComponentProps, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

interface FieldProps extends ComponentProps<"input"> {
  label: string
  error?: string
  hint?: string
  /** Sits beside the label, such as a "Forgot password?" link. */
  aside?: ReactNode
}

/** Label, input, hint and error, tied together for screen readers. */
export function TextField({ label, error, hint, aside, children, ...props }: FieldProps) {
  const id = useId()
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ") || undefined
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
        <label htmlFor={id} className="font-medium">{label}</label>
        {aside}
      </div>
      <div className="relative">
        <Input id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...props} className={children ? "h-11 pr-11" : "h-11"} />
        {children}
      </div>
      {hint && <p id={`${id}-hint`} className="mt-1.5 text-sm text-muted-foreground">{hint}</p>}
      {error && <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm text-destructive">{error}</p>}
    </div>
  )
}

export function PasswordField(props: Omit<FieldProps, "type">) {
  const [visible, setVisible] = useState(false)
  return (
    <TextField {...props} type={visible ? "text" : "password"}>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="absolute top-1/2 right-1.5 -translate-y-1/2 text-muted-foreground"
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        onClick={() => setVisible((value) => !value)}
      >
        {visible ? <EyeOff /> : <Eye />}
      </Button>
    </TextField>
  )
}

export function SubmitButton({ pending, pendingLabel, children, ...props }: { pending: boolean; pendingLabel: string; children: ReactNode } & ComponentProps<typeof Button>) {
  return (
    <Button type="submit" size="lg" className="h-11 w-full text-base" disabled={pending} {...props}>
      {pending ? <><LoaderCircle className="animate-spin" /> {pendingLabel}</> : children}
    </Button>
  )
}
