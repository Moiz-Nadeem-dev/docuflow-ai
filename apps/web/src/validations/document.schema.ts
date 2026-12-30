import { z } from "zod"

/** The storage bucket enforces the same limit. Change both together (see supabase/migrations). */
export const MAX_FILE_BYTES = 10 * 1024 * 1024

const FILE_KINDS = {
  "application/pdf": { label: "PDF", extensions: ["pdf"], aliases: ["application/x-pdf"] },
  "image/png": { label: "PNG", extensions: ["png"], aliases: [] },
  "image/jpeg": { label: "JPG", extensions: ["jpg", "jpeg"], aliases: ["image/jpg", "image/pjpeg"] },
  "image/webp": { label: "WebP", extensions: ["webp"], aliases: [] },
} as const satisfies Record<string, { label: string; extensions: readonly string[]; aliases: readonly string[] }>
export type FileMime = keyof typeof FILE_KINDS

export const ACCEPT = Object.entries(FILE_KINDS).flatMap(([mime, { extensions }]) => [mime, ...extensions.map((e) => `.${e}`)]).join(",")
export const fileTypeLabel = (mime: string) => (Object.hasOwn(FILE_KINDS, mime) ? FILE_KINDS[mime as FileMime].label : "File")

const UNSUPPORTED = "This file type isn't supported. Use PDF, PNG, JPG, or WebP."
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/

export const extensionOf = (name: string) => /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? ""

/** Identifies a file by its first bytes, because names and reported types are easy to get wrong or fake. */
export function detectFileType(bytes: Uint8Array): FileMime | null {
  const starts = (signature: number[], at = 0) => signature.every((byte, i) => bytes[at + i] === byte)
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png"
  if (starts([0xff, 0xd8, 0xff])) return "image/jpeg"
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp"
  // Readers accept a PDF whose header comes slightly late, so look through the first kilobyte.
  for (let i = 0; i <= Math.min(bytes.length, 1024) - 5; i++) if (starts([0x25, 0x50, 0x44, 0x46, 0x2d], i)) return "application/pdf"
  return null
}

export type FileCheck = { ok: true; type: FileMime } | { ok: false; error: string }

export async function checkFile(file: File): Promise<FileCheck> {
  const reject = (error: string): FileCheck => ({ ok: false, error })
  const base = file.name.replace(/\.[^.]*$/, "")
  if (!base.trim() || CONTROL.test(file.name) || /[\\/]/.test(file.name)) return reject("This file name can't be used. Rename the file and try again.")
  if (file.name.length > 255) return reject("This file name is too long. Use 255 characters or fewer.")
  const extension = extensionOf(file.name)
  if (!Object.values(FILE_KINDS).some(({ extensions }) => (extensions as readonly string[]).includes(extension))) return reject(UNSUPPORTED)
  if (file.size === 0) return reject("This file is empty.")
  if (file.size > MAX_FILE_BYTES) return reject(`This file is over the ${MAX_FILE_BYTES / 1024 / 1024} MB limit.`)

  let type: FileMime | null
  try {
    type = detectFileType(new Uint8Array(await file.slice(0, 1024).arrayBuffer()))
  } catch {
    return reject("This file couldn't be read. Check that it still exists and isn't open elsewhere.")
  }
  const kind = type && FILE_KINDS[type]
  const mismatch = "This file's contents don't match its type. It may be damaged or renamed."
  if (!type || !kind) return reject(mismatch)
  if (!(kind.extensions as readonly string[]).includes(extension)) return reject(mismatch)
  if (file.type && file.type !== type && !(kind.aliases as readonly string[]).includes(file.type)) return reject(mismatch)
  return { ok: true, type }
}

/** The name used in storage. The person's own file name is kept in the database. */
export function storageFileName(name: string): string {
  const base = name
    .replace(/\.[^.]*$/, "")
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[^A-Za-z0-9]+/, "")
    .slice(0, 80)
    .replace(/[-.]+$/, "")
  return `${base || "document"}.${extensionOf(name)}`
}

export const renameSchema = z.object({
  fileName: z
    .string()
    .trim()
    .min(1, "Enter a name.")
    .max(255, "Use 255 characters or fewer.")
    .refine((value) => !CONTROL.test(value), "Remove line breaks and hidden characters."),
})
export type RenameValues = z.infer<typeof renameSchema>
