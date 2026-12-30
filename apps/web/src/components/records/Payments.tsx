import { zodResolver } from "@hookform/resolvers/zod"
import { LoaderCircle, Plus, Trash2 } from "lucide-react"
import { useState } from "react"
import { useForm, useWatch } from "react-hook-form"
import { SubmitButton, TextField } from "@/components/auth/form-fields"
import { Notice } from "@/components/common/notice"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { notifyDocumentsChanged } from "@/lib/document-events"
import { toAppError } from "@/lib/errors"
import { formatDay } from "@/lib/format"
import { amountInput, compare, formatAmount, isZero, parseAmount, subtract } from "@/lib/money"
import { dayString } from "@/lib/record-filters"
import { showToast } from "@/lib/toast"
import { recordPayment, removePayments, setInvoiceCancelled, type BusinessRecord, type Payment } from "@/services/record.service"
import { paymentSchema, type PaymentValues } from "@/validations/record.schema"
import { ConfirmDialog } from "./ConfirmDialog"

interface Props {
  record: BusinessRecord
  /** Unsaved edits could change the total, so payments wait for them. */
  locked: boolean
  canRemove: (payment: Payment) => boolean
  nameById: (id: string | null) => string
}
type Open = { type: "pay" | "full" | "unpaid" | "cancel" } | { type: "remove"; payment: Payment } | null

