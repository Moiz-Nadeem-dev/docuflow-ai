import { describe, expect, it } from "vitest"
import { parseInline, parseMarkdown, toPlainText } from "./markdown"

describe("assistant Markdown", () => {
  it("links only to records", () => {
    expect(parseInline("See [INV-1](#1).")).toEqual([{ type: "text", text: "See " }, { type: "record", ref: 1, text: "INV-1" }, { type: "text", text: "." }])
    for (const source of ["[Pay here](https://evil.test)", "![x](https://evil.test/a.png)", "[a](javascript:alert(1))"]) expect(parseInline(source).every(({ type }) => type === "text"), source).toBe(true)
    expect(parseInline("**[INV-1](#2)**")).toEqual([{ type: "record", ref: 2, text: "INV-1" }])
  })
  it("leaves markup as text", () => expect(parseMarkdown("<img src=x onerror=alert(1)>")).toEqual([{ type: "paragraph", content: [{ type: "text", text: "<img src=x onerror=alert(1)>" }] }]))
  it("reads emphasis but not stray stars or underscores", () => {
    expect(parseInline("**$5.00** and *late* `x`")).toEqual([{ type: "strong", text: "$5.00" }, { type: "text", text: " and " }, { type: "em", text: "late" }, { type: "text", text: " " }, { type: "code", text: "x" }])
    expect(parseInline("2 * 3 * 4 my_file_name.pdf a\\*b")).toEqual([{ type: "text", text: "2 * 3 * 4 my_file_name.pdf a*b" }])
  })
  it("reads tables, lists, headings and paragraphs", () => {
    const blocks = parseMarkdown("You have two.\nReally.\n\n| Invoice | Total |\n| --- | ---: |\n| [A\\|1](#1) | $5 |\n| B |\n\n- one\n- two\n1. three\n\n## Note")
    expect(blocks.map(({ type }) => type)).toEqual(["paragraph", "table", "list", "list", "heading"])
    expect(blocks[1]).toMatchObject({ rows: [[[{ type: "record", ref: 1, text: "A|1" }], [{ text: "$5" }]], [[{ text: "B" }], []]] })
  })
  it("always finishes, whatever the text", () => {
    for (const source of ["|", "|\n|-", "-", "- ", "#", "**", "[", "\\", "1.", "| a |\n| --- |", "*".repeat(5000), "[".repeat(5000), "|-".repeat(3000)]) expect(Array.isArray(parseMarkdown(source))).toBe(true)
  })
  it("copies without link targets", () => expect(toPlainText("[A\\|1](#1) is due")).toBe("A|1 is due"))
})
