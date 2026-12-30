import type { DayRange, Finding } from "@docuflow/shared"
import { ArrowRight, Calculator, CircleAlert, Sparkles } from "lucide-react"
import { useCallback, useState } from "react"
import { Link } from "react-router"
import { Notice } from "@/components/common/notice"
import { AiConsentDialog } from "@/components/documents/AiConsentDialog"
import { Button } from "@/components/ui/button"
import { useAccount } from "@/hooks/useAuth"
import { useLoaded } from "@/hooks/useDocuments"
import { toAppError } from "@/lib/errors"
import { getInsightWording, hasAcceptedAssistant, isAssistantConfigured, setAssistantAccepted, writeInsightWording, type InsightWording } from "@/services/assistant.service"

/** What the app calculated, with Gemini's wording beside it if someone asked for it and the figures still match. */
export function Insights({ findings, range: { from, to }, currency }: { findings: Finding[]; range: DayRange; currency: string }) {
  const { organization, profile } = useAccount()
  const saved = useLoaded(useCallback(() => getInsightWording(organization.id, { from, to }, currency), [organization.id, from, to, currency]))
  const [working, setWorking] = useState(false)
  const [asking, setAsking] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const wordingFor = (finding: Finding) => (saved.loading ? undefined : saved.data?.find(({ code, fact }) => code === finding.code && fact === finding.fact))
  const explained = findings.filter(wordingFor).length

  const write = async () => {
    setWorking(true)
    setProblem(null)
    try {
      if (await hasAcceptedAssistant(profile.id)) {
        await writeInsightWording(organization.id, { from, to }, currency)
        saved.reload()
      } else setAsking(true)
    } catch (error) {
      setProblem(toAppError(error).message)
    }
    setWorking(false)
  }
  const accept = async () => {
    await setAssistantAccepted(profile.id, true)
    setAsking(false)
    void write()
  }

  return (
    <section aria-labelledby="insights" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="insights" className="text-card-title">AI insights</h2>
          <p className="text-sm text-muted-foreground">Observations are calculated from your records. Only the parts marked “AI suggestion” are written by AI.</p>
        </div>
        {isAssistantConfigured && findings.length > 0 && explained < findings.length && !saved.loading && (
          <Button variant="outline" size="sm" disabled={working} onClick={() => void write()}><Sparkles /> {working ? "Writing" : explained ? "Explain again" : "Explain with AI"}</Button>
        )}
      </div>
      {(problem ?? saved.error) && <Notice tone="error">{problem ?? saved.error}</Notice>}
      {findings.length === 0
        ? <p className="rounded-xl border border-dashed px-5 py-8 text-center text-muted-foreground">Nothing stands out in this period.</p>
        : <ul className="grid gap-4 lg:grid-cols-2">{findings.map((finding) => <InsightCard key={finding.code} finding={finding} wording={wordingFor(finding)} />)}</ul>}
      <AiConsentDialog purpose="assistant" open={asking} onClose={() => setAsking(false)} onAccept={accept} />
    </section>
  )
}

function InsightCard({ finding, wording }: { finding: Finding; wording: InsightWording | undefined }) {
  return (
    <li className="flex flex-col rounded-xl border bg-card p-5">
      <h3 className="flex items-start gap-2 font-semibold">{finding.attention && <CircleAlert aria-label="Needs attention" className="mt-0.5 size-4 shrink-0 text-destructive" />}{finding.title}</h3>
      <p className="mt-0.5 text-sm text-muted-foreground">{finding.period}</p>
      <p className="mt-3 text-sm leading-relaxed">{finding.fact}</p>
      <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {finding.figures.map(({ label, value }) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="font-medium tabular-nums">{value}</dd></div>)}
      </dl>
      <div className="mt-4 rounded-lg bg-muted px-3.5 py-3 text-sm leading-relaxed">
        <p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">{wording ? <><Sparkles className="size-3.5" aria-hidden /> AI suggestion</> : <><Calculator className="size-3.5" aria-hidden /> Next step</>}</p>
        {wording ? <><p>{wording.explanation}</p><p className="mt-1.5">{wording.suggestion}</p></> : <p>{finding.action}</p>}
      </div>
      {finding.links.length > 0 && <div className="mt-auto flex flex-wrap gap-x-5 gap-y-1.5 pt-4 text-sm">{finding.links.map(({ label, to }) => <Link key={to} to={to} className="inline-flex items-center gap-1 font-medium hover:underline">{label} <ArrowRight className="size-3.5" aria-hidden /></Link>)}</div>}
    </li>
  )
}
