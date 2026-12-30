import { z } from "zod"
import { currencyCodes, parseAmount } from "@/lib/money"
import { fieldsOf, type FieldDef, type RecordKind } from "@/lib/records"

const optional = (test: (value: string) => boolean, message: string) => z.string().trim().refine((value) => value === "" || test(value), message)
const day = optional((value) => /^(19|20|21)\d\d-\d\d-\d\d$/.test(value) && !Number.isNaN(Date.parse(value)), "Enter a full date.")
const AMOUNT = "Enter an amount like 1234.50."

function fieldSchema({ type, label, max = 300 }: FieldDef) {
  if (type === "date") return day
  if (type === "money") return optional((value) => parseAmount(value) !== null, `${AMOUNT} It can't be negative.`)
  if (type === "currency") return optional((value) => currencyCodes().has(value.toUpperCase()), "Use a three-letter code, such as USD or EUR.")
  if (type === "email") return optional((value) => z.email().max(max).safeParse(value).success, "Enter a valid email address, or leave it empty.")
  return z.string().max(max, `${label} can have up to ${max} characters.`)
}

const number = optional((value) => parseAmount(value, { decimals: 6, negative: true }) !== null, "Enter a number.")
const itemSchema = z.object({
  description: z.string().max(500, "Up to 500 characters."),
  quantity: number,
  unit_price: number,
  total: optional((value) => parseAmount(value, { negative: true }) !== null, "Enter a number."),
})

export interface RecordFormValues {
  fields: Record<string, string>
  items: z.infer<typeof itemSchema>[]
}

export const recordSchema = (kind: RecordKind) =>
  z.object({
    fields: z.object(Object.fromEntries(fieldsOf(kind).map((field) => [field.key, fieldSchema(field)]))),
    items: z.array(itemSchema).max(200, "A record can have up to 200 line items."),
  })

export const paymentSchema = z.object({
  amount: z.string().trim().refine((value) => /[1-9]/.test(parseAmount(value) ?? ""), "Enter an amount above zero, such as 125.50."),
  date: z.string().refine((value) => value !== "" && day.safeParse(value).success, "Enter the payment date."),
  reference: z.string().max(200, "Up to 200 characters."),
  notes: z.string().max(1000, "Up to 1,000 characters."),
})
export type PaymentValues = z.infer<typeof paymentSchema>
