/** Lets any list or statistic refresh after a document is added, changed or removed elsewhere on the page. */
const listeners = new Set<() => void>()

export function notifyDocumentsChanged() {
  for (const listener of listeners) listener()
}

export function onDocumentsChanged(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
