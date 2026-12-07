/** Travel on the world map: how long a leg takes at a pace, and where on the way the region tables are rolled. Kept free of the database so it can be tested on its own. */

export type Pt = [number, number]

/** The same paces as the map's measure tool (web/src/lib/mapTime.ts): a day's distance, and the hours of it spent on the road. */
export const PACES: Record<string, { label: string; kmPerDay: number; hoursPerDay: number }> = {
  slow: { label: 'on foot, slow and careful', kmPerDay: 29, hoursPerDay: 8 },
  foot: { label: 'on foot', kmPerDay: 39, hoursPerDay: 8 },
  fast: { label: 'on foot, fast', kmPerDay: 48, hoursPerDay: 8 },
  horse: { label: 'on horseback', kmPerDay: 60, hoursPerDay: 8 },
  cart: { label: 'by cart', kmPerDay: 30, hoursPerDay: 8 },
  ship: { label: 'by ship', kmPerDay: 115, hoursPerDay: 24 },
  airship: { label: 'by airship', kmPerDay: 320, hoursPerDay: 24 },
}

/**
 * How far the clock moves for a leg: every whole day of travel is a whole day, and what is left of the last one is the hours on the road it takes.
 * A leg of any length takes at least an hour.
 */
export function travelHours(meters: number, pace: string): { days: number; hours: number } {
  const p = PACES[pace] ?? PACES.foot
  const days = Math.max(0, meters) / 1000 / p.kmPerDay
  if (days <= 0) return { days: 0, hours: 0 }
  const whole = Math.floor(days)
  const rest = Math.ceil((days - whole) * p.hoursPerDay)
  return { days, hours: Math.max(1, whole * 24 + rest) }
}

/** Is a point inside a polygon (even-odd rule). */
export function inside(p: Pt, poly: Pt[]): boolean {
  let hit = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}

const SAMPLES = 200

/**
 * The days of a leg from `a` to `b` on which a region's table is rolled: once for each day, or part of a day, spent inside it.
 * Each roll falls on the day the party is halfway through that stretch of the region. Days count from 1.
 */
export function regionChecks(a: Pt, b: Pt, poly: Pt[], days: number): number[] {
  if (poly.length < 3 || days <= 0) return []
  const at: number[] = []
  for (let i = 0; i < SAMPLES; i++) {
    const s = (i + 0.5) / SAMPLES
    if (inside([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s], poly)) at.push(s)
  }
  if (!at.length) return []
  const n = Math.max(1, Math.ceil(days * (at.length / SAMPLES) - 1e-9))
  const out: number[] = []
  for (let k = 0; k < n; k++) {
    const s = at[Math.min(at.length - 1, Math.floor(((k + 0.5) / n) * at.length))]
    out.push(Math.min(Math.ceil(days), Math.floor(s * days) + 1))
  }
  return out
}

/** The saved encounter a table's result names: the longest name found in its text, so "Goblin ambush at the ford" finds "Goblin ambush". */
export function namedEncounter<T extends { name: string }>(text: string, encounters: T[]): T | null {
  const low = text.toLowerCase()
  let best: T | null = null
  for (const e of encounters) {
    const n = e.name.trim().toLowerCase()
    if (n.length >= 3 && low.includes(n) && (!best || n.length > best.name.trim().length)) best = e
  }
  return best
}

/** The words for a span of hours: "3 hours", "2 days and 5 hours". */
export function hoursText(h: number): string {
  const d = Math.floor(h / 24), r = h % 24
  const part = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
  return d && r ? `${part(d, 'day')} and ${part(r, 'hour')}` : d ? part(d, 'day') : part(r, 'hour')
}
