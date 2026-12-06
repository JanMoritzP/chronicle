// Areas the GM shows the players through the fog: a rectangle, a shape of any outline, a stroke of a brush, or a whole room
// found from its walls. Shared with the server (server/src/sight.ts), which tells players about the tokens inside them.

export interface Pt { x: number; y: number }
interface Seg { x1: number; y1: number; x2: number; y2: number }

/** How an area that is not a plain rectangle runs. `cells` is a room: rectangles in pixels, [x, y, w, h]. */
export type RevealShape =
  | { kind: 'poly'; points: Pt[] }
  | { kind: 'brush'; r: number; points: Pt[] }
  | { kind: 'cells'; rects: [number, number, number, number][] }

/** A shown area (or one whose explored fog is put back): its bounding box, and its shape when it is not that box. */
export interface Reveal { id?: string; x: number; y: number; w: number; h: number; shape?: RevealShape | null }

const rectPoly = (x: number, y: number, w: number, h: number): Pt[] => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]

/** A stroke of the brush as shapes: a band along each step and a rounded end at each point. */
export function brushPolys(points: Pt[], r: number): Pt[][] {
  const out: Pt[][] = []
  const disc = (p: Pt) => Array.from({ length: 12 }, (_, i) => { const a = (Math.PI / 6) * i; return { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r } })
  points.forEach((p, i) => {
    out.push(disc(p))
    if (!i) return
    const q = points[i - 1], dx = p.x - q.x, dy = p.y - q.y, len = Math.hypot(dx, dy)
    if (len < 0.01) return
    const nx = (-dy / len) * r, ny = (dx / len) * r
    out.push([{ x: q.x + nx, y: q.y + ny }, { x: p.x + nx, y: p.y + ny }, { x: p.x - nx, y: p.y - ny }, { x: q.x - nx, y: q.y - ny }])
  })
  return out
}

/** The area as outlines, ready to fill. */
export function revealPolys(r: Reveal): Pt[][] {
  const s = r.shape
  if (!s) return [rectPoly(r.x, r.y, r.w, r.h)]
  if (s.kind === 'poly') return s.points.length > 2 ? [s.points] : []
  if (s.kind === 'brush') return brushPolys(s.points, s.r)
  return s.rects.map(([x, y, w, h]) => rectPoly(x, y, w, h))
}

