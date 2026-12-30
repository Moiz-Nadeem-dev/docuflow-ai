import { processingErrorMessage, type ExtractableType } from "@docuflow/shared"
import { ArrowLeft, Check, Circle, LoaderCircle, RotateCcw, Sparkles, SquarePen } from "lucide-react"
import { lazy, Suspense, useCallback, useState } from "react"
import { Link, useParams } from "react-router"
import { RecordDuplicates } from "@/components/checks/RecordDuplicates"
import { ValidationPanel } from "@/components/checks/ValidationPanel"
import { Notice } from "@/components/common/notice"
import { ChoiceSelect } from "@/components/documents/ChoiceSelect"
import { ExtractedData } from "@/components/documents/ExtractedData"
import { ProcessingHistory } from "@/components/documents/ProcessingHistory"
import { isActive, ProcessingStatus, stepLabel } from "@/components/documents/ProcessingStatus"
import { ConfirmDialog } from "@/components/records/ConfirmDialog"
import { Button } from "@/components/ui/button"
import { useProcessing } from "@/contexts/processing-context"
import { useLoaded, usePeople, useRefreshWhile } from "@/hooks/useDocuments"
import { isChecked } from "@/lib/checks"
import { notifyDocumentsChanged } from "@/lib/document-events"
import { TYPE_LABELS, type DocumentType } from "@/lib/documents"
import { toAppError } from "@/lib/errors"
import { RECORDS, withArticle } from "@/lib/records"
import type { ProcessingItem } from "@/lib/processing-queue"
import { showToast } from "@/lib/toast"
import { changeCategory, downloadDocument } from "@/services/document.service"
import { applyExtraction, findRecords } from "@/services/record.service"
import { getDocumentResults, type DocumentResults } from "@/services/processing.service"
import type { ProcessingJobRow } from "@/types/database.types"
import type { StoredDocument } from "@/types/document.types"

const DocumentViewer = lazy(() => import("@/components/documents/DocumentViewer"))
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** The original document beside what was extracted from it. */
export default function DocumentPage() {
  const { documentId = "" } = useParams()
  const { data, error, loading, reload } = useLoaded(useCallback(async () => ({ results: UUID.test(documentId) ? await getDocumentResults(documentId) : null }), [documentId]))
  useRefreshWhile(data?.results ? isActive(data.results.document.processing_status) : false, reload)

  if (!data) {
    if (error) return <Notice tone="error">{error} <button type="button" className="font-medium underline underline-offset-2" onClick={reload}>Try again</button></Notice>
    return <p role="status" className="text-muted-foreground">Opening document</p>
  }
  if (!data.results) {
    return loading ? null : (
      <section className="rounded-xl border border-dashed px-6 py-16 text-center">
        <h2 className="text-card-title">This document isn't available</h2>
        <p className="mt-1.5 text-muted-foreground">It may have been deleted, or you may not have access to it.</p>
        <Button asChild variant="outline" className="mt-6"><Link to="/documents">Back to documents</Link></Button>
      </section>
    )
  }
  return <Results results={data.results} />
}

