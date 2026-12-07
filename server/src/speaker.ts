import type { DocNode } from './doc.js'

// When the GM speaks as someone with a page (/as Mayor), the GM is shown what the page says about how to play them: the quick facts
// of its side box, the sections on voice, manner, looks and what they know or want, and its secret boxes. Pure.

export interface SpeakerNote { heading: string; text: string }

const text = (n: DocNode | undefined): string => {
  if (!n) return ''
  if (n.type === 'text') return n.text ?? ''
  const inner = (n.content ?? []).map(text)
  const block = ['paragraph', 'heading', 'listItem', 'taskItem', 'tableRow', 'callout', 'aside', 'blockquote']
  return block.includes(n.type ?? '') ? inner.join(n.type === 'tableRow' ? ' | ' : '\n') : inner.join(n.type === 'bulletList' || n.type === 'orderedList' || n.type === 'taskList' ? '\n' : '')
}
const clean = (s: string, max = 400) => { const t = s.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t }

/** The headings whose sections tell how to play someone. */
const PLAYING = /voice|manner|speech|speak|talk|looks?\b|appearance|personality|mannerism|traits?|ideals?|bonds?|flaws?|wants?|goals?|motivation|knows?|know\b|secrets?|hid(e|es|den)|attitude|quirks?|roleplay/i

export function speakerNotes(doc: DocNode | null | undefined, max = 6): SpeakerNote[] {
  const out: SpeakerNote[] = []
  const blocks = doc?.content ?? []
  for (let i = 0; i < blocks.length && out.length < max; i++) {
    const b = blocks[i]
    if (b.type === 'aside') {
      // the quick facts: lines like "Wants: gold"
      const facts = (b.content ?? []).map(text).map((l) => l.trim()).filter((l) => /^[^:]{1,30}:\s*\S/.test(l))
      if (facts.length) out.push({ heading: 'Quick facts', text: clean(facts.join('\n')) })
    } else if (b.type === 'callout' && (b.attrs as { kind?: string } | undefined)?.kind === 'secret') {
      const t = clean(text(b))
      if (t) out.push({ heading: 'Secret', text: t })
    } else if (b.type === 'heading' && PLAYING.test(text(b))) {
      const level = Number((b.attrs as { level?: number } | undefined)?.level ?? 2)
      const body: string[] = []
      let j = i + 1
      for (; j < blocks.length; j++) {
        const n = blocks[j]
        if (n.type === 'heading' && Number((n.attrs as { level?: number } | undefined)?.level ?? 2) <= level) break
        if (n.type === 'callout' && (n.attrs as { kind?: string } | undefined)?.kind === 'secret') break
        body.push(text(n))
      }
      const t = clean(body.join('\n'))
      if (t) out.push({ heading: clean(text(b), 60), text: t })
      i = j - 1
    }
  }
  return out
}
