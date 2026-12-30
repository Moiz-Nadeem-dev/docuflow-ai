import { Search, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Input } from "@/components/ui/input"

const DELAY = 300

interface Props {
  value: string
  onChange: (value: string) => void
  label?: string
  placeholder?: string
}

/** Searches once typing pauses, or at once on Enter. */
export function DocumentSearch({ value, onChange, label = "Search documents", placeholder = "Search name, category, or file type" }: Props) {
  const [text, setText] = useState(value)
  const [applied, setApplied] = useState(value)
  const input = useRef<HTMLInputElement>(null)
  // The search was changed from outside, such as by Reset or the Back button.
  if (value !== applied) {
    setApplied(value)
    setText(value)
  }
  const apply = (next: string) => {
    setApplied(next)
    onChange(next)
  }

  useEffect(() => {
    if (text === applied) return
    const timer = setTimeout(() => {
      setApplied(text)
      onChange(text)
    }, DELAY)
    return () => clearTimeout(timer)
  }, [text, applied, onChange])

  return (
    <form role="search" className="relative min-w-0 flex-1 basis-56" onSubmit={(event) => { event.preventDefault(); apply(text) }}>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input ref={input} aria-label={label} placeholder={placeholder} maxLength={100} className="px-9" value={text} onChange={(event) => setText(event.target.value)} />
      {text && (
        <button type="button" aria-label="Clear search" className="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring" onClick={() => { setText(""); apply(""); input.current?.focus() }}>
          <X className="size-4" />
        </button>
      )}
    </form>
  )
}
