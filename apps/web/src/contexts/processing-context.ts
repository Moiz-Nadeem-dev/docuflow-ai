import { createContext, use, useSyncExternalStore } from "react"
import type { ProcessingQueue, QueuedDocument } from "@/lib/processing-queue"

export interface ProcessingValue {
  queue: ProcessingQueue
  /** Processes documents, asking for consent first if it hasn't been given. */
  process: (documents: QueuedDocument[]) => Promise<void>
}
export const ProcessingContext = createContext<ProcessingValue | null>(null)

export function useProcessing() {
  const value = use(ProcessingContext)
  if (!value) throw new Error("useProcessing must be used inside ProcessingProvider")
  return { process: value.process, items: useSyncExternalStore(value.queue.subscribe, value.queue.getItems) }
}
