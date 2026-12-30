import type { User } from "@supabase/supabase-js"
import { createContext } from "react"
import type { AppError } from "@/lib/errors"
import type { OrganizationChanges } from "@/services/organization.service"
import type { PreferenceChanges, ProfileChanges } from "@/services/profile.service"
import type { Organization, OrganizationRole, Preferences, Profile } from "@/types/database.types"

export interface Account {
  profile: Profile
  organization: Organization
  role: OrganizationRole
  preferences: Preferences
}

export type AuthStatus = "loading" | "signed_out" | "signed_in"

export interface AuthContextValue {
  /** `loading` until the stored session has been checked. Never redirect while it is. */
  status: AuthStatus
  user: User | null
  /** Profile, organization and role. Null while loading or if loading failed. */
  account: Account | null
  accountError: AppError | null
  /** True after opening a password reset link, until the password is changed. */
  isRecovering: boolean
  /** Why there is no session, so the login page can explain it. */
  signedOutReason: "user" | "expired" | null
  login: (email: string, password: string) => Promise<void>
  /** Resolves to true when the email address still has to be confirmed. */
  register: (input: { fullName: string; email: string; password: string }) => Promise<boolean>
  logout: () => Promise<void>
  changePassword: (password: string) => Promise<void>
  /** Checks the current password first, then logs out every other device. */
  replacePassword: (current: string, next: string) => Promise<void>
  /** Each saves to the database, then updates the account everywhere in the app. */
  saveProfile: (changes: ProfileChanges) => Promise<void>
  saveOrganization: (changes: OrganizationChanges) => Promise<void>
  savePreferences: (changes: PreferenceChanges) => Promise<void>
  reloadAccount: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)
