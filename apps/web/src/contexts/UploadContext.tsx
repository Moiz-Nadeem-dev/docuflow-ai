import { useEffect, useState, type ReactNode } from "react"
import { useAccount } from "@/hooks/useAuth"
import { notifyDocumentsChanged } from "@/lib/document-events"
import { showToast } from "@/lib/toast"
import { UploadQueue } from "@/lib/upload-queue"
import { uploadDocument } from "@/services/document.service"
import { checkFile } from "@/validations/document.schema"
import { UploadContext } from "./upload-context"

const count = (n: number) => `${n} ${n === 1 ? "document" : "documents"}`

/** Sits above the app's pages, so uploads continue while the user moves around. */
export function UploadProvider({ children }: { children: ReactNode }) {
  const { profile, organization } = useAccount()
  // A new user or organization gets a new queue, so files can't land in the wrong place.
  return <Provider key={`${organization.id}/${profile.id}`} organizationId={organization.id} userId={profile.id}>{children}</Provider>
}

function Provider({ organizationId, userId, children }: { organizationId: string; userId: string; children: ReactNode }) {
  const [queue] = useState(
    () =>
      new UploadQueue({
        check: checkFile,
        send: (item, options) => uploadDocument({ ...item, organizationId, userId }, options),
        onUploaded: notifyDocumentsChanged,
        onFinished: ({ uploaded, failed }) => {
          if (uploaded) showToast("success", `${count(uploaded)} uploaded.`)
          if (failed) showToast("error", `${count(failed)} couldn't be uploaded. Open Documents to see why and try again.`)
        },
      }),
  )

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (queue.getItems().some((item) => item.status === "uploading")) event.preventDefault()
    }
    window.addEventListener("beforeunload", warn)
    return () => {
      window.removeEventListener("beforeunload", warn)
      queue.stop()
    }
  }, [queue])

  return <UploadContext value={queue}>{children}</UploadContext>
}
