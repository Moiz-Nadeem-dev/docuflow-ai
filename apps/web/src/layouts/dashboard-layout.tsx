import { motion } from "framer-motion"
import { Menu, PanelLeftClose, PanelLeftOpen, type LucideIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { NavLink, Outlet, useLocation } from "react-router"
import { Logo } from "@/components/brand/logo"
import { ThemeToggle } from "@/components/brand/theme-toggle"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { cn } from "cn"

export interface NavItem {
  label: string
  to: string
  icon: LucideIcon
}

function SidebarNav({ items, collapsed = false, onNavigate }: { items: NavItem[]; collapsed?: boolean; onNavigate?: () => void }) {
  return (
    <nav aria-label="Dashboard" className="flex flex-col gap-1">
      {items.map(({ label, to, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          // Pages below a section keep it marked, unless they have an entry of their own.
          end={items.some((other) => other.to.startsWith(`${to}/`))}
          onClick={onNavigate}
          title={collapsed ? label : undefined}
          aria-label={label}
          className={({ isActive }) =>
            cn(
              "flex h-10 items-center gap-3 overflow-hidden rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors",
              isActive ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
            )
          }
        >
          <Icon className="size-[1.125rem] shrink-0" />
          {!collapsed && label}
        </NavLink>
      ))}
    </nav>
  )
}

interface DashboardLayoutProps {
  items: NavItem[]
  /** Shown above the header, such as the demo notice. */
  banner?: ReactNode
  /** Shown at the right end of the header, such as the account menu. */
  actions?: ReactNode
}

/** Shell shared by the demo and the signed-in app. */
export function DashboardLayout({ items, banner, actions }: DashboardLayoutProps) {
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const { pathname } = useLocation()
  const title = (items.find((item) => item.to === pathname) ?? items.find((item) => pathname.startsWith(`${item.to}/`)))?.label ?? "Dashboard"

  return (
    <div className="flex min-h-dvh">
      <motion.aside
        className="sticky top-0 hidden h-dvh shrink-0 flex-col border-r bg-card/60 p-3 lg:flex"
        initial={false}
        animate={{ width: collapsed ? 68 : 236 }}
        transition={{ duration: 0.22, ease: "easeInOut" }}
      >
        <div className="mb-5 flex h-10 items-center px-1.5"><Logo compact={collapsed} /></div>
        <SidebarNav items={items} collapsed={collapsed} />
        <Button
          variant="ghost"
          className="mt-auto justify-start gap-3 px-3 text-muted-foreground"
          onClick={() => setCollapsed((value) => !value)}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <PanelLeftOpen /> : <><PanelLeftClose /> Collapse</>}
        </Button>
      </motion.aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {banner}
        <header className="glass sticky top-0 z-30 flex h-16 items-center gap-3 border-b px-4 sm:px-6">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation"><Menu /></Button>
            </SheetTrigger>
            <SheetContent side="left">
              <SheetHeader>
                <SheetTitle>DocuFlow AI</SheetTitle>
                <SheetDescription className="sr-only">Dashboard navigation</SheetDescription>
              </SheetHeader>
              <div className="px-3"><SidebarNav items={items} onNavigate={() => setMobileOpen(false)} /></div>
            </SheetContent>
          </Sheet>
          <h1 className="text-page">{title}</h1>
          <div className="ml-auto flex items-center gap-1"><ThemeToggle />{actions}</div>
        </header>
        <motion.main
          key={pathname}
          className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
        >
          <Outlet />
        </motion.main>
      </div>
    </div>
  )
}
