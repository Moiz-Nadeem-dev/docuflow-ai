import { processingErrorMessage } from "@docuflow/shared"
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import { AiConsentDialog } from "@/components/documents/AiConsentDialog"
import { useAccount } from "@/hooks/useAuth"
import { notifyDocumentsChanged } from "@/lib/document-events"
import { ReadError, readDocument } from "@/lib/document-reader"
import { toAppError } from "@/lib/errors"
import { ProcessingQueue, type QueuedDocument } from "@/lib/processing-queue"
import { showToast } from "@/lib/toast"
import { failReading, getJob, hasAcceptedAi, isProcessingConfigured, reportReading, setAiAccepted, startProcessing, submitText } from "@/services/processing.service"
import { fetchFile, isAbort } from "@/services/storage.service"
import { ProcessingContext } from "./processing-context"

const createQueue = () =>
  new ProcessingQueue({
    start: startProcessing,
    report: reportReading,
    submit: submitText,
    fail: failReading,
    getJob,
    read: async (document, options) => {
      const file = await fetchFile(document.file_path, document.file_type, options.signal).catch((error: unknown) => {
        throw isAbort(error) ? error : new ReadError("file_unavailable")
      })
      return readDocument(file, options)
    },
    onChanged: notifyDocumentsChanged,
    onFinished: ({ file_name }, { code, message }) => {
      if (code === null) showToast("success", `${file_name} is processed.`)
      else showToast("error", `${file_name}: ${message || processingErrorMessage(code)}`)
    },
    onStopped: (dropped) => showToast("info", `${dropped} more ${dropped === 1 ? "document was" : "documents were"} left unprocessed for now.`),
  })

/** Sits above the app's pages, so processing continues while the user moves around. */
export function ProcessingProvider({ children }: { children: ReactNode }) {
  const { profile, organization } = useAccount()
  return <Provider key={`${organization.id}/${profile.id}`} userId={profile.id}>{children}</Provider>
}

function Provider({ userId, children }: { userId: string; children: ReactNode }) {
  const [queue] = useState(createQueue)
  const [asking, setAsking] = useState<QueuedDocument[] | null>(null)

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      // Later steps run on the server and don't need this tab.
      if (queue.getItems().some(({ step }) => step !== "waiting_for_ai" && step !== "analyzing")) event.preventDefault()
    }
    window.addEventListener("beforeunload", warn)
    return () => {
      window.removeEventListener("beforeunload", warn)
      queue.stop()
    }
  }, [queue])

  const process = useCallback(
    async (documents: QueuedDocument[]) => {
      if (!isProcessingConfigured) return showToast("error", "AI processing isn't set up in this copy of DocuFlow yet.")
      // Checked every time, since it can be withdrawn in Settings or on another device.
      let accepted: boolean
      try {
        accepted = await hasAcceptedAi(userId)
      } catch (error) {
        return showToast("error", toAppError(error).message)
      }
      if (accepted) queue.add(documents)
      else setAsking(documents)
    },
    [queue, userId],
  )
  const value = useMemo(() => ({ queue, process }), [queue, process])

  return (
    <ProcessingContext value={value}>
      {children}
      <AiConsentDialog
        open={asking !== null}
        onClose={() => setAsking(null)}
        onAccept={async () => {
          await setAiAccepted(userId, true)
          if (asking) queue.add(asking)
          setAsking(null)
        }}
      />
    </ProcessingContext>
  )
}
