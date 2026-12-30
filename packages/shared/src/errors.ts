/** Why processing a document failed. The database stores the code; people see the message. */
export const PROCESSING_ERRORS = {
  corrupted: "This file is damaged and can't be read. Upload a working copy.",
  password_protected: "This PDF needs a password. Remove the password, then upload it again.",
  empty: "This document has no content to read.",
  unreadable: "The text couldn't be read. Upload a sharper, brighter copy.",
  too_many_pages: "This document has too many pages. The limit is 30 pages, or 10 scanned pages.",
  too_long: "This document has too much text to process. Split it into smaller files.",
  unsupported_file: "This file's contents don't match a supported type. Upload a PDF, PNG, JPG, or WebP.",
  ocr_failed: "Reading the scanned text failed. Try again.",
  file_unavailable: "The stored file couldn't be opened. Try again.",
  interrupted: "Processing was interrupted, for example by a closed tab. Try again.",
  api_unavailable: "The processing service couldn't be reached. Try again in a moment.",
  ai_busy: "The AI service is busy. Try again in a few minutes.",
  ai_timeout: "The AI service took too long to answer. Try again.",
  ai_unavailable: "The AI service couldn't be reached. Try again later.",
  quota_exceeded: "Today's free AI quota is used up. It resets at midnight Pacific time. Try again after that.",
  ai_not_configured: "AI processing isn't available on this site right now. The site owner needs to finish setting it up.",
  ai_refused: "The AI service declined to process this document.",
  invalid_response: "The AI's answer didn't pass our checks, so nothing was saved. Try again.",
  save_failed: "The results couldn't be saved. Try again.",
} as const

export type ProcessingError = keyof typeof PROCESSING_ERRORS

export function processingErrorMessage(code: string | null): string {
  return code !== null && Object.hasOwn(PROCESSING_ERRORS, code) ? PROCESSING_ERRORS[code as ProcessingError] : "Processing failed. Try again."
}

/** Why the assistant couldn't answer, or insights couldn't be written. */
export const ASSISTANT_ERRORS = {
  ai_busy: "The AI service is busy. Wait a minute, then try again.",
  ai_timeout: PROCESSING_ERRORS.ai_timeout,
  ai_unavailable: PROCESSING_ERRORS.ai_unavailable,
  quota_exceeded: PROCESSING_ERRORS.quota_exceeded,
  ai_not_configured: "The assistant isn't available on this site right now. The site owner needs to finish setting it up.",
  ai_refused: "The AI service declined to answer that. Try asking in another way.",
  invalid_response: "The AI's reply didn't pass our checks. Try again, or ask in another way.",
  too_long: "The answer came out too long. Ask for something more specific.",
  records_unavailable: "Your records couldn't be loaded. Try again in a moment.",
  api_unavailable: "The assistant couldn't be reached. Try again in a moment.",
  interrupted: "The answer was interrupted. Try again.",
} as const
export type AssistantError = keyof typeof ASSISTANT_ERRORS

export const assistantErrorMessage = (code: string | null): string =>
  code !== null && Object.hasOwn(ASSISTANT_ERRORS, code) ? ASSISTANT_ERRORS[code as AssistantError] : "Something went wrong. Try again."
