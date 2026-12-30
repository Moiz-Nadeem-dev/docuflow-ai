import { periodRange, todayIn } from "@docuflow/shared"
import { Upload } from "lucide-react"
import { useCallback, useState } from "react"
import { Link } from "react-router"
import { checkTotals } from "@/services/check.service"
import { Notice } from "@/components/common/notice"
import { PrivateImage } from "@/components/common/PrivateImage"
import { DocumentCountChart, ExpenseCategoryChart, MonthlyInvoiceChart } from "@/components/dashboard/charts"
import { StatGrid } from "@/components/dashboard/stat-cards"
import { ChoiceSelect } from "@/components/documents/ChoiceSelect"
import { DocumentTable } from "@/components/documents/DocumentTable"
import { isActive } from "@/components/documents/ProcessingStatus"
import { useDocumentDialogs } from "@/components/documents/useDocumentDialogs"
import { invoicesLeftOut } from "@/components/records/RecordStats"
import { RecordTable } from "@/components/records/RecordTable"
import { Button } from "@/components/ui/button"
import { useAccount } from "@/hooks/useAuth"
import { useDocumentSummary, useLoaded, useRefreshWhile } from "@/hooks/useDocuments"
import { DOCUMENT_STATUSES, DOCUMENT_TYPES, STATUS_LABELS, TYPE_LABELS } from "@/lib/documents"
import { currentTimeZone, DASHBOARD_PERIODS, displayPreferences } from "@/lib/preferences"
import { formatFileSize } from "@/lib/format"
import { add, formatAmount, leadCurrency } from "@/lib/money"
import { DEFAULT_RECORD_FILTERS } from "@/lib/record-filters"
import { EXPENSE_CATEGORIES, RECORDS, withArticle } from "@/lib/records"
import { DEMO_PATH } from "@/lib/site"
import type { DocumentCount } from "@/services/document.service"
import { expenseTotals, invoiceTotals, listRecords, monthlyTotals, receiptTotals, type RecordRow } from "@/services/record.service"
import type { StoredDocument } from "@/types/document.types"

const NEW_ACCOUNT_MS = 60 * 60 * 1000

export default function Dashboard() {
  const { profile, organization, role } = useAccount()
  const { data, error, reload } = useDocumentSummary()
  useRefreshWhile(data?.counts.some((row) => isActive(row.status)) ?? false, reload)
  const [isNew] = useState(() => Date.now() - Date.parse(profile.created_at) < NEW_ACCOUNT_MS)
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <PrivateImage path={organization.logo_path} alt="" className="size-14 rounded-lg border bg-card object-contain">{null}</PrivateImage>
          <div className="min-w-0">
          <h2 className="text-page break-words">Hello, {profile.full_name}</h2>
          <p className="mt-1 text-muted-foreground">{organization.name}</p>
          </div>
        </div>
        <Button asChild><Link to="/documents"><Upload /> Upload documents</Link></Button>
      </div>
      {isNew && role === "owner" && <Notice tone="success">Your account is ready. We created {organization.name} for you, and you're its owner.</Notice>}
      {error && <Notice tone="error">{error} <button type="button" className="font-medium underline underline-offset-2" onClick={reload}>Try again</button></Notice>}
      {!data && !error && <p role="status" className="text-muted-foreground">Loading your documents…</p>}
      {data && <Summary counts={data.counts} recent={data.recent} />}
    </div>
  )
}

