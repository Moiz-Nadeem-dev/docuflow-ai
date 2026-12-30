import { formatDate, formatDay, formatTime } from "@/lib/format"
import { formatAmount } from "@/lib/money"
import { EXPENSE_CATEGORIES, fieldsOf, ORDER_STATUSES, PAYMENT_STATUSES, type FieldDef, type RecordKind } from "@/lib/records"
import type { ActivityLogRow } from "@/types/database.types"

interface Details {
  source?: "ai" | "manual"
  from?: string
  to?: string
  amount?: string | number
  currency?: string
  date?: string
  reference?: string
  match_label?: string
  changes?: Record<string, { from?: unknown; to?: unknown }>
}

const isAmount = (value: unknown): value is string | number => (typeof value === "string" || typeof value === "number") && /^-?\d+(\.\d+)?$/.test(String(value))

function shown(field: FieldDef | undefined, value: unknown): string {
  if (value === null || value === undefined) return "empty"
  const text = String(value)
  if (field?.type === "money" && isAmount(value)) return formatAmount(text, null)
  if (field?.type === "date") return formatDay(text)
  if (field?.type === "expense_category") return (EXPENSE_CATEGORIES as Record<string, string>)[text] ?? text
  if (field?.type === "order_status") return (ORDER_STATUSES as Record<string, string>)[text] ?? text
  return text.length > 80 ? `${text.slice(0, 80)}…` : text
}

function describe({ action, details }: ActivityLogRow): string {
  const { source, from, to, amount, currency, date, reference, match_label } = details as Details
  const paid = isAmount(amount) ? formatAmount(String(amount), currency ?? null) : "a payment"
  const status = (value?: string) => (PAYMENT_STATUSES as Record<string, string>)[value ?? ""]?.toLowerCase() ?? value
  switch (action.split(".")[1]) {
    case "created": return source === "ai" ? "Created from the AI's results" : "Added by hand"
    case "updated": return source === "ai" ? "Updated from the AI's results" : "Edited"
    case "reviewed": return "Marked as reviewed"
    case "payment_recorded": return `Recorded ${paid}${date ? `, paid ${formatDay(date)}` : ""}${reference ? `. Reference ${reference}` : ""}`
    case "payment_removed": return `Removed the payment of ${paid}`
    case "payment_status_changed": return `Payment status went from ${status(from)} to ${status(to)}`
    case "duplicate_confirmed": return `Marked as a duplicate of ${match_label ?? "another record"}`
    case "duplicate_dismissed": return `Marked as not a duplicate of ${match_label ?? "another record"}`
    case "duplicate_later": return `Put off deciding whether this duplicates ${match_label ?? "another record"}`
    default: return action
  }
}

export function RecordHistory({ kind, history, nameById }: { kind: RecordKind; history: ActivityLogRow[]; nameById: (id: string | null) => string }) {
  const fields = new Map(fieldsOf(kind).map((field) => [field.key, field]))
  return (
    <section aria-label="History" className="rounded-xl border bg-card p-5">
      <h3 className="text-card-title">History</h3>
      <ol className="mt-3">
        {history.map((entry) => {
          const at = new Date(entry.created_at)
          const changes = Object.entries((entry.details as Details).changes ?? {})
          return (
            <li key={entry.id} className="border-t py-2.5 text-sm first:border-t-0">
              <p className="font-medium break-words">{describe(entry)}</p>
              {changes.length > 0 && (
                <ul className="mt-0.5 break-words">
                  {changes.map(([key, change]) => (
                    <li key={key}>{key === "line_items" ? "Line items changed" : key === "document_id" ? "Linked document changed" : `${fields.get(key)?.label ?? key}: ${shown(fields.get(key), change.from)} → ${shown(fields.get(key), change.to)}`}</li>
                  ))}
                </ul>
              )}
              <p className="text-muted-foreground">{nameById(entry.user_id)}, {formatDate(at)} at {formatTime(at)}</p>
            </li>
          )
        })}
      </ol>
      {history.length === 0 && <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>}
    </section>
  )
}
