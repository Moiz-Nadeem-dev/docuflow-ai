import type { Warning } from "@docuflow/shared"
import { ArrowLeft, Download, Ellipsis, LoaderCircle, RotateCcw, ScanText, Trash2, TriangleAlert } from "lucide-react"
import { lazy, Suspense, useCallback, useState } from "react"
import { Link, useNavigate, useParams } from "react-router"
import { RecordDuplicates } from "@/components/checks/RecordDuplicates"
import { ValidationPanel } from "@/components/checks/ValidationPanel"
import { Notice } from "@/components/common/notice"
import { OrderBadge, PaymentBadge, ReviewBadge } from "@/components/records/badges"
import { ConfirmDialog } from "@/components/records/ConfirmDialog"
import { DeleteRecordDialog } from "@/components/records/DeleteRecordDialog"
import { Payments } from "@/components/records/Payments"
import { RecordForm } from "@/components/records/RecordForm"
import { RecordHistory } from "@/components/records/RecordHistory"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useAccount } from "@/hooks/useAuth"
import { useLoaded, usePeople } from "@/hooks/useDocuments"
import { isChecked } from "@/lib/checks"
import { notifyDocumentsChanged } from "@/lib/document-events"
import { toAppError } from "@/lib/errors"
import { fieldsOf, recordName, RECORDS, type OrderStatus, type RecordKind } from "@/lib/records"
import { showToast } from "@/lib/toast"
import { downloadDocument } from "@/services/document.service"
import { displayPreferences } from "@/lib/preferences"
import { applyExtraction, createRecord, getRecord, markReviewed, saveRecord, toFormValues, type BusinessRecord } from "@/services/record.service"

const DocumentViewer = lazy(() => import("@/components/documents/DocumentViewer"))
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const complain = (error: unknown) => showToast("error", toAppError(error).message)

/** Fields can be named in the validation results without having an input, so this may do nothing. */
function goToField(field: string) {
  const box = document.querySelector<HTMLElement>(`form [data-field="${field}"]`)
  const input = box?.querySelector<HTMLElement>("input, textarea, [role=combobox]")
  box?.scrollIntoView({ block: "center" })
  input?.focus({ preventScroll: true })
}

function BackLink({ kind }: { kind: RecordKind }) {
  const { path, title } = RECORDS[kind]
  return <Button asChild variant="ghost" size="icon-sm" aria-label={`Back to ${title}`}><Link to={path}><ArrowLeft /></Link></Button>
}

function LoadingRecord() {
  return (
    <div role="status" className="grid gap-5 lg:grid-cols-2">
      <span className="sr-only">Opening</span>
      {[0, 1].map((i) => <div key={i} className="h-80 animate-pulse rounded-xl border bg-card" />)}
    </div>
  )
}

/** One record, always editable, beside the document it came from. */
export function RecordPage({ kind }: { kind: RecordKind }) {
  const { recordId = "" } = useParams()
  const { path, one, many } = RECORDS[kind]
  const { data, error, loading, reload } = useLoaded(useCallback(async () => ({ record: UUID.test(recordId) ? await getRecord(kind, recordId) : null }), [kind, recordId]))
  const [shown, setShown] = useState<BusinessRecord | null>(null)
  const [dirty, setDirty] = useState(false)
  // A newer version replaces what's on screen, but never while someone is typing.
  if (data?.record && data.record !== shown && !dirty) setShown(data.record)

  if (!data) {
    if (error) return <Notice tone="error">{error} <button type="button" className="font-medium underline underline-offset-2" onClick={reload}>Try again</button></Notice>
    return <LoadingRecord />
  }
  if (!data.record) {
    return loading ? <LoadingRecord /> : (
      <section className="rounded-xl border border-dashed px-6 py-16 text-center">
        <h2 className="text-card-title">This {one} isn't available</h2>
        <p className="mt-1.5 text-muted-foreground">It may have been deleted, or you may not have access to it.</p>
        <Button asChild variant="outline" className="mt-6"><Link to={path}>Back to {many}</Link></Button>
      </section>
    )
  }
  return shown && <Editor kind={kind} record={shown} dirty={dirty} onDirtyChange={setDirty} onReload={() => { setDirty(false); reload() }} />
}