function Results({ results: { document, extraction, jobs, logs } }: { results: DocumentResults }) {
  const { process, items } = useProcessing()
  const local = items.find((item) => item.documentId === document.id)
  const active = local !== undefined || isActive(document.processing_status)
  const run = () => void process([document])
  const latest = jobs[0]
  const download = () => downloadDocument(document).catch((error: unknown) => showToast("error", toAppError(error).message))

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Button asChild variant="ghost" size="icon-sm" aria-label="Back to documents"><Link to="/documents"><ArrowLeft /></Link></Button>
        <div className="min-w-0 flex-1 basis-60">
          <h2 className="text-card-title break-words">{document.file_name}</h2>
          <ProcessingStatus id={document.id} status={document.processing_status} />
        </div>
        {/* A damaged or blank file would fail the same way again. */}
        {!active && !(document.processing_status === "failed" && latest && !latest.retryable) && (
          <Button variant={extraction ? "outline" : "default"} onClick={run}>
            {jobs.length ? <RotateCcw /> : <Sparkles />} {document.processing_status === "failed" ? "Try again" : jobs.length ? "Process again" : "Process document"}
          </Button>
        )}
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <section aria-label="Original document" className="flex h-[70dvh] min-h-96 min-w-0 flex-col overflow-hidden rounded-xl border bg-card lg:sticky lg:top-20 lg:h-[calc(100dvh-11.5rem)]">
          <Suspense fallback={<p role="status" className="p-6 text-sm text-muted-foreground">Opening document</p>}><DocumentViewer document={document} onDownload={() => void download()} /></Suspense>
        </section>
        <div className="min-w-0 space-y-5">
          <section aria-label="Extracted data" className="rounded-xl border bg-card p-5">
            <h2 className="text-card-title">Extracted data</h2>
            <div className="mt-4 space-y-5">
              {active && <Progress item={local ?? null} job={latest} />}
              {!active && document.processing_status === "failed" && latest && (
                <Notice tone="error">
                  {processingErrorMessage(latest.error_code)}
                  {extraction && " The results below are from an earlier run."}
                </Notice>
              )}
              <Category document={document} extraction={extraction} disabled={active} onProcess={run} />
              {extraction ? (
                <ExtractedData extraction={extraction} />
              ) : (
                !active && document.processing_status !== "failed" && <p className="text-sm text-muted-foreground">Process this document to find its type, dates, amounts, and other details.</p>
              )}
            </div>
          </section>
          {!active && <Filed document={document} extraction={extraction} />}
          <section aria-label="Processing history" className="rounded-xl border bg-card p-5">
            <h2 className="mb-4 text-card-title">Processing history</h2>
            <ProcessingHistory jobs={jobs} logs={logs} />
          </section>
        </div>
      </div>
    </div>
  )
}

/** The records made from this document. Editing happens there, so what the AI read stays as it was here. */
function Filed({ document, extraction }: { document: StoredDocument; extraction: DocumentResults["extraction"] }) {
  const { data, error, reload } = useLoaded(useCallback(() => findRecords(document.id), [document.id]))
  const { nameById } = usePeople()
  const [confirming, setConfirming] = useState(false)
  const type = extraction && extraction.document_type !== "unknown" ? extraction.document_type : null
  // Nothing processed and nothing linked: there is nothing to say yet.
  if (!error && (!data || (data.length === 0 && !type))) return null
  const others = data?.filter((record) => record.kind !== type) ?? []
  const unfiled = data && type && !data.some((record) => record.kind === type)
  return (
    <>
    {data?.map(({ kind, id }) => isChecked(kind) && <RecordDuplicates key={id} recordId={id} nameById={nameById} />)}
    {data?.map(({ kind, id }) => isChecked(kind) && <ValidationPanel key={id} kind={kind} recordId={id} />)}
    <section aria-label="Record" className="rounded-xl border bg-card p-5">
      <h2 className="text-card-title">Record</h2>
      <div className="mt-3 space-y-3 text-sm">
        {error && <Notice tone="error">{error} <button type="button" className="font-medium underline underline-offset-2" onClick={reload}>Try again</button></Notice>}
        {data && data.length > 0 && <p className="text-muted-foreground">Correct values and add notes in the record. Processing this document again keeps your corrections.</p>}
        {data?.map(({ kind, id }) => <Button key={id} asChild variant="outline"><Link to={`${RECORDS[kind].path}/${id}`}><SquarePen /> Open {kind === "general" ? "general document" : RECORDS[kind].one}</Link></Button>)}
        {unfiled && (
          <>
            <p>{others.length > 0 ? `The latest results are for ${withArticle(type)}, but someone has worked on the record above, so it was left as it is.` : `There's no ${RECORDS[type].one} record for these results. It may have been deleted.`}</p>
            <Button variant="outline" onClick={() => setConfirming(true)}>File as {withArticle(type)}</Button>
          </>
        )}
      </div>
      {confirming && type && (
        <ConfirmDialog
          title={`File this as ${withArticle(type)}?`}
          confirm={`File as ${withArticle(type)}`}
          pending="Filing"
          destructive={others.length > 0}
          onClose={() => setConfirming(false)}
          onConfirm={async () => {
            await applyExtraction(document.id)
            showToast("success", "Record created.")
            notifyDocumentsChanged()
          }}
        >
          A record is made from the results on this page. {others.length > 0 && `The existing ${RECORDS[others[0]!.kind].one}, with its corrections and notes, is deleted unless it was added by hand. This can't be undone.`}
        </ConfirmDialog>
      )}
    </section>
    </>
  )
}