/** Business figures, one currency at a time. Hidden until there's a record to count. */
function Money() {
  const { organization, preferences } = useAccount()
  const [period, setPeriod] = useState(preferences.dashboard_period)
  const { data, error, reload } = useLoaded(
    useCallback(async () => {
      const id = organization.id
      const range = period === "all" ? null : periodRange(period, todayIn(currentTimeZone(), new Date()))
      const [invoices, receipts, expenses, monthly, recentInvoices, recentExpenses] = await Promise.all([
        invoiceTotals(id, range), receiptTotals(id, range), expenseTotals(id, { ...DEFAULT_RECORD_FILTERS, ...(range ? { date: "custom" as const, from: range.from, to: range.to } : {}) }), monthlyTotals(id),
        listRecords("invoice", id, { ...DEFAULT_RECORD_FILTERS, size: 5 }), listRecords("expense", id, { ...DEFAULT_RECORD_FILTERS, size: 5 }),
      ])
      return { invoices, receipts, expenses, monthly, preferred: displayPreferences().currency, recentInvoices: recentInvoices.rows, recentExpenses: recentExpenses.rows }
    }, [organization.id, period]),
  )
  const [chosen, setChosen] = useState<string | null>(null)
  if (error) return <Notice tone="error">{error} <button type="button" className="font-medium underline underline-offset-2" onClick={reload}>Try again</button></Notice>
  if (!data) return <div role="status" className="h-40 animate-pulse rounded-xl border bg-card"><span className="sr-only">Loading your totals</span></div>
  const { invoices, receipts, expenses, monthly } = data
  const nothing = invoices.length + receipts.length + expenses.length === 0
  if (nothing && period === "all") return null

  // Every currency in use, with how many records it has.
  const uses = new Map<string, number>()
  for (const [currency, n] of [...invoices.map((r) => [r.currency, r.invoices] as const), ...receipts.map((r) => [r.currency, r.receipts] as const), ...expenses.map((r) => [r.currency, r.expenses] as const)]) if (currency) uses.set(currency, (uses.get(currency) ?? 0) + n)
  const currencies = [...uses.keys()].sort()
  const lead = leadCurrency([...uses].map(([currency, n]) => ({ currency, n })), data.preferred, (row) => row.n)
  const currency = chosen && uses.has(chosen) ? chosen : lead
  const invoice = invoices.find((row) => row.currency === currency)
  const spending = expenses.filter((row) => row.currency === currency)
  const show = (amount: string | undefined) => formatAmount(amount ?? "0", currency)
  const months = lastMonths(12).map(({ key, label }) => ({ label, amount: Number(monthly.find((row) => row.currency === currency && row.month.slice(0, 7) === key)?.invoiced ?? 0) }))
  const categories = Object.entries(EXPENSE_CATEGORIES).flatMap(([key, label]) => { const row = spending.find((item) => item.expense_category === key); return row ? [{ label, amount: Number(row.total) }] : [] }).sort((a, b) => b.amount - a.amount)
  const uncategorized = spending.find((row) => row.expense_category === null)

  return (
    <section aria-label="Money" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-card-title">Money</h2>
        <div className="flex flex-wrap items-center gap-3">
          <ChoiceSelect label="Period" value={period} options={DASHBOARD_PERIODS} onChange={setPeriod} />
          {currencies.length > 1 && <ChoiceSelect label="Currency" value={currency} options={Object.fromEntries(currencies.map((code) => [code, code]))} onChange={setChosen} />}
        </div>
      </div>
      {nothing && <p className="text-sm text-muted-foreground">No records are dated in this period.</p>}
      <StatGrid
        cards={[
          { label: "Total invoice value", value: show(invoice?.total), hint: [`${invoice?.invoices ?? 0} ${invoice?.invoices === 1 ? "invoice" : "invoices"} in ${currency}`, invoicesLeftOut(invoice?.cancelled ?? 0, invoice?.duplicates ?? 0)].filter(Boolean).join(". ") },
          { label: "Paid", value: show(invoice?.amount_paid) },
          { label: "Outstanding", value: show(invoice?.outstanding) },
          { label: "Overdue invoices", value: invoice?.overdue ?? 0 },
          { label: "Receipts", value: show(receipts.find((row) => row.currency === currency)?.total) },
          { label: "Expenses", value: show(add("0", ...spending.map((row) => row.total))) },
        ]}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <MonthlyInvoiceChart data={months} currency={currency} />
        <ExpenseCategoryChart data={uncategorized ? [...categories, { label: "No category", amount: Number(uncategorized.total) }] : categories} currency={currency} />
      </div>
      <Recent kind="invoice" rows={data.recentInvoices} />
      <Recent kind="expense" rows={data.recentExpenses} />
    </section>
  )
}

