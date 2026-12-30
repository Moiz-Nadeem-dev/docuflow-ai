import { CircleX, TriangleAlert } from "lucide-react"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { TYPE_LABELS, type DocumentRecord } from "@/lib/documents"
import { formatDate, formatMoney, formatTime } from "@/lib/format"
import { StatusBadge } from "./status-badge"

export function DocumentSheet({ document, onClose }: { document: DocumentRecord | null; onClose: () => void }) {
  return (
    <Sheet open={document !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        {document && <Details document={document} />}
      </SheetContent>
    </Sheet>
  )
}

function Details({ document }: { document: DocumentRecord }) {
  const fields: [string, string | null][] = [
    ["Vendor or merchant", document.party],
    ["Reference", document.reference],
    ["Document date", document.documentDate && formatDate(document.documentDate)],
    ["Amount", document.amount === null ? null : formatMoney(document.amount, document.currency)],
    ...(document.type === "invoice" && document.paymentStatus
      ? [["Payment", document.paymentStatus === "paid" ? "Paid" : "Unpaid"] as [string, string]]
      : []),
    ["Uploaded", `${formatDate(document.uploadedAt)}, ${formatTime(document.uploadedAt)}`],
  ]
  const waiting = document.processedAt === null
  return (
    <>
      <SheetHeader className="pr-12">
        <SheetTitle className="text-lg break-all">{document.fileName}</SheetTitle>
        <SheetDescription>{TYPE_LABELS[document.type]}, demo data</SheetDescription>
      </SheetHeader>
      <div className="space-y-5 px-4 pb-6">
        <StatusBadge status={document.status} />
        {document.issues.map((issue) => (
          <p key={issue} className="flex gap-2.5 rounded-lg bg-[#fbb315]/15 p-3.5 text-sm leading-relaxed">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[#a86c00] dark:text-(--status-warning)" /> {issue}
          </p>
        ))}
        {document.error && (
          <p className="flex gap-2.5 rounded-lg bg-destructive/10 p-3.5 text-sm leading-relaxed">
            <CircleX className="mt-0.5 size-4 shrink-0 text-destructive" /> {document.error}
          </p>
        )}
        <dl>
          {fields.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-6 border-t py-3 text-sm">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className={value ? "text-right" : "text-right text-muted-foreground"}>
                {value ?? (waiting ? "Not read yet" : "Not found")}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </>
  )
}
