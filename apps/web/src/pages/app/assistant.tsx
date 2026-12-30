import { MAX_QUESTION_CHARS } from "@docuflow/shared"
import { ArrowUp, MessagesSquare, Plus } from "lucide-react"
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import { useSearchParams } from "react-router"
import { cn } from "cn"
import { ChatMessage, FailedAnswer, Thinking } from "@/components/assistant/ChatMessage"
import { ConversationList } from "@/components/assistant/ConversationList"
import { Notice } from "@/components/common/notice"
import { AiConsentDialog } from "@/components/documents/AiConsentDialog"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { useAccount } from "@/hooks/useAuth"
import { useLoaded, useRefreshWhile } from "@/hooks/useDocuments"
import { toAppError } from "@/lib/errors"
import { askAssistant, getConversation, hasAcceptedAssistant, isAssistantConfigured, listConversations, setAssistantAccepted, type Message } from "@/services/assistant.service"

const SUGGESTIONS = [
  "How many invoices are unpaid, and what is outstanding?",
  "Which invoices are overdue?",
  "What are my total expenses this month, compared with last month?",
  "Which vendor has the highest total invoice value?",
  "Which documents need review?",
  "Which purchase orders are pending?",
]
const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i
/** The Worker gives up well before this, so an older unanswered question was interrupted. */
const STALE_MS = 120_000

/** A question sent from this tab, shown before the database has it. */
interface Sent extends Message {
  conversationId: string
  inFlight: boolean
}

/** What this tab knows on top of what was loaded. An answer always wins; so does a request still running here. */
function combine(saved: Message[], sent: Sent[]): Message[] {
  const byId = new Map(saved.map((message) => [message.id, message]))
  for (const message of sent) if (!byId.has(message.id) || message.inFlight || (message.status === "answered" && byId.get(message.id)!.status !== "answered")) byId.set(message.id, message)
  return [...byId.values()]
}

