import { motion } from "framer-motion"
import { Outlet, useLocation } from "react-router"
import { Logo } from "@/components/brand/logo"
import { ThemeToggle } from "@/components/brand/theme-toggle"
import { Notice } from "@/components/common/notice"
import { isSupabaseConfigured } from "@/lib/supabase"

function SampleInvoice() {
  return (
    <div className="w-80 -rotate-3 rounded-lg bg-paper p-8 font-mono text-sm text-ink shadow-2xl shadow-black/40">
      <p className="font-sans text-xl font-bold tracking-tight"><span className="bg-marker px-1.5">Fennel Studio</span></p>
      <p className="mt-8">No. <span className="bg-marker-pink px-1.5">FS-0219</span></p>
      <p className="mt-2">Due <span className="bg-marker-blue px-1.5">Jan 8</span></p>
      <div className="mt-8 flex justify-between border-t border-ink/15 pt-5"><span>Website design</span><span>3,400.00</span></div>
      <div className="mt-24 flex justify-between border-t border-ink/15 pt-5 text-base font-semibold"><span>Total</span><span className="bg-marker-orange px-1.5">$3,400.00</span></div>
    </div>
  )
}

export function AuthLayout() {
  const { pathname } = useLocation()
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="flex flex-col px-5 py-5 sm:px-8">
        <header className="flex items-center justify-between"><Logo /><ThemeToggle /></header>
        <main className="flex flex-1 items-center justify-center py-10">
          <motion.div key={pathname} className="w-full max-w-sm" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
            {!isSupabaseConfigured && (
              <Notice tone="info" className="mb-6">Accounts aren't connected in this copy yet. Add the Supabase keys described in docs/SUPABASE_SETUP.md, then restart.</Notice>
            )}
            <Outlet />
          </motion.div>
        </main>
      </div>
      <div className="hidden place-items-center border-l bg-card bg-radial from-(--glow) to-transparent to-75% lg:grid" aria-hidden><SampleInvoice /></div>
    </div>
  )
}
