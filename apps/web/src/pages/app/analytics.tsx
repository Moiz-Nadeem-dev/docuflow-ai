import {
  bucketLabel, bucketsOf, changeLabel, compare, EXPENSE_CATEGORIES, findInsights, isDay, ORDER_STATUSES, percentOf, PERIODS, periodRange, previousRange, rangeLabel, sumTotals, todayIn,
  type AnalyticsReport, type DayRange, type Period, type TotalsRow,
} from "@docuflow/shared"
import { useCallback, useMemo, type ReactNode } from "react"
import { Link, useSearchParams } from "react-router"
import { StatusChart, TrendChart } from "@/components/analytics/charts"
import { Insights } from "@/components/analytics/Insights"
import { Notice } from "@/components/common/notice"
import { ExpenseCategoryChart } from "@/components/dashboard/charts"
import { StatGrid } from "@/components/dashboard/stat-cards"
import { ChoiceSelect } from "@/components/documents/ChoiceSelect"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useAccount } from "@/hooks/useAuth"
import { useLoaded } from "@/hooks/useDocuments"
import { formatDay } from "@/lib/format"
import { formatAmount, leadCurrency } from "@/lib/money"
import { currentTimeZone, getReport } from "@/services/assistant.service"
import { displayPreferences } from "@/lib/preferences"

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`

function useReport(from: string | undefined, to: string | undefined) {
  const { organization } = useAccount()
  return useLoaded(useCallback(async () => {
    if (!from || !to) return null
    const range: DayRange = { from, to }
    const before = previousRange(range)
    const [report, previous] = await Promise.all([getReport(organization.id, range), getReport(organization.id, before)])
    return { range, before, report, previous, preferred: displayPreferences().currency }
  }, [organization.id, from, to]))
}

/** Every figure below comes from one report for one period, so the sections always agree. The address bar holds the filters. */
export default function AnalyticsPage() {
  const [params, setParams] = useSearchParams()
  const chosen = params.get("period") ?? ""
  const period = (Object.hasOwn(PERIODS, chosen) ? chosen : "year") as Period
  const from = params.get("from") ?? ""
  const to = params.get("to") ?? ""
  const today = todayIn(currentTimeZone(), new Date())
  const range = periodRange(period, today, { from, to })
  const { data, error, loading, reload } = useReport(range?.from, range?.to)
  const set = (next: Record<string, string>) => setParams({ ...Object.fromEntries(params), ...next }, { replace: true })
  const changePeriod = (next: Period) => set(next === "custom" ? { period: next, from: range?.from ?? today, to: range?.to ?? today } : { period: next, from: "", to: "" })

  const currencies = data ? currenciesOf(data.report) : new Map<string, number>()
  const wanted = params.get("currency") ?? ""
  const lead = data ? leadCurrency([...currencies].map(([currency, n]) => ({ currency, n })), data.preferred, (row) => row.n) : ""
  const currency = currencies.has(wanted) ? wanted : lead

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-3">
        <p role="status" className="mr-auto text-sm text-muted-foreground">{!range ? "Choose a start and an end date" : loading ? "Loading figures" : rangeLabel(range)}</p>
        {period === "custom" && (
          <>
            <Input type="date" aria-label="From" className="w-40" value={isDay(from) ? from : ""} max={isDay(to) ? to : undefined} onChange={(event) => set({ from: event.target.value })} />
            <Input type="date" aria-label="To" className="w-40" value={isDay(to) ? to : ""} min={isDay(from) ? from : undefined} onChange={(event) => set({ to: event.target.value })} />
          </>
        )}
        <ChoiceSelect label="Period" className="w-40" value={period} options={PERIODS} onChange={changePeriod} />
        {currencies.size > 1 && <ChoiceSelect label="Currency" value={currency} options={Object.fromEntries([...currencies.keys()].sort().map((code) => [code, code]))} onChange={(next) => set({ currency: next })} />}
      </div>
      {error && <Notice tone="error">{error} <button type="button" className="font-medium underline underline-offset-2" onClick={reload}>Try again</button></Notice>}
      {!range && <Notice tone="info">Choose dates that exist, with the start on or before the end, and at most 20 years apart.</Notice>}
      {range && !data && !error && <Skeleton />}
      {range && data && <div aria-busy={loading} className={`transition-opacity ${loading ? "opacity-60" : ""}`}><Report {...data} today={today} currency={currency} others={[...currencies.keys()].filter((code) => code !== currency)} /></div>}
    </div>
  )
}

/** Currencies in use, and how many records each has. */
function currenciesOf(report: AnalyticsReport) {
  const uses = new Map<string, number>()
  for (const row of [...report.invoices, ...report.receipts, ...report.orders, ...report.expenses]) if (row.currency && row.records) uses.set(row.currency, (uses.get(row.currency) ?? 0) + row.records)
  for (const row of report.payments) if (row.currency && !uses.has(row.currency)) uses.set(row.currency, 0)
  return uses
}

function Skeleton() {
  return (
    <div role="status" className="space-y-8">
      <span className="sr-only">Loading analytics</span>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-26 animate-pulse rounded-xl border bg-card" />)}</div>
      <div className="grid gap-4 lg:grid-cols-2">{[0, 1].map((i) => <div key={i} className="h-80 animate-pulse rounded-xl border bg-card" />)}</div>
    </div>
  )
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-4">
      <div>
        <h2 className="text-card-title">{title}</h2>
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
      </div>
      {children}
    </section>
  )
}

interface ReportProps {
  report: AnalyticsReport
  previous: AnalyticsReport
  range: DayRange
  before: DayRange
  today: string
  currency: string
  others: string[]
}

function Report({ report, previous, range, before, today, currency, others }: ReportProps) {
  const mine = <T extends { currency: string | null }>(rows: T[]) => rows.filter((row) => row.currency === currency)
  const findings = useMemo(() => findInsights(report, range.to > today ? null : previous, range, before, currency), [report, previous, range, before, today, currency])
  const { documents } = report
  const everything = [...report.invoices, ...report.receipts, ...report.orders, ...report.expenses]
  const undated = report.undated > 0 && `${count(report.undated, "record")} without a date can't be placed in any period.`
  if (everything.length + report.payments.length + documents.documents + documents.finished_jobs + documents.failed_jobs === 0) {
    return (
      <section className="rounded-xl border border-dashed px-6 py-16 text-center">
        <h2 className="text-card-title">Nothing in this period</h2>
        <p className="mx-auto mt-1.5 max-w-md text-muted-foreground">No records or uploads are dated {rangeLabel(range)}. Choose another period, or upload documents.</p>
        {undated && <p className="mx-auto mt-3 max-w-md text-sm text-muted-foreground">{undated}</p>}
      </section>
    )
  }

  const money = (amount: string) => formatAmount(amount, currency)
  const invoiceRows = mine(report.invoices)
  const invoices = sumTotals(invoiceRows)
  const byState = (...states: string[]) => sumTotals(invoiceRows.filter((row) => states.includes(row.label ?? "")))
  const paid = byState("paid")
  const open = byState("unpaid", "partially_paid", "overdue")
  const expenses = sumTotals(mine(report.expenses))
  const orders = sumTotals(mine(report.orders))
  const receipts = sumTotals(mine(report.receipts))
  const payment = mine(report.payments)[0]
  const vendors = mine(report.vendors)
  const change = (now: { records: number; total: string }, then: TotalsRow[]) => { const old = sumTotals(mine(then)); const label = old.records && now.records && range.to <= today ? changeLabel(now.total, old.total) : null; return label ? `, ${label} from the period before` : "" }

  const buckets = bucketsOf(range, report.bucket)
  const pointLabel = (key: string) => (report.bucket === "day" ? bucketLabel(key).replace(/, \d{4}$/, "") : bucketLabel(key))
  const trend = (rows: TotalsRow[], amounts: (row: TotalsRow) => string[], series: number) => {
    const found = new Map(mine(rows).map((row) => [row.label, row]))
    return buckets.map((key) => { const row = found.get(key); return { label: pointLabel(key), amounts: row ? amounts(row) : Array<string>(series).fill("0") } })
  }
  const every = { day: "By day", month: "By month", year: "By year" }[report.bucket]
  const categories = mine(report.expenses).filter((row) => row.records).sort((a, b) => compare(b.total, a.total)).map((row) => ({ label: row.label ? EXPENSE_CATEGORIES[row.label as keyof typeof EXPENSE_CATEGORIES] : "No category", amount: Number(row.total) }))
  const orderRows = Object.entries(ORDER_STATUSES).flatMap(([key, label]) => { const row = mine(report.orders).find((item) => item.label === key); return row?.records ? [{ label, count: row.records, total: row.total }] : [] })

  const all = sumTotals(everything)
  const unnamed = sumTotals(everything.filter((row) => row.currency === null)).records
  const notes = [
    others.length > 0 && `Amounts are in ${currency} only. ${others.join(", ")} ${others.length === 1 ? "is" : "are"} never added in; switch currency above.`,
    all.duplicates > 0 && `${count(all.duplicates, "duplicate")} left out.`, all.cancelled > 0 && `${all.cancelled} cancelled left out.`,
    unnamed > 0 && `${count(unnamed, "record")} without a currency left out.`, undated,
  ].filter((note) => note !== false)
  const finished = documents.finished_jobs + documents.failed_jobs
  const rate = finished ? percentOf(String(documents.finished_jobs), String(finished)) : null

  return (
    <div className="space-y-10">
      <Section title="Financial overview" note={notes.join(" ") || undefined}>
        <StatGrid cards={[
          { label: "Total invoice value", value: money(invoices.total), hint: `${count(invoices.records, "invoice")}${change(invoices, previous.invoices)}` },
          { label: "Paid invoices", value: money(paid.total), hint: `${count(paid.records, "invoice")} paid in full` },
          { label: "Unpaid invoices", value: money(open.total), hint: `${count(open.records, "invoice")} not paid in full` },
          { label: "Outstanding", value: money(invoices.outstanding), hint: "What's left to pay on them" },
          { label: "Total expenses", value: money(expenses.total), hint: `${count(expenses.records, "expense")}${change(expenses, previous.expenses)}` },
          { label: "Purchase order value", value: money(orders.total), hint: `${count(orders.records, "order")}. Receipts: ${money(receipts.total)}` },
        ]} />
      </Section>

      <Insights findings={findings} range={range} currency={currency} />

      <Section title="Invoices" note="By invoice date. Status is as of today.">
        {invoices.records === 0 ? <Empty>No invoices in {currency} in this period.</Empty> : (
          <div className="grid gap-4 lg:grid-cols-2">
            <TrendChart title="Paid and outstanding" note={every} currency={currency} series={[{ name: "Paid", color: "var(--chart-1)" }, { name: "Outstanding", color: "var(--chart-2)" }]} points={trend(report.invoice_trend, (row) => [row.paid, row.outstanding], 2)} />
            <StatusChart title="Invoices by status" note="Number of invoices" currency={currency} rows={[["Paid", "paid"], ["Unpaid", "unpaid"], ["Partially paid", "partially_paid"], ["Overdue", "overdue"]].map(([label, key]) => { const row = byState(key!); return { label: label!, count: row.records, total: row.total } })} />
          </div>
        )}
        <div className="rounded-xl border bg-card p-5">
          <h3 className="font-semibold">Payment performance</h3>
          <p className="text-sm text-muted-foreground">{payment ? "Invoices whose last payment was made in this period" : `No ${currency} invoice was paid in full in this period.`}</p>
          {payment && <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">{[["Paid in full", payment.settled], ["On time", payment.on_time], ["Late", payment.late], ["Average time to pay", count(payment.average_days, "day")]].map(([label, value]) => <div key={label}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="mt-0.5 text-xl font-semibold tracking-tight">{value}</dd></div>)}</dl>}
        </div>
      </Section>

      <Section title="Expenses" note="By expense date">
        {expenses.records === 0 ? <Empty>No expenses in {currency} in this period.</Empty> : (
          <>
            <div className="grid gap-4 lg:grid-cols-2">
              <TrendChart title="Spending over time" note={every} currency={currency} series={[{ name: "Expenses", color: "var(--chart-1)" }]} points={trend(report.expense_trend, (row) => [row.total], 1)} />
              <ExpenseCategoryChart data={categories} currency={currency} note={`Highest first, ${currency}`} />
            </div>
            <TableCard title="Largest expenses" head={["Expense", "Date", "Category", "Amount"]} rows={mine(report.largest_expenses).map((row) => ({ key: row.id, cells: [<Link key="link" to={`/expenses/${row.id}`} className="font-medium hover:underline">{row.label ?? "Untitled expense"}</Link>, formatDay(row.day), row.category ? EXPENSE_CATEGORIES[row.category as keyof typeof EXPENSE_CATEGORIES] : "No category", money(row.amount)] }))} />
          </>
        )}
      </Section>

      <Section title="Vendors" note={vendors[0] && vendors[0].vendors > vendors.length ? `The ${vendors.length} largest of ${vendors[0].vendors}, by invoice value` : "By invoice value"}>
        {vendors.length === 0 ? <Empty>No invoices in {currency} name a vendor in this period.</Empty> : (
          <TableCard title="Top vendors" head={["Vendor", "Invoices", "Total", "Outstanding"]} rows={vendors.map((row) => ({ key: row.label, cells: [<Link key="link" to={`/invoices?${new URLSearchParams({ party: row.label })}`} className="font-medium hover:underline">{row.label}</Link>, row.records, money(row.total), money(row.outstanding)] }))} />
        )}
      </Section>

      <Section title="Purchase orders" note="By order date">
        {orderRows.length === 0 ? <Empty>No purchase orders in {currency} in this period.</Empty> : <TableCard title="Orders by status" head={["Status", "Orders", "Value"]} rows={orderRows.map((row) => ({ key: row.label, cells: [row.label, row.count, money(row.total)] }))} />}
      </Section>

      <Section title="Documents" note="By upload date, in every currency">
        <StatGrid cards={[
          { label: "Uploaded", value: documents.documents, hint: documents.not_processed ? `${documents.not_processed} not processed yet` : undefined },
          { label: "Successfully processed", value: documents.processed, hint: documents.average_seconds === null ? undefined : `${count(documents.average_seconds, "second")} each on average` },
          { label: "Need review", value: documents.needs_review },
          { label: "Failed validation", value: documents.invalid, hint: "Among these uploads" },
          { label: "Potential duplicates", value: documents.possible_duplicates, hint: "Among these uploads" },
          { label: "Failed processing jobs", value: documents.failed_jobs, hint: rate === null ? undefined : `${rate}% of ${finished} finished jobs succeeded` },
        ]} />
      </Section>
    </div>
  )
}

const Empty = ({ children }: { children: ReactNode }) => <p className="rounded-xl border border-dashed px-5 py-8 text-center text-muted-foreground">{children}</p>

function TableCard({ title, head, rows }: { title: string; head: string[]; rows: { key: string; cells: ReactNode[] }[] }) {
  const isNumber = (i: number) => i > 0 && !["Date", "Category"].includes(head[i]!)
  return (
    <div className="rounded-xl border bg-card">
      <h3 className="p-5 pb-3 font-semibold">{title}</h3>
      <div className="px-3 pb-3">
        <Table>
          <TableHeader><TableRow>{head.map((name, i) => <TableHead key={name} className={isNumber(i) ? "text-right" : ""}>{name}</TableHead>)}</TableRow></TableHeader>
          <TableBody>{rows.map(({ key, cells }) => <TableRow key={key}>{cells.map((cell, i) => <TableCell key={head[i]} className={isNumber(i) ? "text-right tabular-nums" : i === 0 ? "max-w-64 truncate" : ""}>{cell}</TableCell>)}</TableRow>)}</TableBody>
        </Table>
      </div>
    </div>
  )
}
