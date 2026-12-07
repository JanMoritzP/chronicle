// A first draft of what happened at the last session, from the table chat: who said what, who rolled what. Whispers and the GM's secret rolls are left out.

export interface ChatRow { ts: number; name: string; kind: string; parts: { t: string; text?: string; title?: string; roll?: { label?: string; expr?: string; total?: number; degree?: string; crit?: 'hit' | 'miss' | null } }[] }

/** The messages of the latest session: the newest ones, back to the first gap of more than `gapMs` (6 hours). Only what everyone could read. */
export function lastSession(rows: ChatRow[], gapMs = 6 * 3600_000): ChatRow[] {
  const open = rows.filter((r) => r.kind !== 'whisper' && r.kind !== 'gmroll' && r.kind !== 'blindroll').sort((a, b) => a.ts - b.ts)
  let from = open.length
  for (let i = open.length - 1; i >= 0; i--) {
    if (i < open.length - 1 && open[i + 1].ts - open[i].ts > gapMs) break
    from = i
  }
  return open.slice(from)
}

const say = (r: ChatRow) => r.parts.map((p) => (p.t === 'card' ? `${p.title ?? 'a card'}` : p.t === 'roll' && p.roll ? `${p.roll.label || p.roll.expr || 'a roll'} ${p.roll.total}${p.roll.degree ? ` (${p.roll.degree})` : ''}` : p.text ?? '')).join('').trim()

/** The session as lines: the date first, then one line for each thing said, done or rolled. */
export function recapLines(rows: ChatRow[], locale = 'en-GB'): string[] {
  const session = lastSession(rows)
  if (!session.length) return []
  const out = [new Date(session[0].ts).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })]
  for (const r of session) {
    const text = say(r)
    if (!text) continue
    out.push(r.kind === 'emote' ? `${r.name} ${text}` : r.kind === 'roll' ? `${r.name} rolled ${text}` : `${r.name}: ${text}`)
  }
  return out
}

/** The start of the latest session in a list of times (oldest first): the index after the last gap of more than `gapMs` (6 hours). */
export function sessionStart(times: number[], gapMs = 6 * 3600_000): number {
  let from = times.length ? times.length - 1 : 0
  for (let i = times.length - 1; i >= 0; i--) {
    if (i < times.length - 1 && times[i + 1] - times[i] > gapMs) break
    from = i
  }
  return from
}

/** Something the table noted down while it played (from the replay log): a scene gone to, hit points changed. */
export interface SessionEvent { ts: number; kind: string; data: { id?: string; name?: string; value?: number | null } }

/**
 * The moments worth keeping from a session, for the top of its page: natural 20s and 1s on rolls everyone saw, who went down
 * (hit points falling to 0 or below), and the places the table went to, in order.
 */
export function highlightsOf(chat: ChatRow[], events: SessionEvent[]): string[] {
  const out: string[] = []
  const places: string[] = []
  for (const e of events) if (e.kind === 'scene' && e.data.name && places.at(-1) !== e.data.name && !places.includes(e.data.name)) places.push(e.data.name)
  if (places.length) out.push(`Went to ${places.length === 1 ? places[0] : `${places.slice(0, -1).join(', ')} and ${places.at(-1)}`}.`)
  for (const r of chat) {
    for (const p of r.parts) {
      const crit = p.t === 'roll' ? p.roll?.crit : null
      if (!crit) continue
      const what = p.roll?.label || p.roll?.expr || 'a roll'
      out.push(`${r.name} rolled a natural ${crit === 'hit' ? 20 : 1} on ${what}.`)
    }
  }
  const hp = new Map<string, number>()
  for (const e of events) {
    if (e.kind !== 'hp' || !e.data.id || typeof e.data.value !== 'number') continue
    const was = hp.get(e.data.id)
    if (e.data.value <= 0 && (was === undefined || was > 0)) out.push(`${e.data.name || 'Someone'} went down.`)
    hp.set(e.data.id, e.data.value)
  }
  return out
}

/** The day a time falls on where the server is, as 2026-11-14. */
export function dayOf(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
