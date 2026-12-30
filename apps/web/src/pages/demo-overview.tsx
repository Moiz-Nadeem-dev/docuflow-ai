import { useMemo, useState } from "react"
import { Link } from "react-router"
import { DocumentsByTypeChart, MonthlyInvoiceChart, OutcomeChart, ProcessedOverTimeChart } from "@/components/dashboard/charts"
import { DocumentSheet } from "@/components/dashboard/document-sheet"
import { DocumentTable } from "@/components/dashboard/document-table"
import { StatCards } from "@/components/dashboard/stat-cards"
import { Button } from "@/components/ui/button"
import { DEMO_DOCUMENTS, DEMO_NOW } from "@/demo/data"
import { computeOverview } from "@/lib/analytics"
import type { DocumentRecord } from "@/lib/documents"

export default function DemoOverview() {
  const overview = useMemo(() => computeOverview(DEMO_DOCUMENTS, DEMO_NOW), [])
  const [selected, setSelected] = useState<DocumentRecord | null>(null)
  return (
    <div className="space-y-4">
      <StatCards overview={overview} />
      <div className="grid gap-4 lg:grid-cols-2">
        <ProcessedOverTimeChart data={overview.weekly} />
        <MonthlyInvoiceChart data={overview.monthly} />
        <DocumentsByTypeChart data={overview.byType} />
        <OutcomeChart processed={overview.processed} failed={overview.failed} />
      </div>
      <section className="rounded-xl border bg-card">
        <div className="flex items-center justify-between gap-4 p-5 pb-3">
          <h2 className="text-card-title">Recent documents</h2>
          <Button asChild variant="outline" size="sm"><Link to="/demo/documents">View all documents</Link></Button>
        </div>
        <div className="px-3 pb-3"><DocumentTable documents={DEMO_DOCUMENTS.slice(0, 6)} onSelect={setSelected} /></div>
      </section>
      <DocumentSheet document={selected} onClose={() => setSelected(null)} />
    </div>
  )
}
