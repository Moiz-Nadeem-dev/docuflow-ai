import { Bar, BarChart, CartesianGrid, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { AXIS, ChartCard, TOOLTIP } from "@/components/dashboard/charts"
import { formatMoney } from "@/lib/format"
import { formatAmount } from "@/lib/money"

/** `amounts` are exact. They become numbers only to draw the bars. */
export interface TrendPoint {
  label: string
  amounts: string[]
}
interface Series {
  name: string
  color: string
}

/** Amounts over time, stacked when there's more than one series. */
export function TrendChart({ title, note, series, points, currency }: { title: string; note: string; series: Series[]; points: TrendPoint[]; currency: string }) {
  const data = points.map(({ label, amounts }) => ({ label, ...Object.fromEntries(amounts.map((amount, i) => [`s${i}`, Number(amount)])) }))
  return (
    <ChartCard title={title} note={note} head={["Date", ...series.map(({ name }) => name)]} rows={points.map(({ label, amounts }) => [label, ...amounts.map((amount) => formatAmount(amount, currency))])}>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={data} margin={{ left: -4, right: 8, top: 8 }}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey="label" {...AXIS} minTickGap={24} />
          <YAxis {...AXIS} tickFormatter={(v: number) => formatMoney(v, currency, true)} />
          <Tooltip {...TOOLTIP} cursor={{ fill: "var(--muted)" }} formatter={(v) => formatMoney(Number(v), currency)} />
          {series.length > 1 && <Legend itemSorter={null} iconType="circle" iconSize={9} align="left" wrapperStyle={{ fontSize: 13, paddingTop: 8 }} formatter={(name: string) => <span className="text-foreground">{name}</span>} />}
          {series.map(({ name, color }, i) => <Bar key={name} dataKey={`s${i}`} name={name} stackId="all" fill={color} stroke="var(--card)" strokeWidth={series.length > 1 ? 1 : 0} maxBarSize={24} radius={i === series.length - 1 ? [4, 4, 0, 0] : 0} />)}
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  )
}

export function StatusChart({ title, note, rows, currency }: { title: string; note: string; rows: { label: string; count: number; total: string }[]; currency: string }) {
  return (
    <ChartCard title={title} note={note} head={["Status", "Number", "Value"]} rows={rows.map(({ label, count, total }) => [label, count, formatAmount(total, currency)])}>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={rows} layout="vertical" margin={{ left: 0, right: 36 }}>
          <XAxis type="number" hide />
          <YAxis type="category" dataKey="label" width={108} {...AXIS} />
          <Tooltip {...TOOLTIP} cursor={{ fill: "var(--muted)" }} />
          <Bar dataKey="count" name="Number" fill="var(--chart-1)" maxBarSize={20} radius={[0, 4, 4, 0]}><LabelList dataKey="count" position="right" fill="var(--foreground)" fontSize={12} /></Bar>
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  )
}
