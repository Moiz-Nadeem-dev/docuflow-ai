import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/types/database.types"
import { AppError } from "./errors"

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

export const isSupabaseConfigured = Boolean(url && key)

/**
 * What an email link left in the URL: `#error_code=otp_expired` or `#type=recovery`.
 * Read before the client starts, because it clears the hash and redirects drop it.
 */
const linkParams = new URLSearchParams(window.location.hash.slice(1))
export const authLinkError = linkParams.get("error_code")
export const openedFromRecoveryLink = linkParams.get("type") === "recovery"

// The landing page and demo work without Supabase, so a missing key is not fatal here.
const client: SupabaseClient<Database> | null =
  url && key
    ? createClient<Database>(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
    : null

export function getSupabase(): SupabaseClient<Database> {
  if (!client) throw new AppError("Accounts aren't set up in this copy of DocuFlow yet.", "not_configured")
  return client
}
