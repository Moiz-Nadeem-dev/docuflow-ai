import { describe, expect, it, vi } from "vitest"
import type { DocumentPage } from "@docuflow/shared"
import { ProcessingQueue, type QueuedDocument } from "./processing-queue"

const doc = (id: string): QueuedDocument => ({ id, file_name: `${id}.pdf`, file_path: id, file_type: "application/pdf" })
const PAGES: DocumentPage[] = [{ page: 1, text: "Invoice", source: "pdf", confidence: null }]
const failure = (code: string) => Object.assign(new Error(`message ${code}`), { code })

function setup(changes: Partial<ConstructorParameters<typeof ProcessingQueue>[0]> = {}) {
  const options = {
    start: vi.fn(async (id: string) => ({ jobId: `job-${id}`, hasText: false })),
    read: vi.fn(async () => PAGES),
    report: vi.fn(async () => true),
    submit: vi.fn(async () => undefined),
    fail: vi.fn(async () => undefined),
    getJob: vi.fn(async () => ({ job_status: "completed", processing_step: "done", error_code: null as string | null }) as { job_status: string; processing_step: string; error_code: string | null } | null),
    onChanged: vi.fn(),
    onFinished: vi.fn(),
    onStopped: vi.fn(),
    pollMs: 1,
    ...changes,
  }
  return { options, queue: new ProcessingQueue(options) }
}
const settled = (queue: ProcessingQueue) => vi.waitFor(() => expect(queue.getItems()).toEqual([]))

describe("ProcessingQueue", () => {
  it("reads, submits, and reports success", async () => {
    const { queue, options } = setup()
    queue.add([doc("a")])
    await settled(queue)
    expect(options.submit).toHaveBeenCalledWith("job-a", PAGES, expect.any(AbortSignal))
    expect(options.onFinished).toHaveBeenCalledWith(doc("a"), { code: null, message: null })
  })

  it("doesn't read again when the text is already saved", async () => {
    const { queue, options } = setup({ start: async () => ({ jobId: "j", hasText: true }) })
    queue.add([doc("a")])
    await settled(queue)
    expect(options.read).not.toHaveBeenCalled()
    expect(options.submit).toHaveBeenCalledWith("j", null, expect.any(AbortSignal))
  })

  it("ignores a document that is already in the queue", async () => {
    const { queue, options } = setup()
    queue.add([doc("a")])
    queue.add([doc("a")])
    await settled(queue)
    expect(options.start).toHaveBeenCalledTimes(1)
  })

  it("reads one document at a time", async () => {
    let active = 0
    let most = 0
    const { queue } = setup({
      read: async () => {
        most = Math.max(most, ++active)
        await new Promise((resolve) => setTimeout(resolve, 5))
        active--
        return PAGES
      },
    })
    queue.add([doc("a"), doc("b"), doc("c")])
    await settled(queue)
    expect(most).toBe(1)
  })

  it("records why reading failed and carries on with the next document", async () => {
    const { queue, options } = setup({ read: vi.fn().mockRejectedValueOnce(failure("corrupted")).mockResolvedValue(PAGES) })
    queue.add([doc("a"), doc("b")])
    await settled(queue)
    expect(options.fail).toHaveBeenCalledWith("job-a", "corrupted")
    expect(options.onFinished).toHaveBeenLastCalledWith(doc("b"), { code: null, message: null })
  })

  it("stops when the next documents would fail too", async () => {
    const { queue, options } = setup({ start: vi.fn().mockRejectedValue(failure("DF011")) })
    queue.add([doc("a"), doc("b"), doc("c")])
    await settled(queue)
    expect(options.start).toHaveBeenCalledTimes(1)
    expect(options.onStopped).toHaveBeenCalledWith(2)
  })

  it("stops reading when the job was closed elsewhere, and shows the recorded reason", async () => {
    const { queue, options } = setup({ report: async () => false, getJob: async () => ({ job_status: "failed", processing_step: "reading", error_code: "interrupted" }) })
    queue.add([doc("a")])
    await settled(queue)
    expect(options.submit).not.toHaveBeenCalled()
    expect(options.onFinished).toHaveBeenCalledWith(doc("a"), { code: "interrupted", message: null })
  })

  it("keeps checking through a lost connection", async () => {
    const { queue, options } = setup({ getJob: vi.fn().mockRejectedValueOnce(failure("offline")).mockResolvedValue({ job_status: "completed", processing_step: "done", error_code: null }) })
    queue.add([doc("a")])
    await settled(queue)
    expect(options.onFinished).toHaveBeenCalledWith(doc("a"), { code: null, message: null })
  })
})
