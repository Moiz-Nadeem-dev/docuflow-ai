import { useCallback } from "react"
import { useLoaded } from "@/hooks/useDocuments"
import { duplicatesOf } from "@/services/check.service"
import { DuplicateCard } from "./DuplicateCard"

/** Warnings on a record's own page. The record still works if these can't be loaded. */
export function RecordDuplicates({ recordId, nameById }: { recordId: string; nameById: (id: string | null) => string }) {
  const { data } = useLoaded(useCallback(() => duplicatesOf(recordId), [recordId]))
  return data?.map((pair) => <DuplicateCard key={pair.id} pair={pair} nameById={nameById} current={recordId} />)
}
