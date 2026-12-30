import { zodResolver } from "@hookform/resolvers/zod"
import { useCallback, useEffect, useState } from "react"
import { useForm, useWatch } from "react-hook-form"
import { Link } from "react-router"
import { PasswordField, SubmitButton, TextField } from "@/components/auth/form-fields"
import { PasswordStrength } from "@/components/auth/password-strength"
import { Notice } from "@/components/common/notice"
import { ConfirmDialog } from "@/components/records/ConfirmDialog"
import { Button } from "@/components/ui/button"
import { useAccount, useAuth } from "@/hooks/useAuth"
import { toAppError } from "@/lib/errors"
import { exportLink } from "@/lib/export/choices"
import { formatDate } from "@/lib/format"
import { showToast } from "@/lib/toast"
import { hasAcceptedAssistant, setAssistantAccepted } from "@/services/assistant.service"
import { signOutElsewhere } from "@/services/auth.service"
import { hasAcceptedAi, setAiAccepted } from "@/services/processing.service"
import { fullNameSchema, type FullNameValues } from "@/validations/auth.schema"
import { changePasswordSchema, type ChangePasswordValues } from "@/validations/settings.schema"
import { ImageField, Section } from "./parts"

export function ProfileSettings() {
  const { profile } = useAccount()
  const { saveProfile } = useAuth()
  const { register, handleSubmit, setError, reset, formState } = useForm<FullNameValues>({ resolver: zodResolver(fullNameSchema), defaultValues: { fullName: profile.full_name } })
  const { errors, isSubmitting, isDirty } = formState
  const submit = handleSubmit(async ({ fullName }) => {
    try {
      await saveProfile({ full_name: fullName })
      reset({ fullName })
      showToast("success", "Name saved.")
    } catch (error) {
      setError("root", { message: toAppError(error).message })
    }
  })
  return (
    <Section title="Profile" text="How you appear in DocuFlow.">
      <div className="space-y-6">
        <ImageField folder="user" ownerId={profile.id} path={profile.avatar_path} name="Profile picture" fallback={[...profile.full_name][0]?.toUpperCase() ?? ""} save={(path) => saveProfile({ avatar_path: path })} />
        <form onSubmit={submit} noValidate className="space-y-5">
          {errors.root && <Notice tone="error">{errors.root.message}</Notice>}
          <TextField label="Full name" autoComplete="name" error={errors.fullName?.message} {...register("fullName")} />
          <TextField label="Email" type="email" value={profile.email} readOnly hint="You use this to log in. It can't be changed here yet." />
          <SubmitButton pending={isSubmitting} pendingLabel="Saving" disabled={isSubmitting || !isDirty} className="w-auto">Save name</SubmitButton>
        </form>
      </div>
    </Section>
  )
}

export function SecuritySettings() {
  const { profile } = useAccount()
  const { replacePassword } = useAuth()
  const [confirming, setConfirming] = useState(false)
  const { register, handleSubmit, setError, reset, control, formState } = useForm<ChangePasswordValues>({ resolver: zodResolver(changePasswordSchema), defaultValues: { current: "", password: "", confirmPassword: "" } })
  const { errors, isSubmitting } = formState
  const password = useWatch({ control, name: "password" })
  const submit = handleSubmit(async ({ current, password }) => {
    try {
      await replacePassword(current, password)
      reset()
      showToast("success", "Password changed. Your other devices are logged out.")
    } catch (reason) {
      const error = toAppError(reason)
      setError(error.code === "wrong_password" ? "current" : error.code === "same_password" || error.code === "weak_password" ? "password" : "root", { message: error.message })
    }
  })
  return (
    <>
      <Section title="Password" text="Changing it logs out your other devices.">
        <form onSubmit={submit} noValidate className="space-y-5">
          {errors.root && <Notice tone="error">{errors.root.message}</Notice>}
          {/* Lets password managers save the new password under the right account. */}
          <input type="email" autoComplete="username" value={profile.email} readOnly hidden />
          <PasswordField label="Current password" autoComplete="current-password" error={errors.current?.message} {...register("current")} />
          <PasswordField label="New password" autoComplete="new-password" hint="At least 8 characters, with a letter and a number." error={errors.password?.message} {...register("password")} />
          <PasswordStrength password={password} />
          <PasswordField label="New password again" autoComplete="new-password" error={errors.confirmPassword?.message} {...register("confirmPassword")} />
          <SubmitButton pending={isSubmitting} pendingLabel="Changing" className="w-auto">Change password</SubmitButton>
        </form>
      </Section>
      <Section title="Other devices" text="If you used a shared computer, or think someone else has access.">
        <Button variant="outline" onClick={() => setConfirming(true)}>Log out other devices</Button>
        {confirming && (
          <ConfirmDialog title="Log out other devices?" confirm="Log out" pending="Logging out" destructive={false} onClose={() => setConfirming(false)} onConfirm={async () => { await signOutElsewhere(); showToast("success", "Your other devices are logged out.") }}>
            You stay logged in here. Other devices can keep showing what's already open for up to an hour.
          </ConfirmDialog>
        )}
      </Section>
    </>
  )
}

