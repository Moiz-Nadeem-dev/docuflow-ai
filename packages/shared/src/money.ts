/**
 * Exact money. Amounts are decimal strings ("108.25"), as the database sends them,
 * and sums use whole numbers of millionths. Nothing here goes through floating point.
 */
const SCALE = 6
const ONE = 10n ** BigInt(SCALE)

/** Reads what a person typed, or null if it isn't an amount. Commas may only separate thousands. */
export function parseAmount(input: string, { decimals = 4, negative = false } = {}): string | null {
  const text = input.trim()
  const match = /^(-?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?$/.exec(text)
  if (!match) return null
  const [, sign, whole = "", fraction = ""] = match
  const digits = whole.replaceAll(",", "").replace(/^0+(?=\d)/, "")
  const rest = fraction.replace(/0+$/, "")
  if ((sign && !negative) || digits.length > 12 || rest.length > decimals) return null
  const value = rest ? `${digits}.${rest}` : digits
  return sign && value !== "0" ? `-${value}` : value
}

function toUnits(value: string): bigint {
  const [whole = "0", fraction = ""] = value.replace("-", "").split(".")
  const units = BigInt(whole + fraction.slice(0, SCALE).padEnd(SCALE, "0"))
  return value.startsWith("-") ? -units : units
}

function fromUnits(units: bigint): string {
  const digits = String(units < 0n ? -units : units).padStart(SCALE + 1, "0")
  const fraction = digits.slice(-SCALE).replace(/0+$/, "")
  return `${units < 0n ? "-" : ""}${digits.slice(0, -SCALE)}${fraction && `.${fraction}`}`
}

export const add = (...values: string[]) => fromUnits(values.reduce((sum, value) => sum + toUnits(value), 0n))
export const subtract = (a: string, b: string) => fromUnits(toUnits(a) - toUnits(b))
export const compare = (a: string, b: string) => (toUnits(a) < toUnits(b) ? -1 : toUnits(a) > toUnits(b) ? 1 : 0)
export const isZero = (value: string) => toUnits(value) === 0n

/** What part of `whole` a value is, as a whole percentage. Null when there's nothing to compare with. */
export function percentOf(part: string, whole: string): number | null {
  const [a, b] = [toUnits(part), toUnits(whole)]
  if (b <= 0n) return null
  const doubled = (a * 200n) / b
  return Number((doubled + (doubled < 0n ? -1n : 1n)) / 2n)
}

/** Rounded half away from zero to the cent, as invoices do. */
export function multiply(a: string, b: string): string {
  const product = toUnits(a) * toUnits(b)
  const cent = (ONE * ONE) / 100n
  const half = product < 0n ? -cent / 2n : cent / 2n
  return fromUnits(((product + half) / cent) * (ONE / 100n))
}

/** True when two amounts differ by more than a cent of rounding. */
export function differs(a: string, b: string): boolean {
  const gap = toUnits(a) - toUnits(b)
  return (gap < 0n ? -gap : gap) > ONE / 100n
}

const formats = new Map<string, Intl.NumberFormat>()
/** Shows every digit an amount has. "plain" keeps the currency's decimals but leaves out its symbol, for tables that name it in a column. */
export function formatAmount(value: string, currency: string | null, plain = false): string {
  const key = `${currency ?? ""}${plain}`
  let format = formats.get(key)
  if (!format) {
    const digits = currency ? (new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions().minimumFractionDigits ?? 2) : 2
    format = new Intl.NumberFormat("en-US", { ...(currency && !plain ? { style: "currency", currency } : {}), minimumFractionDigits: digits, maximumFractionDigits: Math.max(4, digits) })
    formats.set(key, format)
  }
  // Intl reads a decimal string exactly; only its type is narrower than any string.
  return format.format(fromUnits(toUnits(value)) as `${number}`)
}

/** A stored amount as it should appear in a text box: "108.2500" becomes "108.25". */
export function amountInput(value: string | null, minimum = 2): string {
  if (value === null) return ""
  const [whole = "0", fraction = ""] = fromUnits(toUnits(value)).split(".")
  const digits = fraction.padEnd(minimum, "0")
  return digits ? `${whole}.${digits}` : whole
}

let codes: Set<string> | null = null
export function currencyCodes(): Set<string> {
  codes ??= new Set(Intl.supportedValuesOf("currency"))
  return codes
}

export interface CurrencyAmount {
  currency: string | null
  amount: string
}

/** Picks the currency to lead with: the person's own if it has records, otherwise the busiest. The rest stay separate. */
export function leadCurrency<T extends { currency: string | null }>(rows: T[], preferred: string, count: (row: T) => number): string {
  const known = rows.filter((row) => row.currency !== null && count(row) > 0)
  if (known.length === 0 || known.some((row) => row.currency === preferred)) return preferred
  return known.reduce((most, row) => (count(row) > count(most) ? row : most)).currency!
}
