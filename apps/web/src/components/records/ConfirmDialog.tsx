import { LoaderCircle } from "lucide-react"
import { useState, type ReactNode } from "react"
import { Notice } from "@/components/common/notice"
import { Button } from "@/components/ui/button"
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { toAppError } from "@/lib/errors"

interface Props {
  title: string
  children: ReactNode
  confirm: string
  pending: string
  destructive?: boolean
  /** A word to type first, for things that are hard to undo. */
  typed?: string
  onConfirm: () => Promise<void>
  onClose: () => void
}

/** Asks before something is lost. Stays open, with the reason, if it fails. */
export function ConfirmDialog({ title, children, confirm, pending, destructive = true, typed, onConfirm, onClose }: Props) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [text, setText] = useState("")
  const run = async () => {
    setWorking(true)
    setError(null)
    try {
      await onConfirm()
      onClose()
    } catch (reason) {
      setError(toAppError(reason).message)
      setWorking(false)
    }
  }
  return (
    <AlertDialog open>
      <AlertDialogContent onEscapeKeyDown={() => !working && onClose()}>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{children}</AlertDialogDescription>
        {typed && <label className="mt-4 block text-sm">Type <strong className="font-semibold">{typed}</strong> to continue<Input className="mt-1.5" autoComplete="off" value={text} onChange={(event) => setText(event.target.value)} /></label>}
        {error && <Notice tone="error" className="mt-4">{error}</Notice>}
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <AlertDialogCancel asChild><Button variant="outline" disabled={working} onClick={onClose}>Go back</Button></AlertDialogCancel>
          <Button variant={destructive ? "destructive" : "default"} disabled={working || (typed !== undefined && text.trim() !== typed)} onClick={() => void run()}>{working ? <><LoaderCircle className="animate-spin" /> {pending}</> : confirm}</Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}
