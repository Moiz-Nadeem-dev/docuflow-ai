import type { ExtractedData as Data, Warning } from "@docuflow/shared"
import { Check, Copy, TriangleAlert } from "lucide-react"
import { useState } from "react"
import { Notice } from "@/components/common/notice"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { TYPE_LABELS } from "@/lib/documents"
import { formatDay } from "@/lib/format"
import { showToast } from "@/lib/toast"
import type { Extraction } from "@/services/processing.service"

const FIELD_WARNINGS: Partial<Record<Warning["code"], string>> = {
  uncertain: "Hard to read or ambiguous",
  not_in_text: "Not found in the document's text",
}
const GENERAL_WARNINGS: Partial<Record<Warning["code"], string>> = {
  low_confidence: "The AI isn't sure what kind of document this is.",
  low_scan_quality: "Parts of this scan were hard to read, so some characters may be wrong.",
}

/** invoice_number becomes "Invoice number". */
const labelOf = (key: string) => {
  const words = key.replaceAll("_", " ")
  return words[0]!.toUpperCase() + words.slice(1)
}

/** Amounts show at least two decimals and never lose any. Dates are spelled out. */
function display(key: string, value: unknown): string {
  if (typeof value === "number") return new Intl.NumberFormat("en-US", { minimumFractionDigits: key === "quantity" ? 0 : 2, maximumFractionDigits: 6 }).format(value)
  const text = String(value)
  // Midday, so no time zone can shift the day.
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? formatDay(text) : text
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1_500)
    } catch {
      showToast("error", "Your browser blocked copying. Select the text and copy it instead.")
    }
  }
  return (
    <Button variant="ghost" size="icon-xs" className="text-muted-foreground" onClick={() => void copy()} aria-label={copied ? "Copied" : `Copy ${label}`}>
      {copied ? <Check /> : <Copy />}
    </Button>
  )
}

export function ExtractedData({ extraction }: { extraction: Extraction }) {
  const { extracted_data: data, warnings, document_type: type } = extraction
  const general = warnings.flatMap(({ code }) => GENERAL_WARNINGS[code] ?? [])
  const warningFor = (key: string) => warnings.flatMap(({ code, field }) => (field === key ? (FIELD_WARNINGS[code] ?? []) : [])).join(". ")
  const entries = Object.entries(data as Data).filter(([key]) => key !== "document_type")
  const missingKeys = new Set(warnings.flatMap(({ code, field }) => (code === "missing" && field ? [field] : [])))
  // Missing values that matter stay in place. The rest are listed together, so they don't bury what was found.
  const isEmpty = (value: unknown) => value === null || (Array.isArray(value) && value.length === 0)
  const fields = entries.filter(([key, value]) => !Array.isArray(value) && (value !== null || missingKeys.has(key)))
  const lists = entries.filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]) && entry[1].length > 0)
  const absent = entries.filter(([key, value]) => isEmpty(value) && !missingKeys.has(key)).map(([key]) => labelOf(key).toLowerCase())

  if (type === "unknown") {
    return <Notice tone="info">The AI couldn't tell what kind of document this is, so nothing was extracted. Choose a category, then process it again.</Notice>
  }
  return (
    <div className="space-y-5">
      {general.map((text) => <Notice key={text} tone="info">{text}</Notice>)}
      <dl>
        {fields.map(([key, value]) => {
          const warning = warningFor(key)
          return (
            <div key={key} className="flex items-start gap-3 border-b py-2.5 text-sm">
              <dt className="w-36 shrink-0 pt-0.5 text-muted-foreground">{labelOf(key)}</dt>
              <dd className="min-w-0 flex-1 pt-0.5">
                {value === null ? <span className="text-[#a86c00] dark:text-(--status-warning)">Not found</span> : <span className="font-medium break-words whitespace-pre-line">{display(key, value)}</span>}
                {warning && <FieldWarning text={warning} />}
              </dd>
              {value !== null && <CopyButton value={String(value)} label={labelOf(key).toLowerCase()} />}
            </div>
          )
        })}
      </dl>
      {lists.map(([key, items]) => (
        <section key={key} aria-label={labelOf(key)}>
          <h3 className="mb-1 text-sm font-semibold">{labelOf(key)}</h3>
          {warningFor(key) && <FieldWarning text={warningFor(key)} />}
          {typeof items[0] === "object" ? <ItemTable items={items as Record<string, unknown>[]} /> : <p className="text-sm break-words">{items.join(", ")}</p>}
        </section>
      ))}
      {absent.length > 0 && <p className="text-sm text-muted-foreground">Not in this document: {absent.join(", ")}.</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-sm text-muted-foreground">
        <span>Extracted as {TYPE_LABELS[type].toLowerCase()} by {extraction.ai_model}{extraction.extraction_version > 1 && `, version ${extraction.extraction_version}`}</span>
        <CopyJson data={data} />
      </div>
    </div>
  )
}

function FieldWarning({ text }: { text: string }) {
  return (
    <span className="mt-0.5 flex items-center gap-1.5 text-xs text-[#a86c00] dark:text-(--status-warning)">
      <TriangleAlert className="size-3.5 shrink-0" aria-hidden /> {text}
    </span>
  )
}

function ItemTable({ items }: { items: Record<string, unknown>[] }) {
  // Columns that are empty in every row only take up space.
  const columns = Object.keys(items[0]!).filter((key) => items.some((item) => item[key] !== null))
  const isNumber = (key: string) => items.some((item) => typeof item[key] === "number")
  return (
    <Table>
      <TableHeader>
        <TableRow>{columns.map((key) => <TableHead key={key} className={isNumber(key) ? "text-right" : ""}>{labelOf(key)}</TableHead>)}</TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item, i) => (
          <TableRow key={i}>
            {columns.map((key) => (
              <TableCell key={key} className={isNumber(key) ? "text-right align-top tabular-nums" : "min-w-32 align-top whitespace-normal"}>{item[key] === null ? <span className="text-muted-foreground" aria-label="Not found">–</span> : display(key, item[key])}</TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function CopyJson({ data }: { data: object }) {
  const [copied, setCopied] = useState(false)
  const copy = () =>
    navigator.clipboard.writeText(JSON.stringify(data, null, 2)).then(
      () => {
        setCopied(true)
        setTimeout(() => setCopied(false), 1_500)
      },
      () => showToast("error", "Your browser blocked copying."),
    )
  return <Button variant="outline" size="sm" onClick={() => void copy()}>{copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy all as JSON"}</Button>
}
