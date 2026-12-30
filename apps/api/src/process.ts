import { InvalidAnswer, readAnswer, type DocumentPage, type ExtractableType, type ExtractionResult, type ProcessingError } from "@docuflow/shared"
import type { Env } from "./env"
import { AiError, askGemini } from "./gemini"
import { callFunction } from "./supabase"

const MAX_ATTEMPTS = 3
const MAX_DELAY_SECONDS = 180

interface Claim {
  attempts: number
  pages: DocumentPage[]
  chosen_type: ExtractableType | null
}

/**
 * Runs one job. Returns how many seconds to wait before another try, or null when
 * the job is finished, for better or worse. Throws only if the database is unreachable.
 */
export async function processJob(env: Env, jobId: string): Promise<number | null> {
  const claim = await callFunction<Claim | null>(env, "server", "claim_job", { job_id: jobId })
  // Already done, cancelled, or deleted.
  if (!claim) return null

  let result: ExtractionResult
  try {
    const answer = await askGemini(env, claim.pages, claim.chosen_type)
    result = readAnswer(answer, { chosenType: claim.chosen_type, pages: claim.pages })
  } catch (error) {
    const failure = toFailure(error)
    // Technical detail goes to the Worker's log only. It never contains the key or the document.
    console.error(JSON.stringify({ jobId, attempt: claim.attempts, code: failure.code, detail: failure.message }))
    if (failure.retry && claim.attempts < MAX_ATTEMPTS) {
      const delay = Math.min(failure.retryAfter ?? 20 * 2 ** (claim.attempts - 1), MAX_DELAY_SECONDS)
      await callFunction(env, "server", "retry_job_later", { job_id: jobId, code: failure.code, delay_seconds: delay })
      return delay
    }
    await fail(env, jobId, failure.code)
    return null
  }

  try {
    await callFunction(env, "server", "complete_job", {
      job_id: jobId,
      extracted_as: result.type,
      detected_as: result.detected,
      reason: result.reason,
      data: result.data,
      confidence: Math.round(result.confidence * 1000) / 1000,
      notes: result.warnings,
      needs_review: result.needsReview,
      model: env.GEMINI_MODEL,
    })
  } catch (error) {
    console.error(JSON.stringify({ jobId, code: "save_failed", detail: String(error) }))
    await fail(env, jobId, "save_failed")
  }
  return null
}

const toFailure = (error: unknown): AiError => {
  if (error instanceof AiError) return error
  if (error instanceof InvalidAnswer) return new AiError("invalid_response", error.message.slice(0, 1000), { retry: true })
  return new AiError("ai_unavailable", String(error), { retry: true })
}

/** Everything except a refusal or an over-long document may work another day. */
const fail = (env: Env, jobId: string, code: ProcessingError) =>
  callFunction(env, "server", "fail_job", { job_id: jobId, code, can_retry: !["ai_refused", "too_long", "unsupported_file"].includes(code) })

export const failJob = fail
