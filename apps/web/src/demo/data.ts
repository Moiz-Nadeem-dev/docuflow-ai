/**
 * DEMO DATA. Every company, number and amount here is invented.
 * Only routes under /demo and the landing-page preview may import this file;
 * signed-in pages must read from the database.
 */
import type { DocumentRecord, DocumentStatus, DocumentType, PaymentStatus } from "@/lib/documents"

type Row = [
  daysAgo: number,
  type: DocumentType,
  status: DocumentStatus,
  party: string | null,
  reference: string | null,
  amount: number | null,
  fileName: string,
  extra?: { currency?: string; pay?: PaymentStatus; issues?: string[]; error?: string },
]

const paid = { pay: "paid" as const }
const unpaid = { pay: "unpaid" as const }

const ROWS: Row[] = [
  [0, "invoice", "processing", null, null, null, "harborline-dec.pdf"],
  [0, "receipt", "pending", null, null, null, "IMG_2291.jpg"],
  [1, "invoice", "needs_review", "Tidewater Print Co.", "TW-3307", 2836.8, "tidewater-3307.pdf", {
    ...unpaid,
    issues: ["Line items and tax add up to $2,656.80, but the invoice total says $2,836.80."],
  }],
  [2, "expense", "processed", "Northbound Rail", "NR-88120", 146.5, "rail-ticket.pdf"],
  [4, "invoice", "processed", "Fennel Studio", "FS-0219", 3400, "fennel-studio-0219.pdf", unpaid],
  [6, "purchase_order", "processed", "Marlow Fixtures", "PO-1184", 5120, "po-1184.pdf"],
  [8, "invoice", "failed", null, null, null, "scan_0047.pdf", {
    error: "Page 2 was too blurred to read. Upload a clearer scan, or enter the details by hand.",
  }],
  [9, "receipt", "processed", "Copper Kettle Café", "R-5521", 38.2, "team-lunch.png"],
  [12, "invoice", "processed", "Harborline Logistics", "HL-90412", 4275.6, "harborline-nov.pdf", unpaid],
  [15, "invoice", "needs_review", "Fennel Studio", "FS-0211", 1950, "fennel-0211-copy.pdf", {
    ...unpaid,
    issues: ["Possible duplicate: another invoice has the same number, vendor, date and total."],
  }],
  [17, "invoice", "processed", "Fennel Studio", "FS-0211", 1950, "fennel-studio-0211.pdf", paid],
  [20, "general", "processed", "Ashgrove Property", null, null, "lease-renewal-letter.pdf"],
  [23, "receipt", "processed", "Pinder Office Supply", "118-4402", 212.75, "office-supplies.jpg"],
  [27, "invoice", "processed", "Lumen & Vale", "LV-771", 6890, "lumen-vale-771.pdf", { currency: "EUR", ...unpaid }],
  [30, "expense", "processed", "Quayside Hotel", "QH-3019", 428, "hotel-folio.pdf"],
  [34, "invoice", "processed", "Tidewater Print Co.", "TW-3268", 1184.4, "tidewater-3268.pdf", paid],
  [38, "purchase_order", "processed", "Marlow Fixtures", "PO-1171", 2310, "po-1171.pdf"],
  [41, "invoice", "processed", "Harborline Logistics", "HL-90377", 3980.25, "harborline-oct.pdf", paid],
  [45, "receipt", "needs_review", "Garnet Fuel", null, 64.1, "fuel-receipt.jpg", {
    issues: ["No receipt number was found on the document."],
  }],
  [50, "invoice", "processed", "Fennel Studio", "FS-0198", 2700, "fennel-studio-0198.pdf", paid],
  [54, "expense", "processed", "Northbound Rail", "NR-86003", 98, "rail-oct.pdf"],
  [59, "invoice", "processed", "Beacon Cloud Hosting", "BC-20991", 540, "beacon-20991.pdf", paid],
  [63, "general", "failed", null, null, null, "notes-export.pdf", { error: "The file is damaged and could not be opened. Export it again and retry." }],
  [67, "invoice", "processed", "Harborline Logistics", "HL-90318", 3512.9, "harborline-sep.pdf", paid],
  [74, "receipt", "processed", "Pinder Office Supply", "118-3957", 89.99, "pinder-toner.png"],
  [80, "invoice", "processed", "Lumen & Vale", "LV-742", 5200, "lumen-vale-742.pdf", { currency: "EUR", ...paid }],
  [92, "invoice", "processed", "Fennel Studio", "FS-0177", 4100, "fennel-studio-0177.pdf", paid],
  [118, "invoice", "processed", "Tidewater Print Co.", "TW-3105", 2045.5, "tidewater-3105.pdf", paid],
  [141, "invoice", "processed", "Harborline Logistics", "HL-90204", 2890, "harborline-aug.pdf", paid],
]

const MINUTE = 60_000

/** Dates are relative to `now` so the demo always looks current. */
export function createDemoDocuments(now: Date): DocumentRecord[] {
  return ROWS.map(([daysAgo, type, status, party, reference, amount, fileName, extra = {}], i) => {
    const uploadedAt =
      daysAgo === 0
        ? new Date(now.getTime() - (i + 1) * 2 * MINUTE)
        : new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, 9 + (i % 8), (i * 13) % 60)
    const finished = status === "processed" || status === "needs_review" || status === "failed"
    return {
      id: `demo-${i + 1}`,
      fileName,
      type,
      status,
      uploadedAt,
      processedAt: finished ? new Date(uploadedAt.getTime() + MINUTE) : null,
      party,
      reference,
      documentDate: party
        ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo - (reference === "FS-0211" ? 20 - daysAgo : 2))
        : null,
      currency: extra.currency ?? "USD",
      amount,
      paymentStatus: extra.pay ?? null,
      issues: extra.issues ?? [],
      error: extra.error ?? null,
    }
  })
}

export const DEMO_NOW = new Date()
export const DEMO_DOCUMENTS = createDemoDocuments(DEMO_NOW)
