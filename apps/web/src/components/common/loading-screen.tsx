import { motion } from "framer-motion"

/** Full-page wait while the session is checked. Fades in late, so quick checks don't flash. */
export function LoadingScreen({ label }: { label: string }) {
  return (
    <motion.div
      role="status"
      className="grid min-h-dvh place-items-center"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ delay: 0.15, duration: 0.25 }}
    >
      <div className="flex flex-col items-center gap-5">
        <div className="relative h-16 w-12 overflow-hidden rounded-md bg-paper shadow-lg shadow-black/25" aria-hidden>
          <div className="space-y-1.5 p-2.5 pt-3">
            {[80, 100, 60, 90].map((width) => <div key={width} className="h-1 rounded-full bg-ink/20" style={{ width: `${width}%` }} />)}
          </div>
          <motion.div
            className="absolute inset-x-0 h-3 bg-marker/80"
            animate={{ top: ["-20%", "100%"] }}
            transition={{ duration: 1.3, repeat: Infinity, ease: "easeInOut" }}
          />
        </div>
        <p className="text-sm text-muted-foreground">{label}</p>
      </div>
    </motion.div>
  )
}
