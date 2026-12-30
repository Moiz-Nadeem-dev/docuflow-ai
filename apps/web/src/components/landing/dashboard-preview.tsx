import { useMemo } from "react"
import { MonthlyInvoiceChart, ProcessedOverTimeChart } from "@/components/dashboard/charts"
import { StatCards } from "@/components/dashboard/stat-cards"
import { DEMO_DOCUMENTS, DEMO_NOW } from "@/demo/data"
import { computeOverview } from "@/lib/analytics"

/** The real dashboard components fed with demo data, not a screenshot. */
export default function DashboardPreview() {
  const overview = useMemo(() => computeOverview(DEMO_DOCUMENTS, DEMO_NOW), [])
  return (
    <div className="space-y-4">
      <StatCards overview={overview} />
      <div className="grid gap-4 lg:grid-cols-2">
        <ProcessedOverTimeChart data={overview.weekly} />
        <MonthlyInvoiceChart data={overview.monthly} />
      </div>
    </div>
  )
}
