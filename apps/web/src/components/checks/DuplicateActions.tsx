import { LoaderCircle } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import type { ReviewDecision } from "@/lib/checks"
import { notifyDocumentsChanged } from "@/lib/document-events"
import { toAppError } from "@/lib/errors"
import { formatDate } from "@/lib/format"
import { showToast } from "@/lib/toast"
import { reviewDuplicate, type DuplicatePair } from "@/services/check.service"

const DONE = { confirmed: "Marked as a duplicate.", dismissed: "Marked as not a duplicate.", later: "Kept for later." }

/** The decision about a pair. It can be changed at any time, and nothing is deleted either way. */
export function DuplicateActions({ pair }: { pair: DuplicatePair }) {
  const [sending, setSending] = useState<ReviewDecision | null>(null)
  const decide = async (decision: keyof typeof DONE) => {
    setSending(decision)
    try {
      await reviewDuplicate(pair, decision)
      showToast("success", DONE[decision])
    } catch (error) {
      showToast("error", toAppError(error).message)
    }
    // After a refusal too, so the buttons show what a colleague decided.
    notifyDocumentsChanged()
    setSending(null)
  }
  const button = (decision: keyof typeof DONE, label: string, variant: "default" | "outline" | "ghost") =>
    pair.review_status !== decision && <Button variant={variant} disabled={sending !== null} onClick={() => void decide(decision)}>{sending === decision && <LoaderCircle className="animate-spin" />} {label}</Button>
  const decided = pair.review_status === "confirmed" || pair.review_status === "dismissed"
  return (
    <>
      {button("confirmed", "Mark as duplicate", decided ? "outline" : "default")}
      {button("dismissed", "Not a duplicate", "outline")}
      {!decided && button("later", "Review later", "ghost")}
    </>
  )
}

/** Who decided, and what it means for the totals. */
export function DuplicateOutcome({ pair, nameById }: { pair: DuplicatePair; nameById: (id: string | null) => string }) {
  const by = pair.reviewed_at ? ` by ${nameById(pair.reviewed_by).replace(/^You$/, "you")} on ${formatDate(new Date(pair.reviewed_at))}` : ""
  const said = { pending: "", later: `Put off${by}. `, confirmed: `Marked as a duplicate${by}. `, dismissed: `Marked as not a duplicate${by}. ` }[pair.review_status]
  const money = pair.kind !== "purchase_order" && (pair.excluded ? `The newer one isn't counted in your totals${pair.review_status === "confirmed" ? "" : " until you decide"}.` : "Both are counted in your totals.")
  return <p className="text-sm text-muted-foreground">{said}{money}</p>
}
