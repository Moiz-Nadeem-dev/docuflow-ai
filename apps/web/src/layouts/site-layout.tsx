import { Outlet, ScrollRestoration } from "react-router"
import { SiteFooter } from "@/components/landing/site-footer"
import { SiteHeader } from "@/components/landing/site-header"
import { useHashScroll } from "@/lib/use-hash-scroll"

export function SiteLayout() {
  useHashScroll()
  return (
    <>
      <a href="#content" className="sr-only z-50 rounded-md bg-primary p-3 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
      <SiteHeader />
      <main id="content"><Outlet /></main>
      <SiteFooter />
      <ScrollRestoration />
    </>
  )
}
