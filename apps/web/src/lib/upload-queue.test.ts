import { expect, it, vi } from "vitest"
import { AppError } from "./errors"
import { UploadQueue } from "./upload-queue"

const file = (name: string) => new File(["x"], name, { lastModified: 1 })

function setup() {
  const sends = new Map<string, { resolve: () => void; reject: (e: unknown) => void; saving: () => void; id: string }>()
  const onFinished = vi.fn()
  const queue = new UploadQueue({
    check: async (f) => (f.name.endsWith(".exe") ? { ok: false, error: "no" } : { ok: true, type: "application/pdf" }),
    send: ({ id, file }, { signal, onSaving }) =>
      new Promise<void>((resolve, reject) => {
        sends.set(file.name, { resolve, reject, saving: onSaving, id })
        signal.addEventListener("abort", () => reject(new DOMException("x", "AbortError")))
      }),
    onUploaded: vi.fn(),
    onFinished,
  })
  const statuses = () => queue.getItems().map((i) => i.status)
  const idOf = (name: string) => queue.getItems().find((i) => i.file.name === name)!.id
  return { queue, sends, statuses, idOf, onFinished }
}
const settle = () => new Promise((r) => setTimeout(r))

it("reports duplicates and refused files instead of dropping them silently", async () => {
  const { queue, statuses } = setup()
  expect(await queue.add([file("a"), file("a"), file("b.exe")])).toEqual(["a"])
  expect(await queue.add([file("a")])).toEqual(["a"])
  expect(statuses()).toEqual(["waiting", "failed"])
})

it("sends three at a time and reports once at the end", async () => {
  const { queue, sends, statuses, onFinished } = setup()
  await queue.add(["1", "2", "3", "4"].map(file))
  queue.start("general")
  queue.start("general")
  expect(statuses()).toEqual(["uploading", "uploading", "uploading", "waiting"])
  sends.get("1")!.resolve()
  await settle()
  expect(statuses()).toEqual(["uploaded", "uploading", "uploading", "uploading"])
  sends.get("2")!.reject(new AppError("Nope"))
  sends.get("3")!.resolve()
  sends.get("4")!.resolve()
  await settle()
  expect(onFinished.mock.calls).toEqual([[{ uploaded: 3, failed: 1 }]])
  expect(queue.getItems()[1]?.error).toBe("Nope")
})

it("retries with the same document id", async () => {
  const { queue, sends, statuses, idOf } = setup()
  await queue.add([file("a")])
  queue.start("general")
  const first = sends.get("a")!
  first.reject(new AppError("x"))
  await settle()
  queue.retry(idOf("a"), "general")
  expect(sends.get("a")!.id).toBe(first.id)
  sends.get("a")!.resolve()
  await settle()
  expect(statuses()).toEqual(["uploaded"])
})

it("cancels waiting and running files, but not one being saved", async () => {
  const { queue, sends, statuses, idOf, onFinished } = setup()
  await queue.add(["1", "2", "3", "4"].map(file))
  queue.start("general")
  sends.get("2")!.saving()
  for (const name of ["1", "2", "4"]) queue.cancel(idOf(name))
  await settle()
  expect(statuses()).toEqual(["cancelled", "uploading", "uploading", "cancelled"])
  sends.get("2")!.resolve()
  sends.get("3")!.resolve()
  await settle()
  expect(onFinished.mock.calls).toEqual([[{ uploaded: 2, failed: 0 }]])
})
