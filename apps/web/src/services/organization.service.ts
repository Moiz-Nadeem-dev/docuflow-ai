import { AppError, toAppError } from "@/lib/errors"
import { getSupabase } from "@/lib/supabase"
import type { Organization, OrganizationRole } from "@/types/database.types"

export interface Membership {
  organization: Organization
  role: OrganizationRole
}

/** The first organization the user joined. A switcher can replace this once teams exist. */
export async function getCurrentMembership(userId: string): Promise<Membership> {
  const { data, error } = await getSupabase()
    .from("organization_members")
    .select("role, organization:organizations(*)")
    .eq("user_id", userId)
    .order("created_at")
    .limit(1)
    .maybeSingle()
  if (error) throw toAppError(error)
  if (!data?.organization) throw new AppError("You don't belong to an organization yet. Contact support so we can fix it.", "organization_missing")
  return { organization: data.organization, role: data.role }
}

export type OrganizationChanges = Partial<Pick<Organization, "name" | "logo_path" | "business_email" | "business_phone" | "business_address" | "country" | "default_currency" | "time_zone" | "date_format">>
/** The database lets only owners and admins do this. */
export async function updateOrganization(id: string, changes: OrganizationChanges): Promise<Organization> {
  const { data, error } = await getSupabase().from("organizations").update(changes).eq("id", id).select().maybeSingle()
  if (error) throw toAppError(error)
  if (!data) throw new AppError("Only owners and admins can change the organization.", "not_allowed")
  return data
}
