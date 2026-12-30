import { countWordCharacters, hasWords, MAX_OCR_PAGES, MAX_PAGES, MAX_TEXT_CHARS, MIN_OCR_CONFIDENCE, type DocumentPage, type ProcessingError } from "@docuflow/shared"
import type { PDFDocumentProxy } from "pdfjs-dist"
import type { Worker as OcrWorker } from "tesseract.js"
import { boostContrast, layOutText, type TextPiece } from "./text-layout"

export class ReadError extends Error {
  readonly code: ProcessingError
  constructor(code: ProcessingError) {
    super(code)
    this.code = code
  }
}

export interface ReadProgress {
  step: "reading" | "ocr"
  page: number
  pages: number
}

interface Options {
  signal: AbortSignal
  onProgress: (progress: ReadProgress) => void
}

/** Large enough for small print, small enough for a phone's memory. */
const OCR_LONG_SIDE = 2600
/** Pages with less than this are treated as scans, since many carry only a stamped page number as text. */
const MIN_PAGE_CHARACTERS = 20

/**
 * Turns a document into text, page by page. PDF pages with real text are read
 * directly, which is exact. Scanned pages and images go through OCR on this device,
 * so the file itself is never sent to an AI service.
 */
export async function readDocument(file: Blob, options: Options): Promise<DocumentPage[]> {
  const ocr = new Ocr()
  try {
    const pages = file.type === "application/pdf" ? await readPdf(file, ocr, options) : [await readImage(file, ocr, options)]
    if (pages.reduce((sum, page) => sum + page.text.length, 0) > MAX_TEXT_CHARS) throw new ReadError("too_long")
    return pages
  } finally {
    await ocr.close()
  }
}

async function readPdf(file: Blob, ocr: Ocr, { signal, onProgress }: Options): Promise<DocumentPage[]> {
  // The PDF library is large, so it loads only when needed.
  const { pdfjs, PDF_OPTIONS } = await import("./pdf")
  const task = pdfjs.getDocument({ ...PDF_OPTIONS, data: new Uint8Array(await file.arrayBuffer()) })
  let pdf: PDFDocumentProxy
  try {
    pdf = await task.promise
  } catch (error) {
    throw new ReadError(error instanceof Error && error.name === "PasswordException" ? "password_protected" : "corrupted")
  }
  try {
    if (pdf.numPages === 0) throw new ReadError("empty")
    if (pdf.numPages > MAX_PAGES) throw new ReadError("too_many_pages")

    const pages: DocumentPage[] = []
    const scans: number[] = []
    for (let n = 1; n <= pdf.numPages; n++) {
      signal.throwIfAborted()
      onProgress({ step: "reading", page: n, pages: pdf.numPages })
      const page = await pdf.getPage(n).catch(() => { throw new ReadError("corrupted") })
      const { items } = await page.getTextContent()
      const text = layOutText(items.filter((item) => "str" in item) as TextPiece[])
      pages.push({ page: n, text, source: "pdf", confidence: null })
      if (countWordCharacters(text) < MIN_PAGE_CHARACTERS) scans.push(n)
    }

    let blank = 0
    let unread = 0
    const pictures: number[] = []
    // Blank pages don't count towards the OCR limit, so find them first.
    for (const n of scans) {
      signal.throwIfAborted()
      if (await isBlank(pdf, n)) blank++
      else pictures.push(n)
    }
    if (pictures.length > MAX_OCR_PAGES) throw new ReadError("too_many_pages")
    for (const [i, n] of pictures.entries()) {
      signal.throwIfAborted()
      onProgress({ step: "ocr", page: i + 1, pages: pictures.length })
      const canvas = await render(pdf, n, OCR_LONG_SIDE)
      const result = await ocr.read(canvas)
      const direct = pages[n - 1]!
      if (result && countWordCharacters(result.text) >= countWordCharacters(direct.text)) pages[n - 1] = { page: n, text: result.text, source: "ocr", confidence: result.confidence }
      else if (!direct.text) unread++
    }

    if (!pages.some(({ text }) => hasWords(text))) throw new ReadError(blank === pdf.numPages && !unread ? "empty" : "unreadable")
    return pages
  } finally {
    await task.destroy()
  }
}

async function render(pdf: PDFDocumentProxy, pageNumber: number, longSide: number): Promise<HTMLCanvasElement> {
  const page = await pdf.getPage(pageNumber)
  const size = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: longSide / Math.max(size.width, size.height) })
  const canvas = document.createElement("canvas")
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  await page.render({ canvas, viewport }).promise
  page.cleanup()
  return canvas
}

async function isBlank(pdf: PDFDocumentProxy, pageNumber: number): Promise<boolean> {
  const canvas = await render(pdf, pageNumber, 600)
  return !boostContrast(pixelsOf(canvas).data)
}

async function readImage(file: Blob, ocr: Ocr, { signal, onProgress }: Options): Promise<DocumentPage> {
  onProgress({ step: "reading", page: 1, pages: 1 })
  // Applies the rotation phones store beside the picture.
  const image = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => { throw new ReadError("corrupted") })
  signal.throwIfAborted()
  const longSide = Math.max(image.width, image.height)
  // Small print needs more pixels to be recognized. Beyond double size it only gets blurrier.
  const scale = Math.min(OCR_LONG_SIDE / longSide, 2)
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  const context = canvas.getContext("2d")!
  // Transparent areas would otherwise turn black.
  context.fillStyle = "#fff"
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()

  onProgress({ step: "ocr", page: 1, pages: 1 })
  const result = await ocr.read(canvas)
  if (!result || !hasWords(result.text)) throw new ReadError("unreadable")
  return { page: 1, text: result.text, source: "ocr", confidence: result.confidence }
}

const pixelsOf = (canvas: HTMLCanvasElement) => canvas.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height)

async function startOcr(): Promise<OcrWorker> {
  const { createWorker, PSM } = await import("tesseract.js")
  // 1: the LSTM engine only, which is what the served files support.
  const worker = await createWorker("eng", 1, { workerPath: "/ocr/worker.min.js", corePath: "/ocr", langPath: "/ocr", workerBlobURL: false, errorHandler: () => undefined })
  // The default expects one block of even text and skips large headings. This keeps them, and keeps table rows together.
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_COLUMN })
  return worker
}

/** Tesseract, started on first use. Every file it needs is served by this site, so nothing goes to a CDN. */
class Ocr {
  private worker: Promise<OcrWorker> | null = null

  /** Null when there is nothing legible. */
  async read(canvas: HTMLCanvasElement): Promise<{ text: string; confidence: number } | null> {
    const pixels = pixelsOf(canvas)
    if (!boostContrast(pixels.data)) return null
    canvas.getContext("2d")!.putImageData(pixels, 0, 0)
    try {
      this.worker ??= startOcr()
      const { data } = await (await this.worker).recognize(canvas, { rotateAuto: true })
      return data.confidence < MIN_OCR_CONFIDENCE ? null : { text: data.text.trim(), confidence: Math.round(data.confidence) }
    } catch {
      throw new ReadError("ocr_failed")
    }
  }

  async close() {
    await this.worker?.then((worker) => worker.terminate()).catch(() => undefined)
  }
}
