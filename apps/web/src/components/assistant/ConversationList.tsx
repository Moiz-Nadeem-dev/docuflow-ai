import { zodResolver } from "@hookform/resolvers/zod"
import { Eraser, MoreHorizontal, Pencil, Trash2 } from "lucide-react"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { z } from "zod"
import { SubmitButton, TextField } from "@/components/auth/form-fields"
import { Notice } from "@/components/common/notice"
import { ConfirmDialog } from "@/components/records/ConfirmDialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { toAppError } from "@/lib/errors"
import { formatDate } from "@/lib/format"
import { showToast } from "@/lib/toast"
import { clearConversation, deleteConversation, renameConversation, type Conversation } from "@/services/assistant.service"

interface Props {
  conversations: Conversation[]
  current: string | null
  onOpen: (id: string) => void
  onChanged: (change: "renamed" | "cleared" | "deleted", id: string) => void
}

export function ConversationList({ conversations, current, onOpen, onChanged }: Props) {
  const [dialog, setDialog] = useState<{ kind: "rename" | "clear" | "delete"; conversation: Conversation } | null>(null)
  const close = () => setDialog(null)
  if (conversations.length === 0) return <p className="px-3 py-2 text-sm text-muted-foreground">Your conversations will be listed here. Only you can see them.</p>
  return (
    <>
      <ul className="space-y-0.5">
        {conversations.map((conversation) => (
          <li key={conversation.id} className={`group flex items-center rounded-md transition-colors ${conversation.id === current ? "bg-secondary" : "hover:bg-secondary/60"}`}>
            <button type="button" aria-current={conversation.id === current ? "true" : undefined} onClick={() => onOpen(conversation.id)} className="min-w-0 flex-1 rounded-md px-3 py-2 text-left">
              <span className="block truncate text-sm font-medium">{conversation.title}</span>
              <span className="block text-xs text-muted-foreground">{formatDate(new Date(conversation.last_message_at))}</span>
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" className="mr-1 text-muted-foreground" aria-label={`Options for ${conversation.title}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setDialog({ kind: "rename", conversation })}><Pencil /> Rename</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setDialog({ kind: "clear", conversation })}><Eraser /> Clear messages</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setDialog({ kind: "delete", conversation })}><Trash2 /> Delete</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        ))}
      </ul>
      <Dialog open={dialog?.kind === "rename"} onOpenChange={(open) => !open && close()}>
        <DialogContent>
          <DialogTitle>Rename conversation</DialogTitle>
          <DialogDescription>Only you can see this name.</DialogDescription>
          {dialog?.kind === "rename" && <RenameForm conversation={dialog.conversation} onRenamed={() => { close(); onChanged("renamed", dialog.conversation.id) }} />}
        </DialogContent>
      </Dialog>
      {dialog?.kind === "clear" && (
        <ConfirmDialog title="Clear this conversation?" confirm="Clear messages" pending="Clearing" onClose={close} onConfirm={async () => { await clearConversation(dialog.conversation.id); showToast("success", "Messages cleared."); onChanged("cleared", dialog.conversation.id) }}>
          All messages in “{dialog.conversation.title}” are deleted for good. Your records aren't affected.
        </ConfirmDialog>
      )}
      {dialog?.kind === "delete" && (
        <ConfirmDialog title="Delete this conversation?" confirm="Delete conversation" pending="Deleting" onClose={close} onConfirm={async () => { await deleteConversation(dialog.conversation.id); showToast("success", "Conversation deleted."); onChanged("deleted", dialog.conversation.id) }}>
          “{dialog.conversation.title}” and its messages are deleted for good. Your records aren't affected.
        </ConfirmDialog>
      )}
    </>
  )
}

const titleSchema = z.object({ title: z.string().trim().min(1, "Enter a name.").max(120, "Use 120 characters or fewer.") })

function RenameForm({ conversation, onRenamed }: { conversation: Conversation; onRenamed: () => void }) {
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(titleSchema), defaultValues: { title: conversation.title } })
  const onSubmit = handleSubmit(async ({ title }) => {
    try {
      await renameConversation(conversation.id, title)
      onRenamed()
    } catch (error) {
      setError("root", { message: toAppError(error).message })
    }
  })
  return (
    <form onSubmit={onSubmit} noValidate className="mt-5 space-y-5">
      {errors.root && <Notice tone="error">{errors.root.message}</Notice>}
      <TextField label="Name" autoComplete="off" error={errors.title?.message} {...register("title")} />
      <SubmitButton pending={isSubmitting} pendingLabel="Saving">Save name</SubmitButton>
    </form>
  )
}
