import type { ComponentProps } from "react"
import { cn } from "cn"
import { XIcon } from "lucide-react"
import { AlertDialog as AlertPrimitive, Dialog as DialogPrimitive } from "radix-ui"

const OVERLAY = "fixed inset-0 z-50 bg-black/50 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0"
const PANEL =
  "fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-popover p-6 text-popover-foreground shadow-lg outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"

export const Dialog = DialogPrimitive.Root
export const DialogTitle = ({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) => <DialogPrimitive.Title className={cn("text-card-title", className)} {...props} />
export const DialogDescription = ({ className, ...props }: ComponentProps<typeof DialogPrimitive.Description>) => (
  <DialogPrimitive.Description className={cn("mt-1.5 text-sm text-muted-foreground", className)} {...props} />
)

export function DialogContent({ className, children, ...props }: ComponentProps<typeof DialogPrimitive.Content>) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={OVERLAY} />
      <DialogPrimitive.Content className={cn(PANEL, className)} {...props}>
        {children}
        <DialogPrimitive.Close className="absolute top-4 right-4 grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
          <XIcon className="size-4" />
          <span className="sr-only">Close</span>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}

/** For choices that lose something. It can't be dismissed by clicking outside, and focus starts on Cancel. */
export const AlertDialog = AlertPrimitive.Root
export const AlertDialogCancel = AlertPrimitive.Cancel
export const AlertDialogTitle = (props: ComponentProps<typeof AlertPrimitive.Title>) => <AlertPrimitive.Title className="text-card-title" {...props} />
export const AlertDialogDescription = (props: ComponentProps<typeof AlertPrimitive.Description>) => (
  <AlertPrimitive.Description className="mt-1.5 text-sm leading-relaxed text-muted-foreground" {...props} />
)
export function AlertDialogContent({ className, ...props }: ComponentProps<typeof AlertPrimitive.Content>) {
  return (
    <AlertPrimitive.Portal>
      <AlertPrimitive.Overlay className={OVERLAY} />
      <AlertPrimitive.Content className={cn(PANEL, className)} {...props} />
    </AlertPrimitive.Portal>
  )
}