/** What the checks found. Records are counted, so ones typed in by hand are included. */
function Checks() {
  const { organization } = useAccount()
  const { data, error, reload } = useLoaded(useCallback(() => checkTotals(organization.id), [organization.id]))
  if (error) return <Notice tone="error">{error} <button type="button" className="font-medium underline underline-offset-2" onClick={reload}>Try again</button></Notice>
  if (!data) return <div role="status" className="h-40 animate-pulse rounded-xl border bg-card"><span className="sr-only">Loading validation results</span></div>
  if (data.validated === 0) return null
  const waiting = data.not_validated
  return (
    <section aria-label="Validation and duplicates" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-card-title">Validation and duplicates</h2>
        {data.potential_duplicates > 0 && <Button asChild variant="outline" size="sm"><Link to="/duplicates">Review duplicates</Link></Button>}
      </div>
      <StatGrid
        cards={[
          { label: "Validated", value: data.validated, hint: waiting ? `${waiting} ${waiting === 1 ? "document" : "documents"} not validated` : undefined },
          { label: "Valid", value: data.valid },
          { label: "Needs review", value: data.needs_review },
          { label: "Invalid", value: data.invalid },
          { label: "Potential duplicates", value: data.potential_duplicates },
          { label: "Confirmed duplicates", value: data.confirmed_duplicates },
        ]}
      />
    </section>
  )
}

function lastMonths(count: number) {
  const now = new Date()
  return Array.from({ length: count }, (_, i) => {
    const month = new Date(now.getFullYear(), now.getMonth() - count + 1 + i, 1)
    return { key: `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}`, label: new Intl.DateTimeFormat("en-US", { month: "short", year: "2-digit" }).format(month) }
  })
}

function Recent({ kind, rows }: { kind: "invoice" | "expense"; rows: RecordRow[] }) {
  const { path, many, canCreate, one } = RECORDS[kind]
  return (
    <section className="rounded-xl border bg-card">
      <div className="flex items-center justify-between gap-4 p-5 pb-3">
        <h2 className="text-card-title">Recent {many}</h2>
        <Button asChild variant="outline" size="sm"><Link to={rows.length || !canCreate ? path : `${path}/new`}>{rows.length ? `View all ${many}` : `Add ${withArticle(kind)}`}</Link></Button>
      </div>
      {rows.length ? <div className="px-3 pb-3"><RecordTable kind={kind} rows={rows} actions={null} compact /></div> : <p className="px-5 pb-5 text-sm text-muted-foreground">No {one} has been recorded yet.</p>}
    </section>
  )
}

function Summary({ counts, recent }: { counts: DocumentCount[]; recent: StoredDocument[] }) {
  const { onAction, canDelete, nameOf, dialogs } = useDocumentDialogs()
  const count = (matches: (row: DocumentCount) => boolean) => counts.filter(matches).reduce((sum, row) => sum + row.documents, 0)
  const total = count(() => true)
  const review = count((row) => row.status === "needs_review")

  return (
    <>
      <StatGrid
        cards={[
          { label: "Total documents", value: total },
          { label: "Invoices", value: count((row) => row.category === "invoice") },
          { label: "Storage used", value: formatFileSize(counts.reduce((sum, row) => sum + row.bytes, 0)) },
          { label: "Not processed yet", value: count((row) => ["uploaded", "pending", "processing"].includes(row.status)) },
          { label: "Processed", value: count((row) => row.status === "processed") + review, hint: review ? `${review} of these need review` : undefined },
          { label: "Failed processing", value: count((row) => row.status === "failed") },
        ]}
      />
      <Money />
      <Checks />
      {total === 0 ? (
        <section className="rounded-xl border border-dashed px-6 py-14 text-center">
          <h2 className="text-card-title">No documents yet</h2>
          <p className="mx-auto mt-1.5 max-w-md text-muted-foreground">Upload your first documents, or look around the demo to see a busy workspace with sample data.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Button asChild><Link to="/documents">Upload documents</Link></Button>
            <Button asChild variant="outline"><Link to={DEMO_PATH}>Explore demo</Link></Button>
          </div>
        </section>
      ) : (
        <>
          <section className="rounded-xl border bg-card">
            <div className="flex items-center justify-between gap-4 p-5 pb-3">
              <h2 className="text-card-title">Recent documents</h2>
              <Button asChild variant="outline" size="sm"><Link to="/documents">View all documents</Link></Button>
            </div>
            <div className="px-3 pb-3"><DocumentTable documents={recent} nameOf={nameOf} canDelete={canDelete} onAction={onAction} /></div>
          </section>
          <div className="grid gap-4 lg:grid-cols-2">
            <DocumentCountChart title="Documents by category" data={DOCUMENT_TYPES.map((type) => ({ label: TYPE_LABELS[type], count: count((row) => row.category === type) }))} />
            <DocumentCountChart title="Documents by status" data={DOCUMENT_STATUSES.map((status) => ({ label: STATUS_LABELS[status], count: count((row) => row.status === status) }))} />
          </div>
        </>
      )}
      {dialogs}
    </>
  )
}
