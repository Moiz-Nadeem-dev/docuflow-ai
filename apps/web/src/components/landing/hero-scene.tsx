import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "framer-motion"
import { Check, FileSearch, Highlighter, RotateCcw, ScanLine, TriangleAlert, Upload } from "lucide-react"
import { useEffect, useState, type PointerEvent, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "cn"

/** When each stage begins, in milliseconds. The scan line is on screen from READ to CHECK. */
const STAGES = [
  { label: "Upload", icon: Upload, at: 0 },
  { label: "Read", icon: ScanLine, at: 700 },
  { label: "Extract", icon: Highlighter, at: 1500 },
  { label: "Check", icon: FileSearch, at: 3900 },
  { label: "Review", icon: Check, at: 5000 },
] as const
const SCAN_START = 0.7
const SCAN_SECONDS = 3.2
const LAST = STAGES.length - 1

/** `y` is how far down the page the field sits, so ink lands as the scan line passes it. */
const FIELDS = [
  { label: "Vendor", value: "Tidewater Print Co.", ink: "bg-marker", y: 0.08 },
  { label: "Invoice no.", value: "TW-3307", ink: "bg-marker-pink", y: 0.24 },
  { label: "Due", value: "Jan 11", ink: "bg-marker-blue", y: 0.33 },
  { label: "Tax", value: "$196.80", ink: "bg-marker-green", y: 0.76 },
  { label: "Total", value: "$2,836.80", ink: "bg-marker-orange", y: 0.86 },
] as const

function Ink({ field, children }: { field: number; children: ReactNode }) {
  const { ink, y } = FIELDS[field]!
  return (
    <span className="relative inline-block px-[0.3em]">
      <motion.span
        className={cn("absolute inset-0 origin-left rounded-[0.2em]", ink)}
        initial={{ scaleX: 0 }}
        animate={{ scaleX: 1 }}
        transition={{ delay: SCAN_START + y * SCAN_SECONDS, duration: 0.35, ease: "easeOut" }}
      />
      <span className="relative">{children}</span>
    </span>
  )
}

function Invoice() {
  return (
    <div className="relative flex h-full flex-col overflow-hidden rounded-[0.6em] bg-paper p-[1.6em] text-ink shadow-2xl shadow-black/40">
      <div className="flex items-start justify-between">
        <span className="text-[1.15em] font-bold tracking-tight"><Ink field={0}>Tidewater Print Co.</Ink></span>
        <span className="text-[0.85em] text-ink-soft">Invoice</span>
      </div>
      <dl className="mt-[2.4em] grid grid-cols-[auto_1fr] gap-x-[1em] gap-y-[0.55em] font-mono text-[0.85em]">
        <dt className="text-ink-soft">No.</dt>
        <dd><Ink field={1}>TW-3307</Ink></dd>
        <dt className="text-ink-soft">Due</dt>
        <dd><Ink field={2}>Jan 11</Ink></dd>
      </dl>
      <div className="mt-[2em] space-y-[0.8em] border-t border-ink/15 pt-[1.2em] text-[0.85em]">
        {[
          ["Brand guidelines, 1 ×", "1,400.00"],
          ["Packaging proofs, 4 ×", "1,060.00"],
        ].map(([item, amount]) => (
          <div key={item} className="flex justify-between gap-2">
            <span>{item}</span>
            <span className="font-mono">{amount}</span>
          </div>
        ))}
      </div>
      <div className="mt-auto w-[68%] space-y-[0.55em] border-t border-ink/15 pt-[1.1em] font-mono text-[0.85em]">
        <div className="flex justify-between"><span className="text-ink-soft">Subtotal</span><span>2,460.00</span></div>
        <div className="flex justify-between"><span className="text-ink-soft">Tax 8%</span><Ink field={3}>196.80</Ink></div>
        <div className="flex justify-between text-[1.2em] font-semibold"><span>Total</span><Ink field={4}>2,836.80</Ink></div>
      </div>
      <motion.div
        className="absolute inset-x-0 h-[16%] border-b-2 border-[#1fa3b5] bg-linear-to-b from-transparent to-[#1fa3b5]/25"
        initial={{ top: "-16%", opacity: 0 }}
        animate={{ top: "84%", opacity: [0, 1, 1, 0] }}
        transition={{ delay: SCAN_START, duration: SCAN_SECONDS, ease: "linear", opacity: { delay: SCAN_START, duration: SCAN_SECONDS, times: [0, 0.05, 0.95, 1] } }}
      />
    </div>
  )
}

function BackSheet({ title, lines, className }: { title: string; lines: number[]; className: string }) {
  return (
    <div className={cn("absolute rounded-[0.6em] bg-[#dbe7e4] p-[1.3em] text-ink shadow-xl shadow-black/30", className)}>
      <p className="text-right text-[0.85em] font-semibold">{title}</p>
      <div className="mt-[1em] space-y-[0.7em]">
        {lines.map((width, i) => (
          <div key={i} className="ml-auto h-[0.45em] rounded-full bg-ink/20" style={{ width: `${width}%` }} />
        ))}
      </div>
    </div>
  )
}

function ExtractedPanel() {
  return (
    <div className="rounded-[0.8em] border bg-popover p-[1.2em] shadow-2xl shadow-black/40">
      <p className="text-[0.9em] font-semibold">Extracted data</p>
      <dl className="mt-[0.8em]">
        {FIELDS.map((field) => (
          <motion.div
            key={field.label}
            className="flex items-center gap-[0.6em] border-t py-[0.5em] text-[0.85em]"
            initial={{ opacity: 0, x: -14 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: SCAN_START + field.y * SCAN_SECONDS + 0.3, duration: 0.35 }}
          >
            <span className={cn("h-[0.9em] w-[0.5em] rounded-[2px]", field.ink)} />
            <dt className="text-muted-foreground">{field.label}</dt>
            <dd className="ml-auto font-mono whitespace-nowrap">{field.value}</dd>
          </motion.div>
        ))}
      </dl>
      <motion.div
        className="mt-[0.5em] flex gap-[0.6em] rounded-[0.5em] bg-[#fbb315]/15 p-[0.8em] text-[0.82em] leading-snug"
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: STAGES[3].at / 1000 + 0.5, duration: 0.35 }}
      >
        <TriangleAlert className="mt-[0.1em] size-[1.2em] shrink-0 text-[#a86c00] dark:text-[#fbb315]" />
        <span><strong className="font-semibold">Total is off by $180.00.</strong> Items and tax add up to $2,656.80.</span>
      </motion.div>
    </div>
  )
}

