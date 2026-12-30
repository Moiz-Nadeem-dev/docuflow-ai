import { strFromU8, unzipSync } from "fflate"
import { afterEach, describe, expect, it } from "vitest"
import { formatDate, formatDay } from "@/lib/format"
import { setDisplayPreferences, zonedNow } from "@/lib/preferences"
import { choiceParams, parseChoices } from "./choices"
import { buildFile, pdfText, toCsv, toJson, toXlsx } from "./files"
import { column, totalsBy, type Report, type Sheet } from "./report"

const sheet: Sheet = {
  key: "invoices", title: "Invoices",
  columns: [column("name", "Vendor, name"), column("day", "Date", "day"), column("total", "Total", "money"), column("n", "Lines", "number")],
  rows: [
    { name: '=HYPERLINK("http://x")', day: "2026-05-01", total: "1234567890.1000", n: 2 },
    { name: 'Birch & "Co"\nLtd', day: null, total: null, n: 0 },
    { name: "Łódź Kawa", day: "1899-01-01", total: "0.0001", n: null },
  ],
}
const report: Report = { title: "Invoices", organization: "Test <Org>", period: "All dates", filters: [], generatedAt: new Date("2027-01-02T10:00:00Z"), notes: [], sheets: [sheet] }
afterEach(() => setDisplayPreferences(null))

describe("CSV", () => {
  it("quotes, keeps amounts exact, leaves gaps empty, and defuses formulas", () => {
    const lines = toCsv(sheet).split("\r\n")
    expect(lines[0]).toBe('\uFEFF"Vendor, name",Date,Total,Lines')
    expect(lines[1]).toBe(`"'=HYPERLINK(""http://x"")",2026-05-01,1234567890.10,2`)
    expect(lines[2]).toBe('"Birch & ""Co""\nLtd",,,0')
    expect(lines[3]).toBe("Łódź Kawa,1899-01-01,0.0001,")
  })
  it("comes as a .zip when there are several tables", async () => {
    expect((await buildFile(report, "csv", "x")).name).toBe("x.csv")
    const zip = await buildFile({ ...report, sheets: [sheet, { ...sheet, key: "line_items" }] }, "csv", "x")
    expect(zip.name).toBe("x.zip")
    expect(Object.keys(unzipSync(new Uint8Array(await zip.arrayBuffer())))).toEqual(["invoices.csv", "line-items.csv"])
  })
})

it("JSON keeps amounts as exact text and says what's missing", () => {
  const data = JSON.parse(toJson(report)) as { invoices: Record<string, unknown>[] }
  expect(data.invoices[0]).toMatchObject({ total: "1234567890.10", n: 2 })
  expect(data.invoices[1]).toMatchObject({ day: null, total: null, n: 0 })
})

it("Excel holds real numbers and dates, and text stays text", () => {
  const files = unzipSync(toXlsx(report))
  const main = strFromU8(files["xl/worksheets/sheet1.xml"]!)
  expect(main).toContain('<c r="C2" s="2"><v>1234567890.10</v></c>')
  expect(main).toContain('<c r="B2" s="3"><v>46143</v></c>')
  expect(main).toContain('<c r="A2" t="inlineStr"><is><t xml:space="preserve">=HYPERLINK(&quot;http://x&quot;)</t></is></c>')
  expect(main).not.toContain("<f>")
  // Older than Excel's calendar, so it's written as text.
  expect(main).toContain("1899-01-01")
  expect(strFromU8(files["xl/worksheets/sheet2.xml"]!)).toContain("Test &lt;Org&gt;")
})

it("PDF text keeps what the font can show", () => {
  expect(pdfText("Café Łódź Ağ €5 – “ok”")).toBe("Café ?ódz Ag €5 – “ok”")
  expect(pdfText("日本")).toBe("??")
})

it("PDF files are made, with a page for every part of a long table", async () => {
  const long = { ...sheet, rows: Array.from({ length: 200 }, () => sheet.rows[0]!) }
  const bytes = await (await buildFile({ ...report, sheets: [long] }, "pdf", "x")).text()
  expect(bytes.startsWith("%PDF-")).toBe(true)
  expect(bytes.match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(5)
}, 20_000)

it("totals stay per currency, exact, and leave out what doesn't count", () => {
  const rows = [{ currency: "USD", total: "0.1", ok: "Yes" }, { currency: "USD", total: "0.2", ok: "Yes" }, { currency: "EUR", total: "5", ok: "Yes" }, { currency: "USD", total: "99", ok: "No" }, { currency: null, total: "1", ok: "Yes" }]
  expect(totalsBy(rows, ["total"], (row) => row.ok === "Yes")).toEqual([
    { currency: "EUR", records: 1, left_out: 0, total: "5" },
    { currency: "No currency", records: 1, left_out: 0, total: "1" },
    { currency: "USD", records: 2, left_out: 1, total: "0.3" },
  ])
})

describe("choices", () => {
  it("survive the address, without sorting or paging", () => {
    const params = new URLSearchParams("export=invoice&state=overdue&currency=EUR&page=3&sort=highest&format=pdf&extras=no")
    const choices = parseChoices(params)
    expect(choices).toMatchObject({ category: "invoice", format: "pdf", extras: false, records: { state: "overdue", currency: "EUR" } })
    expect(choiceParams(choices)).toEqual({ state: "overdue", currency: "EUR" })
  })
  it("ignore anything invalid", () => {
    expect(parseChoices(new URLSearchParams("export=__proto__&format=exe&state=x"))).toMatchObject({ category: "invoice", format: "xlsx", records: { state: "" } })
    expect(parseChoices(new URLSearchParams("export=everything&format=pdf")).format).toBe("xlsx")
    expect(parseChoices(new URLSearchParams("export=duplicates&status=confirmed&kind=receipt")).checks).toMatchObject({ status: "confirmed", kind: "receipt" })
  })
})

it("dates follow the chosen format and time zone, and calendar days never shift", () => {
  const base = { pageSize: 10, currency: "USD" }
  setDisplayPreferences({ ...base, dateFormat: "DD/MM/YYYY", timeZone: "Pacific/Kiritimati" })
  expect(formatDate(new Date("2026-12-31T12:00:00Z"))).toBe("01/01/2027")
  expect(formatDay("2026-12-31")).toBe("31/12/2026")
  expect(zonedNow(new Date("2026-12-31T12:00:00Z")).getDate()).toBe(1)
  setDisplayPreferences({ ...base, dateFormat: "MMM D, YYYY", timeZone: "UTC" })
  expect(formatDay("2026-03-05")).toBe("Mar 5, 2026")
})
