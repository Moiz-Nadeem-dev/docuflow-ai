import type { User } from "@supabase/supabase-js"
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { AppError, toAppError } from "@/lib/errors"
import { isSupabaseConfigured, openedFromRecoveryLink } from "@/lib/supabase"
import * as authService from "@/services/auth.service"
import { setDisplayPreferences, type DateFormat } from "@/lib/preferences"
import { useTheme, type Theme } from "@/lib/theme"
import { getCurrentMembership, updateOrganization, type OrganizationChanges } from "@/services/organization.service"
import { getPreferences, getProfile, updatePreferences, updateProfile, type PreferenceChanges, type ProfileChanges } from "@/services/profile.service"
import { AuthContext, type Account, type AuthContextValue, type AuthStatus } from "./auth-context"

// Survives a refresh of the reset page, but not closing the tab.
const RECOVERY_KEY = "docuflow-recovering"

interface SessionState {
  status: AuthStatus
  user: User | null
  isRecovering: boolean
  signedOutReason: AuthContextValue["signedOutReason"]
}

type AccountState = { userId: string; account: Account | null; error: AppError | null }

function storeRecovery(active: boolean) {
  try {
    if (active) sessionStorage.setItem(RECOVERY_KEY, "1")
    else sessionStorage.removeItem(RECOVERY_KEY)
  } catch {
    // Storage blocked: recovery still works until the page is refreshed.
  }
}

function readRecovery() {
  try {
    return sessionStorage.getItem(RECOVERY_KEY) === "1"
  } catch {
    return false
  }
}

/** A person's own choices come first, then the organization's. */
function applyPreferences({ preferences, organization }: Account) {
  setDisplayPreferences({
    dateFormat: (preferences.date_format ?? organization.date_format) as DateFormat,
    timeZone: organization.time_zone,
    pageSize: preferences.page_size,
    currency: preferences.default_currency ?? organization.default_currency,
  })
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionState>({
    status: isSupabaseConfigured ? "loading" : "signed_out",
    user: null,
    isRecovering: false,
    signedOutReason: null,
  })
  const [accountState, setAccountState] = useState<AccountState | null>(null)
  const [reloads, setReloads] = useState(0)
  const loggingOut = useRef(false)
  const { setTheme } = useTheme()

  // The app's only auth listener. Supabase sends INITIAL_SESSION once the stored
  // session is checked, so no separate getSession() call can race with it. The
  // callback must stay synchronous: awaiting Supabase inside it can deadlock.
  useEffect(() => {
    if (!isSupabaseConfigured) return
    return authService.onAuthStateChange((event, next) => {
      // INITIAL_SESSION can arrive before PASSWORD_RECOVERY, so check the link as well.
      const startsRecovery = event === "PASSWORD_RECOVERY" || (event === "INITIAL_SESSION" && openedFromRecoveryLink && next !== null)
      if (startsRecovery) storeRecovery(true)
      if (!next) storeRecovery(false)
      const isRecovering = next !== null && (startsRecovery || readRecovery())
      const wasLoggingOut = loggingOut.current
      setSession((previous) =>
        next
          ? { status: "signed_in", user: next.user, isRecovering, signedOutReason: null }
          : {
              status: "signed_out",
              user: null,
              isRecovering: false,
              // SIGNED_OUT also fires on page load when a stored session can't be refreshed.
              signedOutReason: event === "SIGNED_OUT" ? (wasLoggingOut ? "user" : "expired") : previous.signedOutReason,
            },
      )
      if (!next) {
        setAccountState(null)
        setDisplayPreferences(null)
      }
    })
  }, [])

  // Keyed on the id, so hourly token refreshes don't reload the account.
  const userId = session.user?.id ?? null
  useEffect(() => {
    if (!userId) return
    let current = true
    Promise.all([getProfile(userId), getCurrentMembership(userId), getPreferences(userId)])
      .then(([profile, membership, preferences]) => {
        if (!current) return
        const account = { profile, ...membership, preferences }
        // Before the first page that uses them is drawn.
        applyPreferences(account)
        if (preferences.theme) setTheme(preferences.theme as Theme)
        setAccountState({ userId, account, error: null })
      })
      .catch((error: unknown) => current && setAccountState({ userId, account: null, error: toAppError(error) }))
    return () => {
      current = false
    }
  }, [userId, reloads, setTheme])

  const logout = useCallback(async () => {
    loggingOut.current = true
    try {
      await authService.signOut()
    } finally {
      loggingOut.current = false
    }
  }, [])

  const changePassword = useCallback(async (password: string) => {
    await authService.updatePassword(password)
    storeRecovery(false)
    setSession((previous) => ({ ...previous, isRecovering: false }))
  }, [])

  const replacePassword = useCallback(async (current: string, next: string) => {
    const email = session.user?.email
    if (!email) throw toAppError({ code: "session_expired" })
    await authService.checkPassword(email, current)
    await authService.updatePassword(next)
    await authService.signOutElsewhere().catch(() => {
      throw new AppError("Your password is changed, but your other devices couldn't be logged out. Try that again below.", "sign_out_failed")
    })
  }, [session.user?.email])

  const patchAccount = useCallback((id: string, changes: Partial<Account>) => {
    setAccountState((state) => {
      if (state?.userId !== id || !state.account) return state
      const account = { ...state.account, ...changes }
      applyPreferences(account)
      return { ...state, account }
    })
  }, [])
  const organizationId = accountState?.account?.organization.id ?? null
  const saveProfile = useCallback(async (changes: ProfileChanges) => {
    if (!userId) throw toAppError({ code: "session_expired" })
    patchAccount(userId, { profile: await updateProfile(userId, changes) })
  }, [userId, patchAccount])
  const savePreferences = useCallback(async (changes: PreferenceChanges) => {
    if (!userId) throw toAppError({ code: "session_expired" })
    patchAccount(userId, { preferences: await updatePreferences(userId, changes) })
  }, [userId, patchAccount])
  const saveOrganization = useCallback(async (changes: OrganizationChanges) => {
    if (!userId || !organizationId) throw toAppError({ code: "session_expired" })
    patchAccount(userId, { organization: await updateOrganization(organizationId, changes) })
  }, [userId, organizationId, patchAccount])

  const reloadAccount = useCallback(() => {
    setAccountState(null)
    setReloads((n) => n + 1)
  }, [])

  // Ignore anything loaded for a previous user, even for a single render.
  const own = accountState?.userId === userId ? accountState : null
  const value = useMemo<AuthContextValue>(
    () => ({
      ...session,
      account: own?.account ?? null,
      accountError: own?.error ?? null,
      login: authService.signIn,
      register: authService.signUp,
      logout,
      changePassword,
      replacePassword,
      saveProfile,
      saveOrganization,
      savePreferences,
      reloadAccount,
    }),
    [session, own, logout, changePassword, replacePassword, saveProfile, saveOrganization, savePreferences, reloadAccount],
  )
  return <AuthContext value={value}>{children}</AuthContext>
}
