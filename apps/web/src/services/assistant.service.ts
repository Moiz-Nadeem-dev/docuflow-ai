import { ASSISTANT_ERRORS, assistantErrorMessage, type AnalyticsReport, type DayRange } from "@docuflow/shared"
import { AppError, toAppError } from "@/lib/errors"
import { currentTimeZone } from "@/lib/preferences"
import { getSupabase } from "@/lib/supabase"
import type { Database, MessageRow } from "@/types/database.types"
import { isApiConfigured, postToApi } from "./api"

export const isAssistantConfigured = isApiConfigured
export type Conversation = Pick<Database["public"]["Tables"]["ai_conversations"]["Row"], "id" | "title" | "last_message_at">
export type Message = Omit<MessageRow, "organization_id" | "user_id" | "conversation_id">
export type InsightWording = Database["public"]["Tables"]["ai_insights"]["Row"]["items"][number]

const MESSAGE_COLUMNS = "id, role, content, reply_to, status, error_code, record_links, based_on, ai_model, created_at, updated_at"
const CONVERSATIONS_SHOWN = 100
const MESSAGES_SHOWN = 200
export { currentTimeZone }

export async function hasAcceptedAssistant(userId: string): Promise<boolean> {
  const { data, error } = await getSupabase().from("user_preferences").select("ai_assistant_accepted_at").eq("user_id", userId).maybeSingle()
  if (error) throw toAppError(error)
  return Boolean(data?.ai_assistant_accepted_at)
}

export async function setAssistantAccepted(userId: string, accepted: boolean) {
  const { error } = await getSupabase().from("user_preferences").update({ ai_assistant_accepted_at: accepted ? new Date().toISOString() : null }).eq("user_id", userId)
  if (error) throw toAppError(error)
}

/** The person's own conversations. Row level security hides everyone else's. */
export async function listConversations(organizationId: string): Promise<Conversation[]> {
  const { data, error } = await getSupabase().from("ai_conversations").select("id, title, last_message_at").eq("organization_id", organizationId).order("last_message_at", { ascending: false }).limit(CONVERSATIONS_SHOWN)
  if (error) throw toAppError(error)
  return data
}

/** The latest messages, oldest first. Null when the conversation is gone or isn't theirs. */
export async function getConversation(organizationId: string, id: string): Promise<{ messages: Message[] } | null> {
  const db = getSupabase()
  const [conversation, messages] = await Promise.all([
    db.from("ai_conversations").select("id").eq("id", id).eq("organization_id", organizationId).maybeSingle(),
    db.from("ai_messages").select(MESSAGE_COLUMNS).eq("conversation_id", id).order("created_at", { ascending: false }).limit(MESSAGES_SHOWN),
  ])
  if (conversation.error || messages.error) throw toAppError(conversation.error ?? messages.error)
  return conversation.data && { messages: messages.data.reverse() }
}

async function changedOne(request: PromiseLike<{ error: unknown; count: number | null }>) {
  const { error, count } = await request
  if (error) throw toAppError(error)
  if (count === 0) throw toAppError({ code: "DF033" })
}
export const renameConversation = (id: string, title: string) => changedOne(getSupabase().from("ai_conversations").update({ title }, { count: "exact" }).eq("id", id))
export const deleteConversation = (id: string) => changedOne(getSupabase().from("ai_conversations").delete({ count: "exact" }).eq("id", id))
/** Deletes the messages and keeps the conversation. */
export async function clearConversation(id: string) {
  const { error } = await getSupabase().from("ai_messages").delete().eq("conversation_id", id)
  if (error) throw toAppError(error)
}

const UNREACHABLE = { unreachable: ASSISTANT_ERRORS.api_unavailable }

/** Turns our API's code into an error for people. `answer_failed` means the question was saved and can be retried. */
async function readError(response: Response): Promise<AppError> {
  const { code = "" } = (await response.json().catch(() => ({}))) as { code?: string }
  return /^DF\d{3}$/.test(code) || code === "" ? toAppError({ code }) : new AppError(assistantErrorMessage(code), code)
}

export type AskResult = { ok: true; answer: Message | null } | { ok: false; code: string }

/** Null as the answer means it was already saved. A refusal, such as a reached limit, is thrown: nothing was saved then. */
export async function askAssistant(organizationId: string, conversationId: string, messageId: string, question: string): Promise<AskResult> {
  const response = await postToApi("/assistant/ask", { conversation_id: conversationId, organization_id: organizationId, message_id: messageId, question, time_zone: currentTimeZone() }, UNREACHABLE)
  if (response.ok) return { ok: true, answer: ((await response.json()) as { answer: Message | null }).answer }
  const error = await readError(response)
  if (response.status === 502) return { ok: false, code: error.code }
  throw error
}

// analytics --------------------------------------------------------------------------

export async function getReport(organizationId: string, { from, to }: DayRange): Promise<AnalyticsReport> {
  const { data, error } = await getSupabase().rpc("analytics_report", { organization_id: organizationId, date_from: from, date_to: to, time_zone: currentTimeZone() })
  if (error) throw toAppError(error)
  return data
}

/** Explanations written earlier for this period, by anyone in the organization. */
export async function getInsightWording(organizationId: string, { from, to }: DayRange, currency: string): Promise<InsightWording[]> {
  const { data, error } = await getSupabase().from("ai_insights").select("items").eq("organization_id", organizationId).eq("date_from", from).eq("date_to", to).eq("currency", currency).maybeSingle()
  if (error) throw toAppError(error)
  return data?.items ?? []
}

export async function writeInsightWording(organizationId: string, { from, to }: DayRange, currency: string): Promise<InsightWording[]> {
  const response = await postToApi("/insights", { organization_id: organizationId, date_from: from, date_to: to, currency, time_zone: currentTimeZone() }, UNREACHABLE)
  if (!response.ok) throw await readError(response)
  return ((await response.json()) as { items: InsightWording[] }).items
}
