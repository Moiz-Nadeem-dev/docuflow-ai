import { AnimatePresence, motion } from "framer-motion"
import { CircleCheck, CircleX, Clock, LoaderCircle, RotateCcw, Upload, X, type LucideIcon } from "lucide-react"
import { useEffect, useRef, useState, type DragEvent } from "react"
import { cn } from "cn"
import { Notice } from "@/components/common/notice"
import { Button } from "@/components/ui/button"
import { useDocumentUpload } from "@/contexts/upload-context"
import { TYPE_LABELS } from "@/lib/documents"
import { formatFileSize } from "@/lib/format"
import type { UploadCategory, UploadItem, UploadStatus } from "@/lib/upload-queue"
import { ACCEPT, extensionOf, fileTypeLabel, MAX_FILE_BYTES } from "@/validations/document.schema"
import { ChoiceSelect } from "./ChoiceSelect"

const STATUS: Record<UploadStatus, { icon: LucideIcon; label: string; color: string }> = {
  waiting: { icon: Clock, label: "Waiting", color: "text-muted-foreground" },
  uploading: { icon: LoaderCircle, label: "Uploading", color: "text-(--chart-1)" },
  uploaded: { icon: CircleCheck, label: "Uploaded", color: "text-[#07851a] dark:text-(--status-good)" },
  failed: { icon: CircleX, label: "Failed", color: "text-destructive" },
  cancelled: { icon: X, label: "Cancelled", color: "text-muted-foreground" },
}

const plural = (n: number) => `${n} ${n === 1 ? "document" : "documents"}`
const hasFiles = (event: { dataTransfer: DataTransfer | null }) => event.dataTransfer?.types.includes("Files") ?? false

export function DocumentUploader({ isFirst }: { isFirst: boolean }) {
  const { queue, items } = useDocumentUpload()
  // Once files are listed, they matter more than the invitation to add some.
  const large = isFirst && items.length === 0
  const input = useRef<HTMLInputElement>(null)
  const [category, setCategory] = useState<UploadCategory>("auto")
  const [dragging, setDragging] = useState(false)
  const [skipped, setSkipped] = useState<string[]>([])

  // A file dropped beside the target would otherwise replace the page.
  useEffect(() => {
    const block = (event: globalThis.DragEvent) => {
      if (hasFiles(event)) event.preventDefault()
    }
    window.addEventListener("dragover", block)
    window.addEventListener("drop", block)
    return () => {
      window.removeEventListener("dragover", block)
      window.removeEventListener("drop", block)
    }
  }, [])

  const add = async (files: File[]) => setSkipped(await queue.add(files))
  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    // Dropped folders arrive as files that can't be read; checkFile refuses them with a reason.
    void add([...event.dataTransfer.files])
  }

  const waiting = items.filter((item) => item.status === "waiting").length
  const ended = items.length - waiting - items.filter((item) => item.status === "uploading").length

  return (
    <section aria-label="Upload documents" className="space-y-3">
      <div
        onDragEnter={(event) => hasFiles(event) && setDragging(true)}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "flex items-center gap-x-5 gap-y-4 rounded-xl border-2 border-dashed bg-card/60 transition-colors",
          large ? "flex-col px-6 py-14 text-center" : "flex-col px-5 py-5 text-center sm:flex-row sm:text-left",
          dragging ? "border-ring bg-secondary" : "border-input",
        )}
      >
        <motion.span
          aria-hidden
          className={cn("grid shrink-0 place-items-center rounded-lg bg-marker text-ink", large ? "size-14" : "size-11")}
          animate={dragging ? { y: -4, rotate: -4 } : { y: 0, rotate: 0 }}
          transition={{ type: "spring", stiffness: 300, damping: 18 }}
        >
          <Upload className={large ? "size-6" : "size-5"} />
        </motion.span>
        <div>
          <p className="text-card-title">{dragging ? "Drop to add these files" : large ? "Add your first documents" : "Drop documents here"}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">PDF, PNG, JPG, or WebP, up to {MAX_FILE_BYTES / 1024 / 1024} MB each</p>
        </div>
        <Button variant={large ? "default" : "outline"} className={large ? "" : "sm:ml-auto"} onClick={() => input.current?.click()}>Browse files</Button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept={ACCEPT}
          aria-label="Choose documents"
          onChange={(event) => {
            void add([...(event.target.files ?? [])])
            // Lets the same file be picked again after it's removed.
            event.target.value = ""
          }}
        />
      </div>

      {skipped.length > 0 && (
        <Notice tone="info">
          Already in the list, so not added again: <span className="break-all">{skipped.join(", ")}</span>
        </Notice>
      )}

      {items.length > 0 && (
        <div className="rounded-xl border bg-card">
          <ul aria-label="Files to upload">
            <AnimatePresence initial={false}>
              {items.map((item) => (
                <motion.li key={item.id} className="overflow-hidden border-b" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.18 }}>
                  <Row item={item} onCancel={() => queue.cancel(item.id)} onRemove={() => queue.remove(item.id)} onRetry={() => queue.retry(item.id, category)} />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          <div className="flex flex-wrap items-center gap-3 p-3">
            {waiting > 0 && (
              <>
                <ChoiceSelect label="Category for these files" value={category} options={{ auto: "Detect automatically", ...TYPE_LABELS }} onChange={setCategory} className="w-full sm:w-52" />
                <Button onClick={() => queue.start(category)}><Upload /> Upload {plural(waiting)}</Button>
              </>
            )}
            {ended > 0 && <Button variant="ghost" className="ml-auto" onClick={() => { queue.clearFinished(); setSkipped([]) }}>Clear finished</Button>}
          </div>
        </div>
      )}
    </section>
  )
}

function Row({ item, onCancel, onRemove, onRetry }: { item: UploadItem; onCancel: () => void; onRemove: () => void; onRetry: () => void }) {
  const { icon: Icon, label, color } = STATUS[item.status]
  const { name, size } = item.file
  const percent = Math.round(item.progress * 100)
  const canRetry = item.type !== null && (item.status === "failed" || item.status === "cancelled")
  return (
    <div className="flex items-center gap-3 px-4 py-3 text-sm">
      <Icon className={cn("size-4.5 shrink-0", color, item.status === "uploading" && "animate-spin")} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium" title={name}>{name}</p>
        <p className="text-muted-foreground">
          {item.type ? fileTypeLabel(item.type) : extensionOf(name).toUpperCase() || "Unknown type"}, {formatFileSize(size)}
          <span role="status" className="before:content-['_·_']">{item.saving ? "Saving" : item.status === "uploading" ? `${label} ${percent}%` : label}</span>
        </p>
        {item.error && <p className="mt-0.5 text-destructive">{item.error}</p>}
        {item.status === "uploading" && (
          <div role="progressbar" aria-label={`Uploading ${name}`} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-(--chart-1) transition-[width] duration-200" style={{ width: `${percent}%` }} />
          </div>
        )}
      </div>
      {canRetry && <Button variant="outline" size="sm" onClick={onRetry} aria-label={`Try ${name} again`}><RotateCcw /> Retry</Button>}
      {item.status === "uploading" ? (
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={item.saving} aria-label={`Cancel ${name}`}>Cancel</Button>
      ) : (
        <Button variant="ghost" size="icon-sm" onClick={onRemove} aria-label={`Remove ${name} from the list`}><X /></Button>
      )}
    </div>
  )
}
