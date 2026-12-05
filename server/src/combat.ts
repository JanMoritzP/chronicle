// The order of play: who goes when, whose turn it is and which round. Pure rules; table.ts stores and sends the result.

export interface Combatant {
  id: string
  /** the token on the map, if there is one */
  tokenId: string | null
  name: string
  init: number | null
  /** kept from the players, like a hidden token */
  hidden: boolean
  /** knocked out or fled: skipped in the order */
  done: boolean
  /** the reaction of this round is spent; it comes back when their turn begins */
  reaction?: boolean
  /** Pathfinder 2e: actions left this turn (3 when not set); they are back at the start of the combatant's turn */
  actions?: number
  /** how far the combatant has moved this turn, in the scene's units */
  moved?: number
  /** legendary actions used since the start of this combatant's turn (set once the tracker is switched on for it) */
  legendary?: number
  /** said at the table when this combatant's turn begins (a lair effect, a reminder) */
  note?: string
  /** breaks a tie of initiative: the higher goes first (the Dexterity score, as the 5e rules suggest) */
  tie?: number
  /** legendary actions a round (3 when not set) */
  legendaryMax?: number
}
export interface Combat { active: boolean; round: number; turn: string | null; list: Combatant[] }

export const emptyCombat = (): Combat => ({ active: false, round: 0, turn: null, list: [] })

/** Highest initiative first; those without one go last. A tie goes to the higher Dexterity, then keeps the order they were added in. */
export function ordered(list: Combatant[]): Combatant[] {
  return list.map((c, i) => ({ c, i })).sort((a, b) => (b.c.init ?? -Infinity) - (a.c.init ?? -Infinity) || (b.c.init === null ? 0 : (b.c.tie ?? 0) - (a.c.tie ?? 0)) || a.i - b.i).map((x) => x.c)
}

/** Who rolls together when initiative is rolled by group: tokens of the same page, else of the same name without its number ("Goblin 3"). */
export function groupKey(name: string, pageId: string | null): string {
  return pageId ? `p:${pageId}` : `n:${name.trim().replace(/\s*\d+$/, '').toLowerCase()}`
}

const inPlay = (c: Combat) => ordered(c.list).filter((x) => !x.done && x.init !== null)

export function withList(c: Combat, list: Combatant[]): Combat {
  const next = { ...c, list: ordered(list) }
  // if the combatant whose turn it is was removed, play passes to whoever is now first
  if (next.active && (!next.turn || !next.list.some((x) => x.id === next.turn && !x.done))) next.turn = inPlay(next)[0]?.id ?? null
  return next
}

export const start = (c: Combat): Combat => {
  const first = inPlay(c)[0]
  return first ? { ...c, active: true, round: 1, turn: first.id } : c
}

export function advance(c: Combat, step: 1 | -1): Combat {
  if (!c.active) return c
  const order = inPlay(c)
  if (!order.length) return c
  const at = order.findIndex((x) => x.id === c.turn)
  let i = at < 0 ? 0 : at + step
  let round = c.round
  if (i >= order.length) { i = 0; round++ } else if (i < 0) { if (round > 1) { i = order.length - 1; round-- } else i = 0 }
  // a combatant's reaction is ready again when their turn comes round (going back a turn leaves it as it was)
  const list = step === 1 ? c.list.map((x) => (x.id === order[i].id && (x.reaction || x.actions !== undefined || x.moved || x.legendary) ? { ...x, reaction: false, actions: undefined, moved: undefined, ...(x.legendary !== undefined ? { legendary: 0 } : {}) } : x)) : c.list
  return { ...c, turn: order[i].id, round, list }
}

export const end = (c: Combat): Combat => ({ ...c, active: false, round: 0, turn: null })

/** What a person is allowed to see of the order: hidden combatants are only the GM's. */
export function visible(c: Combat, gm: boolean): Combat {
  if (gm) return c
  const list = c.list.filter((x) => !x.hidden)
  return { ...c, list, turn: c.turn && list.some((x) => x.id === c.turn) ? c.turn : null }
}

/** The combatant whose turn it is waits: they go after the next one in the order and the turn passes on. Null when they are the last or it is not their turn. */
export function delay(c: Combat, id: string): Combat | null {
  if (!c.active || c.turn !== id) return null
  const order = inPlay(c)
  const at = order.findIndex((x) => x.id === id)
  if (at < 0 || at >= order.length - 1) return null
  const next = order[at + 1]
  const me = c.list.find((x) => x.id === id)!
  // same initiative as the one they now follow, and a place behind them in the list, so the order keeps them there
  const list = c.list.filter((x) => x.id !== id)
  list.splice(list.findIndex((x) => x.id === next.id) + 1, 0, { ...me, init: next.init, tie: next.tie })
  return { ...c, list, turn: next.id }
}

/** A line in the order that is not a creature: the lair acting at initiative 20, a countdown. */
export function marker(c: Combat, id: string, name: string, init: number): Combat {
  return withList(c, [...c.list, { id, tokenId: null, name, init, hidden: false, done: false }])
}

export interface Spoils { name: string; xp?: number; inventory?: { name: string; qty: number }[]; currency?: Partial<Record<'cp' | 'sp' | 'ep' | 'gp' | 'pp', number>> }

/** What the beaten creatures leave behind: their experience, the share of each character, their items and coins. */
export function spoilsOf(beaten: Spoils[], characters: number) {
  const xp = beaten.reduce((n, b) => n + (b.xp ?? 0), 0)
  const items = new Map<string, number>()
  for (const b of beaten) for (const i of b.inventory ?? []) if (i.name.trim()) items.set(i.name.trim(), (items.get(i.name.trim()) ?? 0) + Math.max(1, i.qty || 1))
  const coins = { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 }
  for (const b of beaten) for (const k of Object.keys(coins) as (keyof typeof coins)[]) coins[k] += b.currency?.[k] ?? 0
  const coinText = Object.entries(coins).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(', ')
  const itemText = [...items].map(([name, n]) => (n > 1 ? `${name} (${n})` : name)).join(', ')
  return { xp, share: characters > 0 ? Math.floor(xp / characters) : 0, items: itemText, coins: coinText }
}
