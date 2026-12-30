import { add, amountInput } from "@/lib/money"

/** What every export is made of, whatever the file format. */
export interface Column {
  key: string
  label: string
  /** Money is an exact decimal string, a day is yyyy-mm-dd, and a time is an ISO timestamp. */
  type: "text" | "money" | "number" | "day" | "time"
  /** Left out of PDFs, which have room for the main columns only. */
  detail?: boolean
}
export type Row = Record<string, string | number | null | undefined>
export interface Sheet {
  key: string
  title: string
  columns: Column[]
  rows: Row[]
}
export interface Report {
  title: string
  organization: string
  period: string
  filters: string[]
  generatedAt: Date
  /** Things a reader has to know to use the figures correctly. */
  notes: string[]
  sheets: Sheet[]
}

export const EXPORT_FORMATS = { csv: "CSV", xlsx: "Excel", json: "JSON", pdf: "PDF" } as const
export type ExportFormat = keyof typeof EXPORT_FORMATS

export const column = (key: string, label: string, type: Column["type"] = "text", detail = false): Column => ({ key, label, type, ...(detail ? { detail } : {}) })
export const moneyText = (value: Row[string]) => (value === null || value === undefined || value === "" ? "" : amountInput(String(value)))

/** Sums per currency, or per currency and a second group. Different currencies never share a row. */
export function totalsBy(rows: Row[], sums: string[], counts: (row: Row) => boolean, group?: string): Row[] {
  const groups = new Map<string, Row>()
  for (const row of rows) {
    const [currency, name] = [row.currency || "No currency", group ? (row[group] || "None") : ""]
    const key = `${currency}\n${name}`
    const total = groups.get(key) ?? { currency, ...(group ? { [group]: name } : {}), records: 0, left_out: 0, ...Object.fromEntries(sums.map((sum) => [sum, "0"])) }
    groups.set(key, total)
    if (!counts(row)) {
      total.left_out = Number(total.left_out) + 1
      continue
    }
    total.records = Number(total.records) + 1
    for (const sum of sums) if (row[sum]) total[sum] = add(String(total[sum]), String(row[sum]))
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, total]) => total)
}
