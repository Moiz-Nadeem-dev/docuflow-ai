import { MAX_TEXT_CHARS, submissionSchema } from "@docuflow/shared"
import { ask, explainInsights } from "./assistant"
import type { Env, JobMessage } from "./env"
import { fileTypeOf } from "./file-type"
import { failJob, processJob } from "./process"
import { callFunction, DatabaseError, readFileStart, selectRows } from "./supabase"

// Room for the text in UTF-8, JSON escapes included.
const MAX_BODY_BYTES = MAX_TEXT_CHARS * 5
const MAX_QUESTION_BYTES = 10_000
const SUBMIT_PATH = /^\/jobs\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/submit$/

const reply = (status: number, code: string) => Response.json({ code }, { status })

export default {
  async fetch(request, env, context): Promise<Response> {
    const origin = request.headers.get("origin")
    const allowed = origin !== null && env.ALLOWED_ORIGIN.split(",").some((item) => item.trim() === origin)
    let response: Response
    if (request.method === "OPTIONS") {
      response = new Response(null, { status: 204 })
    } else {
      try {
        response = await route(request, env, context)
      } catch (error) {
        console.error(JSON.stringify({ path: new URL(request.url).pathname, detail: String(error) }))
        response = reply(500, "server_error")
      }
    }
    response.headers.set("vary", "origin")
    // Answers hold private data, so nothing on the way may keep a copy.
    response.headers.set("cache-control", "no-store")
    response.headers.set("x-content-type-options", "nosniff")
    if (allowed) {
      response.headers.set("access-control-allow-origin", origin)
      response.headers.set("access-control-allow-methods", "GET, POST")
      response.headers.set("access-control-allow-headers", "authorization, content-type")
      response.headers.set("access-control-max-age", "86400")
    }
    return response
  },

  async queue(batch, env) {
    for (const message of batch.messages) {
      const delay = await processJob(env, message.body.jobId)
      if (delay === null) message.ack()
      else message.retry({ delaySeconds: delay })
    }
  },

  async scheduled(_event, env) {
    if (env.SUPABASE_SECRET_KEY) await callFunction(env, "server", "fail_stalled_jobs", {})
  },
} satisfies ExportedHandler<Env, JobMessage>

/** Without its keys the API can't even record a failure, so nothing may start. */
const isReady = (env: Env) => Boolean(env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY && env.SUPABASE_SECRET_KEY && env.GEMINI_API_KEY && env.GEMINI_MODEL)

async function route(request: Request, env: Env, context: ExecutionContext): Promise<Response> {
  const { pathname } = new URL(request.url)
  // Says whether the setup is complete, without saying anything about the keys.
  if (request.method === "GET" && pathname === "/health") {
    return Response.json({ ok: true, configured: isReady(env) })
  }
  const assistant = pathname === "/assistant/ask" ? ask : pathname === "/insights" ? explainInsights : null
  if (assistant) {
    if (request.method !== "POST") return reply(405, "method_not_allowed")
    const token = readToken(request)
    if (!token) return reply(401, "unauthorized")
    if (!isReady(env)) return reply(503, "ai_not_configured")
    const body = await readJson(request, MAX_QUESTION_BYTES)
    if (body instanceof Response) return body
    const work = assistant(env, token, body)
    // Finished and saved even if the tab closes meanwhile.
    context.waitUntil(work.catch(() => undefined))
    return work
  }
  const jobId = SUBMIT_PATH.exec(pathname)?.[1]
  if (!jobId) return reply(404, "not_found")
  if (request.method !== "POST") return reply(405, "method_not_allowed")
  return submit(request, env, jobId)
}

/** Takes a document's text, checks everything about it, and queues the job. */
async function submit(request: Request, env: Env, jobId: string): Promise<Response> {
  const token = readToken(request)
  if (!token) return reply(401, "unauthorized")
  if (!isReady(env)) return reply(503, "ai_not_configured")
  const caller = { token }

  const json = await readJson(request, MAX_BODY_BYTES)
  if (json instanceof Response) return json
  const submission = submissionSchema.safeParse(json)
  if (!submission.success) return reply(400, "invalid_request")

  try {
    // Asked as the user, so another organization's job looks like one that doesn't exist.
    const [job] = await selectRows<{ document_id: string }>(env, caller, `document_processing_jobs?id=eq.${jobId}&job_status=in.(queued,processing)&select=document_id`)
    if (!job) return reply(404, "job_not_active")
    const [file] = await selectRows<{ file_path: string; file_type: string }>(env, caller, `documents?id=eq.${job.document_id}&select=file_path,file_type`)
    if (!file) return reply(404, "job_not_active")

    // The upload was only checked in the browser, so the stored bytes are checked here.
    const start = await readFileStart(env, caller, file.file_path)
    if (!start) return reply(502, "file_unavailable")
    if (fileTypeOf(start) !== file.file_type) {
      await failJob(env, jobId, "unsupported_file")
      return reply(422, "unsupported_file")
    }
    await callFunction(env, caller, "submit_document_text", { job_id: jobId, pages: submission.data.pages })
  } catch (error) {
    if (!(error instanceof DatabaseError)) throw error
    if (error.status === 401) return reply(401, "unauthorized")
    if (error.code === "DF014" || error.code === "23514") return reply(409, "job_not_active")
    throw error
  }

  try {
    await env.JOBS.send({ jobId })
  } catch (error) {
    console.error(JSON.stringify({ jobId, detail: String(error) }))
    await failJob(env, jobId, "api_unavailable")
    return reply(503, "api_unavailable")
  }
  return Response.json({ queued: true }, { status: 202 })
}

const readToken = (request: Request) => /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1]

async function readJson(request: Request, limit: number): Promise<unknown> {
  const body = await readBody(request, limit)
  if (body === null) return reply(413, "too_long")
  try {
    return JSON.parse(body)
  } catch {
    return reply(400, "invalid_request")
  }
}

/** Reads the body, giving up once it's too big, whatever Content-Length claimed. */
async function readBody(request: Request, limit: number): Promise<string | null> {
  if (Number(request.headers.get("content-length")) > limit) return null
  const decoder = new TextDecoder()
  let size = 0
  let text = ""
  for await (const chunk of request.body ?? []) {
    size += (chunk as Uint8Array).byteLength
    if (size > limit) return null
    text += decoder.decode(chunk as Uint8Array, { stream: true })
  }
  return text + decoder.decode()
}
