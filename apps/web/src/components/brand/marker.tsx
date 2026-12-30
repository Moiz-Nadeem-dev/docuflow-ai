import { motion } from "framer-motion"
import type { ReactNode } from "react"

/** Text struck through with highlighter ink. The brand's one signature gesture. */
export function Marker({ children, delay = 0.35 }: { children: ReactNode; delay?: number }) {
  return (
    <motion.span
      className="bg-linear-to-r from-marker to-marker bg-left bg-no-repeat px-[0.12em] whitespace-nowrap text-ink"
      initial={{ backgroundSize: "0% 84%", color: "var(--foreground)" }}
      animate={{ backgroundSize: "100% 84%", color: "#14262a" }}
      transition={{ duration: 0.7, delay, ease: [0.65, 0, 0.35, 1] }}
    >
      {children}
    </motion.span>
  )
}
