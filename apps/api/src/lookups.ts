import {
  bucketLabel, changeLabel, dayLabel, DOCUMENT_STATES, EXPENSE_CATEGORIES, formatAmount, isDay, ORDER_STATUSES, PAYMENT_STATUSES, percentOf, PERIODS, periodRange, previousRange, processingErrorMessage, rangeLabel, STATUSES_OF, sumTotals,
  compare, type DayRange, type DocumentStats, type Lookup, type MoneyKind, type PaymentRow, type RecordLink, type ResultTable, type TotalsRow,
} from "@docuflow/shared"
import type { Env } from "./env"
import { callFunction, firstRows, selectRows, type Caller } from "./supabase"

/** A plan that can't be carried out as written. */
export class BadLookup extends Error {}

export interface Scope {
  env: Env
  /** The signed-in person. Row level security limits every query below to what they may see. */
  caller: Exclude<Caller, "server">
  organizationId: string
  timeZone: string
  today: string
}

const KINDS = {
  invoice: { many: "Invoices", party: "Vendor", partyKey: "vendor_name", numberKey: "invoice_number", dateKey: "invoice_date", amountKey: "total_amount", statusKey: "payment_status", list: "invoice_list", states: PAYMENT_STATUSES },
  receipt: { many: "Receipts", party: "Merchant", partyKey: "merchant_name", numberKey: "receipt_number", dateKey: "receipt_date", amountKey: "total_amount", statusKey: null, list: "receipt_list", states: {} },
  purchase_order: { many: "Purchase orders", party: "Supplier", partyKey: "supplier_name", numberKey: "purchase_order_number", dateKey: "order_date", amountKey: "total_amount", statusKey: "order_status", list: "purchase_order_list", states: ORDER_STATUSES },
  expense: { many: "Expenses", party: "Merchant", partyKey: "merchant_name", numberKey: "description", dateKey: "expense_date", amountKey: "amount", statusKey: "expense_category", list: "expense_list", states: EXPENSE_CATEGORIES },
} as const
const OPEN = ["unpaid", "partially_paid", "overdue"]