function Editor({ kind, record, dirty, onDirtyChange, onReload }: { kind: RecordKind; record: BusinessRecord; dirty: boolean; onDirtyChange: (dirty: boolean) => void; onReload: () => void }) {
  const { path, one } = RECORDS[kind]
  const navigate = useNavigate()
  const { profile, role } = useAccount()
  const { nameById } = usePeople()
  const [dialog, setDialog] = useState<"delete" | "replace" | null>(null)
  const canDelete = (item: { created_by: string | null }) => role !== "member" || item.created_by === profile.id
  const { document, invoice } = record
  const name = recordName(kind, record.values)

  const save = async (values: Parameters<typeof saveRecord>[2]) => {
    await saveRecord(kind, record, values)
    onDirtyChange(false)
    showToast("success", "Changes saved.")
    notifyDocumentsChanged()
  }
  const download = () => document && downloadDocument(document).catch(complain)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <BackLink kind={kind} />
        <div className="min-w-0 flex-1 basis-60">
          <h2 className="text-card-title break-words">{name}</h2>
          <div className="mt-0.5 flex flex-wrap gap-x-4 gap-y-1">
            {invoice && <PaymentBadge status={invoice.payment_status} />}
            {kind === "purchase_order" && <OrderBadge status={(record.values.order_status ?? "pending") as OrderStatus} />}
            <ReviewBadge status={record.processing_status} />
          </div>
        </div>
        {(document || canDelete(record)) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="More actions"><Ellipsis /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {document && (
                <>
                  <DropdownMenuItem onSelect={() => void download()}><Download /> Download original</DropdownMenuItem>
                  <DropdownMenuItem asChild><Link to={`/documents/${document.id}`}><ScanText /> Extracted data and processing</Link></DropdownMenuItem>
                  {record.extracted_data && record.edited_fields.length > 0 && <DropdownMenuItem onSelect={() => setDialog("replace")}><RotateCcw /> Go back to the AI's values</DropdownMenuItem>}
                </>
              )}
              {document && canDelete(record) && <DropdownMenuSeparator />}
              {canDelete(record) && <DropdownMenuItem variant="destructive" onSelect={() => setDialog("delete")}><Trash2 /> Delete {one}</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <div className={document ? "grid items-start gap-5 lg:grid-cols-2" : "max-w-3xl"}>
        {document && (
          <section aria-label="Original document" className="flex h-[60dvh] min-h-96 min-w-0 flex-col overflow-hidden rounded-xl border bg-card lg:sticky lg:top-20 lg:order-2 lg:h-[calc(100dvh-6.5rem)]">
            <p className="truncate border-b px-4 py-2.5 text-sm font-medium" title={document.file_name}>{document.file_name}</p>
            <Suspense fallback={<p role="status" className="p-6 text-sm text-muted-foreground">Opening document</p>}><DocumentViewer document={document} onDownload={() => void download()} /></Suspense>
          </section>
        )}
        <div className="min-w-0 space-y-5">
          {record.processing_status === "needs_review" && <Review kind={kind} record={record} locked={dirty} />}
          {!document && record.source === "extraction" && <Notice tone="info">The original document has been deleted. What was read from it is kept here.</Notice>}
          {isChecked(kind) && <RecordDuplicates recordId={record.id} nameById={nameById} />}
          {isChecked(kind) && <ValidationPanel kind={kind} recordId={record.id} editing={dirty} onField={goToField} />}
          {invoice && <Payments record={record} locked={dirty} canRemove={canDelete} nameById={nameById} />}
          <RecordForm key={record.updated_at} kind={kind} record={record} initial={toFormValues(kind, record)} onSave={save} onDirtyChange={onDirtyChange} onReload={onReload} />
          {kind === "general" && record.extracted_data && <AlsoFound data={record.extracted_data} />}
          <RecordHistory kind={kind} history={record.history} nameById={nameById} />
        </div>
      </div>

      {dialog === "delete" && <DeleteRecordDialog kind={kind} record={{ id: record.id, name, hasDocument: document !== null, payments: Boolean(invoice?.payments.length) }} onClose={() => setDialog(null)} onDeleted={() => { onDirtyChange(false); void navigate(path, { replace: true }) }} />}
      {dialog === "replace" && document && (
        <ConfirmDialog
          title="Go back to the AI's values?"
          confirm="Replace my corrections"
          pending="Replacing"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await applyExtraction(document.id)
            onDirtyChange(false)
            showToast("success", "The AI's values are back.")
            notifyDocumentsChanged()
          }}
        >
          These corrections will be replaced by what the AI last read: {record.edited_fields.map((key) => (key === "line_items" ? "line items" : (fieldsOf(kind).find((field) => field.key === key)?.label ?? key).toLowerCase())).join(", ")}. Your notes stay{invoice?.payments.length ? ", and so do the total and currency, because payments were recorded against them" : ""}. This doesn't process the document again.
        </ConfirmDialog>
      )}
    </div>
  )
}

const REASONS: Partial<Record<Warning["code"], string>> = {
  low_confidence: "The AI isn't sure what kind of document this is.",
  low_scan_quality: "Parts of the scan were hard to read, so some characters may be wrong.",
  type_mismatch: "The AI thinks this may be a different kind of document.",
}

