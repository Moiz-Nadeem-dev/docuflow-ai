/** The parts of a pdf.js text item that matter here. */
export interface TextPiece {
  str: string
  width: number
  height: number
  /** Position on the page: [.., .., .., .., x, y], with y counted from the bottom. */
  transform: number[]
}

/**
 * Rebuilds lines from a PDF's loose pieces of text, top to bottom and left to right.
 * PDFs store text in any order, and a table read out of order would pair the wrong
 * amounts with the wrong items. Wide gaps become tabs, so columns stay apart.
 */
export function layOutText(pieces: TextPiece[]): string {
  const placed = pieces
    .filter(({ str }) => str.trim())
    .map(({ str, width, height, transform }) => ({ str, x: transform[4] ?? 0, y: transform[5] ?? 0, width, height: height || Math.abs(transform[3] ?? 0) || 10 }))
    .sort((a, b) => b.y - a.y)

  const lines: (typeof placed)[] = []
  for (const piece of placed) {
    const line = lines.at(-1)
    if (line && Math.abs(line[0]!.y - piece.y) <= Math.min(line[0]!.height, piece.height) * 0.5) line.push(piece)
    else lines.push([piece])
  }
  return lines
    .map((line) => {
      let text = ""
      let end: number | null = null
      for (const { str, x, width, height } of line.sort((a, b) => a.x - b.x)) {
        const gap: number = end === null ? 0 : x - end
        text += (gap > height * 1.5 ? "\t" : gap > height * 0.15 && !text.endsWith(" ") && !str.startsWith(" ") ? " " : "") + str
        end = x + width
      }
      return text.trimEnd()
    })
    .join("\n")
}

/**
 * Stretches a scan's greys to the full black-to-white range, in place, which helps with
 * faded or badly lit photos. The darkest and lightest 1% are ignored, so one speck
 * can't decide the range. Returns false when the image is a single flat color.
 */
export function boostContrast(pixels: Uint8ClampedArray): boolean {
  const histogram = new Uint32Array(256)
  for (let i = 0; i < pixels.length; i += 4) {
    const grey = Math.round(0.299 * pixels[i]! + 0.587 * pixels[i + 1]! + 0.114 * pixels[i + 2]!)
    pixels[i] = grey
    histogram[grey]!++
  }
  const total = pixels.length / 4
  const first = histogram.findIndex((count) => count > 0)
  const last = histogram.findLastIndex((count) => count > 0)
  if (last - first < 12) return false

  const at = (share: number) => {
    let seen = 0
    return histogram.findIndex((count) => (seen += count) > total * share)
  }
  let [low, high] = [at(0.01), at(0.99)]
  // Mostly blank pages: the 1% cut can swallow all the text.
  if (high - low < 12) [low, high] = [first, last]
  for (let i = 0; i < pixels.length; i += 4) {
    const value = ((pixels[i]! - low) * 255) / (high - low)
    pixels[i] = pixels[i + 1] = pixels[i + 2] = value
    pixels[i + 3] = 255
  }
  return true
}
