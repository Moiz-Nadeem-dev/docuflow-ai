/**
 * How the signed-in person wants dates and lists shown. Loaded with the account and
 * kept here, so plain functions such as formatDate can use it. Reset when they log out.
 */
export const DATE_FORMATS = { "MMM D, YYYY": "Jan 31, 2027", "DD/MM/YYYY": "31/01/2027", "MM/DD/YYYY": "01/31/2027", "YYYY-MM-DD": "2027-01-31" } as const
export type DateFormat = keyof typeof DATE_FORMATS

export interface DisplayPreferences {
  dateFormat: DateFormat
  /** Null follows this device. */
  timeZone: string | null
  pageSize: number
  /** The currency totals lead with and new records start with. */
  currency: string
}
const DEFAULTS: DisplayPreferences = { dateFormat: "MMM D, YYYY", timeZone: null, pageSize: 10, currency: "USD" }

let current = DEFAULTS
export const displayPreferences = () => current
export const setDisplayPreferences = (next: DisplayPreferences | null) => {
  current = next ?? DEFAULTS
}
export const currentTimeZone = () => current.timeZone ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC")

/** Now, as a Date whose local day is today in the person's time zone. */
export function zonedNow(now = new Date()): Date {
  if (!current.timeZone) return now
  const part = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: current.timeZone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now).map(({ type, value }) => [type, Number(value)]))
  return new Date(part.year!, part.month! - 1, part.day!, 12)
}

export const DASHBOARD_PERIODS = { all: "All dates", "30d": "Last 30 days", month: "This month", last_month: "Last month", year: "This year" } as const
