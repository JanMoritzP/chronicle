import { overWall, type Wall } from './fog'
import type { Pt } from './grid'
import { crosses } from './movement'

// Range and cover for an attack on the map, as a suggestion the attacker sees before rolling (and can change).
// Range is read from the text of the attack ("reach 10 ft.", "range 80/320 ft."); cover follows the rule of the 5e books:
// from the corner of the attacker's space that sees best, lines go to the four corners of the target's space. One or two
// blocked is half cover, three or four (while the target can still be reached) three-quarters, and all of them from every
// corner full cover. A creature between the two gives half cover.

export interface Reach { reach?: number; normal?: number; long?: number }

/** The reach or range of an attack in its text, in feet. Null when the text names neither. */
export function rangeIn(text: string): Reach | null {
  const t = text.replace(/\s+/g, ' ')
  const out: Reach = {}
  const reach = /\breach (\d{1,3}) ?(?:ft|feet)/i.exec(t)
  if (reach) out.reach = Number(reach[1])
  const range = /\brange (?:\()?(\d{1,4})(?: ?\/ ?(\d{1,4}))?\)? ?(?:ft|feet)?/i.exec(t)
  if (range) { out.normal = Number(range[1]); if (range[2]) out.long = Number(range[2]) }
  return out.reach == null && out.normal == null ? null : out
}

/** Feet in the scene's unit: metres (5 ft is 1.5 m) and feet; null for a unit that cannot be compared. */
export function feetIn(feet: number, unit: string): number | null {
  const u = unit.trim().toLowerCase()
  if (u === 'ft' || u === 'feet' || u === "'") return feet
  if (u === 'm' || u === 'metres' || u === 'meters') return Math.round(feet * 0.3 * 10) / 10
  return null
}

export type RangeVerdict = 'near' | 'long' | 'out'

/**
 * Is a target at this distance in reach? A melee attack reaches its reach (5 ft when the text has none and no range);
 * a ranged one is fine to its normal range, at disadvantage to its long range, and out beyond. Null when it cannot be told.
 */
export function rangeVerdict(distance: number, r: Reach | null, unit: string): RangeVerdict | null {
  if (!r) return null
  const near = r.normal ?? r.reach
  if (near == null) return null
  const n = feetIn(Math.max(near, r.reach ?? 0), unit)
  if (n == null) return null
  if (distance <= n + 1e-6) return 'near'
  const l = r.long != null ? feetIn(r.long, unit) : null
  if (l != null && distance <= l + 1e-6) return 'long'
  return 'out'
}

export type Cover = 'none' | 'half' | 'three' | 'full'
export const COVER_AC: Record<Cover, number> = { none: 0, half: 2, three: 5, full: 0 }
export const COVER_NAME: Record<Cover, string> = { none: 'No cover', half: 'Half cover', three: 'Three-quarters cover', full: 'Full cover' }

/** Walls that stop an arrow: walls, windows, one-way walls and shut doors. Low walls only when one of the two is below their top. */
const stops = (w: Wall, height: number) =>
  (w.kind === 'wall' || w.kind === 'window' || w.kind === 'oneway' || ((w.kind === 'door' || w.kind === 'secret') && !w.open)) && !overWall(w, height)

export interface Body extends Pt { id: string; size: number; height?: number }

const cornersOf = (b: Body, cell: number) => {
  // a little inside the edge, so a wall along the side of a square does not block its own corner
  const h = (Math.max(0.5, b.size) * cell) / 2 - 2
  return [{ x: b.x - h, y: b.y - h }, { x: b.x + h, y: b.y - h }, { x: b.x + h, y: b.y + h }, { x: b.x - h, y: b.y + h }]
}

/** Does the line from a to b pass through the space of this creature (a circle a little smaller than its square)? */
function through(a: Pt, b: Pt, c: Body, cell: number) {
  const r = (Math.max(0.5, c.size) * cell) / 2 * 0.8
  const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy
  if (!len2) return false
  const t = Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.y - a.y) * dy) / len2))
  if (t <= 0.05 || t >= 0.95) return false
  return Math.hypot(a.x + dx * t - c.x, a.y + dy * t - c.y) < r
}

/** Points spread over a creature's space, edges and middle, to look for any way through. */
const spread = (b: Body, cell: number) => {
  const h = (Math.max(0.5, b.size) * cell) / 2 - 2
  const steps = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1]
  return steps.flatMap((i) => steps.map((j) => ({ x: b.x + i * h, y: b.y + j * h })))
}
const seen = (from: Body, to: Body, solid: Wall[], cell: number) => {
  const ends = spread(to, cell)
  return spread(from, cell).some((a) => ends.some((b) => !solid.some((w) => crosses(a, b, w))))
}

/** The cover a target has from an attacker, from the walls of the scene and the creatures between them. */
export function coverOf(from: Body, to: Body, walls: Wall[], others: Body[], cell: number): Cover {
  const height = Math.min(from.height ?? 0, to.height ?? 0)
  const solid = walls.filter((w) => stops(w, height))
  const targets = cornersOf(to, cell)
  let best = 5
  for (const c of cornersOf(from, cell)) {
    const blocked = targets.filter((t) => solid.some((w) => crosses(c, t, w))).length
    best = Math.min(best, blocked)
    if (!best) break
  }
  // four lines blocked is still three-quarters while something gets through (an arrow slit): full cover only when nothing does
  const byWalls: Cover = best >= 4 ? (seen(from, to, solid, cell) ? 'three' : 'full') : best >= 3 ? 'three' : best >= 1 ? 'half' : 'none'
  if (byWalls !== 'none') return byWalls
  const between = others.some((o) => o.id !== from.id && o.id !== to.id && through(from, to, o, cell))
  return between ? 'half' : 'none'
}
