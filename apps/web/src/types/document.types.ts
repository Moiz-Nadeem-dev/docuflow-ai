import type { Database } from "./database.types"

/** A document as the library uses it: its record, without the deletion marker or search helpers. */
export type StoredDocument = Omit<Database["public"]["Tables"]["documents"]["Row"], "updated_at" | "deletion_requested_at" | "sort_name">
