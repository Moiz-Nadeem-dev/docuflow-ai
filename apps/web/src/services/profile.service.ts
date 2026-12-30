import { AppError, toAppError } from "@/lib/errors"
import { getSupabase } from "@/lib/supabase"
import type { Preferences, Profile } from "@/types/database.types"

export async function getProfile(userId: string): Promise<Profile> {
  const { data, error } = await getSupabase().from("profiles").select("*").eq("id", userId).maybeSingle()
  if (error) throw toAppError(error)
  if (!data) throw new AppError("Your profile is missing. Contact support so we can restore it.", "profile_missing")
  return data
}

export type ProfileChanges = Partial<Pick<Profile, "full_name" | "avatar_path" | "deletion_requested_at">>
export async function updateProfile(userId: string, changes: ProfileChanges): Promise<Profile> {
  const { data, error } = await getSupabase().from("profiles").update(changes).eq("id", userId).select().maybeSingle()
  if (error) throw toAppError(error)
  if (!data) throw new AppError("Your profile wasn't saved. Log in again and retry.", "profile_missing")
  return data
}

export async function getPreferences(userId: string): Promise<Preferences> {
  const { data, error } = await getSupabase().from("user_preferences").select("*").eq("user_id", userId).maybeSingle()
  if (error) throw toAppError(error)
  if (!data) throw new AppError("Your preferences are missing. Contact support so we can restore them.", "profile_missing")
  return data
}

export type PreferenceChanges = Partial<Omit<Preferences, "id" | "user_id" | "created_at" | "updated_at">>
export async function updatePreferences(userId: string, changes: PreferenceChanges): Promise<Preferences> {
  const { data, error } = await getSupabase().from("user_preferences").update(changes).eq("user_id", userId).select().maybeSingle()
  if (error) throw toAppError(error)
  if (!data) throw new AppError("Your preferences weren't saved. Log in again and retry.", "profile_missing")
  return data
}
