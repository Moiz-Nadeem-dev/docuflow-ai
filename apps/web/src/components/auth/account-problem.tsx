import { useState } from "react"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/hooks/useAuth"
import { toAppError } from "@/lib/errors"

/** Signed in, but the profile or organization couldn't be loaded. */
export function AccountProblem() {
  const { accountError, reloadAccount, logout } = useAuth()
  const [logoutError, setLogoutError] = useState<string | null>(null)
  return (
    <main className="container-page grid min-h-dvh max-w-xl content-center gap-4">
      <h1 className="text-page">We couldn't open your workspace</h1>
      <p role="alert" className="text-muted-foreground">{logoutError ?? accountError?.message}</p>
      <div className="flex gap-3">
        <Button onClick={reloadAccount}>Try again</Button>
        <Button variant="outline" onClick={() => logout().catch((error: unknown) => setLogoutError(toAppError(error).message))}>Log out</Button>
      </div>
    </main>
  )
}