export default function AssistantPage() {
  const { organization, profile } = useAccount()
  const [params, setParams] = useSearchParams()
  const wanted = params.get("c")
  const current = wanted && UUID.test(wanted) ? wanted : null
  const list = useLoaded(useCallback(() => listConversations(organization.id), [organization.id]))
  const consent = useLoaded(useCallback(() => hasAcceptedAssistant(profile.id), [profile.id]))
  const chat = useLoaded(useCallback(async () => (current ? { id: current, conversation: await getConversation(organization.id, current), loadedAt: Date.now() } : null), [organization.id, current]))
  const [sent, setSent] = useState<Sent[]>([])
  const [draft, setDraft] = useState("")
  const [problem, setProblem] = useState<string | null>(null)
  /** A question waiting for consent. */
  const [waiting, setWaiting] = useState<string | null>(null)
  const [listOpen, setListOpen] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const scroller = useRef<HTMLDivElement>(null)

  const loaded = chat.data && chat.data.id === current ? chat.data : null
  const mine = sent.filter((message) => message.conversationId === current)
  const messages = combine(loaded?.conversation?.messages ?? [], mine)
  const last = messages.findLast((message) => message.role === "user")
  const lastSent = mine.find((message) => message.id === last?.id)
  const interrupted = last?.status === "pending" && !lastSent?.inFlight && loaded !== null && loaded.loadedAt - Date.parse(last.updated_at) > STALE_MS
  const answering = last?.status === "pending" && !interrupted
  const missing = current !== null && loaded !== null && loaded.conversation === null && mine.length === 0
  const loadingChat = current !== null && loaded === null && mine.length === 0 && !chat.error
  useRefreshWhile(answering && !lastSent?.inFlight, chat.reload)

  const count = messages.length
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight })
  }, [count, answering, current])

  const open = (id: string | null) => {
    setParams(id ? { c: id } : {})
    setProblem(null)
    setListOpen(false)
  }

  const ask = async (question: string, conversationId: string, messageId: string) => {
    const now = new Date().toISOString()
    const mark = (change: Partial<Sent>) => setSent((all) => all.map((message) => (message.id === messageId ? { ...message, ...change } : message)))
    setProblem(null)
    setSent((all) => [
      ...all.filter((message) => message.id !== messageId),
      { id: messageId, conversationId, role: "user", content: question, status: "pending", error_code: null, reply_to: null, record_links: [], based_on: [], ai_model: null, created_at: now, updated_at: now, inFlight: true },
    ])
    try {
      const result = await askAssistant(organization.id, conversationId, messageId, question)
      if (result.ok) {
        mark({ status: "answered", inFlight: false })
        const { answer } = result
        if (answer) setSent((all) => [...all, { ...answer, conversationId, inFlight: false }])
      } else mark({ status: "failed", error_code: result.code, inFlight: false })
    } catch (error) {
      const { code, message } = toAppError(error)
      if (code === "api_unavailable") mark({ status: "failed", error_code: code, inFlight: false })
      else {
        // Refused before anything was saved, so the question goes back where it can be sent again.
        setSent((all) => all.filter((item) => item.id !== messageId))
        setDraft((text) => text || question)
        if (code === "DF031") setWaiting(question)
        else setProblem(message)
      }
    }
    chat.reload()
    list.reload()
  }

  const start = (question: string) => {
    const conversationId = current && !missing ? current : crypto.randomUUID()
    if (conversationId !== current) setParams({ c: conversationId })
    setDraft("")
    void ask(question, conversationId, crypto.randomUUID())
  }
  const send = (text: string) => {
    const question = text.trim()
    if (!question || answering || loadingChat || consent.data === null) return
    if (consent.data) start(question)
    else setWaiting(question)
  }
  const accept = async () => {
    await setAssistantAccepted(profile.id, true)
    consent.reload()
    const question = waiting
    setWaiting(null)
    if (question) start(question)
  }

  const changed = (change: "renamed" | "cleared" | "deleted", id: string) => {
    list.reload()
    if (change === "renamed") return
    setSent((all) => all.filter((message) => message.conversationId !== id))
    if (id !== current) return
    if (change === "deleted") open(null)
    else chat.reload()
  }
  const conversations = (
    <>
      {list.error && <Notice tone="error">{list.error} <button type="button" className="font-medium underline underline-offset-2" onClick={list.reload}>Try again</button></Notice>}
      {!list.data && !list.error && <div role="status" className="space-y-2 px-1"><span className="sr-only">Loading conversations</span>{[0, 1, 2].map((i) => <div key={i} className="h-12 animate-pulse rounded-md bg-muted" />)}</div>}
      {list.data && <ConversationList conversations={list.data} current={current} onOpen={open} onChanged={changed} />}
    </>
  )
  const startNew = () => { open(null); input.current?.focus() }
  const title = list.data?.find(({ id }) => id === current)?.title

  return (
    <div className="flex h-[calc(100dvh-6rem)] min-h-112 overflow-hidden rounded-xl border bg-card sm:h-[calc(100dvh-7rem)]">
      <aside aria-label="Conversations" className="hidden w-64 shrink-0 flex-col border-r md:flex">
        <div className="p-3"><Button variant="outline" className="w-full" onClick={startNew}><Plus /> New conversation</Button></div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">{conversations}</div>
      </aside>
      <section aria-label="Chat" className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-13 shrink-0 items-center gap-2 border-b px-3 md:px-5">
          <Sheet open={listOpen} onOpenChange={setListOpen}>
            <SheetTrigger asChild><Button variant="ghost" size="icon-sm" className="md:hidden" aria-label="Show conversations"><MessagesSquare /></Button></SheetTrigger>
            <SheetContent side="left">
              <SheetHeader>
                <SheetTitle>Conversations</SheetTitle>
                <SheetDescription className="sr-only">Your conversations with the assistant</SheetDescription>
              </SheetHeader>
              <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">{conversations}</div>
            </SheetContent>
          </Sheet>
          <h2 className="min-w-0 flex-1 truncate font-semibold">{title ?? "New conversation"}</h2>
          <Button variant="ghost" size="icon-sm" className="md:hidden" aria-label="New conversation" onClick={startNew}><Plus /></Button>
        </div>

        <div ref={scroller} className="relative min-h-0 flex-1 overflow-y-auto">
          <div role="log" aria-label="Messages" className="mx-auto flex min-h-full max-w-3xl flex-col gap-6 px-4 py-6">
            {chat.error && <Notice tone="error">{chat.error} <button type="button" className="font-medium underline underline-offset-2" onClick={chat.reload}>Try again</button></Notice>}
            {loadingChat && <div role="status" className="space-y-5"><span className="sr-only">Loading messages</span>{["ml-auto w-1/2", "w-4/5", "ml-auto w-2/5"].map((shape) => <div key={shape} className={`h-14 animate-pulse rounded-xl bg-muted ${shape}`} />)}</div>}
            {missing && <Notice tone="info">This conversation no longer exists, or you can't open it. Ask a question to start a new one.</Notice>}
            {messages.length === 0 && !loadingChat && !chat.error && (
              <div className="my-auto py-4">
                <h3 className="text-card-title">Ask about your records</h3>
                <p className="mt-1.5 max-w-lg text-muted-foreground">Answers come from the invoices, receipts, purchase orders, expenses and documents in {organization.name}. The assistant can only read them.</p>
                <ul className="mt-5 grid gap-2 sm:grid-cols-2">
                  {SUGGESTIONS.map((question) => <li key={question}><button type="button" disabled={!isAssistantConfigured} onClick={() => send(question)} className="h-full w-full rounded-lg border px-3.5 py-3 text-left text-sm leading-snug transition-colors hover:bg-secondary/60 disabled:opacity-50">{question}</button></li>)}
                </ul>
              </div>
            )}
            {messages.map((message) => <ChatMessage key={message.id} message={message} />)}
            {answering && <Thinking />}
            {last && (last.status === "failed" || interrupted) && <FailedAnswer code={interrupted ? "interrupted" : last.error_code} onRetry={current ? () => void ask(last.content, current, last.id) : null} />}
          </div>
        </div>

        <div className="shrink-0 border-t p-3 md:px-5">
          <div className="mx-auto max-w-3xl">
            {!isAssistantConfigured && <Notice tone="info" className="mb-3">The assistant isn't set up in this copy of DocuFlow. The site owner needs to add the address of its API.</Notice>}
            {(problem ?? consent.error) && <Notice tone="error" className="mb-3">{problem ?? consent.error}{!problem && <> <button type="button" className="font-medium underline underline-offset-2" onClick={consent.reload}>Try again</button></>}</Notice>}
            <Composer ref={input} value={draft} onChange={setDraft} disabled={!isAssistantConfigured} busy={answering} onSend={() => send(draft)} />
            <p className="mt-2 text-xs text-muted-foreground">Figures come from your records. The wording is AI-generated, so check it before relying on it.</p>
          </div>
        </div>
      </section>
      <AiConsentDialog purpose="assistant" open={waiting !== null} onClose={() => setWaiting(null)} onAccept={accept} />
    </div>
  )
}

interface ComposerProps {
  ref: React.Ref<HTMLTextAreaElement>
  value: string
  onChange: (value: string) => void
  onSend: () => void
  disabled: boolean
  busy: boolean
}

function Composer({ ref, value, onChange, onSend, disabled, busy }: ComposerProps) {
  const submit = (event: FormEvent) => { event.preventDefault(); onSend() }
  return (
    <form onSubmit={submit} className={cn("flex items-end gap-2 rounded-xl border border-input bg-background p-2 focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50", disabled && "opacity-60")}>
      <textarea
        ref={ref} rows={1} value={value} disabled={disabled} maxLength={MAX_QUESTION_CHARS} aria-label="Your question" placeholder="Ask about your invoices, expenses or documents"
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) submit(event) }}
        className="field-sizing-content max-h-40 min-h-9 flex-1 resize-none bg-transparent px-2 py-1.5 text-base outline-none placeholder:text-muted-foreground md:text-sm md:leading-6"
      />
      <Button type="submit" size="icon" aria-label="Send" disabled={disabled || busy || !value.trim()}><ArrowUp /></Button>
    </form>
  )
}
