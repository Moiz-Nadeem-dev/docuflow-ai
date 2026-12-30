import { AppError, toAppError } from "@/lib/errors"
import { getSupabase } from "@/lib/supabase"

const BUCKET = "docuflow-documents"
/** Long enough to start one download, short enough to be useless if it leaks. */
const SIGNED_URL_SECONDS = 60

export const isAbort = (error: unknown) => error instanceof DOMException && error.name === "AbortError"

/**
 * Uploads with XMLHttpRequest because the Supabase client can't report progress.
 * It's the same endpoint and the same access rules. An existing file is never replaced.
 */
export async function uploadFile(path: string, file: File, type: string, { onProgress, signal }: { onProgress: (fraction: number) => void; signal: AbortSignal }) {
  const { data, error } = await getSupabase().auth.getSession()
  if (error) throw toAppError(error)
  if (!data.session) throw toAppError({ code: "session_expired" })
  const token = data.session.access_token
  signal.throwIfAborted()

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const abort = () => xhr.abort()
    signal.addEventListener("abort", abort)
    xhr.open("POST", `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`)
    xhr.setRequestHeader("authorization", `Bearer ${token}`)
    xhr.setRequestHeader("apikey", import.meta.env.VITE_SUPABASE_ANON_KEY ?? "")
    xhr.setRequestHeader("content-type", type)
    xhr.setRequestHeader("x-upsert", "false")
    xhr.upload.onprogress = (event) => event.lengthComputable && onProgress(event.loaded / event.total)
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve()
      const failure = readFailure(xhr)
      // The file arrived on an earlier try whose answer was lost.
      if (failure === "409") return resolve()
      reject(uploadError(failure))
    }
    xhr.onerror = () => reject(toAppError({ status: 0 }))
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"))
    xhr.onloadend = () => signal.removeEventListener("abort", abort)
    xhr.send(file)
  })
}

/** Storage often answers 400 and puts the real status in the body. */
function readFailure(xhr: XMLHttpRequest): string {
  try {
    const body = JSON.parse(xhr.responseText) as { statusCode?: string | number }
    return String(body.statusCode ?? xhr.status)
  } catch {
    return String(xhr.status)
  }
}

function uploadError(status: string): AppError {
  if (status === "413") return new AppError("This file is over the size limit.", "too_large")
  if (status === "415") return new AppError("This file type isn't supported.", "unsupported_type")
  if (status === "401") return toAppError({ code: "session_expired" })
  if (status === "403") return new AppError("You don't have permission to upload here.", "forbidden")
  return new AppError("Upload failed. Please try again.", "upload_failed")
}

/** Resolves when the file is gone, including when it already was. The database confirms it before the record goes. */
export async function removeFiles(paths: string[]) {
  const { error } = await getSupabase().storage.from(BUCKET).remove(paths)
  if (error) throw toAppError(error)
}

async function createSignedUrl(path: string): Promise<string> {
  const { data, error } = await getSupabase().storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS)
  if (error) {
    if (/not found/i.test(error.message)) throw new AppError("This file isn't available. It may have been deleted, or you may no longer have access.", "file_missing")
    throw toAppError(error)
  }
  return data.signedUrl
}

/**
 * Fetches a private file through a short-lived link, which storage only issues to
 * people allowed to read it. If the link has expired by the time it's used, asks for another.
 */
export async function fetchFile(path: string, type: string, signal?: AbortSignal): Promise<Blob> {
  for (let attempt = 1; ; attempt++) {
    const url = await createSignedUrl(path)
    let response: Response
    try {
      response = await fetch(url, { signal })
    } catch (error) {
      throw isAbort(error) ? error : toAppError(error)
    }
    // Set the type ourselves, so a file is never opened as anything but what it was checked to be.
    if (response.ok) return new Blob([await response.arrayBuffer()], { type })
    if (attempt === 2 || ![400, 401, 403].includes(response.status)) throw new AppError("This file couldn't be opened. Please try again.", "download_failed")
  }
}
