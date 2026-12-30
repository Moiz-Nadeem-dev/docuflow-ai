const ascii = (bytes: Uint8Array, start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end))

/** What a file really is, from its first bytes. The name and declared type prove nothing. */
export function fileTypeOf(bytes: Uint8Array): string | null {
  if (bytes[0] === 0x89 && ascii(bytes, 1, 4) === "PNG") return "image/png"
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg"
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return "image/webp"
  // The PDF header may come after some junk, and readers accept that.
  if (ascii(bytes, 0, 1024).includes("%PDF-")) return "application/pdf"
  return null
}
