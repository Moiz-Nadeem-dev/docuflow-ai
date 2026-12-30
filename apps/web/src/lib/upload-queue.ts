import { toAppError } from "./errors"
import type { DocumentType } from "./documents"
import type { FileCheck } from "@/validations/document.schema"

export type UploadCategory = DocumentType | "auto"
export type UploadStatus = "waiting" | "uploading" | "uploaded" | "failed" | "cancelled"

export interface UploadItem {
  /** Becomes the document's id. */
  id: string
  file: File
  /** Null when the file was refused, so it can't be retried. */
  type: string | null
  status: UploadStatus
  progress: number
  /** True once the file has arrived and its record is being written, when it's too late to cancel. */
  saving: boolean
  error: string | null
}

type Send = (item: { id: string; file: File; type: string; category: UploadCategory }, options: { onProgress: (fraction: number) => void; onSaving: () => void; signal: AbortSignal }) => Promise<void>

interface Options {
  check: (file: File) => Promise<FileCheck>
  send: Send
  onUploaded: () => void
  /** Called when everything that was started has ended. Cancelled files aren't counted. */
  onFinished: (result: { uploaded: number; failed: number }) => void
}

const PARALLEL = 3
const keyOf = (file: File) => `${file.name}|${file.size}|${file.lastModified}`

/** The list of files being uploaded. Lives outside React so uploads carry on between pages. */
export class UploadQueue {
  private items: UploadItem[] = []
  private readonly listeners = new Set<() => void>()
  private readonly pending: { id: string; category: UploadCategory }[] = []
  private readonly running = new Map<string, AbortController>()
  private result = { uploaded: 0, failed: 0 }
  private readonly options: Options

  constructor(options: Options) {
    this.options = options
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  getItems = () => this.items

  private set(items: UploadItem[]) {
    this.items = items
    for (const listener of this.listeners) listener()
  }
  private patch(id: string, changes: Partial<UploadItem>) {
    this.set(this.items.map((item) => (item.id === id ? { ...item, ...changes } : item)))
  }
  private find(id: string) {
    return this.items.find((item) => item.id === id)
  }

  /** Checks files and adds them. Returns the names left out because they're already listed. */
  add = async (files: File[]): Promise<string[]> => {
    const checked = await Promise.all(files.map(async (file) => ({ file, check: await this.options.check(file) })))
    const known = new Set(this.items.map((item) => keyOf(item.file)))
    const duplicates: string[] = []
    const added: UploadItem[] = []
    for (const { file, check } of checked) {
      if (known.has(keyOf(file))) {
        duplicates.push(file.name)
        continue
      }
      known.add(keyOf(file))
      added.push({ id: crypto.randomUUID(), file, type: check.ok ? check.type : null, status: check.ok ? "waiting" : "failed", progress: 0, saving: false, error: check.ok ? null : check.error })
    }
    if (added.length) this.set([...this.items, ...added])
    return duplicates
  }

  start = (category: UploadCategory) => {
    for (const { id, status } of this.items) if (status === "waiting" && !this.pending.some((next) => next.id === id)) this.pending.push({ id, category })
    this.pump()
  }

  retry = (id: string, category: UploadCategory) => {
    const item = this.find(id)
    if (!item?.type || (item.status !== "failed" && item.status !== "cancelled")) return
    this.patch(id, { status: "waiting", progress: 0, saving: false, error: null })
    this.pending.push({ id, category })
    this.pump()
  }

  cancel = (id: string) => {
    const item = this.find(id)
    if (!item || item.saving) return
    if (item.status === "waiting") this.patch(id, { status: "cancelled" })
    this.running.get(id)?.abort()
  }

  remove = (id: string) => {
    if (this.running.has(id)) return
    this.set(this.items.filter((item) => item.id !== id))
  }

  clearFinished = () => this.set(this.items.filter((item) => item.status === "waiting" || item.status === "uploading"))

  /** Stops everything, for example on logout. */
  stop = () => {
    this.pending.length = 0
    for (const controller of this.running.values()) controller.abort()
  }

  private pump() {
    while (this.running.size < PARALLEL) {
      const next = this.pending.shift()
      if (!next) break
      const item = this.find(next.id)
      // Removed or cancelled while waiting its turn.
      if (item?.type && item.status === "waiting" && !this.running.has(item.id)) void this.run(item, item.type, next.category)
    }
  }

  private async run({ id, file }: UploadItem, type: string, category: UploadCategory) {
    const controller = new AbortController()
    this.running.set(id, controller)
    this.patch(id, { status: "uploading", progress: 0 })
    try {
      await this.options.send(
        { id, file, type, category },
        { signal: controller.signal, onProgress: (progress) => this.patch(id, { progress }), onSaving: () => this.patch(id, { progress: 1, saving: true }) },
      )
      this.result.uploaded++
      this.patch(id, { status: "uploaded", progress: 1, saving: false })
      this.options.onUploaded()
    } catch (error) {
      const cancelled = controller.signal.aborted
      if (!cancelled) this.result.failed++
      this.patch(id, { status: cancelled ? "cancelled" : "failed", saving: false, error: cancelled ? null : toAppError(error).message })
    }
    this.running.delete(id)
    this.pump()
    if (this.running.size === 0) {
      const result = this.result
      this.result = { uploaded: 0, failed: 0 }
      if (result.uploaded || result.failed) this.options.onFinished(result)
    }
  }
}
