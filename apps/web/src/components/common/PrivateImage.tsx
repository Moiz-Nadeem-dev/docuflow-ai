import { useEffect, useState, type ReactNode } from "react"
import { imageLink } from "@/services/image.service"

/** A logo or profile picture, through a link that expires. Shows the fallback while there's no picture to show. */
export function PrivateImage({ path, alt, className, children }: { path: string | null; alt: string; className?: string; children: ReactNode }) {
  const [link, setLink] = useState<{ path: string; url: string } | null>(null)
  useEffect(() => {
    if (!path) return
    let current = true
    imageLink(path).then((url) => current && setLink({ path, url }), () => undefined)
    return () => {
      current = false
    }
  }, [path])
  if (!path || link?.path !== path) return children
  return <img src={link.url} alt={alt} className={className} onError={() => setLink(null)} />
}
