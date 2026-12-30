import { ChevronLeft, ChevronRight } from "lucide-react"
import { useCallback, useState } from "react"
import { Link } from "react-router"
import { Notice } from "@/components/common/notice"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useAccount } from "@/hooks/useAuth"
import { useLoaded } from "@/hooks/useDocuments"
import { EXPORT_CATEGORIES } from "@/lib/export/choices"
import { EXPORT_FORMATS } from "@/lib/export/report"
import { formatDate, formatTime } from "@/lib/format"
import { listPeople } from "@/services/document.service"
import { HISTORY_PAGE, listExports } from "@/services/export.service"
import type { ExportRow } from "@/types/database.types"

const STATUS: Record<ExportRow["status"], string> = { started: "Not finished", completed: "Completed", failed: "Failed" }

export function ExportHistory() {
  const { organization, profile } = useAccount()
  const [page, setPage] = useState(1)
  const { data, error, loading, reload } = useLoaded(
    useCallback(async () => {
      const [history, people] = await Promise.all([listExports(organization.id, page), listPeople(organization.id)])
      return { ...history, people }
    }, [organization.id, page]),
  )
  const pages = data ? Math.max(1, Math.ceil(data.total / HISTORY_PAGE)) : 1
  return (
    <section aria-labelledby="export-history">
      <h2 id="export-history" className="text-card-title">Export history</h2>
      <p className="mt-1 text-sm text-muted-foreground">Exports by everyone in {organization.name}. To get a file again, repeat the export. It uses today's records.</p>
      <div className="mt-4">
        {error && <Notice tone="error">{error} <button type="button" className="font-medium underline underline-offset-2" onClick={reload}>Try again</button></Notice>}
        {!data && !error && <div role="status" className="h-32 animate-pulse rounded-xl border bg-card"><span className="sr-only">Loading history</span></div>}
        {data?.total === 0 && <p className="rounded-xl border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">No exports yet. Your first one will be listed here.</p>}
        {data && data.rows.length > 0 && (
          <div aria-busy={loading} className={`rounded-xl border bg-card p-2 transition-opacity ${loading ? "opacity-60" : ""}`}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Export</TableHead><TableHead className="hidden md:table-cell">Category</TableHead><TableHead className="hidden sm:table-cell">Format</TableHead><TableHead className="hidden text-right sm:table-cell">Records</TableHead><TableHead className="hidden lg:table-cell">Created by</TableHead><TableHead className="hidden lg:table-cell">Created</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Repeat</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.rows.map((row) => {
                  const at = new Date(row.created_at)
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="w-full max-w-0 min-w-28">
                        <span className="block truncate font-medium" title={row.name}>{row.name}</span>
                        <span className="block truncate text-muted-foreground lg:hidden">{formatDate(at)}<span className="sm:hidden">, {EXPORT_FORMATS[row.format]}, {row.record_count}</span></span>
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap md:table-cell">{EXPORT_CATEGORIES[row.category].label}</TableCell>
                      <TableCell className="hidden sm:table-cell">{EXPORT_FORMATS[row.format]}</TableCell>
                      <TableCell className="hidden text-right tabular-nums sm:table-cell">{row.status === "completed" ? row.record_count.toLocaleString("en-US") : "–"}</TableCell>
                      <TableCell className="hidden whitespace-nowrap lg:table-cell">{row.created_by === profile.id ? "You" : (data.people.get(row.created_by ?? "") ?? "Former member")}</TableCell>
                      <TableCell className="hidden whitespace-nowrap lg:table-cell">{formatDate(at)}, {formatTime(at)}</TableCell>
                      <TableCell><Badge variant={row.status === "failed" ? "destructive" : "secondary"}>{STATUS[row.status]}</Badge></TableCell>
                      <TableCell className="text-right">{!row.name.includes("Selected records") && <Button asChild variant="ghost" size="sm"><Link to={`/exports?${new URLSearchParams({ export: row.category, ...Object.fromEntries(new URLSearchParams(row.filters)), format: row.format })}`} onClick={() => window.scrollTo({ top: 0 })}>Repeat<span className="sr-only"> {row.name}</span></Link></Button>}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
        {pages > 1 && (
          <nav aria-label="History pages" className="mt-3 flex items-center justify-end gap-2 text-sm text-muted-foreground">
            <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}><ChevronLeft /></Button>
            <span className="tabular-nums">Page {page} of {pages}</span>
            <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={page >= pages || loading} onClick={() => setPage(page + 1)}><ChevronRight /></Button>
          </nav>
        )}
      </div>
    </section>
  )
}
