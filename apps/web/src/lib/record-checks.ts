import { add, differs, formatAmount, multiply, parseAmount, subtract } from "./money"
import type { RecordKind } from "./records"

export interface ItemValues {
  description: string
  quantity: string
  unit_price: string
  total: string
}

const read = (value: string | undefined) => (value ? parseAmount(value, { decimals: 6, negative: true }) : null)

/** What a line's quantity and price come to, when that isn't what its total says. */
export function lineTotalMismatch(item: ItemValues): string | null {
  const quantity = read(item.quantity)
  const price = read(item.unit_price)
  if (quantity === null || price === null) return null
  const expected = multiply(quantity, price)
  const total = read(item.total)
  return total === null || differs(expected, total) ? expected : null
}

/** Things that don't add up. They are only pointed out: the document may really say so. */
export function findDiscrepancies(kind: RecordKind, fields: Record<string, string>, items: ItemValues[]): string[] {
  const found: string[] = []
  const show = (value: string) => formatAmount(value, null)
  const [subtotal, tax, discount, total] = ["subtotal", "tax", "discount", "total_amount"].map((key) => read(fields[key]))

  if (subtotal && total) {
    const expected = subtract(add(subtotal, tax ?? "0"), discount ?? "0")
    if (differs(expected, total)) found.push(`Subtotal${tax ? " plus tax" : ""}${discount ? " minus discount" : ""} is ${show(expected)}, but the total is ${show(total)}.`)
  }
  const lineTotals = items.map((item) => read(item.total)).filter((value) => value !== null)
  const target = subtotal ?? total
  if (target && lineTotals.length > 0 && differs(add(...lineTotals), target)) found.push(`The line items add up to ${show(add(...lineTotals))}, but the ${subtotal ? "subtotal" : "total"} is ${show(target)}.`)
  const wrongLines = items.flatMap((item, i) => (read(item.total) !== null && lineTotalMismatch(item) !== null ? [i + 1] : []))
  if (wrongLines.length) found.push(`Quantity times price doesn't match the total on line ${wrongLines.join(", ")}.`)

  const amount = read(fields.amount)
  if (amount && tax && differs(amount, tax) && read(subtract(amount, tax))?.startsWith("-")) found.push("The tax is more than the amount.")
  const early = (first: string, second: string, message: string) => fields[first] && fields[second] && fields[second] < fields[first] && found.push(message)
  if (kind === "invoice") early("invoice_date", "due_date", "The due date is before the invoice date.")
  if (kind === "purchase_order") early("order_date", "delivery_date", "The delivery date is before the order date.")
  if (!fields.currency && (total || amount)) found.push("There's no currency, so this isn't counted in your totals for any currency.")
  return found
}