function inPoly(p: Pt, poly: Pt[]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/** Is the point inside the area? */
export function inReveal(r: Reveal, p: Pt): boolean {
  if (p.x < r.x || p.x > r.x + r.w || p.y < r.y || p.y > r.y + r.h) return false
  const s = r.shape
  if (!s) return true
  if (s.kind === 'brush') return s.points.some((q, i) => { if (Math.hypot(p.x - q.x, p.y - q.y) <= s.r) return true; if (!i) return false; const a = s.points[i - 1]; return distToSeg(p, a, q) <= s.r })
  if (s.kind === 'cells') return s.rects.some(([x, y, w, h]) => p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h)
  return inPoly(p, s.points)
}

function distToSeg(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

/** The box round a shape, so a click can be checked cheaply first. */
export function boundsOf(s: RevealShape): { x: number; y: number; w: number; h: number } {
  const pts: Pt[] = s.kind === 'cells' ? s.rects.flatMap(([x, y, w, h]) => [{ x, y }, { x: x + w, y: y + h }]) : s.points
  const pad = s.kind === 'brush' ? s.r : 0
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y)
  const x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad
  return { x: x0, y: y0, w: Math.max(...xs) + pad - x0, h: Math.max(...ys) + pad - y0 }
}

/** Fewer points along a stroke, keeping its shape to within `tolerance` pixels (a long stroke fits in one message). */
export function simplify(points: Pt[], tolerance: number): Pt[] {
  if (points.length < 3) return points
  const keep = new Array(points.length).fill(false)
  keep[0] = keep[points.length - 1] = true
  const stack: [number, number][] = [[0, points.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    let far = -1, best = tolerance
    for (let i = a + 1; i < b; i++) { const d = distToSeg(points[i], points[a], points[b]); if (d > best) { best = d; far = i } }
    if (far >= 0) { keep[far] = true; stack.push([a, far], [far, b]) }
  }
  return points.filter((_, i) => keep[i])
}

function crosses(a: Pt, b: Pt, w: Seg) {
  const d = (b.x - a.x) * (w.y2 - w.y1) - (b.y - a.y) * (w.x2 - w.x1)
  if (Math.abs(d) < 1e-9) return false
  const t = ((w.x1 - a.x) * (w.y2 - w.y1) - (w.y1 - a.y) * (w.x2 - w.x1)) / d
  const u = ((w.x1 - a.x) * (b.y - a.y) - (w.y1 - a.y) * (b.x - a.x)) / d
  return t >= 0 && t <= 1 && u >= 0 && u <= 1
}

/**
 * The room round a point: every half cell that can be reached from it without crossing a wall (doors and windows count as walls,
 * so the room ends at its doors), as rectangles. Null when the walls do not close it in before `max` half cells.
 */
export function roomAt(start: Pt, walls: Seg[], grid: { size: number; x: number; y: number; width: number; height: number }, max = 24000): [number, number, number, number][] | null {
  const step = grid.size / 2
  const ox = ((grid.x % step) + step) % step, oy = ((grid.y % step) + step) % step
  const cols = Math.ceil((grid.width - ox) / step), rows = Math.ceil((grid.height - oy) / step)
  const ci = Math.floor((start.x - ox) / step), cj = Math.floor((start.y - oy) / step)
  if (ci < 0 || cj < 0 || ci >= cols || cj >= rows) return null
  // walls sorted into buckets of a few cells, so each step looks at the walls near it only
  const B = step * 4
  const buckets = new Map<string, Seg[]>()
  for (const w of walls) {
    const x0 = Math.floor(Math.min(w.x1, w.x2) / B), x1 = Math.floor(Math.max(w.x1, w.x2) / B), y0 = Math.floor(Math.min(w.y1, w.y2) / B), y1 = Math.floor(Math.max(w.y1, w.y2) / B)
    for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) { const k = `${i},${j}`; const l = buckets.get(k); if (l) l.push(w); else buckets.set(k, [w]) }
  }
  const centre = (i: number, j: number): Pt => ({ x: ox + (i + 0.5) * step, y: oy + (j + 0.5) * step })
  const blocked = (a: Pt, b: Pt) => {
    const seen = new Set<Seg>()
    for (const p of [a, b]) for (const w of buckets.get(`${Math.floor(p.x / B)},${Math.floor(p.y / B)}`) ?? []) { if (seen.has(w)) continue; seen.add(w); if (crosses(a, b, w)) return true }
    return false
  }
  const inside = new Set<number>([cj * cols + ci])
  const queue = [ci, cj]
  for (let q = 0; q < queue.length; q += 2) {
    const i = queue[q], j = queue[q + 1], here = centre(i, j)
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + di, nj = j + dj
      if (ni < 0 || nj < 0 || ni >= cols || nj >= rows) return null
      const key = nj * cols + ni
      if (inside.has(key) || blocked(here, centre(ni, nj))) continue
      inside.add(key)
      if (inside.size > max) return null
      queue.push(ni, nj)
    }
  }
  // runs along each row, then runs of rows that are the same, as rectangles
  const runs = new Map<string, { i0: number; i1: number; j0: number; j1: number }>()
  const out: { i0: number; i1: number; j0: number; j1: number }[] = []
  const byRow = new Map<number, number[]>()
  for (const k of inside) { const j = Math.floor(k / cols); const l = byRow.get(j); if (l) l.push(k % cols); else byRow.set(j, [k % cols]) }
  for (const j of [...byRow.keys()].sort((a, b) => a - b)) {
    const is = byRow.get(j)!.sort((a, b) => a - b)
    const here: { i0: number; i1: number }[] = []
    for (const i of is) { const last = here[here.length - 1]; if (last && last.i1 === i - 1) last.i1 = i; else here.push({ i0: i, i1: i }) }
    const next = new Map<string, { i0: number; i1: number; j0: number; j1: number }>()
    for (const r of here) {
      const k = `${r.i0}-${r.i1}`, open = runs.get(k)
      if (open && open.j1 === j - 1) { open.j1 = j; next.set(k, open) } else { const fresh = { ...r, j0: j, j1: j }; out.push(fresh); next.set(k, fresh) }
    }
    runs.clear()
    for (const [k, v] of next) runs.set(k, v)
  }
  return out.map((r) => [ox + r.i0 * step, oy + r.j0 * step, (r.i1 - r.i0 + 1) * step, (r.j1 - r.j0 + 1) * step])
}
