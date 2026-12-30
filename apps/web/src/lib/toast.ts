export interface Toast {
  id: number
  tone: "success" | "error" | "info"
  message: string
}

let toasts: Toast[] = []
let nextId = 1
const listeners = new Set<() => void>()

function set(next: Toast[]) {
  toasts = next
  for (const listener of listeners) listener()
}

export function dismissToast(id: number) {
  set(toasts.filter((toast) => toast.id !== id))
}

/** Shows a short message in the corner. Errors stay longer, because they usually need reading twice. */
export function showToast(tone: Toast["tone"], message: string) {
  const id = nextId++
  // The same message again replaces the earlier one, so quick changes don't pile up.
  set([...toasts.filter((toast) => toast.message !== message).slice(-3), { id, tone, message }])
  setTimeout(() => dismissToast(id), tone === "error" ? 10_000 : 5_000)
}

export const getToasts = () => toasts
export function subscribeToasts(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