export function PrivacySettings() {
  const { profile, organization, role } = useAccount()
  return (
    <>
      <Section title="AI processing" text="Extracting data from your documents with Google Gemini."><AiConsent userId={profile.id} load={hasAcceptedAi} save={setAiAccepted} stop="Stop allowing AI processing"
          on="Allowed. When you process a document, its text is sent to Google. On the free tier, Google may use it to improve its products, so don't process confidential documents."
          off="Off. No document text is sent to Google. You'll be asked before the first document is processed." /></Section>
      <Section title="AI assistant" text="Answering questions about your records, and explaining insights, with Google Gemini."><AiConsent userId={profile.id} load={hasAcceptedAssistant} save={setAssistantAccepted} stop="Stop allowing the assistant"
          on="Allowed. Your questions, and the record details needed to answer them, are sent to Google. On the free tier, Google may use them to improve its products."
          off="Off. No questions or figures are sent to Google. You'll be asked before your first question." /></Section>
      <Section title="What DocuFlow stores" text="For you and your organization.">
        <ul className="list-disc space-y-1.5 pl-5 text-sm">
          <li>Your name, email, picture, and preferences</li>
          <li>{organization.name}'s details, documents, records, and payments</li>
          <li>Results of AI extraction, validation, and duplicate checks</li>
          <li>Your conversations with the assistant, which only you can see</li>
          <li>A history of changes and exports, with who made them</li>
        </ul>
        <p className="mt-3 text-sm text-muted-foreground">The <Link to="/privacy" className="font-medium text-foreground underline underline-offset-4">privacy notice</Link> has the details.</p>
      </Section>
      <Section title="Download your data" text="A copy of everything recorded for your organization.">
        <p className="text-sm">One file with every record and document detail. Your uploaded files aren't in it; download those from their own pages.</p>
        <Button asChild variant="outline" className="mt-4"><Link to={exportLink("everything", { format: "xlsx" })}>Open in Export Center</Link></Button>
      </Section>
      <Section title="Delete account" text="Ask for your account to be deleted."><DeletionRequest isOwner={role === "owner"} /></Section>
    </>
  )
}

function DeletionRequest({ isOwner }: { isOwner: boolean }) {
  const { profile, organization } = useAccount()
  const { saveProfile } = useAuth()
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const cancel = () => {
    setError(null)
    saveProfile({ deletion_requested_at: null }).then(() => showToast("success", "Your deletion request is cancelled."), (reason: unknown) => setError(toAppError(reason).message))
  }
  if (profile.deletion_requested_at)
    return (
      <div className="space-y-4 text-sm">
        {error && <Notice tone="error">{error}</Notice>}
        <Notice tone="info">You asked for deletion on {formatDate(new Date(profile.deletion_requested_at))}. It's done by hand, so nothing is deleted yet. You can cancel until then.</Notice>
        <Button variant="outline" onClick={cancel}>Cancel request</Button>
      </div>
    )
  return (
    <div className="text-sm">
      <p>This sends a request to the people who run DocuFlow. They delete the account by hand, so it isn't immediate, and you can cancel until it's done.</p>
      <Button variant="destructive" className="mt-4" onClick={() => setAsking(true)}>Request deletion</Button>
      {asking && (
        <ConfirmDialog title="Request account deletion?" confirm="Request deletion" pending="Sending request" typed="DELETE" onClose={() => setAsking(false)} onConfirm={async () => { await saveProfile({ deletion_requested_at: new Date().toISOString() }); showToast("success", "Your request is recorded.") }}>
          Once it's carried out, your profile, preferences, and assistant conversations are gone for good.{" "}
          {isOwner ? `You own ${organization.name}, so its documents, records, and payments are deleted too, for everyone in it.` : `${organization.name} keeps the records you added, without your name.`}{" "}
          Download your data first if you need it.
        </ConfirmDialog>
      )}
    </div>
  )
}

interface ConsentProps {
  userId: string
  load: (userId: string) => Promise<boolean>
  save: (userId: string, accepted: boolean) => Promise<void>
  on: string
  off: string
  stop: string
}

function AiConsent({ userId, load, save, on, off, stop }: ConsentProps) {
  const [accepted, setAccepted] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)
  const run = useCallback((task: Promise<boolean>) => task.then(setAccepted, (reason: unknown) => setError(toAppError(reason).message)), [])
  useEffect(() => void run(load(userId)), [run, load, userId])
  const change = (next: boolean) => {
    setError(null)
    void run(save(userId, next).then(() => next))
  }
  return (
    <div className="space-y-4 text-sm">
      {error && <Notice tone="error">{error}</Notice>}
      {accepted === null && !error && <p role="status" className="text-muted-foreground">Loading</p>}
      {accepted !== null && (
        <>
          <p>{accepted ? on : off}</p>
          {accepted && <Button variant="outline" onClick={() => change(false)}>{stop}</Button>}
        </>
      )}
    </div>
  )
}
