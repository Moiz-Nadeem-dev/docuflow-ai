import { toAppError } from "@/lib/errors"
import { RECORDS } from "@/lib/records"
import { getSupabase } from "@/lib/supabase"
import type { NotificationRow, Preferences } from "@/types/database.types"

/** Every kind DocuFlow can really tell someone about, and the preference that turns it off. */
export const NOTIFICATION_TYPES = {
  notify_processed: { label: "Processing finished", text: "A document you processed is ready." },
  notify_failed: { label: "Processing failed", text: "A document you processed couldn't be read." },
  notify_validation: { label: "Validation issues", text: "A check found a problem in one of your records." },
  notify_duplicates: { label: "Possible duplicates", text: "One of your records looks like another one." },
  notify_overdue: { label: "Overdue invoices", text: "An invoice of your organization is past its due date." },
  notify_account: { label: "Account activity", text: "Your password or your role changed." },
} satisfies Partial<Record<keyof Preferences, { label: string; text: string }>>

export function describeNotification({ type, subject_id, kind, name }: NotificationRow): { title: string; text: string; to: string } {
  const record = kind ? `${RECORDS[kind].path}/${subject_id}` : "/dashboard"
  const what = name ?? (kind ? `Untitled ${RECORDS[kind].one}` : "")
  switch (type) {
    case "processed": return { title: "Document processed", text: what, to: `/documents/${subject_id}` }
    case "failed": return { title: "Processing failed", text: what, to: `/documents/${subject_id}` }
    case "validation": return { title: "Needs checking", text: what, to: record }
    case "duplicates": return { title: "Possible duplicate", text: what, to: record }
    case "overdue": return { title: "Invoice overdue", text: what, to: record }
    case "password_changed": return { title: "Your password was changed", text: "If it wasn't you, reset it now.", to: "/settings/security" }
    case "role_changed": return { title: "Your role changed", text: `You're now ${name === "admin" ? "an admin" : `a ${name}`}.`, to: "/settings/organization" }
  }
}

const SHOWN = 20
export async function loadNotifications(organizationId: string): Promise<{ rows: NotificationRow[]; unread: number }> {
  const db = getSupabase()
  const refreshed = await db.rpc("refresh_notifications", { organization_id: organizationId })
  if (refreshed.error) throw toAppError(refreshed.error)
  const [list, unread] = await Promise.all([
    db.from("notifications").select("*").eq("organization_id", organizationId).order("created_at", { ascending: false }).order("id").limit(SHOWN),
    db.from("notifications").select("id", { count: "exact", head: true }).eq("organization_id", organizationId).is("read_at", null),
  ])
  if (list.error) throw toAppError(list.error)
  if (unread.error) throw toAppError(unread.error)
  return { rows: list.data, unread: unread.count ?? 0 }
}

/** Marks one as read, or all of them. */
export async function markRead(organizationId: string, id: string | null) {
  const query = getSupabase().from("notifications").update({ read_at: new Date().toISOString() }).eq("organization_id", organizationId).is("read_at", null)
  const { error } = await (id ? query.eq("id", id) : query)
  if (error) throw toAppError(error)
}
