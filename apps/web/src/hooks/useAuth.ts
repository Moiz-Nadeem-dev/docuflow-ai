import { use } from "react"
import { AuthContext, type Account } from "@/contexts/auth-context"

export function useAuth() {
  const context = use(AuthContext)
  if (!context) throw new Error("useAuth must be used inside AuthProvider")
  return context
}

/** For pages under ProtectedRoute, which only renders them once the account is loaded. */
export function useAccount(): Account {
  const { account } = useAuth()
  if (!account) throw new Error("useAccount must be used under ProtectedRoute")
  return account
}
