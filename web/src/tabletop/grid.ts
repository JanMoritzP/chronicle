// Grid maths for a scene: where a token snaps and how far apart two points are in game units.
// Coordinates are scene pixels. `gridSize` is the cell width; for hexes it is the distance between neighbouring centres.

export type GridType = 'square' | 'hex-row' | 'hex-col' | 'none'
export type Diagonal = '5-5-5' | '5-10-5' | 'euclid' | 'manhattan'
export interface GridSpec { grid: GridType; gridSize: number; dist: number; unit: string; diagonal: Diagonal; /** where the grid starts, in pixels (0 when it starts in the corner) */ gridX?: number; gridY?: number }
export interface Pt { x: number; y: number }

const ROOT3_2 = Math.sqrt(3) / 2

/** Where the grid's first line or first centre lies: the scene's offset, folded into one cell. */
export function gridOrigin(g: GridSpec): Pt {
  const s = g.gridSize || 1
  const fold = (v: number | undefined) => { const n = (v ?? 0) % s; return n < 0 ? n + s : n }
  return { x: fold(g.gridX), y: fold(g.gridY) }
}
const shift = (p: Pt, o: Pt, k: 1 | -1): Pt => ({ x: p.x + k * o.x, y: p.y + k * o.y })

// ---------- hexes ----------
// hex-row: pointy-top hexes in rows, odd rows shifted right. hex-col: flat-top hexes in columns, odd columns shifted down.

const hexCenter = (col: number, row: number, g: GridSpec, flat: boolean): Pt => flat
  ? { x: col * g.gridSize * ROOT3_2, y: row * g.gridSize + (col & 1 ? g.gridSize / 2 : 0) }
  : { x: col * g.gridSize + (row & 1 ? g.gridSize / 2 : 0), y: row * g.gridSize * ROOT3_2 }

function nearestHex(p: Pt, g: GridSpec, flat: boolean): { col: number; row: number } {
  const approx = flat
    ? { col: Math.round(p.x / (g.gridSize * ROOT3_2)), row: Math.round(p.y / g.gridSize) }
    : { col: Math.round(p.x / g.gridSize), row: Math.round(p.y / (g.gridSize * ROOT3_2)) }
  let best = approx, bestD = Infinity
  for (let dc = -1; dc <= 1; dc++) for (let dr = -1; dr <= 1; dr++) {
    const c = approx.col + dc, r = approx.row + dr
    const q = hexCenter(c, r, g, flat)
    const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2
    if (d < bestD) { bestD = d; best = { col: c, row: r } }
  }
  return best
}

/** Offset coordinates to cube coordinates, whose distance is simply the largest difference. */
function cube(col: number, row: number, flat: boolean) {
  if (flat) { const x = col, z = row - (col - (col & 1)) / 2; return { x, y: -x - z, z } }
  const x = col - (row - (row & 1)) / 2, z = row
  return { x, y: -x - z, z }
}

// ---------- snapping ----------

/** The point a token of `size` cells snaps to: odd sizes centre on a cell, even sizes sit on a cell corner. */
export function snap(p: Pt, size: number, g: GridSpec): Pt {
  if (g.grid === 'none') return p
  const o = gridOrigin(g)
  const q = shift(p, o, -1)
  if (g.grid === 'square') {
    const s = g.gridSize
    const even = Math.round(size) % 2 === 0
    const f = (v: number) => even ? Math.round(v / s) * s : Math.floor(v / s) * s + s / 2
    return shift({ x: f(q.x), y: f(q.y) }, o, 1)
  }
  const flat = g.grid === 'hex-col'
  const h = nearestHex(q, g, flat)
  return shift(hexCenter(h.col, h.row, g, flat), o, 1)
}

/**
 * The grid that fits a box the GM dragged over `across` cells of the grid drawn in a map: the cell size (from the width and,
 * when it agrees, the height) and where the grid starts, so the scene's lines fall on the map's.
 */
export function alignedGrid(r: { x: number; y: number; w: number; h: number }, across: number): { gridSize: number; gridX: number; gridY: number } | null {
  if (!(across >= 1) || r.w <= 0 || r.h <= 0) return null
  const fromW = r.w / across
  const down = Math.max(1, Math.round(r.h / fromW))
  // the height counts too when it covers whole cells of about the same size, which halves the error of a rough drag
  const fromH = r.h / down
  const size = Math.abs(fromH - fromW) / fromW < 0.15 ? (r.w + r.h) / (across + down) : fromW
  if (size < 10 || size > 1000) return null
  const gridSize = Math.round(size * 100) / 100
  const fold = (v: number) => Math.round((((v % gridSize) + gridSize) % gridSize) * 100) / 100
  return { gridSize, gridX: fold(r.x), gridY: fold(r.y) }
}

/** A point on the half-cell lattice of a square grid (wall ends and props snap to it). */
export function snapHalf(p: Pt, g: GridSpec): Pt {
  const o = gridOrigin(g), h = g.gridSize / 2
  return { x: o.x + Math.round((p.x - o.x) / h) * h, y: o.y + Math.round((p.y - o.y) / h) * h }
}

/** Pixel size of a token of `size` cells. */
export const tokenPixels = (size: number, g: GridSpec) => size * g.gridSize

// ---------- measuring ----------

/**
 * The length of a path in game units. Square grids follow the diagonal rule of the scene
 * (5-10-5 counts every second diagonal step double and carries on across the corners of the path).
 */