export function Payments({ record, locked, canRemove, nameById }: Props) {
  const [open, setOpen] = useState<Open>(null)
  const [reopening, setReopening] = useState(false)
  const { amount_paid, payment_status, payments } = record.invoice!
  const currency = record.values.currency ?? null
  const total = record.values.total_amount ?? null
  const balance = total === null ? null : subtract(total, amount_paid)
  const show = (value: string) => formatAmount(value, currency)
  const cancelled = payment_status === "cancelled"
  const owing = balance !== null && compare(balance, "0") > 0
  const close = () => setOpen(null)
  const reopen = async () => {
    setReopening(true)
    try {
      await setInvoiceCancelled(record.id, false)
      showToast("success", "Invoice reopened.")
      notifyDocumentsChanged()
    } catch (error) {
      showToast("error", toAppError(error).message)
    }
    setReopening(false)
  }

  return (
    <section aria-label="Payments" className="rounded-xl border bg-card p-5">
      <h3 className="text-card-title">Payments</h3>
      <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
        {[["Total", total === null ? "Not set" : show(total)], ["Paid", show(amount_paid)], [balance !== null && compare(balance, "0") < 0 ? "Overpaid" : "Outstanding", balance === null ? "Not known" : show(balance.replace("-", ""))]].map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 text-base font-semibold break-words tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {payments.length > 0 && (
        <ul className="mt-4">
          {payments.map((payment) => (
            <li key={payment.id} className="flex items-start gap-3 border-t py-2.5 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium tabular-nums">{show(payment.amount)}</p>
                <p className="break-words text-muted-foreground">{formatDay(payment.payment_date)}, recorded by {nameById(payment.created_by).replace(/^You$/, "you")}{payment.payment_reference && `. Reference ${payment.payment_reference}`}</p>
                {payment.notes && <p className="break-words whitespace-pre-line">{payment.notes}</p>}
              </div>
              {canRemove(payment) && <Button variant="ghost" size="icon-sm" className="text-muted-foreground" disabled={locked} aria-label={`Remove payment of ${show(payment.amount)}`} onClick={() => setOpen({ type: "remove", payment })}><Trash2 /></Button>}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {!cancelled && total !== null && <Button disabled={locked} variant={owing ? "default" : "outline"} onClick={() => setOpen({ type: "pay" })}><Plus /> Record payment</Button>}
        {!cancelled && owing && <Button variant="outline" disabled={locked} onClick={() => setOpen({ type: "full" })}>Mark as paid</Button>}
        {payments.length > 0 && payments.every(canRemove) && <Button variant="outline" disabled={locked} onClick={() => setOpen({ type: "unpaid" })}>Mark as unpaid</Button>}
        {cancelled ? <Button variant="outline" disabled={locked || reopening} onClick={() => void reopen()}>{reopening && <LoaderCircle className="animate-spin" />} Reopen invoice</Button> : <Button variant="ghost" disabled={locked} onClick={() => setOpen({ type: "cancel" })}>Cancel invoice</Button>}
      </div>
      {locked ? (
        <p className="mt-3 text-sm text-muted-foreground">Save or cancel your changes before recording payments.</p>
      ) : total === null ? (
        <p className="mt-3 text-sm text-muted-foreground">Add the invoice total to record payments.</p>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">This only keeps a record. No money is moved.</p>
      )}

      {(open?.type === "pay" || open?.type === "full") && <PaymentDialog invoiceId={record.id} balance={balance ?? "0"} currency={currency} full={open.type === "full"} onClose={close} />}
      {open?.type === "unpaid" && (
        <ConfirmDialog title="Mark this invoice as unpaid?" confirm="Mark as unpaid" pending="Removing payments" onClose={close} onConfirm={() => removePayments(record.id, null).then(() => done("Invoice marked as unpaid."))}>
          {payments.length === 1 ? "Its recorded payment" : `All ${payments.length} recorded payments`}, {show(amount_paid)} in total, will be removed. The invoice's history keeps a note of {payments.length === 1 ? "it" : "them"}.
        </ConfirmDialog>
      )}
      {open?.type === "remove" && (
        <ConfirmDialog title="Remove this payment?" confirm="Remove payment" pending="Removing" onClose={close} onConfirm={() => removePayments(record.id, open.payment.id).then(() => done("Payment removed."))}>
          {show(open.payment.amount)} from {formatDay(open.payment.payment_date)} will no longer count towards this invoice.
        </ConfirmDialog>
      )}
      {open?.type === "cancel" && (
        <ConfirmDialog title="Cancel this invoice?" confirm="Cancel invoice" pending="Cancelling" onClose={close} onConfirm={() => setInvoiceCancelled(record.id, true).then(() => done("Invoice cancelled."))}>
          It stays in your list but isn't counted in your totals. You can reopen it later.
        </ConfirmDialog>
      )}
    </section>
  )
}

function done(message: string) {
  showToast("success", message)
  notifyDocumentsChanged()
}

function PaymentDialog({ invoiceId, balance, currency, full, onClose }: { invoiceId: string; balance: string; currency: string | null; full: boolean; onClose: () => void }) {
  // Made once for this form, so a double click or a retry after a lost answer records one payment.
  const [id] = useState(() => crypto.randomUUID())
  const [over, setOver] = useState(false)
  const today = dayString(new Date())
  const { register, handleSubmit, control, setError, formState: { errors, isSubmitting } } = useForm<PaymentValues>({
    resolver: zodResolver(paymentSchema),
    defaultValues: { amount: full ? amountInput(balance) : "", date: today, reference: "", notes: "" },
  })
  const amount = parseAmount(useWatch({ control, name: "amount" }))
  const left = amount === null ? null : subtract(balance, amount)
  const excess = left !== null && compare(left, "0") < 0 ? left.replace("-", "") : null
  const show = (value: string) => formatAmount(value, currency)

  const submit = handleSubmit(async (values) => {
    if (values.date > today) return setError("date", { message: "A payment can't be dated in the future." })
    try {
      await recordPayment(invoiceId, { ...values, id, allowOverpayment: excess !== null && over })
    } catch (error) {
      setError("root", { message: toAppError(error).message })
      return
    }
    done(left !== null && !excess && isZero(left) ? "Payment recorded. The invoice is paid." : "Payment recorded.")
    onClose()
  })
  return (
    <Dialog open onOpenChange={(next) => !next && !isSubmitting && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogTitle>{full ? "Mark as paid" : "Record a payment"}</DialogTitle>
        <DialogDescription>{compare(balance, "0") > 0 ? `${show(balance)} is outstanding.` : "Nothing is outstanding on this invoice."}</DialogDescription>
        <form onSubmit={(event) => void submit(event)} noValidate className="mt-5 space-y-4">
          {errors.root && <Notice tone="error">{errors.root.message}</Notice>}
          <TextField label={`Amount${currency ? ` in ${currency}` : ""}`} inputMode="decimal" autoComplete="off" autoFocus error={errors.amount?.message} hint={left !== null && !excess ? `${show(left)} will remain.` : undefined} {...register("amount")} />
          {excess && (
            <label className="flex items-start gap-2.5 rounded-lg bg-(--status-warning)/12 p-3.5 text-sm">
              <input type="checkbox" className="mt-0.5 size-4 accent-(--chart-1)" checked={over} onChange={(event) => setOver(event.target.checked)} />
              <span>This is {show(excess)} more than the outstanding balance. Record it as an overpayment.</span>
            </label>
          )}
          <TextField label="Payment date" type="date" max={today} error={errors.date?.message} {...register("date")} />
          <TextField label="Reference (optional)" autoComplete="off" placeholder="Such as a transfer or check number" error={errors.reference?.message} {...register("reference")} />
          <TextField label="Notes (optional)" autoComplete="off" error={errors.notes?.message} {...register("notes")} />
          <SubmitButton pending={isSubmitting} pendingLabel="Recording" disabled={isSubmitting || (excess !== null && !over)}>Record payment</SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  )
}
