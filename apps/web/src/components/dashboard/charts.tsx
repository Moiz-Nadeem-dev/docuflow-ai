import type { ReactNode } from "react"
import { Area, AreaChart, Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import type { Overview } from "@/lib/analytics"
import { formatMoney } from "@/lib/format"

export const AXIS = { stroke: "var(--muted-foreground)", fontSize: 12, tickLine: false, axisLine: false } as const
export const TOOLTIP = {
  contentStyle: {
    background: "var(--popover)",
    border: "1px solid var(--border)",
    borderRadius: 8,
    color: "var(--popover-foreground)",
    fontSize: 13,
  },
  itemStyle: { color: "var(--popover-foreground)" },
  labelStyle: { color: "var(--muted-foreground)" },
} as const

export function ChartCard({ title, note, head, rows, children }: { title: string; note: string; head?: string[]; rows: (string | number)[][]; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col rounded-xl border bg-card p-5">
      <h2 className="text-card-title">{title}</h2>
      <p className="text-sm text-muted-foreground">{note}</p>
      <div className="mt-5">{children}</div>
      <details className="mt-auto pt-4 text-sm">
        <summary className="w-fit cursor-pointer text-muted-foreground hover:text-foreground">View as table</summary>
        <table className="mt-2 w-full">
          {head && <thead><tr>{head.map((name, i) => <th key={name} scope="col" className={`py-1.5 font-medium text-muted-foreground ${i ? "text-right" : "text-left"}`}>{name}</th>)}</tr></thead>}
          <tbody>
            {rows.map(([label, ...values]) => (
              <tr key={label} className="border-t">
                <th scope="row" className="py-1.5 text-left font-normal">{label}</th>
                {values.map((value, i) => <td key={i} className="py-1.5 text-right tabular-nums">{value}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  )
}

export function ProcessedOverTimeChart({ data }: { data: Overview["weekly"] }) {
  return (
    <ChartCard title="Documents processed" note="Per week, last 12 weeks" rows={data.map((d) => [`Week of ${d.label}`, d.count])}>
      <ResponsiveContainer width="100%" height={220}>
        <AreaChart data={data} margin={{ left: -28, right: 8, top: 8 }}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey="label" {...AXIS} minTickGap={28} />
          <YAxis allowDecimals={false} {...AXIS} />
          <Tooltip {...TOOLTIP} labelFormatter={(label) => `Week of ${String(label)}`} />
          <Area dataKey="count" name="Documents" type="linear" stroke="var(--chart-1)" strokeWidth={2} fill="var(--chart-1)" fillOpacity={0.1} activeDot={{ r: 5, stroke: "var(--card)", strokeWidth: 2 }} />
        </AreaChart>
      </ResponsiveContainer>
    </ChartCard>
  )
}

export function MonthlyInvoiceChart({ data, currency = "USD" }: { data: Overview["monthly"]; currency?: string }) {
  return (
    <ChartCard title="Monthly invoice totals" note={`By invoice date, ${currency} invoices only`} rows={data.map((d) => [d.label, formatMoney(d.amount, currency)])}>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data} margin={{ left: -8, right: 8, top: 8 }}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey="label" {...AXIS} />
          <YAxis {...AXIS} tickFormatter={(v: number) => formatMoney(v, currency, true)} />
          <Tooltip {...TOOLTIP} cursor={{ fill: "var(--muted)" }} formatter={(v) => formatMoney(Number(v), currency)} />
          <Bar dataKey="amount" name="Invoice total" fill="var(--chart-1)" maxBarSize={24} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  )
}

export function ExpenseCategoryChart({ data, currency, note }: { data: { label: string; amount: number }[]; currency: string; note?: string }) {
  if (data.length === 0) {
    return (
      <section className="rounded-xl border bg-card p-5">
        <h2 className="text-card-title">Expenses by category</h2>
        <p className="mt-1 text-sm text-muted-foreground">No expenses in {currency} {note ? "in this period" : "yet"}.</p>
      </section>
    )
  }
  return (
    <ChartCard title="Expenses by category" note={note ?? `All dates, ${currency} expenses only`} rows={data.map((d) => [d.label, formatMoney(d.amount, currency)])}>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data} layout="vertical" margin={{ left: 0, right: 88 }}>
          <XAxis type="number" hide />
          <YAxis type="category" dataKey="label" width={108} {...AXIS} />
          <Tooltip {...TOOLTIP} cursor={{ fill: "var(--muted)" }} formatter={(v) => formatMoney(Number(v), currency)} />
          <Bar dataKey="amount" name="Spent" fill="var(--chart-1)" maxBarSize={20} radius={[0, 4, 4, 0]}>
            <LabelList dataKey="amount" position="right" fill="var(--foreground)" fontSize={12} formatter={(v) => formatMoney(Number(v), currency)} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  )
}

export function DocumentsByTypeChart({ data }: { data: Overview["byType"] }) {
  return <DocumentCountChart title="Documents by category" data={data} />
}

export function DocumentCountChart({ title, data }: { title: string; data: { label: string; count: number }[] }) {
  return (
    <ChartCard title={title} note="All documents" rows={data.map((d) => [d.label, d.count])}>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data} layout="vertical" margin={{ left: 0, right: 28 }}>
          <XAxis type="number" hide />
          <YAxis type="category" dataKey="label" width={108} {...AXIS} />
          <Tooltip {...TOOLTIP} cursor={{ fill: "var(--muted)" }} />
          <Bar dataKey="count" name="Documents" fill="var(--chart-1)" maxBarSize={20} radius={[0, 4, 4, 0]}>
            <LabelList dataKey="count" position="right" fill="var(--foreground)" fontSize={12} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  )
}

export function OutcomeChart({ processed, failed }: { processed: number; failed: number }) {
  const total = processed + failed
  const rate = total ? Math.round((processed / total) * 100) : 0
  const parts = [
    { label: "Successful", value: processed, color: "var(--status-good)" },
    { label: "Failed", value: failed, color: "var(--status-critical)" },
  ]
  return (
    <ChartCard title="Successful vs failed" note="Documents that finished processing" rows={parts.map((p) => [p.label, p.value])}>
      <div className="flex h-[220px] flex-col justify-center">
        <p className="text-4xl font-semibold tracking-tight">{rate}%</p>
        <p className="mt-1 text-sm text-muted-foreground">{processed} of {total} were read successfully</p>
        <div className="mt-6 flex h-3 gap-0.5" aria-hidden>
          {parts.filter((p) => p.value > 0).map((p) => (
            <div key={p.label} title={`${p.label}: ${p.value}`} className="rounded-full" style={{ flexGrow: p.value, background: p.color }} />
          ))}
        </div>
        <ul className="mt-4 flex gap-6 text-sm">
          {parts.map((p) => (
            <li key={p.label} className="flex items-center gap-2">
              <span className="size-2.5 rounded-full" style={{ background: p.color }} />
              {p.label} <span className="text-muted-foreground">{p.value}</span>
            </li>
          ))}
        </ul>
      </div>
    </ChartCard>
  )
}
