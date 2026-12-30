import type { ReactNode } from "react"
import { Link } from "react-router"
import { Button } from "@/components/ui/button"

function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="container-page max-w-3xl py-16 sm:py-24">
      <h1 className="text-section">{title}</h1>
      <div className="mt-6 space-y-5 text-lg leading-relaxed text-muted-foreground [&_h2]:pt-5 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-foreground">
        {children}
      </div>
    </article>
  )
}

export function Privacy() {
  return (
    <Page title="Privacy notice">
      <p>DocuFlow AI is in development. You can create an account, store documents, and have AI extract their details if you agree to it.</p>
      <h2>What is stored now</h2>
      <ul className="list-disc space-y-3 pl-6">
        <li>Your name, email address, and organization name. They're kept in a Supabase database that only lets you, and people in your organization, read your organization's records.</li>
        <li>The documents you upload, with their names, sizes, categories, and upload dates. They're in private storage and open only through links that expire after a minute, for people in your organization.</li>
        <li>A history of uploads, renames, category changes, downloads, and deletions, with who did each one.</li>
        <li>If you process a document: the text read from it, the details the AI found, and a history of each attempt.</li>
        <li>The invoices, receipts, purchase orders, expenses, and general documents made from those details or added by you: your corrections, notes, and any payments you record. DocuFlow never moves money or stores bank details.</li>
        <li>The results of checking those records for mistakes and duplicates, and who decided what about each possible duplicate.</li>
        <li>If you add them: your profile picture, your organization's logo and contact details, and your preferences. Pictures are private and open only through links that expire.</li>
        <li>A history of exports: what was exported, in which format, when, and by whom. Exported files are made on your device and aren't kept.</li>
        <li>Notifications about your documents and records. Overdue invoices stay listed until they're settled; the rest are removed after 90 days.</li>
        <li>If you ask for your account to be deleted: when you asked.</li>
        <li>When you accepted the terms, and when you agreed to AI processing.</li>
        <li>Your password, as a hash managed by Supabase. DocuFlow never sees or stores the password itself.</li>
        <li>In your browser: your theme choice, and your choice of list or grid, and a session that keeps you logged in until you log out.</li>
      </ul>
      <p>Deleting a document permanently removes its file, its text, and its extracted details. An invoice, receipt, or other record made from it stays until you delete that too. The history keeps the names of deleted documents and records, when they were deleted, and what was changed or paid.</p>
      <h2>What is sent to Google's AI</h2>
      <p>Nothing, until you agree and choose to process a document. You can use the app without AI, and withdraw your agreement in Settings.</p>
      <ul className="list-disc space-y-3 pl-6">
        <li>When you process a document, its text is read on your device, including the text in scans. That text goes to Google's Gemini API to find the details in it. The file itself, its name, and your account details aren't sent.</li>
        <li>When you ask the assistant a question, or have insights explained, your question and the record details needed to answer it, such as names, dates, and amounts, go to the same service. You're asked for permission first, separately from document processing. Questions and answers are stored in your account, only you can see them, and you can delete them at any time.</li>
        <li>DocuFlow uses Gemini's free tier. On it, Google may use submitted text to improve its products, and human reviewers may read it. <strong className="font-semibold text-foreground">Don't process confidential or personal documents.</strong></li>
        <li>Text that Google has already received can't be taken back by deleting the document here.</li>
      </ul>
      <p>Google explains its side in the <a className="text-foreground underline underline-offset-4" href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noreferrer">Gemini API terms</a>.</p>
    </Page>
  )
}

export function Terms() {
  return (
    <Page title="Terms of use">
      <p>These terms cover the development version of DocuFlow AI. They'll be replaced before a public launch.</p>
      <ul className="list-disc space-y-3 pl-6">
        <li>The service is provided as is, for evaluation. It may change, be unavailable, or lose data.</li>
        <li>Keep your password to yourself. You're responsible for what happens under your account.</li>
        <li>Don't try to reach other people's data, disrupt the service, or use it for anything illegal.</li>
        <li>AI can misread documents. Check extracted data before relying on it for payments, accounting, or tax.</li>
      </ul>
      <p>How your data is handled is described in the <Link to="/privacy" className="text-foreground underline underline-offset-4">privacy notice</Link>.</p>
    </Page>
  )
}

export function NotFound() {
  return (
    <Page title="This page doesn't exist">
      <p>The link may be old or mistyped.</p>
      <Button asChild><Link to="/">Go to the home page</Link></Button>
    </Page>
  )
}

export function RouteError() {
  return (
    <main>
      <Page title="This page didn't load">
        <p>Check your connection, then try again.</p>
        <Button onClick={() => window.location.reload()}>Reload page</Button>
      </Page>
    </main>
  )
}