const ORDER = ["reading", "ocr", "waiting_for_ai", "analyzing"] as const
const STEP_NAMES = { reading: "Read the document", ocr: "Read scanned pages", waiting_for_ai: "Send the text to AI", analyzing: "Identify the type, extract the data, and check it" }

/** The steps the job really goes through. This tab knows most when it's doing the reading; otherwise the job record does. */
function Progress({ item, job }: { item: ProcessingItem | null; job: ProcessingJobRow | undefined }) {
  const step = item?.step ?? job?.processing_step ?? "queued"
  const current = ORDER.indexOf(step as (typeof ORDER)[number])
  // Most documents have no scanned pages, so that step shows only once it happens.
  const steps = ORDER.filter((name) => name !== "ocr" || step === "ocr")
  return (
    <ol aria-label="Progress" className="space-y-2.5 rounded-lg bg-muted p-4 text-sm">
      {steps.map((name) => {
        const index = ORDER.indexOf(name)
        const state = index < current ? "done" : index === current ? "current" : "next"
        return (
          <li key={name} aria-current={state === "current" ? "step" : undefined} className={`flex items-center gap-2.5 ${state === "next" ? "text-muted-foreground" : ""}`}>
            {state === "done" ? <Check className="size-4 text-[#07851a] dark:text-(--status-good)" aria-label="Done" /> : state === "current" ? <LoaderCircle className="size-4 animate-spin text-(--chart-1)" aria-hidden /> : <Circle className="size-4 opacity-50" aria-hidden />}
            {state === "current" && item && item.pages > 1 ? stepLabel(item) : STEP_NAMES[name]}
          </li>
        )
      })}
      {(step === "reading" || step === "ocr") && item && <li className="pt-1 text-muted-foreground">Keep this tab open until reading is done.</li>}
    </ol>
  )
}

/** The person's category always wins. When the AI disagrees, it only suggests. */
function Category({ document, extraction, disabled, onProcess }: { document: StoredDocument; extraction: DocumentResults["extraction"]; disabled: boolean; onProcess: () => void }) {
  const [saving, setSaving] = useState(false)
  const change = async (category: DocumentType, thenProcess = false) => {
    setSaving(true)
    try {
      await changeCategory(document.id, category)
      notifyDocumentsChanged()
      if (thenProcess) onProcess()
    } catch (error) {
      showToast("error", toAppError(error).message)
    }
    setSaving(false)
  }

  const category = document.document_category
  const detected = extraction?.detected_type
  const suggestion = detected && detected !== "unknown" && detected !== category ? (detected as ExtractableType) : null
  const isStale = extraction && extraction.document_type !== category && extraction.document_type !== "unknown"
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-medium">Category</span>
        <ChoiceSelect label="Document category" className="w-44" value={category} options={TYPE_LABELS} onChange={(next) => void change(next)} disabled={disabled || saving} />
        {!document.category_confirmed && detected && detected !== "unknown" && <span className="text-muted-foreground">Detected by AI</span>}
      </div>
      {detected && (
        <p className="text-muted-foreground">
          {detected === "unknown" ? "Type unclear." : `AI sees: ${TYPE_LABELS[detected].toLowerCase()}`}
          {extraction.extraction_confidence !== null && detected !== "unknown" && `, ${Math.round(extraction.extraction_confidence * 100)}% sure of the type. That's its own estimate, and says nothing about whether the values are right.`}
          {extraction.detection_reason && ` ${extraction.detection_reason}`}
        </p>
      )}
      {suggestion && !disabled && (
        <Notice tone="info">
          This looks like {/^[aeiou]/i.test(TYPE_LABELS[suggestion]) ? "an" : "a"} {TYPE_LABELS[suggestion].toLowerCase()}, but it's filed as {TYPE_LABELS[category].toLowerCase()}.{" "}
          <button type="button" disabled={saving} className="font-medium underline underline-offset-2" onClick={() => void change(suggestion, true)}>Change it and process again</button>
        </Notice>
      )}
      {isStale && !suggestion && !disabled && <Notice tone="info">The details below were extracted as {TYPE_LABELS[extraction.document_type as DocumentType].toLowerCase()}. Process again to extract them as {TYPE_LABELS[category].toLowerCase()}.</Notice>}
    </div>
  )
}
