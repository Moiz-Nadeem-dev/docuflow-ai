import type { DocumentPage } from "@docuflow/shared"
import type { ReadProgress } from "./document-reader"

export interface ProcessingItem {
  documentId: string
  name: string
  /** What is known to be happening now. "queued" means waiting for another document to be read. */
  step: "queued" | "starting" | "reading" | "ocr" | "waiting_for_ai" | "analyzing"
  page: number
  pages: number
}

export interface QueuedDocument {
  id: string
  file_name: string
  file_path: string
  file_type: string
}

interface JobState {
  job_status: string
  processing_step: string
  error_code: string | null
}

interface Options {
  start: (documentId: string) => Promise<{ jobId: string; hasText: boolean }>
  read: (document: QueuedDocument, options: { signal: AbortSignal; onProgress: (progress: ReadProgress) => void }) => Promise<DocumentPage[]>
  report: (jobId: string, step: "reading" | "ocr") => Promise<boolean>
  submit: (jobId: string, pages: DocumentPage[] | null, signal: AbortSignal) => Promise<void>
  fail: (jobId: string, code: string) => Promise<void>
  getJob: (jobId: string) => Promise<JobState | null>
  /** Something about a document changed in the database. */
  onChanged: () => void
  /** `code` is null on success. `message` is set when the job couldn't even start. */
  onFinished: (document: QueuedDocument, result: { code: string | null; message: string | null }) => void
  /** Called with how many waiting documents were dropped, because the next ones would fail too. */
  onStopped: (dropped: number) => void
  pollMs?: number
  heartbeatMs?: number
}

const codeOf = (error: unknown) => (typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : "unknown")
/** Starting more documents after one of these would only waste attempts. */
const STOPS_THE_QUEUE = new Set(["quota_exceeded", "ai_not_configured", "api_unavailable", "DF011", "DF012", "offline", "session_expired"])

/**
 * Reads documents one at a time, since OCR uses a whole processor core, then follows
 * each one until the AI step has finished. Lives outside React so it carries on between pages.
 */
export class ProcessingQueue {
  private items: ProcessingItem[] = []
  private waiting: QueuedDocument[] = []
  private reading = false
  private stopped = new AbortController()
  private readonly listeners = new Set<() => void>()
  private readonly options: Options

  constructor(options: Options) {
    this.options = options
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  getItems = () => this.items

  private set(items: ProcessingItem[]) {
    this.items = items
    for (const listener of this.listeners) listener()
  }
  private patch(documentId: string, changes: Partial<ProcessingItem>) {
    this.set(this.items.map((item) => (item.documentId === documentId ? { ...item, ...changes } : item)))
  }
  private remove(documentId: string) {
    this.set(this.items.filter((item) => item.documentId !== documentId))
  }

  add = (documents: QueuedDocument[]) => {
    const added = documents.filter(({ id }) => !this.items.some((item) => item.documentId === id))
    this.waiting.push(...added)
    this.set([...this.items, ...added.map(({ id, file_name }) => ({ documentId: id, name: file_name, step: "queued" as const, page: 0, pages: 0 }))])
    void this.pump()
  }

  /** Stops reading, for example on logout. Jobs already with the server carry on there. */
  stop = () => {
    this.stopped.abort()
    this.waiting = []
    this.set([])
    // Ready for use again if the owner is mounted a second time.
    this.stopped = new AbortController()
  }

  private async pump() {
    if (this.reading) return
    this.reading = true
    for (let next = this.waiting.shift(); next; next = this.waiting.shift()) await this.prepare(next)
    this.reading = false
  }

  private finish(document: QueuedDocument, code: string | null, message: string | null = null) {
    this.remove(document.id)
    this.options.onChanged()
    this.options.onFinished(document, { code, message })
    if (code && STOPS_THE_QUEUE.has(code) && this.waiting.length) {
      const dropped = this.waiting
      this.waiting = []
      this.set(this.items.filter((item) => !dropped.some(({ id }) => id === item.documentId)))
      this.options.onStopped(dropped.length)
    }
  }

  /** Starts a job, reads the document and submits its text. */
  private async prepare(document: QueuedDocument) {
    const { signal } = this.stopped
    this.patch(document.id, { step: "starting" })
    let job: { jobId: string; hasText: boolean }
    try {
      job = await this.options.start(document.id)
    } catch (error) {
      if (!signal.aborted) this.finish(document, codeOf(error), error instanceof Error ? error.message : null)
      return
    }
    if (signal.aborted) return
    this.options.onChanged()

    const { jobId } = job
    const reading = new AbortController()
    const cancel = () => reading.abort()
    signal.addEventListener("abort", cancel)
    let step: "reading" | "ocr" = "reading"
    // Tells the server the tab is alive, and stops the work if the job was closed elsewhere.
    const report = () => this.options.report(jobId, step).then((active) => active || reading.abort(), () => undefined)
    const heartbeat = setInterval(() => void report(), this.options.heartbeatMs ?? 20_000)
    try {
      let pages: DocumentPage[] | null = null
      if (!job.hasText) {
        await report()
        reading.signal.throwIfAborted()
        pages = await this.options.read(document, {
          signal: reading.signal,
          onProgress: (progress) => {
            this.patch(document.id, progress)
            if (progress.step !== step) {
              step = progress.step
              void report()
            }
          },
        })
      }
      reading.signal.throwIfAborted()
      clearInterval(heartbeat)
      await this.options.submit(jobId, pages, reading.signal)
      this.patch(document.id, { step: "waiting_for_ai", page: 0, pages: 0 })
      this.options.onChanged()
      void this.follow(document, jobId, signal)
    } catch (error) {
      if (signal.aborted) return
      const code = codeOf(error)
      // Closed by the server, which recorded why. Following it picks up the reason.
      if (code === "job_closed" || reading.signal.aborted) return void this.follow(document, jobId, signal)
      await this.options.fail(jobId, code).catch(() => this.options.fail(jobId, "interrupted").catch(() => undefined))
      this.finish(document, code)
    } finally {
      clearInterval(heartbeat)
      signal.removeEventListener("abort", cancel)
    }
  }

  /** Checks on the job until it ends. A failed check is just tried again. */
  private async follow(document: QueuedDocument, jobId: string, signal: AbortSignal) {
    while (!signal.aborted) {
      const job = await this.options.getJob(jobId).catch(() => undefined)
      if (signal.aborted) return
      // Null: the document was deleted meanwhile.
      if (job === null) return this.remove(document.id)
      if (job?.job_status === "completed") return this.finish(document, null)
      if (job?.job_status === "failed") return this.finish(document, job.error_code ?? "unknown")
      if (job && (job.processing_step === "waiting_for_ai" || job.processing_step === "analyzing")) this.patch(document.id, { step: job.processing_step })
      await new Promise((resolve) => setTimeout(resolve, this.options.pollMs ?? 2_500))
    }
  }
}
