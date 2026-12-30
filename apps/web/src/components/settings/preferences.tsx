import { useState } from "react"
import { Notice } from "@/components/common/notice"
import { useAccount, useAuth } from "@/hooks/useAuth"
import { PAGE_SIZES } from "@/lib/document-filters"
import { toAppError } from "@/lib/errors"
import { DASHBOARD_PERIODS, DATE_FORMATS, type DateFormat } from "@/lib/preferences"
import { useTheme, type Theme } from "@/lib/theme"
import { showToast } from "@/lib/toast"
import { NOTIFICATION_TYPES } from "@/services/notification.service"
import type { PreferenceChanges } from "@/services/profile.service"
import { CURRENCY_NAMES } from "./organization"
import { Section, SelectField, Toggle } from "./parts"

const SAME = "same"

/** Saves each choice as it's made. Controls show what's stored, so a failed save shows the old value again. */
function useSave() {
  const { savePreferences } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const save = (changes: PreferenceChanges) => {
    setError(null)
    return savePreferences(changes).then(
      () => { showToast("success", "Preference saved."); return true },
      (reason: unknown) => { setError(toAppError(reason).message); return false },
    )
  }
  return { save, problem: error && <Notice tone="error" className="mb-5">{error}</Notice> }
}

export function PreferenceSettings() {
  const { preferences, organization } = useAccount()
  const { theme, setTheme } = useTheme()
  const { save, problem } = useSave()
  const changeTheme = async (next: Theme) => {
    setTheme(next)
    if (!(await save({ theme: next }))) setTheme(theme)
  }
  return (
    <Section title="Preferences" text="Only for you, on every device you log in on. Changes are saved right away.">
      {problem}
      <div className="space-y-5">
        <SelectField label="Theme" value={theme} options={{ dark: "Dark", light: "Light", system: "Same as this device" }} onChange={(next) => void changeTheme(next)} />
        <SelectField label="Date format" value={preferences.date_format ?? SAME} options={{ [SAME]: `Same as the organization (${DATE_FORMATS[organization.date_format as DateFormat]})`, ...DATE_FORMATS } as Record<string, string>} onChange={(next) => void save({ date_format: next === SAME ? null : next })} />
        <SelectField label="Default currency" hint="The one your totals lead with, and new records start with. Amounts are never converted." value={preferences.default_currency ?? SAME} options={{ [SAME]: `Same as the organization (${organization.default_currency})`, ...CURRENCY_NAMES }} onChange={(next) => void save({ default_currency: next === SAME ? null : next })} />
        <SelectField label="Dashboard dates" hint="The period the money figures open with." value={preferences.dashboard_period} options={DASHBOARD_PERIODS} onChange={(next) => void save({ dashboard_period: next })} />
        <SelectField label="Rows per page" value={String(preferences.page_size)} options={Object.fromEntries(PAGE_SIZES.map((size) => [size, `${size} per page`]))} onChange={(next) => void save({ page_size: Number(next) })} />
      </div>
    </Section>
  )
}

export function NotificationSettings() {
  const { preferences } = useAccount()
  const { save, problem } = useSave()
  return (
    <Section title="Notifications in the app" text="Shown under the bell at the top of every page. Turning one off stops new ones.">
      {problem}
      {(Object.keys(NOTIFICATION_TYPES) as (keyof typeof NOTIFICATION_TYPES)[]).map((key) => <Toggle key={key} {...NOTIFICATION_TYPES[key]} checked={preferences[key]} onChange={(on) => void save({ [key]: on })} />)}
      <p className="mt-2 text-sm text-muted-foreground">Email notifications aren't available. DocuFlow only emails you to confirm your address or reset your password.</p>
    </Section>
  )
}
