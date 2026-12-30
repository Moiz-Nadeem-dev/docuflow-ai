import { zodResolver } from "@hookform/resolvers/zod"
import { LoaderCircle, TriangleAlert } from "lucide-react"
import { useEffect, useState } from "react"
import { FormProvider, useForm, useWatch } from "react-hook-form"
import { useBlocker } from "react-router"
import { Notice } from "@/components/common/notice"
import { Button } from "@/components/ui/button"
import { useAccount } from "@/hooks/useAuth"
import { currencyCodes } from "@/lib/money"
import { toAppError } from "@/lib/errors"
import { findDiscrepancies } from "@/lib/record-checks"
import { RECORDS, type RecordKind } from "@/lib/records"
import { listDocumentNames, type BusinessRecord } from "@/services/record.service"
import { recordSchema, type RecordFormValues } from "@/validations/record.schema"
import { ConfirmDialog } from "./ConfirmDialog"
import { LineItems } from "./LineItems"
import { fieldOrigin, RecordField } from "./RecordField"

interface Props {
  kind: RecordKind
  /** Null when adding a new one. */
  record: BusinessRecord | null
  initial: RecordFormValues
  onSave: (values: RecordFormValues) => Promise<void>
  onCancel?: () => void
  onDirtyChange?: (dirty: boolean) => void
  /** Offered when someone else saved first. */
  onReload?: () => void
}

export function RecordForm({ kind, record, initial, onSave, onCancel, onDirtyChange, onReload }: Props) {
  const { sections, items, one } = RECORDS[kind]
  const form = useForm<RecordFormValues>({ resolver: zodResolver(recordSchema(kind)), defaultValues: initial })
  const { isDirty, isSubmitting, errors } = form.formState
  /** Lets the page move on after a save, before the form knows it's clean. */
  const [saved, setSaved] = useState(false)
  const [fields, lines] = useWatch({ control: form.control, name: ["fields", "items"] })
  const discrepancies = findDiscrepancies(kind, fields, lines)
  const documents = useDocumentNames(kind)

  useEffect(() => onDirtyChange?.(isDirty), [isDirty, onDirtyChange])
  useEffect(() => {
    if (!isDirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [isDirty])
  const blocker = useBlocker(({ currentLocation, nextLocation }) => isDirty && !saved && currentLocation.pathname !== nextLocation.pathname)

  const submit = form.handleSubmit(async (next) => {
    try {
      setSaved(true)
      await onSave(next)
      form.reset(next)
    } catch (error) {
      const { code, message } = toAppError(error)
      form.setError("root", { type: code, message })
    }
    setSaved(false)
  })

  return (
    <FormProvider {...form}>
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-5" aria-label={record ? `Edit ${one}` : `New ${one}`}>
        <datalist id="currency-codes">{[...currencyCodes()].map((code) => <option key={code} value={code} />)}</datalist>
        {sections.map((section) => (
          <section key={section.title} aria-label={section.title} className="rounded-xl border bg-card p-5">
            <h3 className="text-card-title">{section.title}</h3>
            <div className="mt-4 grid gap-x-4 gap-y-5 sm:grid-cols-2">
              {section.fields.map((field) => <RecordField key={field.key} field={field} record={record} documents={documents} />)}
            </div>
            {/* Once saved, the validation panel says the same. */}
            {section.title === "Amounts" && isDirty && discrepancies.length > 0 && <Discrepancies found={discrepancies} />}
          </section>
        ))}
        {items && <LineItems origin={record?.extracted_data ? fieldOrigin(record, "line_items").origin ?? "AI" : null} />}

        <div className="sticky bottom-0 z-20 -mx-1 space-y-3 border-t bg-background/95 px-1 py-3 backdrop-blur-sm">
          {errors.root && (
            <Notice tone="error">
              {errors.root.message}{" "}
              {errors.root.type === "DF024" && onReload && <button type="button" className="font-medium underline underline-offset-2" onClick={onReload}>Load the latest version</button>}
            </Notice>
          )}
          {!errors.root && Object.keys(errors).length > 0 && <Notice tone="error">Some values need fixing before this can be saved.</Notice>}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={isSubmitting || !isDirty}>{isSubmitting ? <><LoaderCircle className="animate-spin" /> Saving</> : record ? "Save changes" : `Save ${one}`}</Button>
            <Button type="button" variant="outline" disabled={isSubmitting || (!isDirty && !onCancel)} onClick={() => (onCancel ? onCancel() : form.reset())}>{record ? "Cancel changes" : "Cancel"}</Button>
            <p role="status" className="ml-auto text-sm text-muted-foreground">{isDirty ? "Not saved yet" : ""}</p>
          </div>
        </div>
      </form>
      {blocker.state === "blocked" && (
        <ConfirmDialog title="Leave without saving?" confirm="Leave without saving" pending="Leaving" onClose={() => blocker.state === "blocked" && blocker.reset()} onConfirm={async () => blocker.proceed()}>
          Your changes to this {one} will be lost.
        </ConfirmDialog>
      )}
    </FormProvider>
  )
}

function Discrepancies({ found }: { found: string[] }) {
  return (
    <div role="status" className="mt-5 flex gap-2.5 rounded-lg bg-(--status-warning)/12 p-3.5 text-sm">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[#a86c00] dark:text-(--status-warning)" aria-hidden />
      <div className="space-y-1">
        {found.map((text) => <p key={text}>{text}</p>)}
        <p className="text-muted-foreground">Check the original. Nothing is changed for you, and you can save it as it is.</p>
      </div>
    </div>
  )
}

/** Only expenses can be linked to a document by hand. */
function useDocumentNames(kind: RecordKind) {
  const organizationId = useAccount().organization.id
  const [documents, setDocuments] = useState<{ id: string; file_name: string }[]>([])
  useEffect(() => {
    if (kind !== "expense") return
    let current = true
    // The rest of the form works without the list.
    listDocumentNames(organizationId).then((next) => current && setDocuments(next), () => undefined)
    return () => {
      current = false
    }
  }, [kind, organizationId])
  return documents
}
