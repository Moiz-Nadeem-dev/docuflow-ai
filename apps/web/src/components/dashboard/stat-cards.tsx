import { motion } from "framer-motion"
import type { Overview } from "@/lib/analytics"
import { formatMoney } from "@/lib/format"

interface Stat {
  label: string
  value: string | number
  hint?: string
}

export function StatCards({ overview }: { overview: Overview }) {
  const [main, ...others] = overview.invoiceValue
  const cards: Stat[] = [
    { label: "Total documents", value: overview.total },
    { label: "Successfully processed", value: overview.processed, hint: overview.needsReview ? `${overview.needsReview} of these need review` : undefined },
    { label: "Pending processing", value: overview.pending },
    { label: "Failed processing", value: overview.failed },
    { label: "Total invoices", value: overview.invoices },
    {
      label: "Total invoice value",
      value: main ? formatMoney(main.amount, main.currency) : "None yet",
      hint: others.length ? `plus ${others.map((o) => formatMoney(o.amount, o.currency)).join(", ")}` : undefined,
    },
  ]
  return <StatGrid cards={cards} />
}

export function StatGrid({ cards }: { cards: Stat[] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
      {cards.map((card, i) => (
        <motion.div
          key={card.label}
          className="flex flex-col rounded-xl border bg-card p-4 sm:p-5"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: i * 0.04 }}
        >
          <dt className="text-sm text-muted-foreground">{card.label}</dt>
          <dd className="mt-1.5 text-xl font-semibold tracking-tight sm:text-2xl">{card.value}</dd>
          {card.hint && <dd className="mt-1 text-sm text-muted-foreground">{card.hint}</dd>}
        </motion.div>
      ))}
    </dl>
  )
}
