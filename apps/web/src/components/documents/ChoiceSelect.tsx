import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

interface Props<T extends string> {
  label: string
  value: T
  options: Record<T, string>
  onChange: (value: T) => void
  className?: string
  disabled?: boolean
}

/** A select over a fixed set of labelled values. */
export function ChoiceSelect<T extends string>({ label, value, options, onChange, className, disabled }: Props<T>) {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as T)} disabled={disabled}>
      <SelectTrigger aria-label={label} className={className}><SelectValue /></SelectTrigger>
      <SelectContent>
        {Object.entries<string>(options).map(([key, text]) => <SelectItem key={key} value={key}>{text}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}
