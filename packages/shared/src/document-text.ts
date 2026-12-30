import { z } from "zod"

export const MAX_PAGES = 30
/** OCR takes several seconds a page, so scans get a lower limit. */
export const MAX_OCR_PAGES = 10
/** About 25,000 tokens. Longer documents are refused rather than quietly cut short. */
export const MAX_TEXT_CHARS = 100_000
/** Below this, Tesseract's own confidence (0-100) says the text is mostly noise. */
export const MIN_OCR_CONFIDENCE = 40

// Postgres can't store NUL, and the rest only confuse the model.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g

const pageSchema = z.strictObject({
  page: z.int().min(1).max(MAX_PAGES),
  text: z.string().max(MAX_TEXT_CHARS).transform((text) => text.replace(CONTROL_CHARACTERS, "")),
  source: z.enum(["pdf", "ocr"]),
  confidence: z.number().min(0).max(100).nullable(),
})
export type DocumentPage = z.infer<typeof pageSchema>

/** What the browser sends after reading a document. `null` reuses text saved by an earlier attempt. */
export const submissionSchema = z.strictObject({
  pages: z
    .array(pageSchema)
    .min(1)
    .max(MAX_PAGES)
    .refine((pages) => pages.every(({ page }, i) => i === 0 || page > pages[i - 1]!.page), "Pages must be in order")
    .refine((pages) => pages.reduce((sum, { text }) => sum + text.length, 0) <= MAX_TEXT_CHARS, "Too much text")
    .refine((pages) => pages.some(({ text }) => hasWords(text)), "No readable text")
    .nullable(),
})

/** Letters and digits in any script. A scan with fewer than this has nothing to extract. */
export const countWordCharacters = (text: string) => text.match(/[\p{L}\p{N}]/gu)?.length ?? 0
export const hasWords = (text: string) => countWordCharacters(text) >= 12
