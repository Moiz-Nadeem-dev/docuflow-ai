import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"
import { useLocation, Link } from "react-router"
import { AuthHeading, TextLink } from "@/components/auth/auth-page"
import { PasswordField, SubmitButton, TextField } from "@/components/auth/form-fields"
import { Notice } from "@/components/common/notice"
import { useAuth } from "@/hooks/useAuth"
import { toAppError } from "@/lib/errors"
import { authLinkError } from "@/lib/supabase"
import { loginSchema, type LoginValues } from "@/validations/auth.schema"

export default function Login() {
  const { login, signedOutReason } = useAuth()
  const { state } = useLocation()
  const { register, handleSubmit, setError, formState } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  })
  const { errors, isSubmitting, isSubmitted } = formState

  // On success GuestRoute moves on, to the page they first asked for.
  const onSubmit = handleSubmit(({ email, password }) =>
    login(email, password).catch((error: unknown) => setError("root", { message: toAppError(error).message })),
  )

  return (
    <>
      <AuthHeading title="Log in">New here? <TextLink to="/register">Create an account</TextLink></AuthHeading>
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        {errors.root && <Notice tone="error">{errors.root.message}</Notice>}
        {!isSubmitted && authLinkError && <Notice tone="error">{toAppError({ code: authLinkError }).message}</Notice>}
        {!isSubmitted && signedOutReason === "expired" && <Notice tone="info">Your session has ended. Log in to pick up where you left off.</Notice>}
        {!isSubmitted && signedOutReason === "user" && <Notice tone="success">You're logged out.</Notice>}
        <TextField label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
        <PasswordField
          label="Password"
          autoComplete="current-password"
          error={errors.password?.message}
          aside={<Link to="/forgot-password" state={state} className="rounded-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">Forgot password?</Link>}
          {...register("password")}
        />
        <SubmitButton pending={isSubmitting} pendingLabel="Logging in">Log in</SubmitButton>
        <p className="text-sm text-muted-foreground">You'll stay logged in on this device until you log out.</p>
      </form>
    </>
  )
}
