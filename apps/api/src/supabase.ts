import type { Env } from "./env"

export class DatabaseError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

/**
 * Who a request to Supabase is made as. For a user, Supabase checks their token's
 * signature and applies row level security, so this Worker never has to trust an id
 * from the browser. Only the queue consumer uses the secret key.
 */
export type Caller = { token: string } | "server"

function headers(env: Env, caller: Caller): Record<string, string> {
  if (caller !== "server") return { apikey: env.SUPABASE_PUBLISHABLE_KEY, authorization: `Bearer ${caller.token}` }
  const key = env.SUPABASE_SECRET_KEY
  if (!key) throw new Error("SUPABASE_SECRET_KEY is not set")
  // New secret keys aren't JWTs and go only in apikey. The older service_role key needs both.
  return key.startsWith("sb_") ? { apikey: key } : { apikey: key, authorization: `Bearer ${key}` }
}

async function request<T>(env: Env, caller: Caller, path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { ...headers(env, caller), "content-type": "application/json" },
    signal: AbortSignal.timeout(15_000),
  })
  const body = await response.text()
  if (!response.ok) {
    let error: { code?: string; message?: string } = {}
    try {
      error = JSON.parse(body) as typeof error
    } catch {
      // A gateway error page.
    }
    throw new DatabaseError(response.status, error.code ?? "unknown", error.message ?? `HTTP ${response.status}`)
  }
  return (body ? JSON.parse(body) : null) as T
}

/** The first rows, and whether there are more. */
export async function firstRows<T>(env: Env, caller: Caller, table: string, params: URLSearchParams, limit: number): Promise<{ rows: T[]; more: boolean }> {
  params.set("limit", String(limit + 1))
  const rows = await selectRows<T>(env, caller, `${table}?${params}`)
  return { rows: rows.slice(0, limit), more: rows.length > limit }
}

export const callFunction = <T>(env: Env, caller: Caller, name: string, args: object) => request<T>(env, caller, `rpc/${name}`, { method: "POST", body: JSON.stringify(args) })
export const selectRows = <T>(env: Env, caller: Caller, query: string) => request<T[]>(env, caller, query)

/** The first bytes of a stored file, fetched as the user, so storage's own access rules apply. */
export async function readFileStart(env: Env, caller: Caller, path: string): Promise<Uint8Array | null> {
  const response = await fetch(`${env.SUPABASE_URL}/storage/v1/object/authenticated/docuflow-documents/${path}`, {
    headers: { ...headers(env, caller), range: "bytes=0-1023" },
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok || !response.body) return null
  // Read one chunk and stop, in case the range was ignored and the whole file is coming.
  const reader = response.body.getReader()
  const { value } = await reader.read()
  await reader.cancel()
  return value ?? null
}
