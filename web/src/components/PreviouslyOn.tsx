import { BookOpen, ScrollText } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../api'
import { liveBus } from '../lib/bus'
import { useStore } from '../store'
import { useFeature } from '../lib/useFeature'

interface Node { type: string; text?: string; attrs?: Record<string, any>; content?: Node[] }
const textOf = (n: Node): string => (n.type === 'wikilink' ? (n.attrs?.alias || n.attrs?.name || '') : n.text ?? '') + (n.content ?? []).map(textOf).join('')

/** The paragraphs under the "Recap" heading of a session page, as lines of text (secrets and empty lines left out). */
export function recapOf(doc: Node | null | undefined, heading = 'Recap'): string[] {
  const blocks = doc?.content ?? []
  const i = blocks.findIndex((b) => b.type === 'heading' && (b.attrs?.level ?? 1) <= 2 && textOf(b).trim().toLowerCase() === heading.toLowerCase())
  if (i < 0) return []
  const out: string[] = []
  for (const b of blocks.slice(i + 1)) {
    if (b.type === 'heading' && (b.attrs?.level ?? 1) <= 2) break
    if (b.type === 'callout' && b.attrs?.kind === 'secret') continue
    const lists = b.type === 'bulletList' || b.type === 'orderedList' || b.type === 'taskList'
    for (const line of lists ? (b.content ?? []).map((li) => `• ${textOf(li).trim()}`) : [textOf(b).trim()]) if (line.replace('•', '').trim()) out.push(line)
  }
  return out
}

/** "Previously on…": the recap of the last session, for everyone who may read its page. Shown on Home and in Sessions. */
/** Gone while a GM has turned the feature off for the world. */
export function PreviouslyOn(props: { compact?: boolean }) {
  return useFeature('previouslyon') ? <PreviouslyOnShown {...props} /> : null
}

function PreviouslyOnShown({ compact = false }: { compact?: boolean }) {
  const wsId = useStore((s) => s.wsId)
  const navigate = useStore((s) => s.navigate)
  const [last, setLast] = useState<{ number: number; title: string; pageId: string; lines: string[] } | null>(null)
  useEffect(() => {
    if (!wsId) return
    let alive = true
    const load = async () => {
      const list = await api.sessions(wsId).catch(() => [])
      // the newest session whose write-up has a recap
      for (const s of [...list].sort((a, b) => b.playedOn.localeCompare(a.playedOn) || b.number - a.number).slice(0, 3)) {
        if (!s.pageId) continue
        const page = await api.getPage(s.pageId).catch(() => null)
        const lines = recapOf(page?.content)
        if (lines.length) { if (alive) setLast({ number: s.number, title: s.title, pageId: s.pageId, lines }); return }
      }
      if (alive) setLast(null)
    }
    void load()
    const off = liveBus.on((c) => { if (c.area === 'sessions' || c.area === 'pages') void load() })
    return () => { alive = false; off() }
  }, [wsId])
  if (!last) return null
  const shown = compact ? last.lines.slice(0, 4) : last.lines
  return (
    <section className={`previously ${compact ? 'compact' : ''}`} aria-label="Previously on">
      <div className="row" style={{ alignItems: 'baseline' }}>
        <ScrollText size={16} style={{ alignSelf: 'center' }} />
        <b className="grow">Previously, in session {last.number}{last.title ? `: ${last.title}` : ''}</b>
        <button className="btn sm" onClick={() => navigate({ type: 'page', id: last.pageId })}><BookOpen size={13} /> Read it all</button>
      </div>
      {shown.map((l, i) => <p key={i}>{l}</p>)}
      {shown.length < last.lines.length && <p className="muted">…</p>}
    </section>
  )
}
