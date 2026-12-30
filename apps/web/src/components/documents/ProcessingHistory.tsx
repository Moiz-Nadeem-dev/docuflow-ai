import { processingErrorMessage } from "@docuflow/shared"
import { cn } from "cn"
import { formatDate, formatTime } from "@/lib/format"
import type { ProcessingJobRow, ProcessingLogRow } from "@/types/database.types"

const STEPS: Record<string, string> = {
  queued: "Processing requested",
  reading: "Reading the document",
  ocr: "Reading scanned pages",
  text: "Text read and saved",
  waiting_for_ai: "Waiting for AI",
  analyzing: "Identifying the document and extracting its data",
  saved: "Results checked and saved",
}
const RESULTS = { queued: "Waiting", processing: "In progress", completed: "Completed", failed: "Failed" } as const

const time = (value: string) => formatTime(new Date(value))

function describe({ processing_step, status, message }: ProcessingLogRow): string {
  const step = STEPS[processing_step] ?? processing_step
  if (status === "failed") return processingErrorMessage(message)
  if (status === "retrying") return `${processingErrorMessage(message).split(". ")[0]}. Trying again automatically`
  if (processing_step === "analyzing" && status === "completed") return "AI answer received"
  return step
}

function duration({ started_at, completed_at }: ProcessingJobRow): string | null {
  if (!started_at || !completed_at) return null
  const seconds = Math.max(1, Math.round((Date.parse(completed_at) - Date.parse(started_at)) / 1000))
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`
}

export function ProcessingHistory({ jobs, logs }: { jobs: ProcessingJobRow[]; logs: ProcessingLogRow[] }) {
  if (jobs.length === 0) return <p className="text-sm text-muted-foreground">This document hasn't been processed yet.</p>
  return (
    <ol className="space-y-3">
      {jobs.map((job, i) => (
        <li key={job.id}>
          <details open={i === 0} className="group rounded-lg border">
            <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 rounded-lg p-3 text-sm focus-visible:outline-2 focus-visible:outline-ring">
              <span className={cn("font-medium", job.job_status === "failed" && "text-destructive")}>{RESULTS[job.job_status]}</span>
              <span className="text-muted-foreground">{formatDate(new Date(job.created_at))}, {time(job.created_at)}</span>
              {duration(job) && <span className="ml-auto text-muted-foreground tabular-nums">{duration(job)}</span>}
            </summary>
            <div className="border-t p-3 text-sm">
              <ol className="space-y-2 border-l pl-4">
                {logs.filter((log) => log.job_id === job.id).map((log) => (
                  <li key={log.id} className="relative flex justify-between gap-4">
                    <span aria-hidden className={cn("absolute top-1.5 -left-[1.3125rem] size-2 rounded-full", log.status === "failed" ? "bg-destructive" : log.status === "retrying" ? "bg-(--status-warning)" : "bg-(--chart-1)")} />
                    <span>{describe(log)}</span>
                    <time className="shrink-0 text-muted-foreground tabular-nums" dateTime={log.created_at}>{time(log.created_at)}</time>
                  </li>
                ))}
              </ol>
              <p className="mt-3 text-xs break-all text-muted-foreground">
                AI attempts: {job.attempts}. Job <span className="font-mono">{job.id}</span>
              </p>
            </div>
          </details>
        </li>
      ))}
    </ol>
  )
}
