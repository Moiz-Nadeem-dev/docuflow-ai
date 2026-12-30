import { strToU8, zipSync, type Zippable } from "fflate"
import { displayPreferences } from "@/lib/preferences"
import { formatDate, formatDay, formatTime } from "@/lib/format"
import { moneyText, type Column, type ExportFormat, type Report, type Sheet } from "./report"

const TYPES: Record<ExportFormat | "zip", string> = {
  csv: "text/csv;charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  json: "application/json",
  pdf: "application/pdf",
  zip: "application/zip",
}
export const when = (time: string | Date) => `${formatDate(new Date(time))} ${formatTime(new Date(time))}`
const plain = (column: Column, value: unknown): string => (value === null || value === undefined || value === "" ? "" : column.type === "money" ? moneyText(value as string) : column.type === "time" ? new Date(String(value)).toISOString() : String(value))

// CSV --------------------------------------------------------------------------------

/** Text that a spreadsheet would run as a formula gets a quote in front. Documents can hold such text. */
const safeText = (text: string) => (/^[=+\-@\t\r]/.test(text) ? `'${text}` : text)
const csvCell = (text: string) => (/[",\r\n]/.test(text) || text !== text.trim() ? `"${text.replaceAll('"', '""')}"` : text)

export function toCsv({ columns, rows }: Sheet): string {
  const lines = [columns.map((column) => csvCell(column.label)), ...rows.map((row) => columns.map((column) => csvCell(column.type === "text" ? safeText(plain(column, row[column.key])) : plain(column, row[column.key]))))]
  // The mark at the start makes Excel read the file as UTF-8.
  return `\uFEFF${lines.map((line) => line.join(",")).join("\r\n")}\r\n`
}

// JSON -------------------------------------------------------------------------------

export function toJson(report: Report): string {
  const value = (column: Column, raw: unknown) => (raw === null || raw === undefined || raw === "" ? null : column.type === "number" ? Number(raw) : plain(column, raw))
  return JSON.stringify(
    {
      title: report.title, organization: report.organization, period: report.period, filters: report.filters, generated_at: report.generatedAt.toISOString(), notes: report.notes,
      // Amounts stay text, because JSON numbers can lose digits.
      ...Object.fromEntries(report.sheets.map((sheet) => [sheet.key, sheet.rows.map((row) => Object.fromEntries(sheet.columns.map((column) => [column.key, value(column, row[column.key])])))])),
    },
    null,
    2,
  )
}

// Excel ------------------------------------------------------------------------------

const xml = (text: string) =>
  // Control characters aren't allowed in XML at all.
  // eslint-disable-next-line no-control-regex
  text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")
const letters = (index: number): string => (index < 26 ? "" : letters(Math.floor(index / 26) - 1)) + String.fromCharCode(65 + (index % 26))
/** Excel counts days from 1899-12-30, and can't show dates before 1900-03-01 correctly. */
const serial = (time: number) => time / 86_400_000 + 25_569
const DAY_FORMATS = { "MMM D, YYYY": "mmm d, yyyy", "DD/MM/YYYY": "dd/mm/yyyy", "MM/DD/YYYY": "mm/dd/yyyy", "YYYY-MM-DD": "yyyy-mm-dd" }
const STYLE = { heading: 1, money: 2, day: 3, number: 4, title: 5 }
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"

function cell(at: string, column: Column, value: unknown): string {
  const text = plain(column, value)
  if (!text) return ""
  // Written as the exact decimal text, so nothing is rounded on the way into the file.
  if (column.type === "money") return `<c r="${at}" s="${STYLE.money}"><v>${text}</v></c>`
  if (column.type === "number") return `<c r="${at}" s="${STYLE.number}"><v>${text}</v></c>`
  if (column.type === "day" && text >= "1900-03-01") return `<c r="${at}" s="${STYLE.day}"><v>${serial(Date.parse(text))}</v></c>`
  return textCell(at, column.type === "time" ? when(text) : text)
}
const textCell = (at: string, text: string, style = 0) => `<c r="${at}" t="inlineStr"${style ? ` s="${style}"` : ""}><is><t xml:space="preserve">${xml(text.slice(0, 32_000))}</t></is></c>`

function worksheet({ columns, rows }: Sheet): string {
  const widths = columns.map((column) => Math.min(48, Math.max(12, column.label.length + 3, ...rows.slice(0, 200).map((row) => plain(column, row[column.key]).length + 2))))
  const lines = rows.map((row, i) => `<row r="${i + 2}">${columns.map((column, c) => cell(`${letters(c)}${i + 2}`, column, row[column.key])).join("")}</row>`)
  return `${HEAD}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join("")}</cols><sheetData><row r="1">${columns.map((column, c) => textCell(`${letters(c)}1`, column.label, STYLE.heading)).join("")}</row>${lines.join("")}</sheetData>${rows.length ? `<autoFilter ref="A1:${letters(columns.length - 1)}${rows.length + 1}"/>` : ""}</worksheet>`
}

const about = (report: Report): [string, string][] => [["Organization", report.organization], ["Period", report.period], ["Filters", report.filters.join("; ") || "None"], ["Generated", when(report.generatedAt)], ...report.notes.map((note): [string, string] => ["Note", note])]

export function toXlsx(report: Report): Uint8Array<ArrayBuffer> {
  const intro = `${HEAD}<worksheet xmlns="${MAIN}"><cols><col min="1" max="1" width="18" customWidth="1"/><col min="2" max="2" width="90" customWidth="1"/></cols><sheetData><row r="1">${textCell("A1", report.title, STYLE.title)}</row>${about(report).map(([label, text], i) => `<row r="${i + 3}">${textCell(`A${i + 3}`, label, STYLE.heading)}${textCell(`B${i + 3}`, text)}</row>`).join("")}</sheetData></worksheet>`
  const sheets = [...report.sheets.map((sheet) => ({ name: sheet.title, xml: worksheet(sheet) })), { name: "About", xml: intro }]
  const files: Zippable = {
    "[Content_Types].xml": strToU8(`${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`),
    "_rels/.rels": strToU8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(`${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${sheets.map((sheet, i) => `<sheet name="${xml(sheet.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`),
    "xl/styles.xml": strToU8(`${HEAD}<styleSheet xmlns="${MAIN}"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00##"/><numFmt numFmtId="165" formatCode="${DAY_FORMATS[displayPreferences().dateFormat]}"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="16"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEDEDF0"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="6"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/><xf numFmtId="0"/><xf fontId="2" applyFont="1"/></cellXfs></styleSheet>`),
  }
  sheets.forEach((sheet, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheet.xml)
  })
  return zipSync(files)
}

// PDF --------------------------------------------------------------------------------

/** The PDF's built-in font only has Western European letters. Accents it lacks are dropped, and anything else becomes "?". */
export function pdfText(text: string): string {
  const allowed = /[\u0020-\u007E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC\n]/
  return [...text.replace(/\r\n?/g, "\n").replaceAll("\t", " ")].map((char) => (allowed.test(char) ? char : [...char.normalize("NFKD")].filter((part) => allowed.test(part)).join("") || (/\p{M}|\p{C}/u.test(char) ? "" : "?"))).join("")
}

async function toPdf(report: Report): Promise<ArrayBuffer> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")])
  const pdf = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4", compress: true })
  const [width, height, margin] = [pdf.internal.pageSize.getWidth(), pdf.internal.pageSize.getHeight(), 40]
  let unreadable = false
  const write = (text: string) => {
    const safe = pdfText(text)
    unreadable ||= (safe.match(/\?/g)?.length ?? 0) > (text.match(/\?/g)?.length ?? 0)
    return safe
  }
  pdf.setProperties({ title: report.title, creator: "DocuFlow AI" })
  pdf.setFont("helvetica", "normal").setFontSize(10).setTextColor(90)
  pdf.text(write(report.organization), margin, 48)
  pdf.setFont("helvetica", "bold").setFontSize(20).setTextColor(20)
  pdf.text(write(report.title), margin, 72)
  pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor(90)
  let y = 92
  for (const [label, text] of about(report)) {
    const lines = pdf.splitTextToSize(write(label === "Note" ? text : `${label}: ${text}`), width - margin * 2) as string[]
    pdf.text(lines, margin, y)
    y += lines.length * 12
  }
  const show = (column: Column, value: unknown) => {
    const text = plain(column, value)
    if (!text) return "-"
    if (column.type === "money") return text.replace(/^(-?\d+)/, (whole) => whole.replace(/\B(?=(\d{3})+$)/g, ","))
    return write(column.type === "day" ? formatDay(text) : column.type === "time" ? when(text) : text.length > 200 ? `${text.slice(0, 199)}…` : text)
  }
  for (const sheet of report.sheets) {
    const columns = sheet.columns.filter((column) => !column.detail)
    if (y > height - 110) {
      pdf.addPage()
      y = margin
    }
    pdf.setFont("helvetica", "bold").setFontSize(12).setTextColor(20)
    pdf.text(write(sheet.title), margin, (y += 18))
    if (sheet.rows.length === 0) {
      pdf.setFont("helvetica", "normal").setFontSize(9).setTextColor(90)
      pdf.text("Nothing to show.", margin, (y += 16))
      continue
    }
    autoTable(pdf, {
      startY: y + 8,
      margin: { left: margin, right: margin, top: margin, bottom: 44 },
      head: [columns.map((column) => column.label)],
      body: sheet.rows.map((row) => columns.map((column) => show(column, row[column.key]))),
      styles: { fontSize: 8, cellPadding: 4, overflow: "linebreak", textColor: 30, lineColor: 225, lineWidth: { bottom: 0.5 } },
      headStyles: { fillColor: [237, 237, 240], textColor: 30, fontStyle: "bold" },
      theme: "plain",
      rowPageBreak: "avoid",
      columnStyles: Object.fromEntries(columns.map((column, i) => [i, column.type === "money" || column.type === "number" ? { halign: "right" as const } : {}])),
      didParseCell: ({ section, column, cell }) => {
        if (section === "head" && ["money", "number"].includes(columns[column.index]?.type ?? "")) cell.styles.halign = "right"
      },
    })
    y = (pdf as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 12
  }
  const pages = pdf.getNumberOfPages()
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page).setFont("helvetica", "normal").setFontSize(8).setTextColor(110)
    pdf.text(`Page ${page} of ${pages}`, width - margin, height - 22, { align: "right" })
    pdf.text(unreadable ? 'Letters this PDF can\'t show appear as "?". The Excel, CSV, and JSON files have them all.' : write(`${report.organization}, ${report.title}`), margin, height - 22)
  }
  return pdf.output("arraybuffer")
}

// ------------------------------------------------------------------------------------

/** Turns a report into a file. A CSV holds one table, so several tables come as a .zip of CSVs. */
export async function buildFile(report: Report, format: ExportFormat, name: string): Promise<File> {
  const make = (content: BlobPart, extension: ExportFormat | "zip") => new File([content], `${name}.${extension}`, { type: TYPES[extension] })
  if (format === "xlsx") return make(toXlsx(report), "xlsx")
  if (format === "json") return make(toJson(report), "json")
  if (format === "pdf") return make(await toPdf(report), "pdf")
  const [only] = report.sheets
  if (only && report.sheets.length === 1) return make(toCsv(only), "csv")
  return make(zipSync(Object.fromEntries(report.sheets.map((sheet) => [`${sheet.key.replaceAll("_", "-")}.csv`, strToU8(toCsv(sheet))]))), "zip")
}

export function saveFile(file: File) {
  const url = URL.createObjectURL(file)
  const link = Object.assign(document.createElement("a"), { href: url, download: file.name })
  document.body.append(link)
  link.click()
  link.remove()
  // The download has started by then, and the memory is given back.
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