function Review({ kind, record, locked }: { kind: RecordKind; record: BusinessRecord; locked: boolean }) {
  const [working, setWorking] = useState(false)
  const labels = new Map(fieldsOf(kind).map((field) => [field.key, field.label.toLowerCase()]))
  const label = (field: string) => labels.get(field) ?? field.replaceAll("_", " ")
  const open = record.extraction_warnings.filter((warning) => warning.field === null || !record.edited_fields.includes(warning.field === "items" ? "line_items" : warning.field))
  const named = (codes: Warning["code"][]) => [...new Set(open.flatMap((warning) => (warning.field && codes.includes(warning.code) ? [label(warning.field)] : [])))]
  const missing = named(["missing"])
  const unsure = named(["uncertain", "not_in_text"]).filter((field) => !missing.includes(field))
  const reasons = [
    missing.length ? `Not found: ${missing.join(", ")}.` : null,
    unsure.length ? `Check these against the original: ${unsure.join(", ")}.` : null,
    ...open.flatMap((warning) => (warning.field === null ? [REASONS[warning.code] ?? null] : [])),
  ].filter((reason) => reason !== null)

  const confirm = async () => {
    setWorking(true)
    try {
      await markReviewed(kind, record.id)
      showToast("success", "Marked as reviewed.")
      notifyDocumentsChanged()
    } catch (error) {
      complain(error)
    }
    setWorking(false)
  }
  return (
    <section aria-label="Review required" className="rounded-xl border border-(--status-warning)/60 bg-(--status-warning)/10 p-5">
      <h3 className="flex items-center gap-2 text-card-title"><TriangleAlert className="size-5 text-[#a86c00] dark:text-(--status-warning)" aria-hidden /> Review required</h3>
      <div className="mt-2 space-y-1 text-sm">
        {reasons.map((reason) => <p key={reason}>{reason}</p>)}
        {reasons.length === 0 && <p>Compare the values with the original, correct anything that's wrong, then mark it as reviewed.</p>}
      </div>
      <Button variant="outline" className="mt-4 bg-card" disabled={locked || working} onClick={() => void confirm()}>{working && <LoaderCircle className="animate-spin" />} Mark as reviewed</Button>
      {locked && <p className="mt-2 text-sm text-muted-foreground">Save your changes first.</p>}
    </section>
  )
}

/** Details of a general document that have no field of their own. */
function AlsoFound({ data }: { data: Record<string, unknown> }) {
  const list = (key: string) => (Array.isArray(data[key]) ? (data[key] as unknown[]) : [])
  const names = (key: string) => list(key).filter((name) => typeof name === "string").join(", ")
  const pairs = (key: string, left: string, right: string) => (list(key) as Record<string, unknown>[]).filter((item) => item && typeof item === "object").map((item) => [String(item[left] ?? ""), String(item[right] ?? "")] as const)
  const rows: (readonly [string, string])[] = [["Organizations", names("organization_names")], ["People", names("people_names")], ...pairs("important_dates", "date", "description"), ...pairs("key_information", "label", "value")]
  const found = rows.filter(([, value]) => value)
  if (found.length === 0) return null
  return (
    <section aria-label="Also in this document" className="rounded-xl border bg-card p-5">
      <h3 className="text-card-title">Also in this document</h3>
      <dl className="mt-3 text-sm">
        {found.map(([label, value], i) => (
          <div key={i} className="flex gap-4 border-t py-2.5 first:border-t-0">
            <dt className="w-32 shrink-0 break-words text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export function NewRecordPage({ kind }: { kind: RecordKind }) {
  const { path, one, amountKey } = RECORDS[kind]
  const { organization } = useAccount()
  const navigate = useNavigate()
  // Chosen once, so saving again after a lost answer doesn't add a second record.
  const [id] = useState(() => crypto.randomUUID())
  const values = Object.fromEntries(fieldsOf(kind).map(({ key }) => [key, key === "currency" && amountKey ? displayPreferences().currency : key === "order_status" ? "draft" : ""]))
  return (
    <div className="max-w-3xl space-y-5">
      <div className="flex items-center gap-4">
        <BackLink kind={kind} />
        <h2 className="text-card-title">New {one}</h2>
      </div>
      <RecordForm
        kind={kind}
        record={null}
        initial={{ fields: values, items: [] }}
        onCancel={() => void navigate(path)}
        onSave={async (next) => {
          await createRecord(kind, id, organization.id, next)
          showToast("success", `${one[0]!.toUpperCase()}${one.slice(1)} saved.`)
          notifyDocumentsChanged()
          void navigate(`${path}/${id}`, { replace: true })
        }}
      />
    </div>
  )
}
