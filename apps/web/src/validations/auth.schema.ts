import { z } from "zod"

const email = z.string().trim().min(1, "Enter your email.").pipe(z.email("Enter a valid email, like name@company.com."))

const newPassword = z
  .string()
  .min(8, "Use at least 8 characters.")
  // Supabase hashes with bcrypt, which ignores everything past 72 bytes.
  .refine((value) => new TextEncoder().encode(value).length <= 72, "Use a shorter password (72 characters at most).")
  .refine((value) => /\p{L}/u.test(value) && /\d/.test(value), "Include at least one letter and one number.")

export const fullNameSchema = z.object({
  fullName: z.string().trim().min(1, "Enter your name.").max(100, "Use 100 characters or fewer."),
})

export const loginSchema = z.object({ email, password: z.string().min(1, "Enter your password.") })

export const forgotPasswordSchema = z.object({ email })

const passwordsMatch = {
  check: (value: { password: string; confirmPassword: string }) => value.password === value.confirmPassword,
  options: { path: ["confirmPassword"], message: "The passwords don't match.", when: () => true },
}

export const resetPasswordSchema = z
  .object({ password: newPassword, confirmPassword: z.string().min(1, "Enter the password again.") })
  .refine(passwordsMatch.check, passwordsMatch.options)

export const registerSchema = fullNameSchema
  .extend({
    email,
    password: newPassword,
    confirmPassword: z.string().min(1, "Enter the password again."),
    acceptTerms: z.boolean().refine((value) => value, "Accept the terms to create an account."),
  })
  .refine(passwordsMatch.check, passwordsMatch.options)

export type FullNameValues = z.infer<typeof fullNameSchema>
export type LoginValues = z.infer<typeof loginSchema>
export type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>
export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>
export type RegisterValues = z.infer<typeof registerSchema>

export const STRENGTH_LABELS = ["Too short", "Weak", "Fair", "Good", "Strong"] as const

/** A rough guide for the meter, 0 to 4. Length counts most; repeats and common words count against it. */
export function passwordStrength(password: string): 0 | 1 | 2 | 3 | 4 {
  if (password.length < 8) return 0
  const kinds = [/\p{Ll}/u, /\p{Lu}/u, /\d/, /[^\p{L}\d]/u].filter((kind) => kind.test(password)).length
  let score = 1 + Number(password.length >= 12) + Number(password.length >= 16) + Number(kinds >= 3)
  if (new Set(password).size < 6 || /password|qwerty|12345|letmein|admin/i.test(password)) score = 1
  return Math.min(4, score) as 1 | 2 | 3 | 4
}
