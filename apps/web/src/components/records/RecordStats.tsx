import { useCallback } from "react"
import { StatGrid } from "@/components/dashboard/stat-cards"
import { useAccount } from "@/hooks/useAuth"
import { useLoaded } from "@/hooks/useDocuments"
import { add, formatAmount, isZero, leadCurrency } from "@/lib/money"
import type { RecordFilters } from "@/lib/record-filters"
import { EXPENSE_CATEGORIES, type ExpenseCategory, type RecordKind } from "@/lib/records"
import { displayPreferences } from "@/lib/preferences"
import { expenseTotals, invoiceTotals, receiptTotals } from "@/services/record.service"

type Totals = { currency: string | null }[]

/** The main currency's amount, with the others beside it. They are never added together. */
export function moneyStat<T extends Totals[number]>(label: string, rows: T[], lead: string, amount: (row: T) => string, note?: string) {
  const main = rows.find((row) => row.currency === lead)
  const others = rows.filter((row) => row.currency !== null && row.currency !== lead && !isZero(amount(row))).map((row) => formatAmount(amount(row), row.currency))
  const hint = [others.length ? `plus ${others.join(", ")}` : "", note ?? ""].filter(Boolean).join(". ")
  return { label, value: formatAmount(main ? amount(main) : "0", lead), hint: hint || undefined }
}

const copies = (n: number) => `${n} ${n === 1 ? "duplicate" : "duplicates"}`
/** The records that are counted but not in the money, said wherever a count and a total appear together. */
export const invoicesLeftOut = (cancelled: number, duplicates: number) => {
  const left = [cancelled && `${cancelled} cancelled`, duplicates && copies(duplicates)].filter(Boolean).join(" and ")
  return left && `Leaves out ${left}`
}
const leftOut = (rows: { duplicates: number }[]) => {
  const n = rows.reduce((sum, row) => sum + row.duplicates, 0)
  return n ? `Leaves out ${copies(n)}` : undefined
}

export function RecordStats({ kind, filters }: { kind: RecordKind; filters: RecordFilters }) {
  if (kind === "invoice") return <InvoiceStats />
  if (kind === "receipt") return <ReceiptStats />
  if (kind === "expense") return <ExpenseStats filters={filters} />
  return null
}

function useTotals<T>(load: (organizationId: string) => Promise<T>) {
  const { organization } = useAccount()
  return useLoaded(useCallback(async () => ({ rows: await load(organization.id), preferred: displayPreferences().currency }), [load, organization.id])).data
}

function StatsSkeleton({ cards }: { cards: number }) {
  return <div role="status" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3"><span className="sr-only">Loading totals</span>{Array.from({ length: cards }, (_, i) => <div key={i} className="h-24 animate-pulse rounded-xl border bg-card" />)}</div>
}

function InvoiceStats() {
  const data = useTotals(invoiceTotals)
  if (!data) return <StatsSkeleton cards={6} />
  const { rows, preferred } = data
  const count = (key: "invoices" | "paid" | "unpaid" | "partially_paid" | "overdue" | "cancelled" | "duplicates") => rows.reduce((sum, row) => sum + row[key], 0)
  const lead = leadCurrency(rows, preferred, (row) => row.invoices)
  const partly = count("partially_paid")
  const unnamed = rows.find((row) => row.currency === null)?.invoices ?? 0
  const note = [invoicesLeftOut(count("cancelled"), count("duplicates")), unnamed && `${unnamed} without a currency`].filter(Boolean).join(". ")
  return (
    <StatGrid
      cards={[
        { label: "Total invoices", value: count("invoices") },
        { label: "Paid", value: count("paid") },
        { label: "Unpaid", value: count("unpaid"), hint: partly ? `plus ${partly} partially paid` : undefined },
        { label: "Overdue", value: count("overdue") },
        moneyStat("Total invoice value", rows, lead, (row) => row.total, note),
        moneyStat("Outstanding", rows, lead, (row) => row.outstanding),
      ]}
    />
  )
}

function ReceiptStats() {
  const data = useTotals(receiptTotals)
  if (!data) return <StatsSkeleton cards={2} />
  const lead = leadCurrency(data.rows, data.preferred, (row) => row.receipts)
  return <StatGrid cards={[{ label: "Total receipts", value: data.rows.reduce((sum, row) => sum + row.receipts, 0) }, moneyStat("Total spent", data.rows, lead, (row) => row.total, leftOut(data.rows))]} />
}

function ExpenseStats({ filters }: { filters: RecordFilters }) {
  const data = useTotals(useCallback((organizationId: string) => expenseTotals(organizationId, filters), [filters]))
  if (!data) return <StatsSkeleton cards={3} />
  const lead = leadCurrency(data.rows, data.preferred, (row) => row.expenses)
  const currencies = [...new Set(data.rows.map((row) => row.currency))].map((currency) => ({ currency, total: add(...data.rows.filter((row) => row.currency === currency).map((row) => row.total)) }))
  const categories = data.rows.filter((row) => row.currency === lead).sort((a, b) => Number(b.total) - Number(a.total))
  const top = categories[0]
  return (
    <StatGrid
      cards={[
        { label: "Expenses", value: data.rows.reduce((sum, row) => sum + row.expenses, 0) },
        moneyStat("Total spent", currencies, lead, (row) => row.total, leftOut(data.rows)),
        { label: "Largest category", value: top ? (top.expense_category ? EXPENSE_CATEGORIES[top.expense_category as ExpenseCategory] : "No category") : "None yet", hint: top ? formatAmount(top.total, lead) : undefined },
      ]}
    />
  )
}
