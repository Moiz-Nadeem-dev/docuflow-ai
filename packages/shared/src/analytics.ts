import { EXPENSE_CATEGORIES } from "./business"
import { add, compare, formatAmount, isZero, percentOf, subtract } from "./money"
import { rangeLabel, type DayRange } from "./periods"

/** One group from record_totals. Amounts are exact decimal strings. */
export interface TotalsRow {
  currency: string | null
  label: string | null
  records: number
  total: string
  paid: string
  outstanding: string
  overdue: number
  overdue_amount: string
  duplicates: number
  cancelled: number
  without_amount: number
}
export interface PaymentRow {
  currency: string | null
  settled: number
  on_time: number
  late: number
  average_days: number
}
export interface DocumentStats {
  documents: number
  processed: number
  needs_review: number
  failed: number
  not_processed: number
  by_category: Record<string, number>
  invalid: number
  possible_duplicates: number
  finished_jobs: number
  failed_jobs: number
  average_seconds: number | null
}
interface NamedRow {
  id: string
  label: string | null
  day: string
  currency: string | null
  amount: string
}
/** What analytics_report returns. */
export interface AnalyticsReport {
  bucket: "day" | "month" | "year"
  invoices: TotalsRow[]
  invoice_trend: TotalsRow[]
  receipts: TotalsRow[]
  orders: TotalsRow[]
  expenses: TotalsRow[]
  expense_trend: TotalsRow[]
  payments: PaymentRow[]
  vendors: { currency: string | null; label: string; records: number; total: string; paid: string; outstanding: string; vendors: number }[]
  largest_expenses: (NamedRow & { category: string | null })[]
  overdue_invoices: (NamedRow & { vendor: string | null })[]
  documents: DocumentStats
  undated: number
}

/** Adds up groups that share a currency. */
export function sumTotals(rows: TotalsRow[]): Omit<TotalsRow, "currency" | "label"> {
  const count = (key: "records" | "overdue" | "duplicates" | "cancelled" | "without_amount") => rows.reduce((n, row) => n + row[key], 0)
  const money = (key: "total" | "paid" | "outstanding" | "overdue_amount") => add("0", ...rows.map((row) => row[key]))
  return { records: count("records"), total: money("total"), paid: money("paid"), outstanding: money("outstanding"), overdue: count("overdue"), overdue_amount: money("overdue_amount"), duplicates: count("duplicates"), cancelled: count("cancelled"), without_amount: count("without_amount") }
}

/** "up 23%", "down 5%", "unchanged". Null when there was nothing before. */
export function changeLabel(now: string, before: string): string | null {
  const change = percentOf(subtract(now, before), before)
  if (change === null) return null
  return change === 0 ? (compare(now, before) === 0 ? "unchanged" : "about the same") : `${change > 0 ? "up" : "down"} ${Math.abs(change)}%`
}

