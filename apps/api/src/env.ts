export interface JobMessage {
  jobId: string
}

export interface Env {
  SUPABASE_URL: string
  SUPABASE_PUBLISHABLE_KEY: string
  ALLOWED_ORIGIN: string
  GEMINI_MODEL: string
  /** Tests point this at a stand-in. Leave it unset otherwise. */
  GEMINI_API_URL?: string
  JOBS: Queue<JobMessage>
  // Secrets, missing until someone sets them.
  SUPABASE_SECRET_KEY?: string
  GEMINI_API_KEY?: string
}
