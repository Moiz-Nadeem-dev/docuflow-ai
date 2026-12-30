import { Camera, Trash2 } from "lucide-react"
import { useId, useRef, useState, type ReactNode } from "react"
import { Notice } from "@/components/common/notice"
import { PrivateImage } from "@/components/common/PrivateImage"
import { ChoiceSelect } from "@/components/documents/ChoiceSelect"
import { Button } from "@/components/ui/button"
import { toAppError } from "@/lib/errors"
import { showToast } from "@/lib/toast"
import { IMAGE_TYPES, removeImage, uploadImage } from "@/services/image.service"

export function Section({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <section className="grid gap-6 rounded-xl border bg-card p-6 xl:grid-cols-[1fr_1.6fr]">
      <div>
        <h2 className="text-card-title">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{text}</p>
      </div>
      <div className="max-w-md min-w-0">{children}</div>
    </section>
  )
}

export function SelectField<T extends string>({ label, hint, value, options, onChange, disabled }: { label: string; hint?: string; value: T; options: Record<T, string>; onChange: (value: T) => void; disabled?: boolean }) {
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium" aria-hidden>{label}</p>
      <ChoiceSelect label={label} className="h-11 w-full" value={value} options={options} onChange={onChange} disabled={disabled} />
      {hint && <p className="mt-1.5 text-sm text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function Toggle({ label, text, checked, onChange }: { label: string; text: string; checked: boolean; onChange: (checked: boolean) => void }) {
  const id = useId()
  return (
    <div className="flex items-start justify-between gap-6 border-b py-3.5 first:pt-0 last:border-0 last:pb-0">
      <div className="text-sm">
        <label htmlFor={id} className="font-medium">{label}</label>
        <p id={`${id}-text`} className="text-muted-foreground">{text}</p>
      </div>
      <button id={id} type="button" role="switch" aria-checked={checked} aria-describedby={`${id}-text`} onClick={() => onChange(!checked)} className={`relative mt-0.5 h-6 w-10 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${checked ? "bg-primary" : "bg-input"}`}>
        <span aria-hidden className={`absolute top-1 left-1 size-4 rounded-full transition-transform ${checked ? "translate-x-4 bg-primary-foreground" : "bg-foreground/70"}`} />
      </button>
    </div>
  )
}

interface ImageProps {
  folder: "organization" | "user"
  ownerId: string
  path: string | null
  name: string
  fallback: string
  save: (path: string | null) => Promise<void>
}
export function ImageField({ folder, ownerId, path, name, fallback, save }: ImageProps) {
  const input = useRef<HTMLInputElement>(null)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const change = async (file: File | null) => {
    setWorking(true)
    setError(null)
    let added: string | null = null
    try {
      added = file && (await uploadImage(folder, ownerId, file))
      await save(added)
      // The old one is out of use by now. One that can't be removed stays private.
      if (path) await removeImage(path).catch(() => undefined)
      showToast("success", file ? `${name} saved.` : `${name} removed.`)
    } catch (reason) {
      if (added) await removeImage(added).catch(() => undefined)
      setError(toAppError(reason).message)
    }
    setWorking(false)
  }
  const shape = folder === "user" ? "rounded-full object-cover" : "rounded-lg object-contain"
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium">{name}</p>
      <div className="flex flex-wrap items-center gap-4">
        <PrivateImage path={path} alt={name} className={`size-16 border bg-background ${shape}`}>
          <span aria-hidden className={`flex size-16 items-center justify-center bg-secondary text-lg font-semibold ${shape}`}>{fallback}</span>
        </PrivateImage>
        <input ref={input} type="file" accept={IMAGE_TYPES.join(",")} className="sr-only" tabIndex={-1} aria-label={`Choose ${name.toLowerCase()}`} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void change(file) }} />
        <Button type="button" variant="outline" size="sm" disabled={working} onClick={() => input.current?.click()}><Camera /> {working ? "Saving" : path ? "Change" : "Upload"}</Button>
        {path && <Button type="button" variant="ghost" size="sm" disabled={working} onClick={() => void change(null)}><Trash2 /> Remove</Button>}
      </div>
      <p className="mt-2 text-sm text-muted-foreground">PNG, JPG, or WebP, up to 10 MB.</p>
      {error && <Notice tone="error" className="mt-3">{error}</Notice>}
    </div>
  )
}
