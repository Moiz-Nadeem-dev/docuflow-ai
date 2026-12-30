import { useCallback } from "react"
import { Notice } from "@/components/common/notice"
import { useLoaded } from "@/hooks/useDocuments"
import { fieldLabel, VALIDATION_STATUSES, type CheckedKind } from "@/lib/checks"
import { formatDate, formatTime } from "@/lib/format"
import { listValidations, type Issue, type Validation } from "@/services/check.service"
import { SeverityLabel, ValidationBadge } from "./badges"

const when = (at: string) => `${formatDate(new Date(at))} at ${formatTime(new Date(at))}`

interface Props {
  kind: CheckedKind
  recordId: string
  /** There are unsaved changes, which the results don't cover yet. */
  editing?: boolean
  /** Moves to a field, where there is a form to move in. */
  onField?: (field: string) => void
}

/** What the last check of a record found, and what earlier ones did. */
export function ValidationPanel({ kind, recordId, editing = false, onField }: Props) {
  const { data, error, reload } = useLoaded(useCallback(() => listValidations(recordId), [recordId]))
  if (!data) {
    if (error) return <Notice tone="error">{error} <button type="button" className="font-medium underline underline-offset-2" onClick={reload}>Try again</button></Notice>
    return <div role="status" className="h-24 animate-pulse rounded-xl border bg-card"><span className="sr-only">Loading validation results</span></div>
  }
  const current = data.find((validation) => validation.superseded_at === null)
  const earlier = data.filter((validation) => validation !== current)
  return (
    <section aria-label="Validation" className="rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h3 className="text-card-title">Validation</h3>
        <ValidationBadge status={current?.status ?? "not_validated"} />
      </div>
      {!current && <p className="mt-2 text-sm text-muted-foreground">These values haven't been checked. Save a change, or process the document again, to check them.</p>}
      {current && current.issues.length === 0 && <p className="mt-2 text-sm">Nothing required is missing, the dates make sense, and the amounts add up.</p>}
      {current && <Issues kind={kind} issues={current.issues} onField={onField} />}
      {current && <p className="mt-3 text-xs text-muted-foreground">{editing ? "Your unsaved changes are checked when you save." : `Checked ${when(current.checked_at)}. This doesn't confirm that the values match the original.`}</p>}
      {earlier.length > 0 && <Earlier kind={kind} validations={earlier} />}
    </section>
  )
}

function Issues({ kind, issues, onField }: { kind: CheckedKind; issues: Issue[]; onField?: (field: string) => void }) {
  return (
    <ul className="mt-2">
      {issues.map((issue, i) => (
        <li key={i} className="border-t py-3 text-sm first:border-t-0">
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            {onField ? <button type="button" className="rounded-sm font-medium underline decoration-border underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-ring" onClick={() => onField(issue.field)}>{fieldLabel(kind, issue.field)}</button> : <span className="font-medium">{fieldLabel(kind, issue.field)}</span>}
            <SeverityLabel severity={issue.severity} />
          </div>
          <p className="mt-0.5 break-words">{issue.message}</p>
          {issue.suggestion && <p className="mt-0.5 break-words text-muted-foreground">{issue.suggestion}</p>}
        </li>
      ))}
    </ul>
  )
}

function Earlier({ kind, validations }: { kind: CheckedKind; validations: Validation[] }) {
  return (
    <details className="mt-3 text-sm">
      <summary className="w-fit cursor-pointer text-muted-foreground hover:text-foreground">Earlier results</summary>
      <ol className="mt-2">
        {validations.map((validation) => (
          <li key={validation.id} className="border-t py-2.5">
            <p><span className="font-medium">{VALIDATION_STATUSES[validation.status]}</span> <span className="text-muted-foreground">until {when(validation.superseded_at!)}</span></p>
            {validation.issues.map((issue, i) => <p key={i} className="break-words text-muted-foreground">{fieldLabel(kind, issue.field)}: {issue.message}</p>)}
          </li>
        ))}
      </ol>
    </details>
  )
}
