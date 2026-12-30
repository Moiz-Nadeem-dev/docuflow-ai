import { assistantErrorMessage } from "@docuflow/shared"
import { motion } from "framer-motion"
import { Copy, RotateCcw, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { toPlainText } from "@/lib/markdown"
import { showToast } from "@/lib/toast"
import type { Message } from "@/services/assistant.service"
import { Markdown } from "./Markdown"

const copy = (text: string) => navigator.clipboard.writeText(toPlainText(text)).then(() => showToast("success", "Answer copied."), () => showToast("error", "The answer couldn't be copied."))

export function ChatMessage({ message }: { message: Message }) {
  const enter = { initial: { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.2 } }
  if (message.role === "user") {
    return (
      <motion.div {...enter} className="flex justify-end">
        <p className="max-w-[85%] rounded-xl rounded-br-sm bg-secondary px-4 py-2.5 break-words whitespace-pre-wrap text-secondary-foreground sm:max-w-[75%]"><span className="sr-only">You: </span>{message.content}</p>
      </motion.div>
    )
  }
  return (
    <motion.article {...enter} aria-label="Assistant" className="flex gap-3">
      <Avatar />
      <div className="min-w-0 flex-1">
        <Markdown source={message.content} links={message.record_links} />
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <Button variant="ghost" size="sm" className="-ml-2 h-7 px-2 text-xs text-muted-foreground" onClick={() => void copy(message.content)}><Copy className="size-3.5" /> Copy</Button>
          {message.based_on.length > 0 && <span>Looked up: {message.based_on.join("; ")}</span>}
        </div>
      </div>
    </motion.article>
  )
}

function Avatar() {
  return <span aria-hidden className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full border bg-background"><Sparkles className="size-3.5 text-muted-foreground" /></span>
}

export function Thinking() {
  return (
    <div role="status" className="flex items-center gap-3 text-muted-foreground">
      <Avatar />
      <span className="text-sm">Looking through your records</span>
      <span aria-hidden className="flex gap-1">{[0, 1, 2].map((i) => <motion.span key={i} className="size-1.5 rounded-full bg-muted-foreground" animate={{ opacity: [0.25, 1, 0.25] }} transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.2 }} />)}</span>
    </div>
  )
}

export function FailedAnswer({ code, onRetry }: { code: string | null; onRetry: (() => void) | null }) {
  return (
    <div role="alert" className="flex gap-3">
      <Avatar />
      <div className="rounded-lg bg-destructive/10 px-3.5 py-2.5 text-sm leading-relaxed">
        {assistantErrorMessage(code)}
        {onRetry && <Button variant="outline" size="sm" className="mt-2 flex" onClick={onRetry}><RotateCcw /> Try again</Button>}
      </div>
    </div>
  )
}
