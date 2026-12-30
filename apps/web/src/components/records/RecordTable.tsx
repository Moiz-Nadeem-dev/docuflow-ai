import { Download, Ellipsis, Eye, SquarePen, Trash2 } from "lucide-react"
import type { ReactNode } from "react"
import { Link } from "react-router"
import { DuplicateBadge, ValidationBadge } from "@/components/checks/badges"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatDay } from "@/lib/format"
import { formatAmount } from "@/lib/money"
import { EXPENSE_CATEGORIES, recordName, RECORDS, type RecordKind } from "@/lib/records"
import type { RecordRow } from "@/services/record.service"
import { OrderBadge, PaymentBadge, ReviewBadge } from "./badges"
import type { RecordDialogs } from "./useRecordDialogs"

const None = () => <span className="text-muted-foreground" aria-label="None">–</span>
const words = (value: string | null | undefined) => (value ? <span className="block max-w-52 truncate" title={value}>{value}</span> : <None />)
const day = (value: string | null | undefined) => (value ? <span className="whitespace-nowrap">{formatDay(value)}</span> : <None />)
const amount = (value: string | null | undefined, currency: string | null | undefined, plain = true) => (value ? <span className="whitespace-nowrap tabular-nums">{formatAmount(value, currency ?? null, plain)}</span> : <None />)

interface Column {
  label: string
  /** From which width it shows. Narrower screens get the summary line under the name. */
  from: "sm" | "md" | "lg" | "xl"
  /** From which width another column takes over. */
  until?: "xl"
  right?: boolean
  cell: (row: RecordRow) => ReactNode
}
const CURRENCY: Column = { label: "Currency", from: "xl", cell: (row) => row.currency ?? <None /> }
const REVIEW: Column = { label: "Processing", from: "lg", cell: (row) => <ReviewBadge status={row.processing_status} /> }
const VALIDATION: Column = { label: "Validation", from: "lg", cell: (row) => <ValidationBadge status={row.validation_status ?? "not_validated"} /> }
const COLUMNS: Record<RecordKind, Column[]> = {
  invoice: [
    { label: "Vendor", from: "md", until: "xl", cell: (row) => words(row.vendor_name) },
    // Under the vendor, because a column of its own leaves no room for the rest.
    { label: "Vendor and customer", from: "xl", cell: (row) => <>{words(row.vendor_name)}{row.customer_name && <span className="text-muted-foreground">{words(row.customer_name)}</span>}</> },
    { label: "Invoice date", from: "lg", cell: (row) => day(row.invoice_date) },
    { label: "Due date", from: "sm", cell: (row) => day(row.due_date) },
    { label: "Total", from: "sm", right: true, cell: (row) => amount(row.total_amount, row.currency) },
    CURRENCY,
    { label: "Payment", from: "sm", cell: (row) => <PaymentBadge status={row.payment_status!} /> },
    VALIDATION,
    { ...REVIEW, from: "xl" },
  ],
  receipt: [
    { label: "Number", from: "lg", cell: (row) => words(row.receipt_number) },
    { label: "Date", from: "sm", cell: (row) => day(row.receipt_date) },
    { label: "Paid by", from: "lg", cell: (row) => words(row.payment_method) },
    { label: "Tax", from: "xl", right: true, cell: (row) => amount(row.tax, row.currency) },
    { label: "Total", from: "sm", right: true, cell: (row) => amount(row.total_amount, row.currency) },
    { ...CURRENCY, from: "md" },
    VALIDATION,
    { ...REVIEW, from: "xl" },
  ],
  purchase_order: [
    { label: "Supplier", from: "md", cell: (row) => words(row.supplier_name) },
    { label: "Customer", from: "xl", cell: (row) => words(row.customer_name) },
    { label: "Ordered", from: "lg", cell: (row) => day(row.order_date) },
    { label: "Delivery", from: "xl", cell: (row) => day(row.delivery_date) },
    { label: "Total", from: "sm", right: true, cell: (row) => amount(row.total_amount, row.currency) },
    { ...CURRENCY, from: "md" },
    { label: "Order status", from: "sm", cell: (row) => <OrderBadge status={row.order_status!} /> },
    VALIDATION,
    { ...REVIEW, from: "xl" },
  ],
  expense: [
    { label: "Category", from: "sm", cell: (row) => (row.expense_category ? EXPENSE_CATEGORIES[row.expense_category] : <None />) },
    { label: "Description", from: "xl", cell: (row) => words(row.description) },
    { label: "Date", from: "sm", cell: (row) => day(row.expense_date) },
    { label: "Tax", from: "xl", right: true, cell: (row) => amount(row.tax, row.currency) },
    { label: "Amount", from: "sm", right: true, cell: (row) => amount(row.amount, row.currency) },
    { ...CURRENCY, from: "md" },
    { label: "Paid by", from: "lg", cell: (row) => words(row.payment_method) },
    VALIDATION,
    { ...REVIEW, from: "xl" },
  ],
  general: [
    { label: "Date", from: "sm", cell: (row) => day(row.document_date) },
    { label: "Organizations", from: "md", cell: (row) => words(row.organization_names?.join(", ")) },
    { label: "Summary", from: "xl", cell: (row) => words(row.summary) },
    REVIEW,
  ],
}
const SHOW = { sm: "hidden sm:table-cell", md: "hidden md:table-cell", lg: "hidden lg:table-cell", xl: "hidden xl:table-cell" }

