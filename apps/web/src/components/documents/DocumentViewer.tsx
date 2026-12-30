import { ChevronLeft, ChevronRight, Download, LoaderCircle, Minus, Plus } from "lucide-react"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { Document, Page } from "react-pdf"
import "react-pdf/dist/Page/TextLayer.css"
import { Notice } from "@/components/common/notice"
import { Button } from "@/components/ui/button"
import { toAppError } from "@/lib/errors"
import { PDF_OPTIONS } from "@/lib/pdf"
import { fetchFile, isAbort } from "@/services/storage.service"
import type { StoredDocument } from "@/types/document.types"

const DAMAGED_PDF = "This PDF couldn't be shown. It may be damaged. You can still download it."
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3]

interface Props {
  document: Pick<StoredDocument, "file_name" | "file_path" | "file_type">
  onDownload: () => void
}

/** Shows a PDF or image with paging and zoom. Fills its parent, which sets the height. */
export default function DocumentViewer({ document, onDownload }: Props) {
  const [file, setFile] = useState<Blob | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(0)
  const isPdf = document.file_type === "application/pdf"

  // The link is used at once and thrown away, so it can't expire while the preview is open.
  useEffect(() => {
    const controller = new AbortController()
    fetchFile(document.file_path, document.file_type, controller.signal).then(
      (blob) => !controller.signal.aborted && setFile(blob),
      (reason: unknown) => !isAbort(reason) && !controller.signal.aborted && setError(toAppError(reason).message),
    )
    return () => controller.abort()
  }, [document.file_path, document.file_type, attempt])

  const step = (by: 1 | -1) => setZoom((current) => ZOOMS[ZOOMS.indexOf(current) + by] ?? current)
  const turn = (by: 1 | -1) => setPage((current) => Math.min(Math.max(1, current + by), pages))

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" || event.key === "PageUp") turn(-1)
        if (event.key === "ArrowRight" || event.key === "PageDown") turn(1)
      }}
    >
        <Stage>
          {(width) =>
            error ? (
              <Notice tone="error" className="mx-auto mt-10 max-w-md">
                {error} <button type="button" className="font-medium underline underline-offset-2" onClick={() => { setError(null); setFile(null); setAttempt((n) => n + 1) }}>Try again</button>
              </Notice>
            ) : !file ? (
              <Loading />
            ) : isPdf ? (
              <Document
                // Without this, a damaged file throws through React and replaces the whole page.
                suspense={false}
                file={file}
                options={PDF_OPTIONS}
                className="mx-auto w-fit"
                loading={<Loading />}
                onLoadSuccess={({ numPages }) => setPages(numPages)}
                onLoadError={() => setError(DAMAGED_PDF)}
                onPassword={() => setError("This PDF is protected by a password, so it can't be shown here. Download it to open it with the password.")}
              >
                {/* Links and forms inside documents are left out: the files aren't ours to trust. */}
                <Page suspense={false} pageNumber={page} width={Math.min(width, 860) * zoom} renderAnnotationLayer={false} onLoadError={() => setError(DAMAGED_PDF)} loading={<Loading />} className="overflow-hidden rounded-sm shadow-md" />
              </Document>
            ) : (
              <ImageView file={file} name={document.file_name} zoom={zoom} onError={() => setError("This image couldn't be shown. It may be damaged. You can still download it.")} />
            )
          }
        </Stage>
        <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 border-t px-4 py-3 text-sm">
          {isPdf && pages > 0 && (
            <div className="flex items-center gap-1.5">
              <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={page <= 1} onClick={() => turn(-1)}><ChevronLeft /></Button>
              <span role="status" className="min-w-24 text-center tabular-nums">Page {page} of {pages}</span>
              <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={page >= pages} onClick={() => turn(1)}><ChevronRight /></Button>
            </div>
          )}
          <div className="flex items-center gap-1.5">
            <Button variant="outline" size="icon-sm" aria-label="Zoom out" disabled={!file || zoom === ZOOMS[0]} onClick={() => step(-1)}><Minus /></Button>
            <button type="button" className="min-w-14 rounded-md py-1 text-center tabular-nums hover:bg-accent" aria-label={`Zoom ${zoom * 100}%, reset`} onClick={() => setZoom(1)}>{zoom * 100}%</button>
            <Button variant="outline" size="icon-sm" aria-label="Zoom in" disabled={!file || zoom === ZOOMS.at(-1)} onClick={() => step(1)}><Plus /></Button>
          </div>
          <Button variant="outline" size="sm" onClick={onDownload}><Download /> Download</Button>
        </div>
    </div>
  )
}

/** The scrolling area. Measures itself so a page fits its width at 100%. */
function Stage({ children }: { children: (width: number) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => entry && setWidth(Math.floor(entry.contentRect.width)))
    if (ref.current) observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  // tabIndex lets keyboard users scroll it.
  return <div ref={ref} tabIndex={0} role="region" aria-label="Document" className="min-h-0 flex-1 overflow-auto bg-muted p-4 [scrollbar-gutter:stable] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">{width > 0 && children(width)}</div>
}

function ImageView({ file, name, zoom, onError }: { file: Blob; name: string; zoom: number; onError: () => void }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    const next = URL.createObjectURL(file)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the URL must be created and revoked together
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file])
  if (!url) return <Loading />
  return (
    <div className="grid h-full min-w-full grid-rows-[minmax(0,1fr)] place-items-center" style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}>
      <img src={url} alt={name} onError={onError} className="max-h-full max-w-full rounded-sm object-contain shadow-md" style={zoom > 1 ? { width: "100%", height: "100%", boxShadow: "none" } : undefined} />
    </div>
  )
}

const Loading = () => <p role="status" className="flex items-center justify-center gap-2 py-20 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" aria-hidden /> Opening document</p>