const money = (amount: string, currency: string | null) => formatAmount(amount, currency)
const currencyName = (currency: string | null) => currency ?? "No currency"
const byCurrency = (rows: TotalsRow[]) => [...Map.groupBy(rows, (row) => row.currency)].sort(([, a], [, b]) => sumTotals(b).records - sumTotals(a).records)
const labelOf = (options: object, key: string | null, empty: string) => (key === null ? empty : ((options as Record<string, string>)[key] ?? key))
const many = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`

/** The dates a lookup covers, and how to say them. */
function readPeriod(lookup: Lookup, today: string): { range: DayRange | null; label: string } {
  const { period } = lookup
  if (period === "all") return { range: null, label: "all dates" }
  if (period === "last_year") {
    const year = Number(today.slice(0, 4)) - 1
    const range = { from: `${year}-01-01`, to: `${year}-12-31` }
    return { range, label: `last year (${rangeLabel(range)})` }
  }
  const range = periodRange(period, today, { from: isDay(lookup.date_from) ? lookup.date_from : null, to: isDay(lookup.date_to) ? lookup.date_to : null })
  if (!range) throw new BadLookup("Unusable dates")
  return { range, label: period === "custom" ? rangeLabel(range) : `${PERIODS[period].toLowerCase()} (${rangeLabel(range)})` }
}

const uploadedIn = (range: DayRange | null, label: string) => (range ? `uploaded ${label}` : "all uploads")

function readKind(lookup: Lookup): MoneyKind {
  if (!lookup.kind) throw new BadLookup(`${lookup.lookup} needs a kind`)
  return lookup.kind
}

function readStatus(lookup: Lookup, options: Record<string, string>): string | null {
  if (lookup.status === null) return null
  if (!Object.hasOwn(options, lookup.status)) throw new BadLookup("Unknown status")
  return lookup.status
}

const describe = (...parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(", ")

async function totalsOf(scope: Scope, kind: MoneyKind, range: DayRange | null, split: "status" | "party" | "month", lookup: Lookup): Promise<TotalsRow[]> {
  const status = readStatus(lookup, STATUSES_OF[kind])
  const rows = await callFunction<TotalsRow[]>(scope.env, scope.caller, "record_totals", {
    organization_id: scope.organizationId, kind, date_from: range?.from ?? null, date_to: range?.to ?? null, split_by: split, party: lookup.party || null, status: status === "open" ? null : status,
  })
  return rows.filter((row) => (lookup.currency === null || row.currency === lookup.currency) && (status !== "open" || (split === "status" && OPEN.includes(row.label ?? ""))))
}

/** What the totals don't include. */
function leftOut(rows: TotalsRow[]): string[] {
  const { duplicates, cancelled, without_amount } = sumTotals(rows)
  return [
    ...(duplicates ? [`${many(duplicates, "duplicate")} left out.`] : []),
    ...(cancelled ? [`${cancelled} cancelled left out.`] : []),
    ...(without_amount ? [`${many(without_amount, "record")} with no amount counted, but not in the sums.`] : []),
    ...(rows.some((row) => row.currency === null && row.records > 0) ? ["Some records have no currency, so they're shown apart."] : []),
  ]
}

type Links = (kind: RecordLink["kind"], id: string, label: string) => RecordLink

const RUN: Record<Lookup["lookup"], (scope: Scope, lookup: Lookup, link: Links) => Promise<ResultTable>> = {
  async totals(scope, lookup) {
    const kind = readKind(lookup)
    const { range, label } = readPeriod(lookup, scope.today)
    const status = readStatus(lookup, STATUSES_OF[kind])
    const rows = await totalsOf(scope, kind, range, "status", lookup)
    const base = { title: `${KINDS[kind].many}: totals`, scope: describe(KINDS[kind].many, status && STATUSES_OF[kind][status], lookup.party && `“${lookup.party}”`, lookup.currency, label), notes: leftOut(rows) }
    const groups = byCurrency(rows).filter(([, group]) => group.some((row) => row.records > 0))
    if (groups.length === 0) return { ...base, columns: [], rows: [] }
    if (kind === "invoice") {
      const count = (group: TotalsRow[], ...states: string[]) => String(group.filter((row) => states.includes(row.label ?? "")).reduce((n, row) => n + row.records, 0))
      const line = (name: string, group: TotalsRow[], currency: string | null, sums: boolean) => {
        const all = sumTotals(group)
        const show = (amount: string) => (sums ? money(amount, currency) : null)
        return { link: null, cells: [name, String(all.records), show(all.total), show(all.paid), show(all.outstanding), count(group, "paid"), count(group, ...OPEN), count(group, "unpaid"), count(group, "partially_paid"), count(group, "overdue"), show(all.overdue_amount)] }
      }
      return {
        ...base, columns: ["Currency", "Invoices", "Total value", "Amount paid", "Outstanding", "Fully paid", "Not fully paid (includes overdue)", "Unpaid, not yet due", "Partially paid, not yet due", "Overdue", "Overdue amount"],
        rows: [...groups.map(([currency, group]) => line(currencyName(currency), group, currency, true)), ...(groups.length > 1 ? [line("All currencies, counts only", rows, null, false)] : [])],
      }
    }
    const split = kind === "expense" ? "Category" : kind === "purchase_order" ? "Order status" : null
    const lines = groups.flatMap(([currency, group]) => {
      const all = sumTotals(group)
      const total = { link: null, cells: [currencyName(currency), ...(split ? ["All"] : []), String(all.records), money(all.total, currency)] }
      const parts = split ? group.filter((row) => row.records > 0).sort((a, b) => compare(b.total, a.total)).map((row) => ({ link: null, cells: [currencyName(currency), labelOf(KINDS[kind].states, row.label, "No category"), String(row.records), money(row.total, currency)] })) : []
      return [...parts, total]
    })
    if (groups.length > 1) lines.push({ link: null, cells: ["All currencies, count only", ...(split ? ["All"] : []), String(sumTotals(rows).records), ""] })
    return { ...base, columns: ["Currency", ...(split ? [split] : []), KINDS[kind].many, "Total"], rows: lines }
  },

  async list(scope, lookup, link) {
    const kind = readKind(lookup)
    const k = KINDS[kind]
    const { range, label } = readPeriod(lookup, scope.today)
    const status = readStatus(lookup, STATUSES_OF[kind])
    const isInvoice = kind === "invoice"
    const params = new URLSearchParams({
      select: [...new Set(["id", k.partyKey, k.numberKey, k.dateKey, "currency", `${k.amountKey}::text`, ...(k.statusKey ? [k.statusKey] : []), ...(isInvoice ? ["due_date", "balance::text"] : [])])].join(","),
      organization_id: `eq.${scope.organizationId}`, is_duplicate: "eq.false",
    })
    if (range) params.append("and", `(${k.dateKey}.gte.${range.from},${k.dateKey}.lte.${range.to})`)
    if (status && k.statusKey) params.set(k.statusKey, status === "open" ? `in.(${OPEN.join(",")})` : `eq.${status}`)
    // PostgREST reads * as a wildcard; everything else that is special to LIKE is escaped.
    if (lookup.party) params.set(k.partyKey, `ilike.*${lookup.party.replace(/[\\%_]/g, "\\$&").replaceAll("*", "_")}*`)
    if (lookup.currency) params.set("currency", `eq.${lookup.currency}`)
    const order = { newest: `${k.dateKey}.desc.nullslast,created_at.desc`, oldest: `${k.dateKey}.asc.nullslast,created_at.asc`, highest: `${k.amountKey}.desc.nullslast`, lowest: `${k.amountKey}.asc.nullslast`, due: isInvoice ? "due_date.asc.nullslast" : `${k.dateKey}.desc.nullslast` }
    params.set("order", `${order[lookup.sort]},id`)
    const { rows, more } = await firstRows<Record<string, string | null>>(scope.env, scope.caller, k.list, params, lookup.limit)
    const text = (row: Record<string, string | null>, key: string) => row[key] ?? null
    const date = (value: string | null) => value && dayLabel(value)
    const amount = (row: Record<string, string | null>, key: string) => { const value = text(row, key); return value && money(value, text(row, "currency")) }
    const first = kind === "receipt" || kind === "expense" ? k.partyKey : k.numberKey
    const second = first === k.partyKey ? k.numberKey : k.partyKey
    return {
      title: k.many,
      scope: describe(k.many, status && STATUSES_OF[kind][status], lookup.party && `“${lookup.party}”`, lookup.currency, label),
      columns: [first === k.partyKey ? k.party : "Number", first === k.partyKey ? (kind === "expense" ? "Description" : "Number") : k.party, "Date", ...(isInvoice ? ["Due"] : []), "Currency", "Total", ...(isInvoice ? ["Outstanding"] : []), ...(k.statusKey ? [kind === "expense" ? "Category" : "Status"] : [])],
      rows: rows.map((row) => ({
        link: link(kind, row.id!, text(row, first) ?? text(row, second) ?? "Untitled"),
        cells: [text(row, first) ?? text(row, second) ?? "Untitled", text(row, second), date(text(row, k.dateKey)), ...(isInvoice ? [date(text(row, "due_date"))] : []), text(row, "currency"), amount(row, k.amountKey), ...(isInvoice ? [row.payment_status === "cancelled" ? null : amount(row, "balance")] : []), ...(k.statusKey ? [labelOf(k.states, text(row, k.statusKey), "None")] : [])],
      })),
      notes: more ? [`Only the first ${rows.length} are shown. There are more.`] : [],
    }
  },

  async by_party(scope, lookup) {
    const kind = lookup.kind ?? "invoice"
    const k = KINDS[kind]
    if (lookup.status !== null) throw new BadLookup("by_party has no status")
    const { range, label } = readPeriod(lookup, scope.today)
    const rows = (await totalsOf(scope, kind, range, "party", lookup)).filter((row) => row.records > 0)
    const isInvoice = kind === "invoice"
    let hidden = false
    const lines = byCurrency(rows).flatMap(([currency, group]) => {
      const all = sumTotals(group).total
      const sorted = group.filter((row) => row.label !== null).sort((a, b) => compare(b.total, a.total))
      hidden ||= sorted.length > lookup.limit
      return sorted.slice(0, lookup.limit).map((row) => {
        const share = lookup.party ? null : percentOf(row.total, all)
        return { link: null, cells: [row.label, currencyName(currency), String(row.records), money(row.total, currency), ...(isInvoice ? [money(row.outstanding, currency)] : []), share === null ? null : `${share}%`] }
      })
    })
    return { title: `${k.many} by ${k.party.toLowerCase()}`, scope: describe(`${k.many} by ${k.party.toLowerCase()}`, lookup.party && `“${lookup.party}”`, lookup.currency, label), columns: [k.party, "Currency", k.many, "Total", ...(isInvoice ? ["Outstanding"] : []), "Share of that currency"], rows: lines, notes: [...(hidden ? ["Only the largest are shown. There are more."] : []), ...leftOut(rows)] }
  },

  async compare_periods(scope, lookup) {
    const kind = readKind(lookup)
    const { range, label } = readPeriod(lookup.period === "all" ? { ...lookup, period: "month" } : lookup, scope.today)
    const before = previousRange(range!)
    const [now, then] = await Promise.all([range!, before].map((dates) => totalsOf(scope, kind, dates, "status", lookup)))
    const currencies = [...new Set([...now!, ...then!].filter((row) => row.records > 0).map((row) => row.currency))]
    return {
      title: `${KINDS[kind].many} compared`,
      scope: describe(KINDS[kind].many, lookup.party && `“${lookup.party}”`, `${label} against ${rangeLabel(before)}`),
      columns: ["Currency", rangeLabel(range!), rangeLabel(before), "Change", `Number in ${rangeLabel(range!)}`, `Number in ${rangeLabel(before)}`],
      rows: currencies.map((currency) => {
        const [a, b] = [now!, then!].map((rows) => sumTotals(rows.filter((row) => row.currency === currency)))
        return { link: null, cells: [currencyName(currency), money(a!.total, currency), money(b!.total, currency), changeLabel(a!.total, b!.total) ?? "nothing to compare with", String(a!.records), String(b!.records)] }
      }),
      notes: ["Both periods cover matching days, so an unfinished month is compared with the same part of the one before.", ...leftOut(now!)],
    }
  },

  async trend(scope, lookup) {
    const kind = readKind(lookup)
    const [year, month] = scope.today.split("-").map(Number) as [number, number]
    const { range, label } = lookup.period === "all"
      ? { range: { from: new Date(Date.UTC(year, month - 12, 1)).toISOString().slice(0, 10), to: scope.today }, label: "last 12 months" }
      : readPeriod(lookup, scope.today)
    const rows = (await totalsOf(scope, kind, range, "month", lookup)).filter((row) => row.records > 0 && row.label !== null)
    rows.sort((a, b) => currencyName(a.currency).localeCompare(currencyName(b.currency)) || a.label!.localeCompare(b.label!))
    return { title: `${KINDS[kind].many} by month`, scope: describe(`${KINDS[kind].many} by month`, lookup.party && `“${lookup.party}”`, label), columns: ["Month", "Currency", KINDS[kind].many, "Total"], rows: rows.slice(-36).map((row) => ({ link: null, cells: [bucketLabel(row.label!), currencyName(row.currency), String(row.records), money(row.total, row.currency)] })), notes: ["Months without any records aren't listed.", ...leftOut(rows)] }
  },

  async payment_speed(scope, lookup) {
    const { range, label } = readPeriod(lookup, scope.today)
    const rows = await callFunction<PaymentRow[]>(scope.env, scope.caller, "payment_totals", { organization_id: scope.organizationId, date_from: range?.from ?? null, date_to: range?.to ?? null })
    return { title: "Payment speed", scope: `Invoices paid in full, ${label}`, columns: ["Currency", "Invoices paid", "On time", "Late", "Average days from invoice to payment"], rows: rows.map((row) => ({ link: null, cells: [currencyName(row.currency), String(row.settled), String(row.on_time), String(row.late), String(row.average_days)] })), notes: ["Invoices without a due date are neither on time nor late."] }
  },

  async document_counts(scope, lookup) {
    const { range, label } = readPeriod(lookup, scope.today)
    const s = await callFunction<DocumentStats>(scope.env, scope.caller, "document_stats", { organization_id: scope.organizationId, date_from: range?.from ?? null, date_to: range?.to ?? null, time_zone: scope.timeZone, category: lookup.category })
    const kind = lookup.category ? `${lookup.category === "general" ? "General" : lookup.category === "purchase_order" ? "Purchase order" : lookup.category.charAt(0).toUpperCase() + lookup.category.slice(1)} documents` : "Documents"
    return {
      title: `${kind} uploaded`, scope: describe(kind, uploadedIn(range, label)),
      columns: ["Documents", "Uploaded", "Processed", "Need review", "Not processed yet", "Failed", "Failed validation", "Possible duplicates"],
      rows: [{ link: null, cells: [kind, String(s.documents), String(s.processed), String(s.needs_review), String(s.not_processed), String(s.failed), String(s.invalid), String(s.possible_duplicates)] }],
      notes: ["Documents that need review are included in Processed."],
    }
  },

  async document_list(scope, lookup, link) {
    const { range, label } = readPeriod(lookup, scope.today)
    const status = readStatus(lookup, DOCUMENT_STATES)
    const params = new URLSearchParams({ select: "id,file_name,document_category,processing_status,uploaded_at", organization_id: `eq.${scope.organizationId}`, deletion_requested_at: "is.null", order: lookup.sort === "oldest" ? "uploaded_at.asc,id" : "uploaded_at.desc,id" })
    if (status) params.set("processing_status", `eq.${status}`)
    if (lookup.category) params.set("document_category", `eq.${lookup.category}`)
    // A day either way covers every time zone; the exact days are picked out below.
    if (range) params.append("and", `(uploaded_at.gte.${previousRange({ from: range.from, to: range.from }).from},uploaded_at.lte.${new Date(Date.parse(range.to) + 2 * 86_400_000).toISOString().slice(0, 10)})`)
    const { rows, more } = await firstRows<{ id: string; file_name: string; document_category: string; processing_status: string; uploaded_at: string }>(scope.env, scope.caller, "documents", params, range ? 100 : lookup.limit)
    const uploadedOn = (at: string) => localDay(at, scope.timeZone)
    const inRange = rows.filter((row) => !range || (uploadedOn(row.uploaded_at) >= range.from && uploadedOn(row.uploaded_at) <= range.to))
    const shown = inRange.slice(0, lookup.limit)
    const failed = shown.filter((row) => row.processing_status === "failed").map((row) => row.id)
    const jobs = failed.length ? await selectRows<{ document_id: string; error_code: string | null }>(scope.env, scope.caller, `document_processing_jobs?${new URLSearchParams({ select: "document_id,error_code", document_id: `in.(${failed.join(",")})`, job_status: "eq.failed", order: "created_at.asc" })}`) : []
    const reasons = new Map(jobs.map((job) => [job.document_id, processingErrorMessage(job.error_code)]))
    return {
      title: "Documents", scope: describe("Documents", status && DOCUMENT_STATES[status as keyof typeof DOCUMENT_STATES], lookup.category?.replace("_", " "), uploadedIn(range, label)),
      columns: ["Document", "Category", "Uploaded", "Status", ...(failed.length ? ["Reason"] : [])],
      rows: shown.map((row) => ({ link: link("document", row.id, row.file_name), cells: [row.file_name, row.document_category.replace("_", " "), dayLabel(uploadedOn(row.uploaded_at)), labelOf(DOCUMENT_STATES, row.processing_status, ""), ...(failed.length ? [reasons.get(row.id) ?? null] : [])] })),
      notes: more || inRange.length > shown.length ? [`Only the first ${shown.length} are shown. There are more.`] : [],
    }
  },

  async missing_information(scope, lookup, link) {
    const rows = await callFunction<{ record_kind: MoneyKind; record_id: string; label: string | null; fields: string[]; found: number }[]>(scope.env, scope.caller, "missing_information", { organization_id: scope.organizationId, kind: lookup.kind, longest: lookup.limit })
    return {
      title: "Missing information", scope: describe(lookup.kind ? KINDS[lookup.kind].many : "All records", "required information missing"),
      columns: ["Record", "Kind", "Missing"],
      rows: rows.map((row) => ({ link: link(row.record_kind, row.record_id, row.label ?? "Untitled"), cells: [row.label ?? "Untitled", row.record_kind.replace("_", " "), row.fields.map((field) => field.replaceAll("_", " ")).join(", ")] })),
      notes: rows[0] ? [`${many(Number(rows[0].found), "record")} found in all.`] : [],
    }
  },

  async duplicates(scope, lookup, link) {
    const params = new URLSearchParams({ select: "id,kind,new_number,new_party,new_currency,new_total::text,new_file_name,old_number,old_party,old_file_name,match_type", organization_id: `eq.${scope.organizationId}`, review_status: "in.(pending,later)", settled: "eq.false", order: "match_score.desc,id" })
    if (lookup.kind) params.set("kind", `eq.${lookup.kind}`)
    const { rows, more } = await firstRows<Record<string, string | null>>(scope.env, scope.caller, "duplicate_list", params, lookup.limit)
    const name = (row: Record<string, string | null>, side: "new" | "old") => row[`${side}_number`] ?? row[`${side}_party`] ?? row[`${side}_file_name`] ?? "Untitled"
    return {
      title: "Possible duplicates", scope: describe(lookup.kind ? KINDS[lookup.kind].many : "All records", "possible duplicates waiting for a decision"),
      columns: ["New record", "Looks like", "Party", "Kind", "Total", "Match"],
      rows: rows.map((row) => ({ link: link("duplicate", row.id!, name(row, "new")), cells: [name(row, "new"), name(row, "old"), row.new_party ?? null, row.kind!.replace("_", " "), row.new_total ? money(row.new_total, row.new_currency ?? null) : null, row.match_type === "similar" ? "Similar" : row.match_type === "exact" ? "Exact" : "Likely"] })),
      notes: more ? [`Only the first ${rows.length} pairs are shown. There are more.`] : [],
    }
  },
}

/** The calendar day of a moment in someone's time zone. */
function localDay(at: string, timeZone: string): string {
  const format = (zone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at))
  try {
    return format(timeZone)
  } catch {
    return format("UTC")
  }
}

/** Runs what the model picked. The queries themselves are all written here. */
export async function runLookups(scope: Scope, lookups: Lookup[]): Promise<ResultTable[]> {
  let ref = 0
  const seen = new Map<string, RecordLink>()
  const link: Links = (kind, id, label) => {
    const key = `${kind}/${id}`
    if (!seen.has(key)) seen.set(key, { ref: ++ref, kind, id, label: label.slice(0, 200) })
    return seen.get(key)!
  }
  const unique = [...new Map(lookups.map((lookup) => [JSON.stringify(lookup), lookup])).values()]
  return Promise.all(unique.map((lookup) => RUN[lookup.lookup](scope, lookup, link)))
}
