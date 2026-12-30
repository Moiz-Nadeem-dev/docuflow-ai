import { Navigate, Outlet, useLocation, type Location } from "react-router"
import { AccountProblem } from "@/components/auth/account-problem"
import { LoadingScreen } from "@/components/common/loading-screen"
import { useAuth } from "@/hooks/useAuth"

/** Where to go after login. Only ever a path our own router stored, so it can't point off-site. */
function intendedPath(location: Location): string {
  const from = (location.state as { from?: unknown } | null)?.from
  return typeof from === "string" && from.startsWith("/") && !from.startsWith("//") ? from : "/dashboard"
}

/** Signed-in pages. The database enforces access; this only decides what to show. */
export function ProtectedRoute() {
  const { status, account, accountError, isRecovering, signedOutReason } = useAuth()
  const location = useLocation()

  if (status === "loading") return <LoadingScreen label="Checking your session" />
  if (status === "signed_out") {
    // After choosing to log out, the next person shouldn't land on this page.
    const state = signedOutReason === "user" ? null : { from: location.pathname + location.search }
    return <Navigate to="/login" replace state={state} />
  }
  // A reset link signs you in, but only to choose a new password.
  if (isRecovering) return <Navigate to="/reset-password" replace />
  if (accountError) return <AccountProblem />
  if (!account) return <LoadingScreen label="Opening your workspace" />
  return <Outlet />
}

/** Login, registration and forgot password. Signed-in users skip them. */
export function GuestRoute() {
  const { status, isRecovering } = useAuth()
  const location = useLocation()
  if (status === "loading") return <LoadingScreen label="Checking your session" />
  if (status === "signed_in") return <Navigate to={isRecovering ? "/reset-password" : intendedPath(location)} replace />
  return <Outlet />
}
