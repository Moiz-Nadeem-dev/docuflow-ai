import { AnimatePresence, motion } from "framer-motion"
import { X } from "lucide-react"
import { useSyncExternalStore } from "react"
import { createPortal } from "react-dom"
import { dismissToast, getToasts, subscribeToasts } from "@/lib/toast"
import { Notice } from "./notice"

export function Toaster() {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts)
  return createPortal(
    // Dialogs block clicks on the rest of the page, so messages opt back in.
    <div className="pointer-events-none fixed inset-x-4 bottom-4 z-60 flex flex-col items-end gap-2 sm:left-auto sm:w-96">
      <AnimatePresence initial={false}>
        {toasts.map(({ id, tone, message }) => (
          <motion.div
            key={id}
            layout
            className="pointer-events-auto relative w-full rounded-lg border bg-popover text-popover-foreground shadow-lg"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            transition={{ duration: 0.2 }}
          >
            <Notice tone={tone} className="pr-11 break-words [&>div]:min-w-0">{message}</Notice>
            <button type="button" onClick={() => dismissToast(id)} aria-label="Dismiss" className="absolute top-2.5 right-2.5 grid size-7 place-items-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
              <X className="size-4" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>,
    document.body,
  )
}
