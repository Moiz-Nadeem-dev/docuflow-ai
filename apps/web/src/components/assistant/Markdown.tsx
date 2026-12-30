import type { RecordLink } from "@docuflow/shared"
import { Fragment, useMemo } from "react"
import { Link } from "react-router"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { parseMarkdown, type Inline } from "@/lib/markdown"
import { RECORDS } from "@/lib/records"

export const linkTarget = ({ kind, id }: RecordLink) => `${kind === "document" ? "/documents" : kind === "duplicate" ? "/duplicates" : RECORDS[kind].path}/${id}`

function Parts({ parts, links }: { parts: Inline[]; links: RecordLink[] }) {
  return parts.map((part, i) => {
    if (part.type === "record") {
      const link = links.find(({ ref }) => ref === part.ref)
      return link ? <Link key={i} to={linkTarget(link)} className="font-medium underline decoration-muted-foreground/60 underline-offset-3 hover:decoration-foreground">{part.text}</Link> : <Fragment key={i}>{part.text}</Fragment>
    }
    if (part.type === "strong") return <strong key={i} className="font-semibold">{part.text}</strong>
    if (part.type === "em") return <em key={i}>{part.text}</em>
    if (part.type === "code") return <code key={i} className="rounded bg-muted px-1 py-0.5 text-[0.9em]">{part.text}</code>
    return <Fragment key={i}>{part.text}</Fragment>
  })
}

const isFigure = (cell: Inline[]) => cell.length > 0 && /^[-+]?\p{Sc}?[\d.,]+%?$/u.test(cell.map(({ text }) => text).join(""))

/** An answer. It's built from React elements only, so text in it can't become markup. */
export function Markdown({ source, links }: { source: string; links: RecordLink[] }) {
  const blocks = useMemo(() => parseMarkdown(source), [source])
  return (
    <div className="space-y-3 leading-relaxed break-words">
      {blocks.map((block, i) => {
        if (block.type === "heading") return <p key={i} className="font-semibold"><Parts parts={block.content} links={links} /></p>
        if (block.type === "paragraph") return <p key={i}><Parts parts={block.content} links={links} /></p>
        if (block.type === "list") {
          const List = block.ordered ? "ol" : "ul"
          return <List key={i} className={`space-y-1 pl-5 ${block.ordered ? "list-decimal" : "list-disc"}`}>{block.items.map((item, n) => <li key={n}><Parts parts={item} links={links} /></li>)}</List>
        }
        const figures = block.head.map((_, column) => block.rows.some((row) => isFigure(row[column]!)))
        return (
          <div key={i} className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader><TableRow>{block.head.map((cell, n) => <TableHead key={n} className={figures[n] ? "text-right" : ""}><Parts parts={cell} links={links} /></TableHead>)}</TableRow></TableHeader>
              <TableBody>{block.rows.map((row, r) => <TableRow key={r}>{row.map((cell, n) => <TableCell key={n} className={figures[n] ? "text-right tabular-nums" : ""}><Parts parts={cell} links={links} /></TableCell>)}</TableRow>)}</TableBody>
            </Table>
          </div>
        )
      })}
    </div>
  )
}
