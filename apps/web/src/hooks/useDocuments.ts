import { useCallback, useEffect, useState } from "react"
import { onDocumentsChanged } from "@/lib/document-events"
import type { LibraryFilters } from "@/lib/document-filters"
import { toAppError } from "@/lib/errors"
import { countDocuments, listDocuments, listPeople, listRecentDocuments } from "@/services/document.service"
import type { StoredDocument } from "@/types/document.types"
import { useAccount } from "./useAuth"

interface Loaded<T> {
  /** The latest result. Kept while a newer one loads, so lists don't flash. */
  data: T | null
  error: string | null
  loading: boolean
  reload: () => void
}

/** Loads something and loads it again whenever documents change. Outdated answers are dropped. */
export function useLoaded<T>(load: (signal: AbortSignal) => Promise<T>): Loaded<T> {
  const [state, setState] = useState<{ load: unknown; data: T | null; error: string | null; version: number }>({ load: null, data: null, error: null, version: -1 })
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion((n) => n + 1), [])
  useEffect(() => onDocumentsChanged(reload), [reload])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).then(
      (data) => !controller.signal.aborted && setState({ load, data, error: null, version }),
      (error: unknown) => !controller.signal.aborted && setState((previous) => ({ load, data: previous.data, error: toAppError(error).message, version })),
    )
    return () => controller.abort()
  }, [load, version])

  return { data: state.data, error: state.error, loading: state.load !== load || state.version !== version, reload }
}

/** One page of the current organization's documents, filtered in the database. */
export function useDocuments(filters: LibraryFilters) {
  const organizationId = useAccount().organization.id
  return useLoaded(useCallback((signal: AbortSignal) => listDocuments(organizationId, filters, signal), [organizationId, filters]))
}

/** Checks again every few seconds while something is being processed, by anyone in the organization. */
export function useRefreshWhile(active: boolean, reload: () => void) {
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => document.visibilityState === "visible" && reload(), 5_000)
    return () => clearInterval(timer)
  }, [active, reload])
}

/** Totals and the latest uploads, for the dashboard. */
export function useDocumentSummary() {
  const organizationId = useAccount().organization.id
  return useLoaded(
    useCallback(async () => {
      const [counts, recent] = await Promise.all([countDocuments(organizationId), listRecentDocuments(organizationId, 5)])
      return { counts, recent }
    }, [organizationId]),
  )
}

export function usePeople() {
  const { organization, profile } = useAccount()
  const [people, setPeople] = useState<Map<string, string> | null>(null)
  useEffect(() => {
    let current = true
    // Names are a detail. If they can't be loaded, the documents still show.
    listPeople(organization.id).then((next) => current && setPeople(next), () => undefined)
    return () => {
      current = false
    }
  }, [organization.id])
  const nameById = (id: string | null) => (id === profile.id ? "You" : ((id && people?.get(id)) ?? "Former member"))
  return {
    /** Who uploaded a document only matters once there's more than one person. */
    isTeam: (people?.size ?? 1) > 1,
    nameOf: (document: StoredDocument) => nameById(document.uploaded_by),
    nameById,
  }
}
