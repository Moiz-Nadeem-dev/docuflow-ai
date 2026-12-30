import { FileImage, FileText } from "lucide-react"
import { fileTypeLabel } from "@/validations/document.schema"

/** A small sheet of paper with its type on a highlighter tab. */
export function DocumentIcon({ type, large = false }: { type: string; large?: boolean }) {
  const Icon = type.startsWith("image/") ? FileImage : FileText
  const color = type.startsWith("image/") ? "bg-marker-blue" : "bg-marker-pink"
  return (
    <span aria-hidden className={`relative flex shrink-0 flex-col items-center justify-center overflow-hidden rounded-md border border-ink/10 bg-paper text-ink-soft shadow-sm ${large ? "h-20 w-16" : "h-10 w-8"}`}>
      <Icon className={large ? "mb-4 size-7" : "mb-2.5 size-3.5"} />
      <span className={`absolute inset-x-0 bottom-0 text-center font-semibold text-ink ${color} ${large ? "py-0.5 text-xs" : "text-[0.5625rem] leading-[0.8125rem]"}`}>{fileTypeLabel(type)}</span>
    </span>
  )
}
