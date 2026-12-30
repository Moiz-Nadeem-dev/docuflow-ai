import { DOCUMENT_STATUSES, DOCUMENT_TYPES, STATUS_LABELS, TYPE_LABELS, type DocumentStatus, type DocumentType } from "./documents"
import { displayPreferences } from "./preferences"

export const LIBRARY_SORTS = {
  newest: "Newest first",
  oldest: "Oldest first",
  name_asc: "Name A–Z",
  name_desc: "Name Z–A",
  largest: "Largest file",
  smallest: "Smallest file",
} as const
export const FILE_GROUPS = { all: "All file types", pdf: "PDF", image: "Images" } as const
export const DATE_RANGES = { all: "Any date", today: "Today", "7d": "Last 7 days", "30d": "Last 30 days", custom: "Custom range" } as const
export const PAGE_SIZES = [10, 25, 50] as const

export interface LibraryFilters {
  search: string
  category: DocumentType | "all"
  status: DocumentStatus | "all"
  file: keyof typeof FILE_GROUPS
  date: keyof typeof DATE_RANGES
  /** Local calendar days, yyyy-mm-dd. Used when `date` is custom; either may be empty. */
  from: string
  to: string
  sort: keyof typeof LIBRARY_SORTS
  page: number
  size: number
}

export const DEFAULT_FILTERS: LibraryFilters = { search: "", category: "all", status: "all", file: "all", date: "all", from: "", to: "", sort: "newest", page: 1, size: 10 }

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** Reads filters from the address bar, ignoring anything that isn't a valid value. */
export function parseFilters(params: URLSearchParams): LibraryFilters {
  const pick = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => allowed.find((value) => value === params.get(key)) ?? fallback
  const keys = <T extends object>(value: T) => Object.keys(value) as (keyof T & string)[]
  const day = (key: string) => {
    const value = params.get(key) ?? ""
    return DAY.test(value) && !Number.isNaN(Date.parse(value)) ? value : ""
  }
  const page = Number(params.get("page"))
  const size = Number(params.get("size"))
  return {
    search: (params.get("search") ?? "").slice(0, 100),
    category: pick("category", ["all", ...DOCUMENT_TYPES], "all"),
    status: pick("status", ["all", ...DOCUMENT_STATUSES], "all"),
    file: pick("file", keys(FILE_GROUPS), "all"),
    date: pick("date", keys(DATE_RANGES), "all"),
    from: day("from"),
    to: day("to"),
    sort: pick("sort", keys(LIBRARY_SORTS), "newest"),
    page: Number.isInteger(page) && page > 0 && page < 100_000 ? page : 1,
    size: PAGE_SIZES.find((value) => value === size) ?? displayPreferences().pageSize,
  }
}

/** Only values that differ from the defaults, so a plain library has a plain address. */
export function filterParams(filters: LibraryFilters): Record<string, string> {
  return Object.fromEntries(
    Object.entries(filters)
      .filter(([key, value]) => value !== (key === "size" ? displayPreferences().pageSize : DEFAULT_FILTERS[key as keyof LibraryFilters]))
      .map(([key, value]) => [key, String(value)]),
  )
}

/** Upload-date bounds in the viewer's time zone. `before` is exclusive. */
export function dateBounds({ date, from, to }: Pick<LibraryFilters, "date" | "from" | "to">, now: Date): { from: Date | null; before: Date | null } {
  const back = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days)
  const local = (day: string, plus = 0) => {
    const [y = 0, m = 1, d = 1] = day.split("-").map(Number)
    return new Date(y, m - 1, d + plus)
  }
  if (date === "today") return { from: back(0), before: null }
  if (date === "7d") return { from: back(6), before: null }
  if (date === "30d") return { from: back(29), before: null }
  if (date === "custom") return { from: from ? local(from) : null, before: to ? local(to, 1) : null }
  return { from: null, before: null }
}

const FILE_WORDS: Record<string, string[]> = {
  "application/pdf": ["pdf"],
  "image/png": ["png", "image"],
  "image/jpeg": ["jpg", "jpeg", "image"],
  "image/webp": ["webp", "image"],
}

/** A PostgREST `or` filter over names, category and file type, or null when there is nothing to search. */
export function searchCondition(search: string): string | null {
  const term = search.trim().toLowerCase()
  if (!term) return null
  // Escape LIKE wildcards. PostgREST also reads * as one and can't escape it, so match any single character there.
  const pattern = `%${term.replace(/[\\%_]/g, "\\$&").replace(/\*/g, "_")}%`
  const quoted = `"${pattern.replace(/["\\]/g, "\\$&")}"`
  const parts = [`file_name.ilike.${quoted}`, `original_file_name.ilike.${quoted}`]
  if (term.length >= 3) {
    const words = (label: string) => [label, `${label}s`, ...label.split(" ")].map((word) => word.toLowerCase())
    const categories = DOCUMENT_TYPES.filter((type) => words(TYPE_LABELS[type]).some((word) => word.startsWith(term)))
    const types = Object.keys(FILE_WORDS).filter((mime) => FILE_WORDS[mime]!.some((word) => word.startsWith(term.replace(/s$/, ""))))
    if (categories.length) parts.push(`document_category.in.(${categories.join(",")})`)
    if (types.length) parts.push(`file_type.in.(${types.map((type) => `"${type}"`).join(",")})`)
  }
  return parts.join(",")
}

/** Chips for what is narrowing the list, each with the change that removes it. */
export function activeFilters(filters: LibraryFilters): { label: string; clear: Partial<LibraryFilters> }[] {
  const chips: { label: string; clear: Partial<LibraryFilters> }[] = []
  if (filters.search.trim()) chips.push({ label: `“${filters.search.trim()}”`, clear: { search: "" } })
  if (filters.category !== "all") chips.push({ label: TYPE_LABELS[filters.category], clear: { category: "all" } })
  if (filters.status !== "all") chips.push({ label: STATUS_LABELS[filters.status], clear: { status: "all" } })
  if (filters.file !== "all") chips.push({ label: FILE_GROUPS[filters.file], clear: { file: "all" } })
  if (filters.date !== "all") {
    const { from, to } = filters
    const range = from && to ? `${from} to ${to}` : from ? `From ${from}` : to ? `Until ${to}` : ""
    if (filters.date !== "custom") chips.push({ label: DATE_RANGES[filters.date], clear: { date: "all" } })
    else if (range) chips.push({ label: range, clear: { date: "all", from: "", to: "" } })
  }
  return chips
}
