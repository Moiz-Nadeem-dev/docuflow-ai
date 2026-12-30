/**
 * The small part of Markdown the assistant writes. The result is data, not HTML, so nothing
 * in an answer can become markup. Links work only as [label](#n), a record we looked up.
 */
export type Inline = { type: "text" | "strong" | "em" | "code"; text: string } | { type: "record"; ref: number; text: string }
export type Block =
  | { type: "heading"; content: Inline[] }
  | { type: "paragraph"; content: Inline[] }
  | { type: "list"; ordered: boolean; items: Inline[][] }
  | { type: "table"; head: Inline[][]; rows: Inline[][][] }

const INLINE = /\\([\\|[\]*_`])|!?\[((?:\\.|[^\]\\])*)\]\(([^)\s]*)\)|\*\*(.+?)\*\*|`([^`]+)`|(?<![\w*])\*([^*\s](?:[^*]*[^*\s])?)\*(?![\w*])/g
const unescape = (text: string) => text.replace(/\\([\\|[\]*_`])/g, "$1")

export function parseInline(source: string): Inline[] {
  const parts: Inline[] = []
  const push = (part: Inline) => {
    const last = parts.at(-1)
    if (part.type === "text" && last?.type === "text") last.text += part.text
    else if (part.text) parts.push(part)
  }
  let end = 0
  for (const match of source.matchAll(INLINE)) {
    push({ type: "text", text: source.slice(end, match.index) })
    end = match.index + match[0].length
    const [, escaped, label, target, strong, code, em] = match
    if (escaped !== undefined) push({ type: "text", text: escaped })
    else if (label !== undefined) {
      const ref = /^#(\d{1,4})$/.exec(target ?? "")?.[1]
      // Any other link, or an image, is shown as its label only.
      push(ref ? { type: "record", ref: Number(ref), text: unescape(label).replaceAll("**", "") } : { type: "text", text: unescape(label) })
    } else if (strong !== undefined) {
      const inner = parseInline(strong)
      for (const part of inner) push(part.type === "text" ? { type: "strong", text: part.text } : part)
    } else if (code !== undefined) push({ type: "code", text: code })
    else push({ type: "em", text: unescape(em!) })
  }
  push({ type: "text", text: source.slice(end) })
  return parts
}

const isRule = (line: string | undefined) => line !== undefined && line.includes("-") && /^\s*\|?(?:\s*:?-+:?\s*\|)*\s*(?::?-+:?)?\s*$/.test(line) && line.includes("|")
const cellsOf = (line: string) => line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((cell) => parseInline(cell.trim()))
const ITEM = /^\s*(?:([-*+])|(\d{1,3})[.)])\s+(.*)$/

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n")
  const blocks: Block[] = []
  for (let i = 0; i < lines.length; ) {
    const line = lines[i]!
    if (!line.trim()) i++
    else if (line.includes("|") && isRule(lines[i + 1])) {
      const head = cellsOf(line)
      const rows: Inline[][][] = []
      for (i += 2; i < lines.length && lines[i]!.includes("|"); i++) {
        const cells = cellsOf(lines[i]!)
        rows.push(head.map((_, n) => cells[n] ?? []))
      }
      blocks.push({ type: "table", head, rows })
    } else if (ITEM.test(line)) {
      const ordered = ITEM.exec(line)![2] !== undefined
      const items: Inline[][] = []
      for (let match = ITEM.exec(line); match && (match[2] !== undefined) === ordered; match = ITEM.exec(lines[++i] ?? "")) items.push(parseInline(match[3]!))
      blocks.push({ type: "list", ordered, items })
    } else if (/^#{1,6}\s/.test(line)) {
      blocks.push({ type: "heading", content: parseInline(line.replace(/^#+\s+/, "")) })
      i++
    } else {
      const text = [line.trim()]
      for (i++; i < lines.length && lines[i]!.trim() && !ITEM.test(lines[i]!) && !/^#{1,6}\s/.test(lines[i]!) && !(lines[i]!.includes("|") && isRule(lines[i + 1])); i++) text.push(lines[i]!.trim())
      blocks.push({ type: "paragraph", content: parseInline(text.join(" ")) })
    }
  }
  return blocks
}

/** For copying: links become their labels. */
export const toPlainText = (source: string) => source.replace(/\[((?:\\.|[^\]\\])*)\]\(#\d+\)/g, "$1").replace(/\\([\\|[\]*_`])/g, "$1")
