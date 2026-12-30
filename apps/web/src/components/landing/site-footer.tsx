import { Link } from "react-router"
import { Logo } from "@/components/brand/logo"
import { DEMO_PATH, NAV_LINKS, START_PATH } from "@/lib/site"

const GROUPS = [
  { title: "Product", links: NAV_LINKS },
  {
    title: "Get going",
    links: [
      { label: "Explore demo", href: DEMO_PATH },
      { label: "Start processing", href: START_PATH },
      { label: "Log in", href: "/login" },
      { label: "Privacy", href: "/privacy" },
      { label: "Terms", href: "/terms" },
    ],
  },
]

export function SiteFooter() {
  return (
    <footer className="border-t">
      <div className="container-page grid gap-10 py-14 sm:grid-cols-[1fr_auto_auto] sm:gap-20">
        <div className="space-y-4">
          <Logo />
          <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
            Reads business documents, checks the numbers, and leaves the final call to you.
          </p>
        </div>
        {GROUPS.map((group) => (
          <nav key={group.title} aria-label={group.title}>
            <h2 className="text-sm font-semibold">{group.title}</h2>
            <ul className="mt-3 space-y-2.5 text-sm text-muted-foreground">
              {group.links.map((link) => (
                <li key={link.href}><Link to={link.href} className="hover:text-foreground">{link.label}</Link></li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
    </footer>
  )
}
