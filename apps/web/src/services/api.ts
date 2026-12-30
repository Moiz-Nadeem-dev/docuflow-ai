import { AppError, toAppError } from "@/lib/errors"
import { getSupabase } from "@/lib/supabase"

const API_URL = import.meta.env.VITE_API_URL?.replace(/\/+$/, "")
export const isApiConfigured = Boolean(API_URL)

/** Sends JSON to our API as the signed-in person. Answers other than an ended session go back to the caller. */
export async function postToApi(path: string, body: unknown, { signal, unreachable }: { signal?: AbortSignal; unreachable: string }): Promise<Response> {
  const { data } = await getSupabase().auth.getSession()
  if (!data.session) throw toAppError({ code: "session_expired" })
  let response: Response
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${data.session.access_token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new AppError(unreachable, "api_unavailable")
  }
  if (response.status === 401) throw toAppError({ code: "session_expired" })
  return response
}
