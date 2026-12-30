import { ChartColumn, ClipboardList, Copy, Download, Files, FileText, LayoutDashboard, LoaderCircle, LogOut, MessageSquareText, Receipt, ReceiptText, Settings, Wallet } from "lucide-react"
import { useState } from "react"
import { Link } from "react-router"
import { Notice } from "@/components/common/notice"
import { PrivateImage } from "@/components/common/PrivateImage"
import { Toaster } from "@/components/common/toaster"
import { NotificationBell } from "@/components/notifications/NotificationBell"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useProcessing } from "@/contexts/processing-context"
import { ProcessingProvider } from "@/contexts/ProcessingContext"
import { UploadProvider } from "@/contexts/UploadContext"
import { useDocumentUpload } from "@/contexts/upload-context"
import { useAccount, useAuth } from "@/hooks/useAuth"
import { toAppError } from "@/lib/errors"
import { DashboardLayout, type NavItem } from "./dashboard-layout"

const NAV: NavItem[] = [
  { label: "Dashboard", to: "/dashboard", icon: LayoutDashboard },
  { label: "All Documents", to: "/documents", icon: Files },
  { label: "Invoices", to: "/invoices", icon: ReceiptText },
  { label: "Receipts", to: "/receipts", icon: Receipt },
  { label: "Purchase Orders", to: "/purchase-orders", icon: ClipboardList },
  { label: "Expenses", to: "/expenses", icon: Wallet },
  { label: "General Documents", to: "/general-documents", icon: FileText },
  { label: "Duplicates", to: "/duplicates", icon: Copy },
  { label: "AI Assistant", to: "/assistant", icon: MessageSquareText },
  { label: "Analytics", to: "/analytics", icon: ChartColumn },
  { label: "Export Center", to: "/exports", icon: Download },
  { label: "Settings", to: "/settings", icon: Settings },
]

export function AppLayout() {
  return (
    <UploadProvider>
      <ProcessingProvider>
        <Shell />
      </ProcessingProvider>
      <Toaster />
    </UploadProvider>
  )
}

/** Shows that documents are still being processed, on any page. */
function ProcessingIndicator() {
  const { length } = useProcessing().items
  if (length === 0) return null
  return (
    <Link to="/documents" className="flex h-9 items-center gap-2 rounded-md px-2.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
      <LoaderCircle className="size-4 animate-spin" aria-hidden /> <span className="sr-only sm:not-sr-only">Processing</span> {length}
    </Link>
  )
}

/** Shows that uploads are still running when the user has left the Documents page. */
function UploadIndicator() {
  const active = useDocumentUpload().items.filter((item) => item.status === "uploading").length
  if (active === 0) return null
  return (
    <Link to="/documents" className="flex h-9 items-center gap-2 rounded-md px-2.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
      <LoaderCircle className="size-4 animate-spin" aria-hidden /> <span className="sr-only sm:not-sr-only">Uploading</span> {active}
    </Link>
  )
}

function Shell() {
  const { profile, organization } = useAccount()
  const { logout } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const initials = profile.full_name.split(/\s+/).slice(0, 2).map((word) => [...word][0]?.toUpperCase()).join("")

  return (
    <DashboardLayout
      items={NAV}
      banner={error && <Notice tone="error" className="rounded-none">{error}</Notice>}
      actions={
        <>
        <ProcessingIndicator />
        <UploadIndicator />
        <NotificationBell />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="overflow-hidden rounded-full bg-secondary text-xs font-semibold" aria-label="Account menu"><PrivateImage path={profile.avatar_path} alt="" className="size-full object-cover">{initials}</PrivateImage></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuLabel>
              <span className="block truncate">{profile.full_name}</span>
              <span className="block truncate font-normal text-muted-foreground">{profile.email}</span>
              <span className="mt-1 block truncate font-normal text-muted-foreground">{organization.name}</span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild><Link to="/settings"><Settings /> Settings</Link></DropdownMenuItem>
            <DropdownMenuItem onSelect={() => { setError(null); logout().catch((e: unknown) => setError(toAppError(e).message)) }}><LogOut /> Log out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        </>
      }
    />
  )
}
