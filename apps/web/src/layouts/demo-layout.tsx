import { Activity, FileText, LayoutDashboard } from "lucide-react"
import { Link } from "react-router"
import { DashboardLayout, type NavItem } from "./dashboard-layout"

const NAV: NavItem[] = [
  { label: "Overview", to: "/demo", icon: LayoutDashboard },
  { label: "Documents", to: "/demo/documents", icon: FileText },
  { label: "Activity", to: "/demo/activity", icon: Activity },
]

export function DemoLayout() {
  return (
    <DashboardLayout
      items={NAV}
      banner={
        <p className="bg-marker px-4 py-2 text-center text-sm text-ink">
          Demo mode. Every company and amount here is invented. <Link to="/" className="font-semibold underline underline-offset-2">Exit demo</Link>
        </p>
      }
    />
  )
}
