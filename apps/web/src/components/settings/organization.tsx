import { zodResolver } from "@hookform/resolvers/zod"
import { Controller, useForm } from "react-hook-form"
import { SubmitButton, TextField } from "@/components/auth/form-fields"
import { Notice } from "@/components/common/notice"
import { useAccount, useAuth } from "@/hooks/useAuth"
import { toAppError } from "@/lib/errors"
import { currencyCodes } from "@/lib/money"
import { DATE_FORMATS } from "@/lib/preferences"
import { showToast } from "@/lib/toast"
import type { OrganizationRole } from "@/types/database.types"
import { COUNTRIES, organizationSchema, type OrganizationValues } from "@/validations/settings.schema"
import { ImageField, Section, SelectField } from "./parts"

const ROLES: Record<OrganizationRole, { label: string; text: string }> = {
  owner: { label: "Owner", text: "Full control of the organization." },
  admin: { label: "Admin", text: "Can manage documents, members, and the organization's details." },
  member: { label: "Member", text: "Can work with the organization's documents. Only owners and admins can change these details." },
}
const names = new Intl.DisplayNames("en", { type: "currency" })
export const CURRENCY_NAMES = Object.fromEntries([...currencyCodes()].map((code) => [code, `${code}, ${names.of(code) ?? code}`])) as Record<string, string>
/** Radix selects can't hold an empty value. */
const NONE = "none"
const TIME_ZONES = Object.fromEntries([[NONE, "Each person's own device"], ["UTC", "UTC"], ...Intl.supportedValuesOf("timeZone").map((zone) => [zone, zone.replaceAll("_", " ")])]) as Record<string, string>

export function OrganizationSettings() {
  const { organization, role } = useAccount()
  const { saveOrganization } = useAuth()
  const canEdit = role !== "member"
  const { register, control, handleSubmit, setError, reset, formState } = useForm<OrganizationValues>({
    resolver: zodResolver(organizationSchema),
    defaultValues: {
      name: organization.name, business_email: organization.business_email ?? "", business_phone: organization.business_phone ?? "", business_address: organization.business_address ?? "",
      country: organization.country ?? "", default_currency: organization.default_currency, time_zone: organization.time_zone ?? "", date_format: organization.date_format,
    },
  })
  const { errors, isSubmitting, isDirty } = formState
  const submit = handleSubmit(async (values) => {
    try {
      await saveOrganization({ ...values, business_email: values.business_email || null, business_phone: values.business_phone || null, business_address: values.business_address || null, country: values.country || null, time_zone: values.time_zone || null })
      reset(values)
      showToast("success", "Organization saved.")
    } catch (error) {
      setError("root", { message: toAppError(error).message })
    }
  })

  if (!canEdit)
    return (
      <Section title="Organization" text="Your documents belong to this organization.">
        <dl className="text-sm">
          {[
            ["Name", organization.name], ["Your role", ROLES[role].label], ["Email", organization.business_email], ["Phone", organization.business_phone], ["Address", organization.business_address],
            ["Country", organization.country && COUNTRIES[organization.country]], ["Default currency", organization.default_currency], ["Time zone", organization.time_zone ?? TIME_ZONES[NONE]],
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-6 border-b py-3 first:pt-0">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right font-medium break-words">{value || "Not set"}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-sm text-muted-foreground">{ROLES[role].text}</p>
      </Section>
    )
  return (
    <>
      <Section title="Logo" text="Shown on your dashboard to everyone in the organization.">
        <ImageField folder="organization" ownerId={organization.id} path={organization.logo_path} name="Logo" fallback={[...organization.name][0]?.toUpperCase() ?? ""} save={(path) => saveOrganization({ logo_path: path })} />
      </Section>
      <Section title="Organization details" text={`You're ${role === "owner" ? "the owner" : "an admin"}. Everyone in the organization can see these.`}>
        <form onSubmit={submit} noValidate className="space-y-5">
          {errors.root && <Notice tone="error">{errors.root.message}</Notice>}
          <TextField label="Organization name" autoComplete="organization" error={errors.name?.message} {...register("name")} />
          <TextField label="Business email" type="email" error={errors.business_email?.message} {...register("business_email")} />
          <TextField label="Business phone" type="tel" error={errors.business_phone?.message} {...register("business_phone")} />
          <TextField label="Business address" error={errors.business_address?.message} {...register("business_address")} />
          <Controller control={control} name="country" render={({ field }) => <SelectField label="Country" value={field.value || NONE} options={{ [NONE]: "Not set", ...COUNTRIES }} onChange={(value) => field.onChange(value === NONE ? "" : value)} />} />
          <Controller control={control} name="default_currency" render={({ field }) => <SelectField label="Default currency" hint="Totals lead with it. Amounts are never converted." value={field.value} options={CURRENCY_NAMES} onChange={field.onChange} />} />
          <Controller control={control} name="time_zone" render={({ field }) => <SelectField label="Time zone" hint="For the times shown, and for what counts as today." value={field.value || NONE} options={TIME_ZONES} onChange={(value) => field.onChange(value === NONE ? "" : value)} />} />
          <Controller control={control} name="date_format" render={({ field }) => <SelectField label="Date format" value={field.value} options={DATE_FORMATS as Record<string, string>} onChange={field.onChange} />} />
          <SubmitButton pending={isSubmitting} pendingLabel="Saving" disabled={isSubmitting || !isDirty} className="w-auto">Save organization</SubmitButton>
        </form>
      </Section>
    </>
  )
}
