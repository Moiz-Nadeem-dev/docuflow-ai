import { readdirSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath, URL } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import type { Plugin } from "vite"
import { loadEnv } from "vite"
import { defineConfig } from "vitest/config"

type Files = Map<string, string>

/** Serves files from installed packages at fixed addresses, in development and in the build. */
function serveFiles(name: string, files: Files): Plugin {
  return {
    name,
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const file = files.get(decodeURIComponent(request.url?.slice(1).split("?")[0] ?? ""))
        if (!file) return next()
        response.setHeader("content-type", file.endsWith(".wasm") ? "application/wasm" : file.endsWith(".js") ? "text/javascript" : "application/octet-stream")
        response.end(readFileSync(file))
      })
    },
    generateBundle() {
      for (const [fileName, path] of files) this.emitFile({ type: "asset", fileName, source: readFileSync(path) })
    },
  }
}

/** pdf.js's fonts, character maps and decoders at /pdfjs, from the installed version. They load only when a PDF needs them. */
function pdfAssets(): Plugin {
  const require = createRequire(import.meta.url)
  // Resolved through react-pdf, so the files always match the pdf.js version it uses.
  const root = dirname(createRequire(require.resolve("react-pdf")).resolve("pdfjs-dist/package.json"))
  const files = new Map<string, string>(["cmaps", "standard_fonts", "wasm", "iccs"].flatMap((folder) => readdirSync(join(root, folder)).map((name) => [`pdfjs/${folder}/${name}`, join(root, folder, name)] as const)))
  return serveFiles("pdf-assets", files)
}

/** Tesseract's worker, engine and English language data at /ocr. About 7 MB, downloaded only when a scan is read. */
function ocrAssets(): Plugin {
  const require = createRequire(import.meta.url)
  const tesseract = dirname(require.resolve("tesseract.js/package.json"))
  const core = dirname(createRequire(join(tesseract, "package.json")).resolve("tesseract.js-core/package.json"))
  const language = dirname(require.resolve("@tesseract.js-data/eng/package.json"))
  // The worker picks the fastest of the three that the browser supports.
  const engines = ["tesseract-core-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js", "tesseract-core-relaxedsimd-lstm.wasm.js"]
  return serveFiles(
    "ocr-assets",
    new Map([["ocr/worker.min.js", join(tesseract, "dist/worker.min.js")], ["ocr/eng.traineddata.gz", join(language, "4.0.0_best_int/eng.traineddata.gz")], ...engines.map((name) => [`ocr/${name}`, join(core, name)] as const)]),
  )
}

/** Addresses for search engines and link previews. They must be absolute, so they need VITE_SITE_URL and are left out without it. */
function seo(site: string | undefined): Plugin {
  const at = (path: string) => new URL(path, site).href
  return {
    name: "seo",
    apply: "build",
    transformIndexHtml: () => {
      if (!site) return
      const meta = (key: "property" | "name", name: string, content: string) => ({ tag: "meta", attrs: { [key]: name, content }, injectTo: "head" as const })
      const title = "DocuFlow AI: AI Invoice Processing & Document Automation"
      const description = "Extract data from invoices, receipts, and purchase orders, catch wrong totals and duplicates, and export the results."
      return [
        { tag: "link", attrs: { rel: "canonical", href: at("/") }, injectTo: "head" as const },
        meta("property", "og:type", "website"), meta("property", "og:site_name", "DocuFlow AI"), meta("property", "og:url", at("/")), meta("property", "og:title", title), meta("property", "og:description", description),
        meta("property", "og:image", at("/og.png")), meta("property", "og:image:width", "1200"), meta("property", "og:image:height", "630"), meta("property", "og:image:alt", "DocuFlow AI. Turn business documents into organized data."),
        meta("name", "twitter:card", "summary_large_image"),
      ]
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "robots.txt", source: `User-agent: *\nAllow: /\n${site ? `\nSitemap: ${at("/sitemap.xml")}\n` : ""}` })
      if (site) this.emitFile({ type: "asset", fileName: "sitemap.xml", source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${["/", "/demo", "/privacy", "/terms"].map((path) => `  <url><loc>${at(path)}</loc></url>`).join("\n")}\n</urlset>\n` })
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), pdfAssets(), ocrAssets(), seo(loadEnv(mode, import.meta.dirname).VITE_SITE_URL || undefined)],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: { port: 5173 },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
}))
