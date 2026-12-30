import { Check, CircleCheck, FileDown, Lock, TriangleAlert } from "lucide-react"
import type { ReactNode } from "react"
import { Link } from "react-router"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DEMO_PATH } from "@/lib/site"
import { cn } from "cn"
import { Reveal } from "./reveal"

function Section({ id, title, lead, children, className }: { id: string; title: string; lead: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={cn("py-20 sm:py-28", className)}>
      <div className="container-page">
        <Reveal>
          <h2 className="text-section max-w-2xl">{title}</h2>
          <p className="text-lead mt-4 max-w-2xl text-muted-foreground">{lead}</p>
        </Reveal>
        <Reveal className="mt-12">{children}</Reveal>
      </div>
    </section>
  )
}

function Panel({ title, text, children, className }: { title: string; text: string; children?: ReactNode; className?: string }) {
  return (
    <article className={cn("flex flex-col rounded-xl border bg-card p-6", className)}>
      <h3 className="text-card-title">{title}</h3>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{text}</p>
      {children && <div className="mt-auto pt-6">{children}</div>}
    </article>
  )
}

function MiniInvoice({ className, date }: { className?: string; date: string }) {
  return (
    <div className={cn("w-40 rounded-md bg-paper p-3.5 font-mono text-xs text-ink shadow-lg shadow-black/25", className)}>
      <p className="font-sans font-semibold">Fennel Studio</p>
      <p className="mt-2"><span className="bg-marker px-1">FS-0211</span></p>
      <p className="mt-1">{date}</p>
      <p className="mt-1"><span className="bg-marker px-1">$1,950.00</span></p>
    </div>
  )
}

