import { TriangleAlert } from "lucide-react"
import { useId } from "react"
import { useFormContext, useWatch } from "react-hook-form"
import { cn } from "cn"
import { ChoiceSelect } from "@/components/documents/ChoiceSelect"
import { Input } from "@/components/ui/input"
import { EXPENSE_CATEGORIES, ORDER_STATUSES, type FieldDef } from "@/lib/records"
import type { BusinessRecord } from "@/services/record.service"
import type { RecordFormValues } from "@/validations/record.schema"

export const TEXTAREA =
  "w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-sm dark:bg-input/30"

/** Fields a person sets themselves. The AI never fills them, so they carry no origin. */
const OWN = new Set(["notes", "order_status", "document_id"])

/** Where a field's value came from, and anything the AI wasn't sure about. */
export function fieldOrigin(record: BusinessRecord | null, key: string): { origin: "AI" | "Edited" | null; read: string | null; warning: string | null } {
  if (!record?.extracted_data || OWN.has(key)) return { origin: null, read: null, warning: null }
  const raw = record.extracted_data[key]
  const read = typeof raw === "string" || typeof raw === "number" ? String(raw) : null
  if (record.edited_fields.includes(key)) return { origin: "Edited", read: `AI read: ${read ?? "nothing"}`, warning: null }
  const value = record.values[key] ?? null
  const codes = record.extraction_warnings.filter((warning) => warning.field === key).map((warning) => warning.code)
  const warning = codes.includes("missing") ? "Not found in the document" : codes.includes("uncertain") ? "Hard to read or ambiguous" : codes.includes("not_in_text") ? "Not found in the document's text" : null
  // Such as "$", which could be any of a dozen currencies.
  if (value === null && read !== null) return { origin: null, read: null, warning: `The document shows “${read}”, which can't be used as it is` }
  return { origin: value === null ? null : "AI", read: null, warning: record.processing_status === "needs_review" ? warning : null }
}

export function FieldNote({ text }: { text: string }) {
  return <p className="mt-1.5 flex items-start gap-1.5 text-xs text-[#a86c00] dark:text-(--status-warning)"><TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden /> {text}</p>
}

export function RecordField({ field, record, documents }: { field: FieldDef; record: BusinessRecord | null; documents: { id: string; file_name: string }[] }) {
  const id = useId()
  const { register, setValue, formState: { errors, isSubmitting } } = useFormContext<RecordFormValues>()
  const name = `fields.${field.key}` as const
  const value = useWatch<RecordFormValues>({ name }) as string
  const error = errors.fields?.[field.key]?.message
  const { origin, read, warning } = fieldOrigin(record, field.key)
  const describedBy = [error && `${id}-error`, read && `${id}-read`].filter(Boolean).join(" ") || undefined
  const shared = { id, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy, readOnly: isSubmitting } as const

  const choice = (none: string, options: Record<string, string>) => (
    <ChoiceSelect label={field.label} className="h-10 w-full" value={value || "none"} options={{ none, ...options } as Record<string, string>} onChange={(next) => setValue(name, next === "none" ? "" : next, { shouldDirty: true })} />
  )
  const control = () => {
    if (field.type === "multiline") return <textarea rows={field.key === "summary" ? 4 : 2} className={cn(TEXTAREA, "field-sizing-content max-h-80")} {...shared} {...register(name)} />
    if (field.type === "expense_category") return choice("No category", EXPENSE_CATEGORIES)
    if (field.type === "order_status") return <ChoiceSelect label={field.label} className="h-10 w-full" value={(value || "pending") as keyof typeof ORDER_STATUSES} options={ORDER_STATUSES} onChange={(next) => setValue(name, next, { shouldDirty: true })} />
    if (field.type === "document") return choice("No document", Object.fromEntries((record?.document && !documents.some((d) => d.id === record.document_id) ? [record.document, ...documents] : documents).map((d) => [d.id, d.file_name])))
    if (field.type === "date") return <Input type="date" className="h-10" {...shared} {...register(name)} />
    if (field.type === "money") return <Input inputMode="decimal" autoComplete="off" className="h-10 text-right tabular-nums" {...shared} {...register(name)} />
    if (field.type === "currency") return <Input list="currency-codes" autoComplete="off" autoCapitalize="characters" placeholder="Such as USD" maxLength={3} className="h-10 uppercase placeholder:normal-case" {...shared} {...register(name)} />
    return <Input type={field.type === "email" ? "email" : "text"} autoComplete="off" className="h-10" {...shared} {...register(name)} />
  }
  return (
    <div data-field={field.key} className={field.type === "multiline" ? "sm:col-span-2" : ""}>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
        <label htmlFor={id} className="font-medium">{field.label}</label>
        {origin && <span className={cn("text-xs", origin === "Edited" ? "font-medium text-foreground" : "text-muted-foreground")}>{origin === "AI" ? "From AI" : "Edited"}</span>}
      </div>
      {control()}
      {error && <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm text-destructive">{error}</p>}
      {read && <p id={`${id}-read`} className="mt-1.5 text-xs break-words text-muted-foreground">{read}</p>}
      {warning && <FieldNote text={warning} />}
    </div>
  )
}
