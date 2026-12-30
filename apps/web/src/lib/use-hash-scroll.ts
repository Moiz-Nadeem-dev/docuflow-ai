import { useEffect, useRef } from "react"
import { useLocation } from "react-router"

const SETTLE_MS = 2500

/**
 * Scrolls to the section named in the URL hash. Same-page clicks glide. Arriving from
 * another page jumps, then stays on target while lazy content above it changes height,
 * until the visitor scrolls or the page has had time to settle.
 */
export function useHashScroll() {
  const { pathname, hash, key } = useLocation()
  const previousPath = useRef<string | null>(null)

  useEffect(() => {
    const samePage = previousPath.current === pathname
    previousPath.current = pathname
    const target = hash ? document.getElementById(hash.slice(1)) : null
    if (!target) return
    if (samePage) {
      target.scrollIntoView()
      return
    }

    const startedAt = performance.now()
    const observer = new ResizeObserver(() => target.scrollIntoView({ behavior: "instant" }))
    observer.observe(document.body)
    const stop = () => {
      observer.disconnect()
      clearTimeout(timer)
      for (const event of ["wheel", "touchstart", "keydown", "pointerdown"]) window.removeEventListener(event, stop)
    }
    const timer = setTimeout(stop, SETTLE_MS)
    for (const event of ["wheel", "touchstart", "keydown", "pointerdown"]) window.addEventListener(event, stop, { passive: true })
    return () => {
      stop()
      // StrictMode runs effects twice in development; the second run is still an arrival.
      if (import.meta.env.DEV && performance.now() - startedAt < 50) previousPath.current = null
    }
  }, [pathname, hash, key])
}
