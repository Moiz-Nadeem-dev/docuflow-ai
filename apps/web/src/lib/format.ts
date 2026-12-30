import { todayIn } from "@docuflow/shared"
import { currentTimeZone, displayPreferences } from "./preferences"

export function formatMoney(amount: number, currency: string, compact = false): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    ...(compact ? { notation: "compact", maximumFractionDigits: 1 } : {}),
  }).format(amount)
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
/** A calendar day such as 2026-11-03, in the person's format. Never shifted by a time zone. */
export function formatDay(day: string): string {
  const [year = "", month = "", date = ""] = day.split("-")
  switch (displayPreferences().dateFormat) {
    case "DD/MM/YYYY": return `${date}/${month}/${year}`
    case "MM/DD/YYYY": return `${month}/${date}/${year}`
    case "YYYY-MM-DD": return day
    default: return `${MONTHS[Number(month) - 1] ?? month} ${Number(date)}, ${year}`
  }
}

/** The day a moment falls on, in the person's time zone. */
export const formatDate = (date: Date) => formatDay(todayIn(currentTimeZone(), date))

export const formatTime = (date: Date) =>
  new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: currentTimeZone() }).format(date)

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  // 1023.6 KB would otherwise round to "1024 KB".
  if (Math.round(kb) < 1024) return `${Math.round(kb)} KB`
  const mb = kb / 1024
  return mb < 1024 ? `${mb.toFixed(1)} MB` : `${(mb / 1024).toFixed(1)} GB`
}
