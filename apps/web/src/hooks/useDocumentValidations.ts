import { useCallback } from "react"
import type { ValidationStatus } from "@/lib/checks"
import { documentValidations } from "@/services/check.service"
import { useLoaded } from "./useDocuments"

/** The validation status of each document on screen. A detail: the list works without it. */
export function useDocumentValidations(documents: { id: string }[]): (id: string) => ValidationStatus {
  const ids = documents.map(({ id }) => id).join()
  const { data } = useLoaded(useCallback(() => documentValidations(ids ? ids.split(",") : []), [ids]))
  return (id) => data?.get(id) ?? "not_validated"
}
