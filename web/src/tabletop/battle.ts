// Battle reports: the fights in a session's replay log, and their key moments in words. Pure functions, tested without a browser.
import type { ReplayEvent } from './replay'

export interface ReplayChat { ts: number; name: string; kind: string; text: string; crit?: 'hit' | 'miss' | null; label?: string }
export type FightEvent = ReplayEvent

/** One fight: the events from its start to its end (`to` is one past the last), the scene it was on and how many rounds it lasted. */
export interface Fight { from: number; to: number; scene: string | null; start: number; end: number; rounds: number; names: string[] }

/** The fights in the log, each from "fight started" to "fight ended". A fight still going when the log stops ends with it. */
export function fightsOf(events: FightEvent[]): Fight[] {
  const out: Fight[] = []
  let open: { from: number; scene: string | null; names: string[]; rounds: number } | null = null
  const close = (to: number) => {
    if (!open) return
    const last = events[Math.max(open.from, to - 1)]
    out.push({ from: open.from, to, scene: open.scene, start: events[open.from].ts, end: last.ts, rounds: Math.max(1, open.rounds), names: open.names })
    open = null
  }
  events.forEach((e, i) => {
    if (e.kind === 'fight' && e.state === 'start') { close(i); open = { from: i, scene: e.scene, names: e.names ?? [], rounds: e.round ?? 1 } }
    else if (open && e.kind === 'turn' && typeof e.round === 'number') open.rounds = Math.max(open.rounds, e.round)
    else if (open && e.kind === 'fight' && e.state === 'end') { open.rounds = Math.max(open.rounds, e.round ?? 1); close(i + 1) }
  })
  close(events.length)
  return out
}

export interface Moment { round: number; kind: 'hit' | 'heal' | 'down' | 'up' | 'crit' | 'fumble'; text: string; ts: number }

/** What mattered in a fight: hits and healing with their amounts, who went down and who got up again, and natural 20s and 1s rolled in the open. */
export function momentsOf(events: FightEvent[], chat: ReplayChat[], fight: Fight): Moment[] {
  // hit points as they stood before the fight, so the first hit in it has an amount
  const hp = new Map<string, number>()
  for (const e of events.slice(0, fight.from)) if (e.kind === 'hp' && e.id && typeof e.value === 'number') hp.set(e.id, e.value)
  const out: Moment[] = []
  let round = 1
  const roundAt: { ts: number; round: number }[] = [{ ts: fight.start, round: 1 }]
  for (const e of events.slice(fight.from, fight.to)) {
    if (e.kind === 'turn' && typeof e.round === 'number') { round = e.round; roundAt.push({ ts: e.ts, round }) }
    if (e.kind !== 'hp' || !e.id || typeof e.value !== 'number') continue
    const was = hp.get(e.id)
    const name = e.name || 'Someone'
    hp.set(e.id, e.value)
    if (was === undefined || was === e.value) { if (was === undefined && e.value <= 0) out.push({ round, kind: 'down', text: `${name} goes down`, ts: e.ts }); continue }
    const d = was - e.value
    if (d > 0) out.push({ round, kind: 'hit', text: `${name} takes ${d} damage`, ts: e.ts })
    else out.push({ round, kind: 'heal', text: `${name} gets ${-d} hit points back`, ts: e.ts })
    if (e.value <= 0 && was > 0) out.push({ round, kind: 'down', text: `${name} goes down`, ts: e.ts })
    if (e.value > 0 && was <= 0) out.push({ round, kind: 'up', text: `${name} is back on their feet`, ts: e.ts })
  }
  const roundOf = (ts: number) => roundAt.filter((r) => r.ts <= ts).at(-1)?.round ?? 1
  for (const m of chat) {
    if (m.kind !== 'roll' || !m.crit || m.ts < fight.start || m.ts > fight.end) continue
    const what = m.label ? ` on ${m.label}` : ''
    out.push({ round: roundOf(m.ts), kind: m.crit === 'hit' ? 'crit' : 'fumble', text: `${m.name} rolls a natural ${m.crit === 'hit' ? 20 : 1}${what}`, ts: m.ts })
  }
  return out.sort((a, b) => a.ts - b.ts)
}

export interface Summary { rounds: number; minutes: number; taken: { name: string; damage: number }[]; fell: string[]; standing: string[] }

/** The fight in a few numbers: how long, who took the most, who fell and stayed down. */
export function summaryOf(events: FightEvent[], fight: Fight, moments: Moment[]): Summary {
  const taken = new Map<string, number>()
  for (const m of moments) if (m.kind === 'hit') { const [, name, n] = /^(.*) takes (\d+) damage$/.exec(m.text) ?? []; if (name) taken.set(name, (taken.get(name) ?? 0) + Number(n)) }
  const down = new Map<string, boolean>()
  for (const m of moments) if (m.kind === 'down' || m.kind === 'up') down.set(m.text.replace(/ (goes down|is back on their feet)$/, ''), m.kind === 'down')
  const fell = [...down.entries()].filter(([, d]) => d).map(([n]) => n)
  return {
    rounds: fight.rounds,
    minutes: Math.max(1, Math.round((fight.end - fight.start) / 60_000)),
    taken: [...taken.entries()].map(([name, damage]) => ({ name, damage })).sort((a, b) => b.damage - a.damage),
    fell,
    standing: fight.names.filter((n) => !fell.includes(n)),
  }
}

/** A list in words: "a", "a and b", "a, b and c". */
export const andList = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)

/** The opening words of a battle report. */
export function summaryText(s: Summary, place: string): string {
  const parts = [`The fight${place ? ` at ${place}` : ''} lasted ${s.rounds} ${s.rounds === 1 ? 'round' : 'rounds'}, about ${s.minutes} ${s.minutes === 1 ? 'minute' : 'minutes'} at the table.`]
  if (s.taken.length) parts.push(`${s.taken[0].name} took the most, ${s.taken[0].damage} damage.`)
  if (s.fell.length) parts.push(`${andList(s.fell)} fell.`)
  if (s.standing.length && s.fell.length) parts.push(`Still standing: ${andList(s.standing)}.`)
  return parts.join(' ')
}