function Pipeline({ stage }: { stage: number }) {
  return (
    <ol className="relative flex justify-between">
      <div className="absolute inset-x-6 top-[1.125rem] h-px bg-border">
        <motion.div
          className="h-full origin-left bg-primary"
          initial={false}
          animate={{ scaleX: stage / LAST }}
          transition={{ duration: 0.6 }}
        />
      </div>
      {STAGES.map(({ label, icon: Icon }, i) => (
        <li key={label} className="relative flex w-14 flex-col items-center gap-1.5 text-xs">
          <span
            className={cn(
              "grid size-9 place-items-center rounded-full border transition-colors duration-300",
              i <= stage ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground",
            )}
          >
            <Icon className="size-4" />
          </span>
          <span className={i <= stage ? "text-foreground" : "text-muted-foreground"}>{label}</span>
        </li>
      ))}
    </ol>
  )
}

/**
 * CSS 3D rather than Three.js: the scene is flat sheets of paper, so transforms
 * give the same depth with crisp text and no WebGL download. It plays once.
 */
export function HeroScene() {
  const reduceMotion = useReducedMotion()
  const [run, setRun] = useState(0)
  const [progress, setProgress] = useState({ run: 0, stage: 0 })
  const stage = reduceMotion ? LAST : progress.run === run ? progress.stage : 0

  useEffect(() => {
    if (reduceMotion) return
    const timers = STAGES.map(({ at }, i) => setTimeout(() => setProgress({ run, stage: i }), at))
    return () => timers.forEach(clearTimeout)
  }, [run, reduceMotion])

  const x = useSpring(useMotionValue(0), { stiffness: 90, damping: 18 })
  const y = useSpring(useMotionValue(0), { stiffness: 90, damping: 18 })
  const rotateY = useTransform(x, [-0.5, 0.5], [-17, -5])
  const rotateX = useTransform(y, [-0.5, 0.5], [9, 1])

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (reduceMotion || event.pointerType !== "mouse") return
    const box = event.currentTarget.getBoundingClientRect()
    x.set((event.clientX - box.left) / box.width - 0.5)
    y.set((event.clientY - box.top) / box.height - 0.5)
  }

  return (
    <figure className="mx-auto w-full max-w-[36rem]">
      <div
        className="@container perspective-[1400px]"
        onPointerMove={handlePointerMove}
        onPointerLeave={() => {
          x.set(0)
          y.set(0)
        }}
        aria-hidden
      >
        <motion.div
          key={run}
          className="relative aspect-[1/0.98] text-[max(2.5cqw,9.5px)] transform-3d"
          style={{ rotateX, rotateY }}
        >
          <div className="absolute inset-0 transform-3d" style={{ transform: "translateZ(-90px)" }}>
            <div className="animate-drift [animation-delay:-2s]">
              <BackSheet title="Receipt" lines={[70, 90, 55, 80, 40]} className="top-[1em] right-[3%] h-[17em] w-[34%] rotate-6" />
            </div>
            <div className="animate-drift">
              <BackSheet title="Purchase order" lines={[80, 60, 90]} className="-top-[1.8em] left-[34%] h-[15em] w-[36%] -rotate-3" />
            </div>
          </div>
          <motion.div
            className="absolute top-[7%] left-0 h-[88%] w-[61%]"
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ duration: 0.6, ease: "easeOut" }}
          >
            <Invoice />
          </motion.div>
          <div className="absolute right-0 bottom-0 w-[52%]" style={{ transform: "translateZ(70px)" }}>
            <ExtractedPanel />
          </div>
        </motion.div>
      </div>
      <div className="mt-8" aria-hidden>
        <Pipeline stage={stage} />
      </div>
      <figcaption className="mt-4 flex items-center justify-between gap-4 text-sm text-muted-foreground">
        <span>
          Illustration with a made-up invoice.
          <span className="sr-only">
            {" "}Five fields are highlighted on the page and copied into a data panel, which then flags that the printed total is
            $180.00 higher than the line items and tax.
          </span>
        </span>
        {!reduceMotion && (
          <Button variant="ghost" size="sm" onClick={() => setRun((n) => n + 1)}>
            <RotateCcw /> Replay
          </Button>
        )}
      </figcaption>
    </figure>
  )
}
