import { Menu } from "lucide-react"
import { useState } from "react"
import { Link } from "react-router"
import { Logo } from "@/components/brand/logo"
import { ThemeToggle } from "@/components/brand/theme-toggle"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { useAuth } from "@/hooks/useAuth"
import { DEMO_PATH, NAV_LINKS, START_PATH } from "@/lib/site"

export function SiteHeader() {
  const [open, setOpen] = useState(false)
  const signedIn = useAuth().status === "signed_in"
  const primary = signedIn ? { label: "Go to dashboard", to: "/dashboard" } : { label: "Start processing", to: START_PATH }
  return (
    <header className="glass sticky top-0 z-40 border-b">
      <div className="container-page flex h-16 items-center gap-6">
        <Logo />
        <nav aria-label="Main" className="ml-4 hidden gap-1 lg:flex">
          {NAV_LINKS.map((link) => (
            <Link key={link.href} to={link.href} className="rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground">
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          {!signedIn && <Button asChild variant="ghost" className="hidden sm:inline-flex"><Link to="/login">Log in</Link></Button>}
          <Button asChild className="hidden sm:inline-flex"><Link to={primary.to}>{primary.label}</Link></Button>
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu"><Menu /></Button>
            </SheetTrigger>
            <SheetContent>
              <SheetHeader>
                <SheetTitle>Menu</SheetTitle>
                <SheetDescription className="sr-only">Site navigation</SheetDescription>
              </SheetHeader>
              <nav aria-label="Mobile" className="flex flex-col px-4">
                {NAV_LINKS.map((link) => (
                  <Link key={link.href} to={link.href} onClick={() => setOpen(false)} className="border-b py-3.5 text-base">
                    {link.label}
                  </Link>
                ))}
                <Button asChild size="lg" className="mt-6"><Link to={primary.to}>{primary.label}</Link></Button>
                {!signedIn && <Button asChild size="lg" variant="outline" className="mt-3"><Link to="/login">Log in</Link></Button>}
                <Button asChild size="lg" variant="outline" className="mt-3"><Link to={DEMO_PATH}>Explore demo</Link></Button>
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  )
}
