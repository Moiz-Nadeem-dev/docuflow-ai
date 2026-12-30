import { describe, expect, it } from "vitest"
import { checkFile, MAX_FILE_BYTES, renameSchema, storageFileName } from "./document.schema"

const PDF = "%PDF-1.7\n"
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50])
const file = (name: string, content: BlobPart = PDF, type = "") => new File([content], name, { type })
const error = async (f: File) => {
  const result = await checkFile(f)
  return result.ok ? null : result.error
}

describe("checkFile", () => {
  it("accepts each supported type by its contents", async () => {
    expect(await checkFile(file("a.PDF", PDF, "application/pdf"))).toEqual({ ok: true, type: "application/pdf" })
    expect(await checkFile(file("a.png", PNG))).toEqual({ ok: true, type: "image/png" })
    expect(await checkFile(file("a.jpeg", JPG, "image/jpg"))).toEqual({ ok: true, type: "image/jpeg" })
    expect(await checkFile(file("a.webp", WEBP))).toEqual({ ok: true, type: "image/webp" })
    expect(await checkFile(file("late.pdf", `junk\n${PDF}`))).toMatchObject({ ok: true })
  })

  it("explains why a file is refused", async () => {
    expect(await error(file("a.docx"))).toMatch(/isn't supported/)
    expect(await error(file("noextension"))).toMatch(/isn't supported/)
    expect(await error(file("a.pdf", ""))).toMatch(/empty/)
    expect(await error(file("a.pdf", new Uint8Array(MAX_FILE_BYTES + 1)))).toMatch(/10 MB limit/)
    expect(await error(file(".pdf"))).toMatch(/name can't be used/)
    expect(await error(file("a\u202Efdp.pdf"))).toMatch(/name can't be used/)
    expect(await error(file(`${"a".repeat(256)}.pdf`))).toMatch(/too long/)
  })

  it("doesn't trust the extension or the reported type", async () => {
    expect(await error(file("program.pdf", "MZ\u0090"))).toMatch(/don't match/)
    expect(await error(file("photo.png", JPG))).toMatch(/don't match/)
    expect(await error(file("a.pdf", PDF, "text/html"))).toMatch(/don't match/)
  })
})

describe("storageFileName", () => {
  it("always matches what the storage policy allows", () => {
    const allowed = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.(pdf|png|jpg|jpeg|webp)$/
    for (const name of ["Invoice #42 (final).pdf", "فاتورة.pdf", "../../etc.png", "...a.JPG", "é à.webp", `${"x".repeat(250)}.pdf`, "-.pdf", "a. .pdf"]) expect(storageFileName(name)).toMatch(allowed)
    expect(storageFileName("Invoice #42 (final).pdf")).toBe("Invoice-42-final.pdf")
    expect(storageFileName("فاتورة.pdf")).toBe("document.pdf")
  })
})

describe("renameSchema", () => {
  it("trims, and refuses blank, long and multi-line names", () => {
    expect(renameSchema.parse({ fileName: "  March  " }).fileName).toBe("March")
    for (const fileName of ["  ", "x".repeat(256), "a\nb"]) expect(renameSchema.safeParse({ fileName }).success).toBe(false)
  })
})
