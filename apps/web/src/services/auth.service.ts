import type { AuthChangeEvent, Session } from "@supabase/supabase-js"
import { AppError, toAppError } from "@/lib/errors"
import { getSupabase } from "@/lib/supabase"

/** Runs a Supabase Auth call and turns any failure, thrown or returned, into an AppError. */
async function run<R extends { data: unknown; error: unknown }>(call: () => Promise<R>): Promise<R["data"]> {
  let result: R
  try {
    result = await call()
  } catch (error) {
    throw toAppError(error)
  }
  if (result.error) throw toAppError(result.error)
  return result.data
}

const urlFor = (path: string) => `${window.location.origin}${path}`

export async function signIn(email: string, password: string) {
  await run(() => getSupabase().auth.signInWithPassword({ email, password }))
}

/** Resolves to true when the user still has to confirm their email address. */
export async function signUp(input: { fullName: string; email: string; password: string }): Promise<boolean> {
  const { user, session } = await run(() =>
    getSupabase().auth.signUp({
      email: input.email,
      password: input.password,
      options: {
        // The database trigger reads full_name to create the profile and organization.
        data: { full_name: input.fullName, terms_accepted_at: new Date().toISOString() },
        emailRedirectTo: urlFor("/dashboard"),
      },
    }),
  )
  // With email confirmation on, Supabase answers a taken address with a user that has no identities.
  if (!session && user?.identities?.length === 0) throw toAppError({ code: "user_already_exists" })
  return session === null
}

export async function resendConfirmation(email: string) {
  await run(() => getSupabase().auth.resend({ type: "signup", email, options: { emailRedirectTo: urlFor("/dashboard") } }))
}

export async function sendPasswordReset(email: string) {
  await run(() => getSupabase().auth.resetPasswordForEmail(email, { redirectTo: urlFor("/reset-password") }))
}

export async function updatePassword(password: string) {
  await run(() => getSupabase().auth.updateUser({ password }))
}

/** Confirms it's really them before a sensitive change. */
export async function checkPassword(email: string, password: string) {
  try {
    await signIn(email, password)
  } catch (error) {
    const known = toAppError(error)
    throw known.code === "invalid_credentials" ? new AppError("Your current password isn't right.", "wrong_password") : known
  }
}

export async function signOutElsewhere() {
  await run(async () => ({ data: null, ...(await getSupabase().auth.signOut({ scope: "others" })) }))
}

/** Ends the session on this device only. */
export async function signOut() {
  await run(async () => ({ data: null, ...(await getSupabase().auth.signOut({ scope: "local" })) }))
}

export function onAuthStateChange(listener: (event: AuthChangeEvent, session: Session | null) => void) {
  const { data } = getSupabase().auth.onAuthStateChange(listener)
  return () => data.subscription.unsubscribe()
}