/** What phones show instead of columns. */
function Summary({ kind, row }: { kind: RecordKind; row: RecordRow }) {
  const { party, dateKey, amountKey } = RECORDS[kind]
  const values = { ...row } as Record<string, unknown>
  const total = amountKey && (values[amountKey] as string | null)
  const parts = [kind === "invoice" || kind === "purchase_order" ? (values[party!.key] as string | null) : null, values[dateKey] ? formatDay(values[dateKey] as string) : null, total ? formatAmount(total, row.currency ?? null) : null]
  return (
    <span className="mt-0.5 block space-y-1 text-muted-foreground sm:hidden">
      <span className="block truncate">{parts.filter(Boolean).join(", ") || row.file_name}</span>
      <span className="flex flex-wrap gap-x-3 text-foreground">
        {row.payment_status && <PaymentBadge status={row.payment_status} />}
        {row.order_status && <OrderBadge status={row.order_status} />}
        {row.processing_status !== "processed" && <ReviewBadge status={row.processing_status} />}
        {(row.validation_status === "invalid" || row.validation_status === "needs_review") && <span className="flex items-center gap-1.5">Validation: <ValidationBadge status={row.validation_status} /></span>}
      </span>
    </span>
  )
}

export function RecordTable({ kind, rows, actions, compact = false, selection }: { kind: RecordKind; rows: RecordRow[]; actions: RecordDialogs | null; compact?: boolean; selection?: { ids: ReadonlySet<string>; toggle: (ids: string[], on: boolean) => void } }) {
  const { path, one, nameKeys } = RECORDS[kind]
  const columns = compact
    ? COLUMNS[kind]
        .filter((column) => ["Vendor", "Due date", "Total", "Payment", "Category", "Date", "Amount"].includes(column.label))
        // There's no currency column here, so the amount carries its own.
        .map((column) => ({ ...column, from: "sm" as const, until: undefined, ...(column.right ? { cell: (row: RecordRow) => amount(row.total_amount ?? row.amount, row.currency, false) } : {}) }))
    : COLUMNS[kind]
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {selection && (
            <TableHead className="w-8 pr-0">
              <input type="checkbox" className="relative z-10 size-4 align-middle accent-primary" aria-label="Select all on this page" checked={rows.every((row) => selection.ids.has(row.id))} ref={(box) => { if (box) box.indeterminate = rows.some((row) => selection.ids.has(row.id)) && !rows.every((row) => selection.ids.has(row.id)) }} onChange={(event) => selection.toggle(rows.map((row) => row.id), event.target.checked)} />
            </TableHead>
          )}
          <TableHead>{kind === "invoice" ? "Invoice" : kind === "purchase_order" ? "Order" : kind === "general" ? "Title" : "Merchant"}</TableHead>
          {columns.map((column) => <TableHead key={column.label} className={`${SHOW[column.from]} ${column.until ? "xl:hidden" : ""} ${column.right ? "text-right" : ""}`}>{column.label}</TableHead>)}
          {actions && <TableHead><span className="sr-only">Actions</span></TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => {
          const name = recordName(kind, { ...row })
          const untitled = !nameKeys.some((key) => (row as unknown as Record<string, unknown>)[key])
          return (
            <TableRow key={row.id} className="relative">
              {selection && <TableCell className="w-8 pr-0"><input type="checkbox" className="relative z-10 size-4 align-middle accent-primary" aria-label={`Select ${name}`} checked={selection.ids.has(row.id)} onChange={(event) => selection.toggle([row.id], event.target.checked)} /></TableCell>}
              <TableCell className="w-full max-w-0 min-w-28 py-2.5">
                {/* The link's overlay makes the whole row clickable while staying one keyboard stop. */}
                <Link to={`${path}/${row.id}`} title={name} className={`block truncate rounded-sm font-medium after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-ring ${untitled ? "text-muted-foreground" : ""}`}>{name}</Link>
                {row.duplicate_status && <DuplicateBadge status={row.duplicate_status} />}
                <Summary kind={kind} row={row} />
              </TableCell>
              {columns.map((column) => <TableCell key={column.label} className={`${SHOW[column.from]} ${column.until ? "xl:hidden" : ""} ${column.right ? "text-right" : ""}`}>{column.cell(row)}</TableCell>)}
              {actions && (
                <TableCell className="text-right">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" className="relative z-10" aria-label={`Actions for ${name}`}><Ellipsis /></Button></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem asChild><Link to={`${path}/${row.id}`}><SquarePen /> Open and edit</Link></DropdownMenuItem>
                      {row.document_id && (
                        <>
                          <DropdownMenuItem onSelect={() => actions.view(row)}><Eye /> View original</DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => actions.download(row)}><Download /> Download original</DropdownMenuItem>
                        </>
                      )}
                      {actions.canDelete(row) && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onSelect={() => actions.remove(kind, row)}><Trash2 /> Delete {one}</DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              )}
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
