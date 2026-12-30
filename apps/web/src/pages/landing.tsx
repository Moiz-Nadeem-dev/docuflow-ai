import { ArrowRight } from "lucide-react"
import { lazy, Suspense } from "react"
import { Link } from "react-router"
import { Marker } from "@/components/brand/marker"
import { HeroScene } from "@/components/landing/hero-scene"
import { Reveal } from "@/components/landing/reveal"
import { Benefits, DocumentTypes, Faq, Features, HowItWorks, Pricing } from "@/components/landing/sections"
import { Button } from "@/components/ui/button"
import { DEMO_PATH, START_PATH } from "@/lib/site"

const DashboardPreview = lazy(() => import("@/components/landing/dashboard-preview"))

export default function Landing() {
  return (
    <>
      <section className="overflow-hidden bg-radial-[at_75%_30%] from-(--glow) to-transparent to-60%">
        <div className="container-page grid items-center gap-14 py-14 lg:grid-cols-[1fr_1.05fr] lg:py-20">
          <div>
            <h1 className="text-display">
              Turn Business Documents Into <Marker>Organized Data</Marker> With AI.
            </h1>
            <p className="text-lead mt-6 max-w-lg text-muted-foreground">
              Upload invoices, receipts, and business documents. Let AI extract, validate, and organize the information automatically.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Button asChild size="lg" className="h-12 px-6 text-base"><Link to={START_PATH}>Start processing <ArrowRight /></Link></Button>
              <Button asChild size="lg" variant="outline" className="h-12 px-6 text-base"><Link to={DEMO_PATH}>Explore demo</Link></Button>
            </div>
            <p className="mt-5 text-sm text-muted-foreground">Works with invoices, receipts, purchase orders, and expenses. The demo needs no account.</p>
          </div>
          <HeroScene />
        </div>
      </section>
      <Features />
      <HowItWorks />
      <DocumentTypes />
      <section id="preview" className="border-y bg-card/50 py-20 sm:py-28">
        <div className="container-page">
          <Reveal className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <h2 className="text-section">See where the money is going</h2>
              <p className="text-lead mt-4 max-w-xl text-muted-foreground">This is the dashboard itself, running on sample data.</p>
            </div>
            <Button asChild variant="outline"><Link to={DEMO_PATH}>Open the full demo <ArrowRight /></Link></Button>
          </Reveal>
          <div className="mt-12 min-h-[36rem]">
            <Suspense fallback={<p className="text-muted-foreground">Loading preview…</p>}><DashboardPreview /></Suspense>
          </div>
        </div>
      </section>
      <Benefits />
      <Pricing />
      <Faq />
    </>
  )
}
