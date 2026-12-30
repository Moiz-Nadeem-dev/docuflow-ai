import { createContext, use, useSyncExternalStore } from "react"
import type { UploadQueue } from "@/lib/upload-queue"

export const UploadContext = createContext<UploadQueue | null>(null)

export function useDocumentUpload() {
  const queue = use(UploadContext)
  if (!queue) throw new Error("useDocumentUpload must be used inside UploadProvider")
  return { queue, items: useSyncExternalStore(queue.subscribe, queue.getItems) }
}
