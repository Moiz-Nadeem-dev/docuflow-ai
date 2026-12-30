import { zodResolver } from "@hookform/resolvers/zod"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { AuthHeading, TextLink } from "@/components/auth/auth-page"
import { SubmitButton, TextField } from "@/components/auth/form-fields"
import { Notice } from "@/components/common/notice"
import { Button } from "@/components/ui/button"
import { toAppError } from "@/lib/errors"
import { sendPasswordReset } from "@/services/auth.service"
import { forgotPasswordSchema, type ForgotPasswordValues } from "@/validations/auth.schema"

export default function ForgotPassword() {
  const [sentTo, setSentTo] = useState<string | null>(null)
  const { register, handleSubmit, setError, formState } = useForm<ForgotPasswordValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  })
  const { errors, isSubmitting } = formState

  const onSubmit = handleSubmit(({ email }) =>
    sendPasswordReset(email).then(
      () => setSentTo(email),
      (error: unknown) => setError("root", { message: toAppError(error).message }),
    ),
  )

  if (sentTo) {
    return (
      <>
        <AuthHeading title="Check your email" />
        <div className="space-y-5">
          {/* Worded so it doesn't reveal whether the address has an account. */}
          <Notice tone="success">If <strong className="font-semibold break-all">{sentTo}</strong> has an account, a link to reset the password is on its way.</Notice>
          <p className="text-sm text-muted-foreground">The link works once and expires. Check your spam folder if it doesn't arrive.</p>
          <Button variant="outline" onClick={() => setSentTo(null)}>Use a different email</Button>
        </div>
      </>
    )
  }

  return (
    <>
      <AuthHeading title="Reset your password">We'll email you a link to choose a new one.</AuthHeading>
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        {errors.root && <Notice tone="error">{errors.root.message}</Notice>}
        <TextField label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
        <SubmitButton pending={isSubmitting} pendingLabel="Sending link">Send reset link</SubmitButton>
        <p className="text-sm text-muted-foreground">Remembered it? <TextLink to="/login">Log in</TextLink></p>
      </form>
    </>
  )
}
