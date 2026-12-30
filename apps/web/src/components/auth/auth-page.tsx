import type { ReactNode } from "react"
import { Link } from "react-router"

export function AuthHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-7">
      <h1 className="text-section">{title}</h1>
      {children && <p className="mt-2 text-muted-foreground">{children}</p>}
    </div>
  )
}

export function TextLink({ to, children }: { to: string; children: ReactNode }) {
  return <Link to={to} className="rounded-sm font-medium text-foreground underline underline-offset-4">{children}</Link>
}
