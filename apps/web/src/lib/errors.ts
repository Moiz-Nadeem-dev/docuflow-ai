/** An error whose message is written for the user. Everything else gets a generic message. */
export class AppError extends Error {
  readonly code: string
  constructor(message: string, code = "unknown") {
    super(message)
    this.name = "AppError"
    this.code = code
  }
}

const OFFLINE = "We couldn't reach the server. Check your connection and try again."
const GENERIC = "Something went wrong on our side. Please try again."

/** Supabase Auth error codes mapped to something a person can act on. */
const AUTH_MESSAGES: Record<string, string> = {
  invalid_credentials: "That email and password don't match. Check them, or reset your password.",
  email_not_confirmed: "Confirm your email first. Use the link we sent when you signed up.",
  user_already_exists: "This email already has an account. Log in, or reset your password.",
  email_exists: "This email already has an account. Log in, or reset your password.",
  weak_password: "That password is too easy to guess. Try a longer one, or mix in numbers and symbols.",
  same_password: "Choose a password that's different from your current one.",
  email_address_invalid: "That email address can't be used. Check it for typos.",
  email_address_not_authorized: "This project can't send email to that address yet. The site owner needs to set up an email provider.",
  signup_disabled: "New sign-ups are closed right now.",
  user_banned: "This account has been suspended.",
  over_email_send_rate_limit: "Too many emails were requested. Wait a while, then try again.",
  over_request_rate_limit: "Too many attempts. Wait a few minutes, then try again.",
  otp_expired: "That link has expired or was already used. Request a new one.",
  session_not_found: "Your session has ended. Log in again.",
  session_expired: "Your session has ended. Log in again.",
  refresh_token_not_found: "Your session has ended. Log in again.",
}

/** Database error codes. DF codes come from our own triggers in supabase/migrations. */
const DATABASE_MESSAGES: Record<string, string> = {
  "42501": "You're not allowed to do that.",
  "23514": "That value can't be used. Check it and try again.",
  DF010: "This document is already being processed.",
  DF011: "Your organization has reached its processing limit: 20 documents an hour, 60 a day. Try again later.",
  DF012: "Agree to AI processing first.",
  DF013: "This document no longer exists, or you can't open it.",
  DF014: "This processing job has already ended. Start it again.",
  "22P02": "That value can't be used. Check it and try again.",
  "22003": "That amount is too large.",
  "22007": "That date doesn't exist. Check it and try again.",
  "22008": "That date doesn't exist. Check it and try again.",
  "22023": "That value can't be used. Check it and try again.",
  DF020: "This vendor already has an invoice with this number. Open the existing invoice, or change the number.",
  DF021: "That's more than the balance left on this invoice.",
  DF022: "This invoice is cancelled. Reopen it to record a payment.",
  DF023: "This invoice has no total yet. Add the total first, so the balance can be worked out.",
  DF024: "Someone changed this while you were editing. Load the latest version, then make your changes again.",
  DF025: "This invoice has payments, so it can't be filed as something else. Remove the payments first.",
  DF026: "This record no longer exists, or you can't open it.",
  DF027: "Someone else already decided about this pair. Their decision is shown now.",
  DF030: "Your organization has reached the assistant's limit: 30 requests an hour, 100 a day. Try again later.",
  DF031: "Agree to using the assistant first.",
  DF032: "The assistant is still answering your last question. Wait a moment, then try again.",
  DF033: "This conversation no longer exists, or you can't open it.",
  DF001: "The uploaded file didn't arrive. Please try again.",
}

type MaybeError = { code?: unknown; name?: unknown; message?: unknown; status?: unknown }

function isOffline({ name, message, status }: MaybeError) {
  return name === "AuthRetryableFetchError" || status === 0 || (typeof message === "string" && /failed to fetch|networkerror|load failed/i.test(message))
}

/** Never lets a raw database or auth message through to the page. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error
  const source: MaybeError = typeof error === "object" && error !== null ? error : {}
  const code = typeof source.code === "string" && source.code ? source.code : "unknown"
  if (Object.hasOwn(AUTH_MESSAGES, code)) return new AppError(AUTH_MESSAGES[code]!, code)
  if (Object.hasOwn(DATABASE_MESSAGES, code)) return new AppError(DATABASE_MESSAGES[code]!, code)
  if (source.name === "AuthSessionMissingError" || code === "PGRST301" || code === "PGRST303") return new AppError(AUTH_MESSAGES.session_expired!, "session_expired")
  if (isOffline(source)) return new AppError(OFFLINE, "offline")
  if (import.meta.env.DEV) console.warn("Unmapped error", error)
  return new AppError(GENERIC, code)
}