export function measure(points: Pt[], g: GridSpec): { cells: number; distance: number } {
  if (points.length < 2) return { cells: 0, distance: 0 }
  let cells = 0
  if (g.grid === 'none' || g.diagonal === 'euclid' && g.grid !== 'hex-row' && g.grid !== 'hex-col') {
    for (let i = 1; i < points.length; i++) cells += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y) / g.gridSize
  } else if (g.grid === 'square') {
    let diagonals = 0
    for (let i = 1; i < points.length; i++) {
      const dx = Math.abs(Math.round((points[i].x - points[i - 1].x) / g.gridSize))
      const dy = Math.abs(Math.round((points[i].y - points[i - 1].y) / g.gridSize))
      const diag = Math.min(dx, dy), straight = Math.max(dx, dy) - diag
      if (g.diagonal === 'manhattan') cells += dx + dy
      else if (g.diagonal === '5-5-5') cells += straight + diag
      else {
        // the first diagonal costs 1, the second 2, the third 1...
        const doubled = Math.floor((diagonals + diag) / 2) - Math.floor(diagonals / 2)
        cells += straight + diag + doubled
        diagonals += diag
      }
    }
  } else {
    const flat = g.grid === 'hex-col'
    const o = gridOrigin(g)
    let prev = nearestHex(shift(points[0], o, -1), g, flat)
    for (let i = 1; i < points.length; i++) {
      const next = nearestHex(shift(points[i], o, -1), g, flat)
      const a = cube(prev.col, prev.row, flat), b = cube(next.col, next.row, flat)
      cells += Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z))
      prev = next
    }
  }
  return { cells, distance: cells * g.dist }
}

/**
 * A distance on the ground with a difference in height added, in game units: height counts as one more direction to step in,
 * by the scene's diagonal rule (5-5-5: the longer of the two; 5-10-5: every second step up or across costs double; straight lines: Pythagoras).
 */
export function withHeight(distance: number, up: number, g: GridSpec): number {
  up = Math.abs(up)
  if (!up) return distance
  if (g.grid === 'none' || (g.grid === 'square' && g.diagonal === 'euclid')) return Math.hypot(distance, up)
  if (g.grid === 'square' && g.diagonal === 'manhattan') return distance + up
  const long = Math.max(distance, up), short = Math.min(distance, up)
  if (g.grid === 'square' && g.diagonal === '5-10-5') return long + Math.floor(short / g.dist / 2) * g.dist
  return long
}
/** How high a token is, in the scene's unit (flying, or below ground when less than 0). */
export const heightOf = (t: { data?: Record<string, unknown> }) => (typeof t.data?.elevation === 'number' ? (t.data.elevation as number) : 0)
/** How far apart two tokens are, height included. */
export const tokenDistance = (a: Pt & { data?: Record<string, unknown> }, b: Pt & { data?: Record<string, unknown> }, g: GridSpec) =>
  withHeight(measure([{ x: a.x, y: a.y }, { x: b.x, y: b.y }], g).distance, heightOf(a) - heightOf(b), g)

export const formatDistance = (d: number, unit: string) => `${Number.isInteger(d) ? d : d.toFixed(1)} ${unit}`

// ---------- drawing helpers ----------

/** Corners of the hexagon around a centre, for drawing the grid. */
export function hexCorners(c: Pt, g: GridSpec): Pt[] {
  const flat = g.grid === 'hex-col'
  const r = g.gridSize / Math.sqrt(3)
  return Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i + (flat ? 0 : Math.PI / 6)
    return { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) }
  })
}

/** Centres of every hex that touches a scene of the given size. */
export function hexCentres(w: number, h: number, g: GridSpec): Pt[] {
  const flat = g.grid === 'hex-col'
  const out: Pt[] = []
  const cols = Math.ceil(w / (flat ? g.gridSize * ROOT3_2 : g.gridSize)) + 1
  const rows = Math.ceil(h / (flat ? g.gridSize : g.gridSize * ROOT3_2)) + 1
  const o = gridOrigin(g)
  // one more column and row before the first, so a grid moved right or down still reaches the edge
  for (let col = -1; col <= cols; col++) for (let row = -1; row <= rows; row++) out.push(shift(hexCenter(col, row, g, flat), o, 1))
  return out
}

/**
 * Is a point inside a spell area drawn from `a` to `b`? The shapes are the ones the 5e rules describe: a burst is a circle around the origin,
 * a cone is as wide at its end as it is long, a ray is one cell wide, a cube is as wide as it is long with the origin in the middle of one face.
 */
export function inTemplate(kind: 'cone' | 'beam' | 'blast' | 'cube', a: Pt, b: Pt, p: Pt, gridSize: number, dz = 0): boolean {
  // dz: how much higher the point is than the area's origin, in pixels. A burst is a sphere, a cone widens upward as
  // it does sideways, a ray is a cell high, and a cube stands on its origin.
  const len = Math.hypot(b.x - a.x, b.y - a.y)
  if (len === 0) return false
  if (kind === 'blast') return Math.hypot(p.x - a.x, p.y - a.y, dz) <= len
  const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len
  const along = (p.x - a.x) * ux + (p.y - a.y) * uy
  const across = Math.abs(-(p.x - a.x) * uy + (p.y - a.y) * ux)
  if (along < 0 || along > len) return false
  if (kind === 'cone') return Math.hypot(across, dz) <= along / 2
  if (kind === 'cube') return across <= len / 2 && dz >= -gridSize / 2 && dz <= len
  return across <= gridSize / 2 && Math.abs(dz) <= gridSize / 2
}
