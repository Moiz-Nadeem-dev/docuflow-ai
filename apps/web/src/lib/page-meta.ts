const HOME = "DocuFlow AI: AI Invoice Processing & Document Automation"

/** Pages search engines may list, with their descriptions. The home page's own are in index.html. */
const PUBLIC: Record<string, { title: string; description: string }> = {
  "/": { title: HOME, description: "AI invoice processing for small teams. Extract data from invoices, receipts, and purchase orders, catch wrong totals and duplicates, and export the results." },
  "/demo": { title: "Live demo", description: "Try DocuFlow AI on invented invoices, receipts, and purchase orders. No account and no uploads needed." },
  "/privacy": { title: "Privacy notice", description: "What DocuFlow AI stores, what's sent to Google Gemini, and the choices you have." },
  "/terms": { title: "Terms of use", description: "The terms for using DocuFlow AI." },
}

/** By the first part of the address. */
const PRIVATE: Record<string, string> = {
  login: "Log in", register: "Create account", "forgot-password": "Forgot password", "reset-password": "Reset password", demo: "Live demo",
  dashboard: "Dashboard", documents: "All documents", invoices: "Invoices", receipts: "Receipts", "purchase-orders": "Purchase orders", expenses: "Expenses", "general-documents": "General documents",
  duplicates: "Duplicates", assistant: "AI assistant", analytics: "Analytics", exports: "Export Center", settings: "Settings",
}

export function pageMeta(pathname: string) {
  const path = pathname.replace(/\/+$/, "") || "/"
  const open = Object.hasOwn(PUBLIC, path) ? PUBLIC[path]! : null
  const section = path.split("/")[1] ?? ""
  const name = open?.title ?? (Object.hasOwn(PRIVATE, section) ? PRIVATE[section]! : "Page not found")
  return { path, title: path === "/" ? HOME : `${name} | DocuFlow AI`, description: open?.description ?? null }
}

/** Gives each page its own title, and keeps everything but the public pages out of search engines. */
export function applyPageMeta(pathname: string) {
  const { path, title, description } = pageMeta(pathname)
  document.title = title
  const tag = (name: string) => document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)
  if (description) tag("description")?.setAttribute("content", description)
  tag("robots")?.setAttribute("content", description ? "index, follow" : "noindex, nofollow")
  // Only present in builds that know the site's address.
  const canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
  if (canonical) canonical.href = new URL(path, canonical.href).href
}
