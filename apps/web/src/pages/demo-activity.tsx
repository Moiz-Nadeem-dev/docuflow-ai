import { CircleCheck, CircleX, TriangleAlert, Upload } from "lucide-react"
import { DEMO_DOCUMENTS } from "@/demo/data"
import type { DocumentRecord } from "@/lib/documents"
import { formatDate, formatTime } from "@/lib/format"

const OUTCOMES = {
  processed: { icon: CircleCheck, text: "Processing completed" },
  needs_review: { icon: TriangleAlert, text: "Processing completed, needs review" },
  failed: { icon: CircleX, text: "Processing failed" },
} as const

function toEvents(d: DocumentRecord) {
  const upload = { id: `${d.id}-up`, at: d.uploadedAt, icon: Upload, text: "Document uploaded", file: d.fileName, detail: null as string | null }
  if (!d.processedAt || !(d.status in OUTCOMES)) return [upload]
  const outcome = OUTCOMES[d.status as keyof typeof OUTCOMES]
  return [{ ...upload, ...outcome, id: `${d.id}-done`, at: d.processedAt, detail: d.error ?? d.issues[0] ?? null }, upload]
}

const DAYS = Object.entries(
  Object.groupBy(
    DEMO_DOCUMENTS.flatMap(toEvents).sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 24),
    (event) => formatDate(event.at),
  ),
)

export default function DemoActivity() {
  return (
    <div className="space-y-8">
      <p className="text-muted-foreground">The 24 most recent events.</p>
      {DAYS.map(([day, events = []]) => (
        <section key={day}>
          <h2 className="text-card-title">{day}</h2>
          <ol className="mt-3 rounded-xl border bg-card">
            {events.map(({ id, icon: Icon, text, file, detail, at }) => (
              <li key={id} className="flex gap-3 border-b px-4 py-3.5 text-sm last:border-b-0">
                <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0">
                  <p>{text}</p>
                  <p className="truncate text-muted-foreground">{file}</p>
                  {detail && <p className="mt-1 leading-relaxed">{detail}</p>}
                </div>
                <time dateTime={at.toISOString()} className="ml-auto shrink-0 text-muted-foreground">{formatTime(at)}</time>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  )
}
