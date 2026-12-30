import { zodResolver } from "@hookform/resolvers/zod"
import { useForm } from "react-hook-form"
import { SubmitButton, TextField } from "@/components/auth/form-fields"
import { Notice } from "@/components/common/notice"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { toAppError } from "@/lib/errors"
import { renameDocument } from "@/services/document.service"
import type { StoredDocument } from "@/types/document.types"
import { renameSchema, type RenameValues } from "@/validations/document.schema"

interface Props {
  document: StoredDocument | null
  onClose: () => void
  onRenamed: (document: StoredDocument) => void
}

export function RenameDocumentDialog({ document, onClose, onRenamed }: Props) {
  return (
    <Dialog open={document !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle>Rename document</DialogTitle>
        <DialogDescription>Changes the name shown in DocuFlow. The original file name is kept.</DialogDescription>
        {document && <RenameForm document={document} onRenamed={onRenamed} />}
      </DialogContent>
    </Dialog>
  )
}

function RenameForm({ document, onRenamed }: { document: StoredDocument; onRenamed: Props["onRenamed"] }) {
  const { register, handleSubmit, setError, formState } = useForm<RenameValues>({ resolver: zodResolver(renameSchema), defaultValues: { fileName: document.file_name } })
  const { errors, isSubmitting } = formState
  const onSubmit = handleSubmit(async ({ fileName }) => {
    try {
      onRenamed(fileName === document.file_name ? document : await renameDocument(document.id, fileName))
    } catch (error) {
      setError("root", { message: toAppError(error).message })
    }
  })
  return (
    <form onSubmit={onSubmit} noValidate className="mt-5 space-y-5">
      {errors.root && <Notice tone="error">{errors.root.message}</Notice>}
      <TextField label="Name" autoComplete="off" error={errors.fileName?.message} {...register("fileName")} />
      <SubmitButton pending={isSubmitting} pendingLabel="Saving">Save name</SubmitButton>
    </form>
  )
}
