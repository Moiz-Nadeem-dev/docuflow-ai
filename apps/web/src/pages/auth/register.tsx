import { zodResolver } from "@hookform/resolvers/zod"
import { useState } from "react"
import { useForm, useWatch } from "react-hook-form"
import { Link } from "react-router"
import { AuthHeading, TextLink } from "@/components/auth/auth-page"
import { PasswordField, SubmitButton, TextField } from "@/components/auth/form-fields"
import { PasswordStrength } from "@/components/auth/password-strength"
import { Notice } from "@/components/common/notice"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/hooks/useAuth"
import { toAppError } from "@/lib/errors"
import { resendConfirmation } from "@/services/auth.service"
import { registerSchema, type RegisterValues } from "@/validations/auth.schema"

export default function Register() {
  const { register: createAccount } = useAuth()
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null)
  const { register, handleSubmit, setError, control, formState } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { fullName: "", email: "", password: "", confirmPassword: "", acceptTerms: false },
  })
  const { errors, isSubmitting } = formState
  const password = useWatch({ control, name: "password" })

  const onSubmit = handleSubmit(async ({ fullName, email, password }) => {
    try {
      // If no confirmation is needed they are signed in already, and GuestRoute moves on.
      if (await createAccount({ fullName, email, password })) setConfirmEmail(email)
    } catch (error) {
      setError("root", { message: toAppError(error).message })
    }
  })

  if (confirmEmail) return <ConfirmEmail email={confirmEmail} />

  return (
    <>
      <AuthHeading title="Create your account">Already have one? <TextLink to="/login">Log in</TextLink></AuthHeading>
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        {errors.root && <Notice tone="error">{errors.root.message}</Notice>}
        <TextField label="Full name" autoComplete="name" error={errors.fullName?.message} {...register("fullName")} />
        <TextField label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
        <div className="space-y-2.5">
          <PasswordField label="Password" autoComplete="new-password" hint="At least 8 characters, with a letter and a number." error={errors.password?.message} {...register("password")} />
          <PasswordStrength password={password} />
        </div>
        <PasswordField label="Confirm password" autoComplete="new-password" error={errors.confirmPassword?.message} {...register("confirmPassword")} />
        <div>
          <div className="flex items-start gap-2.5 text-sm">
            <input
              id="accept-terms"
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 accent-primary"
              aria-invalid={errors.acceptTerms ? true : undefined}
              aria-describedby={errors.acceptTerms ? "accept-terms-error" : undefined}
              {...register("acceptTerms")}
            />
            <label htmlFor="accept-terms">
              I accept the <Link to="/terms" target="_blank" className="underline underline-offset-4">terms of use</Link> and have read the{" "}
              <Link to="/privacy" target="_blank" className="underline underline-offset-4">privacy notice</Link>.
            </label>
          </div>
          {errors.acceptTerms && <p id="accept-terms-error" role="alert" className="mt-1.5 text-sm text-destructive">{errors.acceptTerms.message}</p>}
        </div>
        <SubmitButton pending={isSubmitting} pendingLabel="Creating account">Create account</SubmitButton>
      </form>
    </>
  )
}

function ConfirmEmail({ email }: { email: string }) {
  const [state, setState] = useState<{ pending: boolean; error?: string; sent?: boolean }>({ pending: false })
  async function resend() {
    setState({ pending: true })
    try {
      await resendConfirmation(email)
      setState({ pending: false, sent: true })
    } catch (error) {
      setState({ pending: false, error: toAppError(error).message })
    }
  }
  return (
    <>
      <AuthHeading title="Check your email" />
      <div className="space-y-5">
        <Notice tone="success">Your account was created. Open the link we sent to <strong className="font-semibold break-all">{email}</strong> to confirm it and go to your dashboard.</Notice>
        {state.error && <Notice tone="error">{state.error}</Notice>}
        {state.sent && <Notice tone="success">We sent another link. Use the newest email.</Notice>}
        <p className="text-sm text-muted-foreground">Nothing there? Check your spam folder first.</p>
        <div className="flex gap-3">
          <Button variant="outline" disabled={state.pending} onClick={() => void resend()}>{state.pending ? "Sending" : "Send it again"}</Button>
          <Button asChild variant="ghost"><Link to="/login">Go to log in</Link></Button>
        </div>
      </div>
    </>
  )
}