export interface Finding {
  code: string
  attention: boolean
  /** The dates it covers, in words. */
  period: string
  title: string
  /** Calculated, never written by the AI. */
  fact: string
  figures: { label: string; value: string }[]
  /** What to do next. The AI may word a more specific one. */
  action: string
  links: { label: string; to: string }[]
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const MAX_FINDINGS = 8
/** One or two records say nothing about a trend or a habit. */
const ENOUGH = 3

/** Observations worth making about a period, from calculated totals only. `previous` is null when no fair comparison exists. */
export function findInsights(report: AnalyticsReport, previous: AnalyticsReport | null, range: DayRange, before: DayRange, currency: string): Finding[] {
  const mine = <T extends { currency: string | null }>(rows: T[]) => rows.filter((row) => row.currency === currency)
  const money = (amount: string) => formatAmount(amount, currency)
  const invoices = sumTotals(mine(report.invoices))
  const expenses = sumTotals(mine(report.expenses))
  const findings: Omit<Finding, "period">[] = []

  if (invoices.overdue > 0) {
    findings.push({
      code: "overdue", attention: true,
      title: `${plural(invoices.overdue, "invoice is", "invoices are")} overdue`,
      fact: `Of ${plural(invoices.records, "invoice")} in ${currency}, ${invoices.overdue} ${invoices.overdue === 1 ? "is" : "are"} past the due date, with ${money(invoices.overdue_amount)} still to pay.`,
      figures: [{ label: "Overdue invoices", value: String(invoices.overdue) }, { label: "Overdue amount", value: money(invoices.overdue_amount) }, { label: "Total outstanding", value: money(invoices.outstanding) }],
      action: "Start with the invoices that have been overdue longest.",
      links: mine(report.overdue_invoices).slice(0, 3).map((row) => ({ label: row.label ?? "Untitled invoice", to: `/invoices/${row.id}` })),
    })
  }

  const { documents } = report
  const unsure = documents.needs_review + documents.invalid
  if (unsure > 0) {
    findings.push({
      code: "documents_to_check", attention: true, title: "Some documents need checking",
      fact: `Of ${plural(documents.documents, "document")} uploaded, ${documents.needs_review} ${documents.needs_review === 1 ? "needs" : "need"} review and ${documents.invalid} failed validation. A document can be in both groups.`,
      figures: [{ label: "Need review", value: String(documents.needs_review) }, { label: "Failed validation", value: String(documents.invalid) }],
      action: "Open them and correct the values that were flagged.",
      links: [...(documents.needs_review ? [{ label: "Documents to review", to: "/documents?status=needs_review" }] : []), ...(documents.invalid ? [{ label: "All documents", to: "/documents" }] : [])],
    })
  }
  if (documents.failed > 0) {
    findings.push({
      code: "failed_documents", attention: true, title: `${plural(documents.failed, "document")} couldn't be processed`,
      fact: `${documents.failed} of ${plural(documents.documents, "uploaded document")} failed processing, so ${documents.failed === 1 ? "its values aren't" : "their values aren't"} in any total.`,
      figures: [{ label: "Failed", value: String(documents.failed) }],
      action: "Open each one to see why, then process it again or add the record by hand.",
      links: [{ label: "Failed documents", to: "/documents?status=failed" }],
    })
  }
  if (documents.possible_duplicates > 0) {
    findings.push({
      code: "duplicates", attention: true, title: "Possible duplicates are waiting",
      fact: `${plural(documents.possible_duplicates, "uploaded document looks", "uploaded documents look")} like a copy of an earlier one.`,
      figures: [{ label: "Possible duplicates", value: String(documents.possible_duplicates) }],
      action: "Compare them, so nothing is paid or counted twice.",
      links: [{ label: "Review duplicates", to: "/duplicates" }],
    })
  }

  const changed = (code: string, name: string, now: { records: number; total: string }, then: { records: number; total: string }, to: string) => {
    const share = percentOf(subtract(now.total, then.total), then.total)
    if (now.records < ENOUGH || then.records < ENOUGH || share === null || Math.abs(share) < 10) return
    const rose = share > 0
    findings.push({
      code, attention: false, title: `${name} ${rose ? "went up" : "went down"} ${Math.abs(share)}%`,
      fact: `${name} came to ${money(now.total)}, ${changeLabel(now.total, then.total)} from ${money(then.total)} in ${rangeLabel(before)}.`,
      figures: [{ label: "This period", value: money(now.total) }, { label: rangeLabel(before), value: money(then.total) }, { label: "Change", value: `${rose ? "+" : "-"}${Math.abs(share)}%` }],
      action: "Check whether a few large records explain the change.", links: [{ label: `Open ${name.toLowerCase()}`, to }],
    })
  }
  if (previous) {
    changed("expense_change", "Expenses", expenses, sumTotals(mine(previous.expenses)), "/expenses")
    changed("invoice_change", "Invoices", invoices, sumTotals(mine(previous.invoices)), "/invoices")
    const [now, then] = [mine(report.payments)[0], mine(previous.payments)[0]]
    if (now && then && now.settled >= ENOUGH && then.settled >= ENOUGH && now.average_days - then.average_days >= 3) {
      findings.push({
        code: "slower_payments", attention: true, title: "Invoices are taking longer to pay",
        fact: `Invoices settled in this period took ${now.average_days} days on average, compared with ${then.average_days} days in ${rangeLabel(before)}.`,
        figures: [{ label: "Average now", value: `${now.average_days} days` }, { label: "Average before", value: `${then.average_days} days` }, { label: "Paid late", value: `${now.late} of ${now.settled}` }],
        action: "Look at the invoices that were paid late, and what held them up.", links: [{ label: "Paid invoices", to: "/invoices?state=paid" }],
      })
    }
  }

  const top = mine(report.vendors)[0]
  const vendorShare = top && percentOf(top.total, invoices.total)
  if (top && invoices.records >= ENOUGH && top.vendors > 1 && vendorShare !== null && vendorShare !== undefined && vendorShare >= 40) {
    findings.push({
      code: "vendor_share", attention: false, title: `${top.label} is your largest vendor`,
      fact: `${top.label} accounts for ${vendorShare}% of invoice value: ${money(top.total)} of ${money(invoices.total)}, across ${plural(top.records, "invoice")}.`,
      figures: [{ label: "From this vendor", value: money(top.total) }, { label: "Share", value: `${vendorShare}%` }],
      action: "If this is more than you expected, compare prices or terms with other vendors.",
      links: [{ label: `Invoices from ${top.label}`, to: `/invoices?${new URLSearchParams({ party: top.label })}` }],
    })
  }

  const categories = mine(report.expenses).filter((row) => row.label !== null && !isZero(row.total)).sort((a, b) => compare(b.total, a.total))
  const lead = categories[0]
  const categoryShare = lead && percentOf(lead.total, expenses.total)
  if (lead && expenses.records >= ENOUGH && categories.length > 1 && categoryShare !== null && categoryShare !== undefined && categoryShare >= 40) {
    const name = (EXPENSE_CATEGORIES as Record<string, string>)[lead.label!] ?? lead.label!
    findings.push({
      code: "category_share", attention: false, title: `Most spending is on ${name.toLowerCase()}`,
      fact: `${name} makes up ${categoryShare}% of expenses: ${money(lead.total)} of ${money(expenses.total)}.`,
      figures: [{ label: name, value: money(lead.total) }, { label: "Share", value: `${categoryShare}%` }],
      action: "Review the largest expenses in this category.", links: [{ label: `${name} expenses`, to: `/expenses?state=${lead.label}` }],
    })
  }
  return findings.slice(0, MAX_FINDINGS).map((finding) => ({ ...finding, period: rangeLabel(range) }))
}
