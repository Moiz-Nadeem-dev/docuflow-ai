import { Plus, X } from "lucide-react"
import { useFieldArray, useFormContext, useWatch } from "react-hook-form"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { amountInput, formatAmount } from "@/lib/money"
import { lineTotalMismatch } from "@/lib/record-checks"
import type { RecordFormValues } from "@/validations/record.schema"

const GRID = "grid grid-cols-3 gap-2 sm:grid-cols-[minmax(0,1fr)_4.5rem_6rem_6.5rem_2rem]"

/** A line's total is only ever filled in when asked, because the document may not add up either. */
export function LineItems({ origin }: { origin: "AI" | "Edited" | null }) {
  const { control, register, setValue, formState: { errors } } = useFormContext<RecordFormValues>()
  const { fields, append, remove } = useFieldArray({ control, name: "items" })
  const items = useWatch({ control, name: "items" })
  return (
    <section aria-label="Line items" data-field="line_items" className="rounded-xl border bg-card p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-card-title">Line items</h3>
        {origin && fields.length > 0 && <span className="text-xs text-muted-foreground">{origin === "AI" ? "From AI" : "Edited"}</span>}
      </div>
      {fields.length > 0 && (
        <div aria-hidden className={`${GRID} mt-4 text-xs text-muted-foreground max-sm:hidden`}><span>Description</span><span className="text-right">Quantity</span><span className="text-right">Unit price</span><span className="text-right">Total</span></div>
      )}
      <ul className="mt-2 space-y-3">
        {fields.map((field, i) => {
          const item = items[i]
          const expected = item ? lineTotalMismatch(item) : null
          const problem = (["description", "quantity", "unit_price", "total"] as const).map((key) => errors.items?.[i]?.[key]?.message).find(Boolean)
          const input = (key: "quantity" | "unit_price" | "total", label: string) => (
            <Input aria-label={`${label}, line ${i + 1}`} placeholder={label} inputMode="decimal" autoComplete="off" className="px-2 text-right tabular-nums sm:placeholder:text-transparent" aria-invalid={errors.items?.[i]?.[key] ? true : undefined} {...register(`items.${i}.${key}`)} />
          )
          return (
            <li key={field.id} className="max-sm:rounded-lg max-sm:border max-sm:p-3">
              <div className={GRID}>
                <div className="col-span-3 flex gap-2 sm:col-span-1">
                  <Input aria-label={`Description, line ${i + 1}`} placeholder="Description" autoComplete="off" {...register(`items.${i}.description`)} />
                  <Button type="button" variant="ghost" size="icon" className="text-muted-foreground sm:hidden" aria-label={`Remove line ${i + 1}`} onClick={() => remove(i)}><X /></Button>
                </div>
                {input("quantity", "Quantity")}
                {input("unit_price", "Unit price")}
                {input("total", "Total")}
                <Button type="button" variant="ghost" size="icon" className="w-8 text-muted-foreground max-sm:hidden" aria-label={`Remove line ${i + 1}`} onClick={() => remove(i)}><X /></Button>
              </div>
              {problem && <p role="alert" className="mt-1 text-sm text-destructive">{problem}</p>}
              {expected !== null && item && (
                <p className="mt-1 text-right text-xs text-muted-foreground sm:pr-10">
                  {item.quantity} × {item.unit_price} is {formatAmount(expected, null)}.{" "}
                  <button type="button" className="font-medium text-foreground underline underline-offset-2" onClick={() => setValue(`items.${i}.total`, amountInput(expected), { shouldDirty: true, shouldValidate: true })}>Use it as the total</button>
                </p>
              )}
            </li>
          )
        })}
      </ul>
      {fields.length === 0 && <p className="mt-3 text-sm text-muted-foreground">No line items.</p>}
      {errors.items?.message && <p role="alert" className="mt-2 text-sm text-destructive">{errors.items.message}</p>}
      <Button type="button" variant="outline" size="sm" className="mt-4" disabled={fields.length >= 200} onClick={() => append({ description: "", quantity: "", unit_price: "", total: "" })}><Plus /> Add line</Button>
    </section>
  )
}
