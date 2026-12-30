/** Calendar days as yyyy-mm-dd. Computed in UTC on plain dates, so no time zone can shift them. */
export const PERIODS = { today: "Today", "7d": "Last 7 days", "30d": "Last 30 days", month: "This month", last_month: "Last month", year: "This year", custom: "Custom range" } as const
export type Period = keyof typeof PERIODS
export interface DayRange {
  from: string
  to: string
}

const parts = (day: string) => day.split("-").map(Number) as [number, number, number]
/** Months count from 1 and may run over either end of the year. */
const toDay = (year: number, month: number, day: number) => new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10)
const shift = (day: string, days: number) => { const [y, m, d] = parts(day); return toDay(y, m, d + days) }
const lastOfMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()
export const daysBetween = ({ from, to }: DayRange) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1

export const isDay = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && shift(value, 0) === value

/** Today in someone's time zone. An unknown zone falls back to UTC. */
export function todayIn(timeZone: string, now: Date): string {
  const read = (zone: string) => {
    const get = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now).map(({ type, value }) => [type, value]))
    return `${get.year}-${get.month}-${get.day}`
  }
  try {
    return read(timeZone)
  } catch {
    return read("UTC")
  }
}

/** Both days included. Months and years run until today, so they can be compared fairly. Null when a custom range isn't usable. */
export function periodRange(period: Period, today: string, custom: { from: string | null; to: string | null } = { from: null, to: null }): DayRange | null {
  const [year, month] = parts(today)
  switch (period) {
    case "today": return { from: today, to: today }
    case "7d": return { from: shift(today, -6), to: today }
    case "30d": return { from: shift(today, -29), to: today }
    case "month": return { from: toDay(year, month, 1), to: today }
    case "last_month": return { from: toDay(year, month - 1, 1), to: toDay(year, month, 0) }
    case "year": return { from: toDay(year, 1, 1), to: today }
    case "custom": {
      const { from, to } = custom
      return isDay(from) && isDay(to) && from <= to && from >= "1900-01-01" && daysBetween({ from, to }) <= 366 * 20 ? { from, to } : null
    }
  }
}

/** The period to compare with: the same days a month or year earlier, or else the same number of days just before. */
export function previousRange({ from, to }: DayRange): DayRange {
  const [y, m, d] = parts(from)
  const [endY, endM, endD] = parts(to)
  if (d === 1 && y === endY && m === endM) {
    const before = toDay(y, m - 1, 1)
    const [py, pm] = parts(before)
    const last = lastOfMonth(py, pm)
    return { from: before, to: toDay(py, pm, endD === lastOfMonth(endY, endM) ? last : Math.min(endD, last)) }
  }
  if (d === 1 && m === 1 && y === endY) return { from: toDay(y - 1, 1, 1), to: toDay(y - 1, endM, Math.min(endD, lastOfMonth(y - 1, endM))) }
  return { from: shift(from, -daysBetween({ from, to })), to: shift(from, -1) }
}

const DAY_FORMAT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
export const dayLabel = (day: string) => DAY_FORMAT.format(new Date(day))
export const rangeLabel = ({ from, to }: DayRange) => (from === to ? dayLabel(from) : `${dayLabel(from)} to ${dayLabel(to)}`)
/** "2026-11" as "Nov 2026". Years and days are handled too. */
export const bucketLabel = (key: string) =>
  key.length === 4 ? key : key.length === 7 ? new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${key}-01`)) : dayLabel(key)

/** Every day, month or year of a range, so a chart shows the empty ones too. */
export function bucketsOf({ from, to }: DayRange, bucket: "day" | "month" | "year"): string[] {
  const length = { day: 10, month: 7, year: 4 }[bucket]
  const [year, month, day] = parts(from)
  const keys: string[] = []
  for (let i = 0; ; i++) {
    const next = bucket === "day" ? toDay(year, month, day + i) : bucket === "month" ? toDay(year, month + i, 1) : toDay(year + i, 1, 1)
    if (next.slice(0, length) > to.slice(0, length)) return keys
    keys.push(next.slice(0, length))
  }
}
