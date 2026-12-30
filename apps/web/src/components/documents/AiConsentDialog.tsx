import { LoaderCircle } from "lucide-react"
import { useState } from "react"
import { Link } from "react-router"
import { Notice } from "@/components/common/notice"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { toAppError } from "@/lib/errors"

const PURPOSES = {
  documents: {
    title: "Send document text to Google's AI?", text: "DocuFlow uses Google Gemini to find the details in your documents.", confirm: "Agree and process",
    points: ["The text is read on your device. Only the text is sent, not the file.", "On the free tier, Google may use it to improve its products, and people may review it."], warning: "Don't process confidential or personal documents.", last: "AI makes mistakes. Check results before relying on them.",
  },
  assistant: {
    title: "Send questions and figures to Google's AI?", text: "DocuFlow uses Google Gemini to understand your questions and to word answers and insights.", confirm: "Agree and continue",
    points: ["Your question is sent, with the details of the records that answer it, such as names, dates and amounts. Files and document text aren't sent.", "On the free tier, Google may use this to improve its products, and people may review it.", "The assistant can only read. It can't change or delete anything."], warning: "Don't use it with confidential records.", last: "Figures come from your records, but the wording is AI-generated. Check it before relying on it.",
  },
} as const

/** Asked once for each purpose, before anything leaves for Google. The database enforces it too. */
export function AiConsentDialog({ purpose = "documents", open, onClose, onAccept }: { purpose?: keyof typeof PURPOSES; open: boolean; onClose: () => void; onAccept: () => Promise<void> }) {
  const { title, text, points, warning, last, confirm } = PURPOSES[purpose]
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const accept = async () => {
    setSaving(true)
    setError(null)
    try {
      await onAccept()
    } catch (reason) {
      setError(toAppError(reason).message)
    }
    setSaving(false)
  }
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{text}</DialogDescription>
        <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-relaxed">
          {points.map((point) => <li key={point}>{point}</li>)}
          <li><strong className="font-semibold">{warning}</strong></li>
          <li>{last}</li>
        </ul>
        <p className="mt-4 text-sm text-muted-foreground">You can change this in Settings. More in the <Link to="/privacy" target="_blank" className="text-foreground underline underline-offset-2">privacy notice</Link>.</p>
        {error && <Notice tone="error" className="mt-4">{error}</Notice>}
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={() => void accept()} disabled={saving}>{saving && <LoaderCircle className="animate-spin" />} {confirm}</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
