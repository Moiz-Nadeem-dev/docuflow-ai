import { Link } from "react-router"

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/" className="flex items-center gap-2.5 rounded-md font-semibold tracking-tight" aria-label="DocuFlow AI home">
      <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="8" className="fill-[#0f3a40]" />
        <path d="M9 6h9l5 5v15H9z" className="fill-paper" />
        <path d="M6 15h20v5H6z" className="fill-marker" />
      </svg>
      {!compact && <span className="text-[1.05rem] whitespace-nowrap">DocuFlow AI</span>}
    </Link>
  )
}
