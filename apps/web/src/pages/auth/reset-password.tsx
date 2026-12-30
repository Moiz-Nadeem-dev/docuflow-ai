import { zodResolver } from "@hookform/resolvers/zod"
import { useState } from "react"
import { useForm, useWatch } from "react-hook-form"
import { Link } from "react-router"
import { AuthHeading } from "@/components/auth/auth-page"
import { PasswordField, SubmitButton } from "@/components/auth/form-fields"
import { PasswordStrength } from "@/components/auth/password-strength"
import { LoadingScreen } from "@/components/common/loading-screen"
import { Notice } from "@/components/common/notice"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/hooks/useAuth"
import { toAppError } from "@/lib/errors"
import { resetPasswordSchema, type ResetPasswordValues } from "@/validations/auth.schema"

export default function ResetPassword() {
  const { status, isRecovering } = useAuth()
  const [done, setDone] = useState(false)

  if (done) {
    return (
      <>
        <AuthHeading title="Password changed" />
        <Notice tone="success">Use your new password the next time you log in.</Notice>
        <Button asChild size="lg" className="mt-6"><Link to="/dashboard" replace>Go to dashboard</Link></Button>
      </>
    )
  }
  if (status === "loading") return <LoadingScreen label="Checking your link" />
  if (!isRecovering) {
    return (
      <>
        <AuthHeading title="This link doesn't work" />
        <Notice tone="error">Reset links expire and can be used only once. Request a new one to continue.</Notice>
        <Button asChild size="lg" className="mt-6">
          {status === "signed_in" ? <Link to="/dashboard">Go to dashboard</Link> : <Link to="/forgot-password">Request a new link</Link>}
        </Button>
      </>
    )
  }
  return <ResetForm onDone={() => setDone(true)} />
}

function ResetForm({ onDone }: { onDone: () => void }) {
  const { user, changePassword } = useAuth()
  const { register, handleSubmit, setError, control, formState } = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: "", confirmPassword: "" },
  })
  const { errors, isSubmitting } = formState
  const password = useWatch({ control, name: "password" })

  const onSubmit = handleSubmit(async ({ password }) => {
    try {
      await changePassword(password)
      onDone()
    } catch (error) {
      setError("root", { message: toAppError(error).message })
    }
  })

  return (
    <>
      <AuthHeading title="Choose a new password">For <span className="break-all">{user?.email}</span></AuthHeading>
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        {errors.root && <Notice tone="error">{errors.root.message}</Notice>}
        <input type="email" autoComplete="username" value={user?.email ?? ""} readOnly hidden />
        <div className="space-y-2.5">
          <PasswordField label="New password" autoComplete="new-password" hint="At least 8 characters, with a letter and a number." error={errors.password?.message} {...register("password")} />
          <PasswordStrength password={password} />
        </div>
        <PasswordField label="Confirm new password" autoComplete="new-password" error={errors.confirmPassword?.message} {...register("confirmPassword")} />
        <SubmitButton pending={isSubmitting} pendingLabel="Saving">Save new password</SubmitButton>
      </form>
    </>
  )
}