export function Features() {
  return (
    <Section
      id="features"
      title="It reads the page, then checks its own work"
      lead="Extraction is only useful if you can trust it. Every value is compared, checked, and shown next to the original before you confirm it."
    >
      <div className="grid gap-4 md:grid-cols-6">
        <Panel className="md:col-span-4" title="Checks the math, never changes it" text="Line items, tax, and totals are added up again. If they disagree you see why, and the original figure stays put until you decide.">
          <ul className="space-y-px overflow-hidden rounded-lg border text-sm">
            {[
              { ok: true, text: "Line items add up to the subtotal", value: "$2,460.00" },
              { ok: true, text: "Tax matches the 8% rate", value: "$196.80" },
              { ok: false, text: "Total should be $2,656.80", value: "$2,836.80" },
            ].map((row) => (
              <li key={row.text} className="flex items-center gap-3 bg-muted/60 px-4 py-3">
                {row.ok
                  ? <CircleCheck aria-label="Valid" className="size-4 shrink-0 text-[#07851a] dark:text-[#0aac23]" />
                  : <TriangleAlert aria-label="Needs review" className="size-4 shrink-0 text-[#a86c00] dark:text-[#fbb315]" />}
                <span>{row.text}</span>
                <span className="ml-auto font-mono text-muted-foreground">{row.value}</span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel className="md:col-span-2" title="Spots the second copy" text="Same number, vendor, date, or file? You compare the two and choose. Nothing is deleted for you.">
          <div className="relative h-36" aria-hidden>
            <MiniInvoice date="Dec 9" className="absolute top-0 left-0 -rotate-3" />
            <MiniInvoice date="Dec 9" className="absolute top-6 left-16 rotate-2" />
          </div>
        </Panel>
        <Panel className="md:col-span-2" title="Leaves gaps blank" text="If a field isn't on the page, it stays empty and is flagged. The AI is told not to fill in a guess.">
          <dl className="space-y-2.5 text-sm">
            <div className="flex justify-between border-b pb-2.5"><dt className="text-muted-foreground">Due date</dt><dd className="font-mono">Jan 11, 2027</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">PO number</dt><dd>Not on document</dd></div>
          </dl>
        </Panel>
        <Panel className="md:col-span-2" title="Answers from your records" text="Ask in plain language. Answers come from your own documents, with the matching records shown.">
          <div className="space-y-2 text-sm">
            <p className="ml-auto w-fit rounded-lg rounded-br-sm bg-secondary px-3.5 py-2">What have I been billed by Lumen &amp; Vale?</p>
            <p className="w-fit rounded-lg rounded-bl-sm border px-3.5 py-2">€12,090.00, across two invoices.</p>
          </div>
        </Panel>
        <Panel className="md:col-span-2" title="Leaves as a spreadsheet" text="Export everything, a filtered view, or just the rows you select, with dates and amounts formatted properly.">
          <ul className="flex flex-wrap gap-2">
            {["XLSX", "CSV", "JSON"].map((format) => (
              <li key={format} className="flex items-center gap-1.5 rounded-md border px-3 py-1.5 font-mono text-sm"><FileDown className="size-3.5" />{format}</li>
            ))}
          </ul>
        </Panel>
      </div>
    </Section>
  )
}

const STEPS = [
  { title: "Upload", text: "Drop in PDFs, scans, or phone photos, one at a time or in a batch." },
  { title: "Read", text: "Digital PDFs are read directly. Scans and photos go through text recognition first." },
  { title: "Extract and check", text: "AI identifies the document, pulls out its fields, and the checks run on the result." },
  { title: "Review and export", text: "Compare the data with the original, correct anything that's off, and export it." },
]

export function HowItWorks() {
  return (
    <Section id="how-it-works" title="From a pile of files to rows you can use" lead="Four steps. The last one is always yours." className="border-y bg-card/50">
      <ol className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((step, i) => (
          <li key={step.title} className="border-t-2 border-foreground/80 pt-5">
            <span className="font-mono text-sm text-muted-foreground">{i + 1}</span>
            <h3 className="text-card-title mt-2">{step.title}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{step.text}</p>
          </li>
        ))}
      </ol>
    </Section>
  )
}

const DOCUMENT_ROWS = [
  { name: "Invoices", fields: ["Vendor", "Number", "Due date", "Line items", "Tax", "Total"], ink: "bg-marker" },
  { name: "Receipts", fields: ["Merchant", "Date", "Payment method", "Tax", "Total"], ink: "bg-marker-pink" },
  { name: "Purchase orders", fields: ["Supplier", "PO number", "Delivery date", "Quantities", "Total"], ink: "bg-marker-blue" },
  { name: "Expenses", fields: ["Category", "Merchant", "Date", "Amount", "Tax"], ink: "bg-marker-green" },
  { name: "Everything else", fields: ["Title", "People and organizations", "Key dates", "Summary"], ink: "bg-marker-orange" },
]

export function DocumentTypes() {
  return (
    <Section id="documents" title="Each kind of document gets its own set of fields" lead="A receipt isn't an invoice with things missing. If the AI picks the wrong type, you switch it. Works with PDF, PNG, JPG, and WebP.">
      <dl>
        {DOCUMENT_ROWS.map((row) => (
          <div key={row.name} className="grid gap-3 border-t py-5 last:border-b md:grid-cols-[14rem_1fr] md:items-center">
            <dt className="text-lg font-semibold tracking-tight">{row.name}</dt>
            <dd className="flex flex-wrap gap-2">
              {row.fields.map((field) => (
                <span key={field} className={cn("rounded-[3px] px-2 py-0.5 text-sm text-ink", row.ink)}>{field}</span>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </Section>
  )
}

const BENEFITS = [
  { who: "Finance teams", title: "Less retyping, more checking", text: "Time goes to the invoices that look wrong, not to copying the ones that look right." },
  { who: "Bookkeepers", title: "A trail for every number", text: "Each value links back to its document, and each edit is recorded with a time." },
  { who: "Small businesses", title: "Know what you owe", text: "Paid and unpaid invoices sit in one list you can search, filter, and total." },
]

export function Benefits() {
  return (
    <Section id="benefits" title="Built for whoever ends up doing the paperwork" lead="AI can misread a document, so DocuFlow is designed around review rather than blind automation.">
      <div className="grid gap-10 md:grid-cols-3">
        {BENEFITS.map((benefit) => (
          <div key={benefit.who}>
            <p className="text-sm text-muted-foreground">{benefit.who}</p>
            <h3 className="mt-2 text-xl font-semibold tracking-tight">{benefit.title}</h3>
            <p className="mt-2 leading-relaxed text-muted-foreground">{benefit.text}</p>
          </div>
        ))}
      </div>
    </Section>
  )
}

export function Pricing() {
  return (
    <Section id="pricing" title="Free to explore. Paid plans later." lead="There is nothing to buy yet. Prices will be published when paid plans exist.">
      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr_1fr]">
        <article className="rounded-xl border-2 border-primary bg-card p-7">
          <h3 className="text-xl font-semibold">Demo</h3>
          <p className="mt-3 text-4xl font-bold tracking-tight">Free</p>
          <ul className="mt-6 space-y-3 text-sm">
            {["Sample invoices, receipts, and orders", "Search, filters, and document details", "Dashboard charts and processing history", "No account and no uploads needed"].map((item) => (
              <li key={item} className="flex gap-2.5"><Check className="mt-0.5 size-4 shrink-0" />{item}</li>
            ))}
          </ul>
          <Button asChild size="lg" className="mt-8 w-full"><Link to={DEMO_PATH}>Explore demo</Link></Button>
        </article>
        {[
          { name: "Professional", text: "For one person or business that processes documents every month." },
          { name: "Team", text: "Shared workspaces with roles, for finance teams and bookkeepers." },
        ].map((plan) => (
          <article key={plan.name} className="rounded-xl border border-dashed p-7">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xl font-semibold">{plan.name}</h3>
              <Badge variant="secondary">Coming soon</Badge>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{plan.text}</p>
          </article>
        ))}
      </div>
    </Section>
  )
}

const QUESTIONS = [
  { q: "How accurate is the extraction?", a: "It varies with the document. Clean digital PDFs are easier to read than blurred photos, and no AI is right every time. That's why uncertain fields and totals that don't add up are flagged for you to check." },
  { q: "Does my document leave DocuFlow?", a: "To extract data, its text is read on your device and sent to Google's Gemini API. The file itself isn't sent. You're asked first, and you can use DocuFlow without AI." },
  { q: "What happens if a page can't be read?", a: "You'll see which page failed and why. You can upload a clearer copy or type the details in yourself. Pages are never skipped quietly." },
  { q: "Will it correct an invoice that's wrong?", a: "No. It shows you the difference and leaves the figure as printed. Changing a financial value is always your decision." },
  { q: "Is the demo using real data?", a: "No. Every company, invoice, and amount in the demo is invented, and it's kept apart from real accounts." },
]

export function Faq() {
  return (
    <section id="faq" className="border-t py-20 sm:py-28">
      <div className="container-page grid gap-10 lg:grid-cols-[1fr_1.6fr]">
        <Reveal>
          <h2 className="text-section">Fair questions</h2>
          <p className="mt-4 flex items-start gap-2.5 text-muted-foreground">
            <Lock className="mt-1 size-4 shrink-0" />
            <span>More on data handling in the <Link to="/privacy" className="text-foreground underline underline-offset-4">privacy notice</Link>.</span>
          </p>
        </Reveal>
        <Accordion type="single" collapsible>
          {QUESTIONS.map(({ q, a }) => (
            <AccordionItem key={q} value={q}>
              <AccordionTrigger className="py-5 text-base">{q}</AccordionTrigger>
              <AccordionContent className="max-w-prose pb-5 text-base leading-relaxed text-muted-foreground">{a}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  )
}
