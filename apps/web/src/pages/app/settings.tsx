import { Navigate, NavLink, useParams } from "react-router"
import { PrivacySettings, ProfileSettings, SecuritySettings } from "@/components/settings/account"
import { OrganizationSettings } from "@/components/settings/organization"
import { NotificationSettings, PreferenceSettings } from "@/components/settings/preferences"

const SECTIONS = {
  profile: { label: "Profile", page: ProfileSettings },
  security: { label: "Security", page: SecuritySettings },
  preferences: { label: "Preferences", page: PreferenceSettings },
  notifications: { label: "Notifications", page: NotificationSettings },
  organization: { label: "Organization", page: OrganizationSettings },
  privacy: { label: "Privacy and data", page: PrivacySettings },
}

export default function SettingsPage() {
  const { section = "" } = useParams()
  if (!Object.hasOwn(SECTIONS, section)) return <Navigate to="/settings/profile" replace />
  const Page = SECTIONS[section as keyof typeof SECTIONS].page
  return (
    <div className="grid gap-6 lg:grid-cols-[12rem_1fr]">
      <nav aria-label="Settings" className="flex flex-wrap gap-1 lg:flex-col lg:self-start">
        {Object.entries(SECTIONS).map(([key, { label }]) => (
          <NavLink key={key} to={`/settings/${key}`} className={({ isActive }) => `rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-ring ${isActive ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"}`}>{label}</NavLink>
        ))}
      </nav>
      <div className="min-w-0 space-y-4"><Page /></div>
    </div>
  )
}
