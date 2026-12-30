import { Copy } from "lucide-react"
import { Link } from "react-router"
import { Button } from "@/components/ui/button"
import { describeReasons, MATCH_TYPES, numberLabel, partyLabel } from "@/lib/checks"
import { formatDay } from "@/lib/format"
import { formatAmount } from "@/lib/money"
import { RECORDS } from "@/lib/records"
import type { DuplicatePair } from "@/services/check.service"
import { DuplicateActions, DuplicateOutcome } from "./DuplicateActions"

/** Two records that may be the same one, with everything needed to decide. */
export function DuplicateCard({ pair, nameById, current }: { pair: DuplicatePair; nameById: (id: string | null) => string; current?: string }) {
  const { kind, older, newer } = pair
  const { path, one } = RECORDS[kind]
  const rows: [string, (side: DuplicatePair["older"]) => string | null][] = [
    ["Document", (side) => side.file_name ?? "No document"],
    ...(kind === "expense" ? [] : [[numberLabel(kind), (side: DuplicatePair["older"]) => side.number] as [string, (side: DuplicatePair["older"]) => string | null]]),
    [partyLabel(kind), (side) => side.party],
    ["Date", (side) => side.day && formatDay(side.day)],
    [kind === "expense" ? "Amount" : "Total", (side) => side.total && `${formatAmount(side.total, side.currency)}${side.currency ? ` ${side.currency}` : ", no currency"}`],
  ]
  const title = pair.review_status === "confirmed" ? `Duplicate ${one}` : pair.review_status === "dismissed" ? `Similar ${RECORDS[kind].many}` : `Possible duplicate ${one}`
  const warn = pair.review_status === "pending"
  return (
    <section aria-label={title} className={`rounded-xl border p-5 ${warn ? "border-(--status-warning)/60 bg-(--status-warning)/10" : "bg-card"}`}>
      <h3 className="flex items-center gap-2 text-card-title">
        <Copy className="size-5 shrink-0 text-[#a86c00] dark:text-(--status-warning)" aria-hidden />
        {title}
      </h3>
      <p className="mt-1 text-sm">{MATCH_TYPES[pair.match_type]}. {describeReasons(kind, pair.matching_reasons)}.</p>
      <table className="mt-4 w-full table-fixed text-sm">
        <thead>
          <tr className="text-left">
            <th scope="col" className="w-[26%] pb-1.5 font-normal"><span className="sr-only">Detail</span></th>
            {[["Original", older], ["New", newer]].map(([label, side]) => (
              <th key={label as string} scope="col" className="pb-1.5 pl-3 font-medium">{label as string}{current === (side as DuplicatePair["older"]).record_id && <span className="font-normal text-muted-foreground"> (this one)</span>}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, read]) => (
            <tr key={label} className="border-t align-top">
              <th scope="row" className="py-2 text-left font-normal text-muted-foreground">{label}</th>
              {[older, newer].map((side) => <td key={side.record_id} className="py-2 pl-3 break-words">{read(side) ?? <span className="text-muted-foreground">Missing</span>}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3"><DuplicateOutcome pair={pair} nameById={nameById} /></div>
      <div className="mt-4 flex flex-wrap gap-2">
        <DuplicateActions pair={pair} />
        <Button asChild variant="outline"><Link to={`/duplicates/${pair.id}`}>Compare documents</Link></Button>
        {current !== older.record_id && <Button asChild variant="outline"><Link to={`${path}/${older.record_id}`}>View original</Link></Button>}
        {current === older.record_id && <Button asChild variant="outline"><Link to={`${path}/${newer.record_id}`}>View new</Link></Button>}
      </div>
    </section>
  )
}
