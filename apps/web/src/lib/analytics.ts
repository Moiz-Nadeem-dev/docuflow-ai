import { DOCUMENT_TYPES, TYPE_LABELS, type DocumentRecord } from "./documents"

const WEEKS = 12
const MONTHS = 6
const FINISHED = new Set(["processed", "needs_review"])

export interface Overview {
  total: number
  processed: number
  needsReview: number
  pending: number
  failed: number
  invoices: number
  /** Invoice totals per currency, main currency first. Currencies are never added together. */
  invoiceValue: { currency: string; amount: number }[]
  weekly: { label: string; count: number }[]
  byType: { label: string; count: number }[]
  /** Invoice totals per month, in the main currency only. */
  monthly: { label: string; amount: number }[]
}

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

export function computeOverview(documents: DocumentRecord[], now: Date, mainCurrency = "USD"): Overview {
  const invoices = documents.filter((d) => d.type === "invoice")

  const totals = new Map<string, number>()
  for (const { amount, currency } of invoices) {
    // Sum in cents so floating point never leaks into a displayed total.
    if (amount !== null) totals.set(currency, (totals.get(currency) ?? 0) + Math.round(amount * 100))
  }

  const today = startOfDay(now)
  const weekly = Array.from({ length: WEEKS }, (_, i) => {
    const back = (WEEKS - 1 - i) * 7
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back - 6)
    const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back + 1)
    return {
      label: new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(start),
      count: documents.filter((d) => FINISHED.has(d.status) && d.processedAt && d.processedAt >= start && d.processedAt < end).length,
    }
  })

  const monthly = Array.from({ length: MONTHS }, (_, i) => {
    const month = new Date(now.getFullYear(), now.getMonth() - (MONTHS - 1 - i), 1)
    const cents = invoices
      .filter(
        (d) =>
          d.currency === mainCurrency &&
          d.documentDate?.getFullYear() === month.getFullYear() &&
          d.documentDate.getMonth() === month.getMonth(),
      )
      .reduce((sum, d) => sum + Math.round((d.amount ?? 0) * 100), 0)
    return { label: new Intl.DateTimeFormat("en-US", { month: "short" }).format(month), amount: cents / 100 }
  })

  const count = (...statuses: DocumentRecord["status"][]) => documents.filter((d) => statuses.includes(d.status)).length

  return {
    total: documents.length,
    processed: count("processed", "needs_review"),
    needsReview: count("needs_review"),
    pending: count("uploaded", "pending", "processing"),
    failed: count("failed"),
    invoices: invoices.length,
    invoiceValue: [...totals]
      .map(([currency, cents]) => ({ currency, amount: cents / 100 }))
      .sort((a, b) => Number(b.currency === mainCurrency) - Number(a.currency === mainCurrency) || b.amount - a.amount),
    weekly,
    byType: DOCUMENT_TYPES.map((type) => ({
      label: TYPE_LABELS[type],
      count: documents.filter((d) => d.type === type).length,
    })).sort((a, b) => b.count - a.count),
    monthly,
  }
}
