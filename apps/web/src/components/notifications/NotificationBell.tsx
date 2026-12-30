import { Bell, Settings } from "lucide-react"
import { useCallback, useEffect } from "react"
import { Link } from "react-router"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useAccount } from "@/hooks/useAuth"
import { useLoaded } from "@/hooks/useDocuments"
import { toAppError } from "@/lib/errors"
import { formatDate, formatTime } from "@/lib/format"
import { showToast } from "@/lib/toast"
import { describeNotification, loadNotifications, markRead } from "@/services/notification.service"

const CHECK_EVERY = 60_000

export function NotificationBell() {
  const { id } = useAccount().organization
  const { data, error, reload } = useLoaded(useCallback(() => loadNotifications(id), [id]))
  useEffect(() => {
    const check = () => document.visibilityState === "visible" && reload()
    const timer = setInterval(check, CHECK_EVERY)
    document.addEventListener("visibilitychange", check)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", check)
    }
  }, [reload])
  const read = (one: string | null) => markRead(id, one).then(reload, (reason: unknown) => showToast("error", toAppError(reason).message))
  const unread = data?.unread ?? 0
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}>
          <Bell />
          {unread > 0 && <span aria-hidden className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[0.625rem] font-semibold text-primary-foreground tabular-nums">{unread > 99 ? "99+" : unread}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[min(32rem,var(--radix-dropdown-menu-content-available-height))] w-80 overflow-y-auto">
        <DropdownMenuLabel>Notifications</DropdownMenuLabel>
        {error && <p role="alert" className="px-2 py-3 text-sm text-destructive">{error}</p>}
        {!error && data?.rows.length === 0 && <p className="px-2 pt-1 pb-3 text-sm text-muted-foreground">Nothing yet. Finished processing, problems, and overdue invoices show up here.</p>}
        {data?.rows.map((row) => {
          const { title, text, to } = describeNotification(row)
          const at = new Date(row.created_at)
          return (
            <DropdownMenuItem key={row.id} asChild onSelect={() => void (row.read_at ?? read(row.id))}>
              <Link to={to} className="flex items-start gap-2.5">
                <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${row.read_at ? "" : "bg-primary"}`} />
                <span className="min-w-0">
                  <span className="block font-medium">{title}{!row.read_at && <span className="sr-only">, unread</span>}</span>
                  <span className="block truncate">{text}</span>
                  <span className="block text-xs text-muted-foreground">{formatDate(at)}, {formatTime(at)}</span>
                </span>
              </Link>
            </DropdownMenuItem>
          )
        })}
        <DropdownMenuSeparator />
        {unread > 0 && <DropdownMenuItem onSelect={() => void read(null)}>Mark all as read</DropdownMenuItem>}
        <DropdownMenuItem asChild><Link to="/settings/notifications"><Settings /> Notification settings</Link></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
