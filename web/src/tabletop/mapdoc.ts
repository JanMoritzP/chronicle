// The map editor's document: a grid of floor cells, each with a material, terrain painted over them, openings (doors, windows, arches) of any
// width on the edges of cells, free walls at any angle, objects placed anywhere at any size and angle, lights and labels. The walls of an indoor
// map are never drawn by hand: they are worked out from where the floor ends, so the picture and the walls cannot disagree. Pure functions, tested
// without a browser (scripts/test-mapdoc.ts).

import { catalogItem, OLD_PROPS } from './mapObjects'
import { regionLoops, type Edges, type Loop } from './outline'

export const MIN_SIDE = 5
export const MAX_SIDE = 150
export const LIMITS = { openings: 600, walls: 1000, objects: 2000, lights: 300, labels: 300, foes: 200 }

/** Floor materials. "1" in the floor is the theme's own material, "0" is no floor. */
export const MATERIALS = [
  { ch: 'a', id: 'flagstone', name: 'Flagstones', color: '#8f8a80' },
  { ch: 'b', id: 'tiles', name: 'Square tiles', color: '#9b968d' },
  { ch: 'm', id: 'checker', name: 'Checkered tiles', color: '#bdb6a6' },
  { ch: 'h', id: 'marble', name: 'Marble', color: '#d8d4cc' },
  { ch: 'g', id: 'cobbles', name: 'Cobblestones', color: '#7d7a74' },
  { ch: 'n', id: 'bricks', name: 'Brick paving', color: '#8a5a46' },
  { ch: 'c', id: 'planks', name: 'Wooden planks', color: '#a47a4a' },
  { ch: 'i', id: 'carpet', name: 'Carpet', color: '#7e2b33' },
  { ch: 'd', id: 'dirt', name: 'Packed earth', color: '#7a6248' },
  { ch: 'j', id: 'rock', name: 'Cave rock', color: '#6f5f4c' },
  { ch: 'l', id: 'moss', name: 'Mossy stone', color: '#6b7858' },
  { ch: 'e', id: 'grass', name: 'Grass', color: '#5e7f3c' },
  { ch: 'f', id: 'sand', name: 'Sand', color: '#cdb486' },
  { ch: 'k', id: 'ice', name: 'Ice', color: '#a9c7d8' },
] as const
export type MaterialId = (typeof MATERIALS)[number]['id']
export const MATERIAL_BY_CH = new Map<string, (typeof MATERIALS)[number]>(MATERIALS.map((m) => [m.ch, m]))
const MATERIAL_CHARS = MATERIALS.map((m) => m.ch).join('')

/** Terrain painted over the floor (or over the ground of an outdoor map). Difficult kinds become difficult terrain on the table. */
export const TERRAINS = [
  { ch: 'w', id: 'water', name: 'Shallow water', difficult: true },
  { ch: 'W', id: 'deep', name: 'Deep water', difficult: true },
  { ch: 'm', id: 'mud', name: 'Mud', difficult: true },
  { ch: 'r', id: 'rubble', name: 'Rubble', difficult: true },
  { ch: 'b', id: 'brush', name: 'Undergrowth', difficult: true },
  { ch: 'x', id: 'web', name: 'Webs', difficult: true },
  { ch: 'i', id: 'slick', name: 'Slick ice', difficult: true },
  { ch: 'l', id: 'lava', name: 'Lava', difficult: false },
  { ch: 'p', id: 'pit', name: 'Pit or chasm', difficult: false },
  { ch: 's', id: 'blood', name: 'Bloodstains', difficult: false },
] as const
export type TerrainId = (typeof TERRAINS)[number]['id']
export const TERRAIN_BY_CH = new Map<string, (typeof TERRAINS)[number]>(TERRAINS.map((t) => [t.ch, t]))
const TERRAIN_CHARS = TERRAINS.map((t) => t.ch).join('')

/**
 * The look of a map. An outdoor map has ground everywhere (its material), so its walls are only the ones drawn by hand; the floor painted on it
 * is paths and clearings of other materials.
 */
export const THEMES = {
  stone: { name: 'Stone dungeon', bg: '#15131a', material: 'flagstone', wall: '#2b2833', edge: '#4a4552', outdoor: false, rough: false },
  castle: { name: 'Castle', bg: '#17151b', material: 'tiles', wall: '#3a3540', edge: '#6a6370', outdoor: false, rough: false },
  crypt: { name: 'Crypt', bg: '#0f0e12', material: 'cobbles', wall: '#24212a', edge: '#3d3946', outdoor: false, rough: false },
  temple: { name: 'Temple', bg: '#16141a', material: 'marble', wall: '#4b4652', edge: '#8a8490', outdoor: false, rough: false },
  sewer: { name: 'Sewer', bg: '#101310', material: 'bricks', wall: '#262b22', edge: '#3f4636', outdoor: false, rough: false },
  wood: { name: 'Wooden hall', bg: '#18110c', material: 'planks', wall: '#3a2615', edge: '#5c3d22', outdoor: false, rough: false },
  cave: { name: 'Cave', bg: '#141210', material: 'rock', wall: '#2a211a', edge: '#4a3b2e', outdoor: false, rough: true },
  ice: { name: 'Ice cavern', bg: '#0f1620', material: 'ice', wall: '#2b4256', edge: '#4f7290', outdoor: false, rough: true },
  forest: { name: 'Forest (outdoors)', bg: '#2f4120', material: 'grass', wall: '#3b3026', edge: '#5a4a3a', outdoor: true, rough: false },
  desert: { name: 'Desert (outdoors)', bg: '#a88d5f', material: 'sand', wall: '#6b5232', edge: '#8c6e46', outdoor: true, rough: false },
  town: { name: 'Town street (outdoors)', bg: '#4a4844', material: 'cobbles', wall: '#3a3530', edge: '#5d564e', outdoor: true, rough: false },
} as const
export type ThemeId = keyof typeof THEMES

/** What can be in a doorway. Arches leave the way open; portcullises and bars stop walking but not sight. */
export const OPENINGS = [
  { id: 'door', name: 'Door' }, { id: 'double', name: 'Double door' }, { id: 'secret', name: 'Secret door' }, { id: 'window', name: 'Window' },
  { id: 'arch', name: 'Archway (open)' }, { id: 'portcullis', name: 'Portcullis' }, { id: 'bars', name: 'Bars' },
] as const
export type OpeningKind = (typeof OPENINGS)[number]['id']
const OPENING_IDS = OPENINGS.map((o) => o.id) as readonly string[]

export const WALL_KINDS = [{ id: 'wall', name: 'Wall' }, { id: 'low', name: 'Low wall (blocks walking, half sight)' }, { id: 'glass', name: 'Glass (blocks walking, not sight)' }] as const
export type FreeWallKind = (typeof WALL_KINDS)[number]['id']

/** An opening on the edge above (n) or to the left of (w) a cell, running `len` cells to the right (n) or down (w). */
export interface DocOpening { id: string; x: number; y: number; side: 'n' | 'w'; len: number; kind: OpeningKind }
/** A wall drawn by hand between two points, in cells from the top left (any fraction). */
export interface DocWallLine { id: string; x1: number; y1: number; x2: number; y2: number; kind: FreeWallKind }
/** Something placed on the map: one of the catalog's kinds, or a picture ("image"). Centre and size in cells, turn in degrees. */
export interface DocObject {
  id: string; kind: string; x: number; y: number; w: number; h: number; rot: number
  flip?: boolean; image?: string; layer?: 'floor' | 'object' | 'top'
  /** overrides the catalog: does it make walls on the table, does it give light */
  blocks?: boolean; lit?: boolean
}
export interface DocLight { id: string; x: number; y: number; /** cells of bright light; dim light reaches as far again */ radius: number; color: string }
/** Text on the map. A GM label is only seen by the GM: it is not in the picture, it becomes a GM-only note on the table. */
export interface DocLabel { id: string; x: number; y: number; text: string; size: number; gm: boolean }

/** What a creature does in the fight it was placed for: where it stands follows from it (see dungeonFoes.ts). */
export const FOE_ROLES = ['boss', 'leader', 'ranged', 'melee', 'sentry', 'swarm', 'lurker'] as const
export type FoeRole = (typeof FOE_ROLES)[number]
/** The colour a creature has in the map editor, by what it does. */
export const FOE_COLOURS: Record<FoeRole, string> = { boss: '#7a0f1c', leader: '#a3242f', ranged: '#b5651d', melee: '#c0392b', sentry: '#8a6d00', swarm: '#9b3b3b', lurker: '#5b3a7a' }
/** A creature waiting on the map: only the GM sees it in the editor, and it becomes a hidden token when the scene is made. Centre in cells,
 * size in cells across. `ref` is a page of the world, or "lib:" and a library key for a creature of the library, made a page of the world then. */
export interface DocFoe { id: string; x: number; y: number; ref: string; name: string; size: number; role: FoeRole; room?: number }
/** A room of a generated dungeon, for the room key at the table: its number and name, its cells (y * cols + x), the text read aloud
 * when the party comes in and the GM's notes. */
export interface DocRoom { n: number; name: string; role: string; cells: number[]; text?: string; notes?: string }
/** A page id, or "lib:" and a library key. */
export const FOE_REF = /^(lib:[\w.:-]{1,200}|[A-Za-z0-9_-]{1,40})$/

/** Floors and walls drawn from pictures (an asset pack's textures and wall strips) instead of Chronicle's own: a picture for any material,
 * covering `cells` cells and repeated; a wall strip `cells` long and `thick` high, repeated along each wall with the wall in its middle. */
export interface MapLook {
  name?: string
  floors: Partial<Record<MaterialId, { image: string; cells: number }>>
  wall?: { image: string; cells: number; thick: number }
}

export interface MapDoc {
  v: 2
  cols: number; rows: number
  /** one string per row: "0" no floor, "1" the theme's material, a letter another material (MATERIALS) */
  floor: string[]
  /** one string per row: "." nothing, a letter a terrain (TERRAINS) */
  terrain: string[]
  openings: DocOpening[]
  walls: DocWallLine[]
  objects: DocObject[]
  lights: DocLight[]
  labels: DocLabel[]
  /** creatures placed for fights (the dungeon generator places them), seen by the GM only */
  foes: DocFoe[]
  /** the room key of a generated dungeon */
  rooms?: DocRoom[]
  theme: ThemeId
  /** floors and walls from pictures; without one the theme's own are drawn */
  look?: MapLook
  /** how the edge of the floor runs: square along the grid (none), steps and narrow turns cut at 45 degrees, or smooth curves (outline.ts) */
  edges?: Edges
}

export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
let idCounter = 0
/** A short id for a new item. */
export const newId = () => `${Date.now().toString(36).slice(-4)}${(idCounter++ % 1296).toString(36).padStart(2, '0')}${Math.random().toString(36).slice(2, 6)}`

export function emptyDoc(cols = 30, rows = 20, theme: ThemeId = 'stone'): MapDoc {
  const c = clamp(Math.round(cols), MIN_SIDE, MAX_SIDE), r = clamp(Math.round(rows), MIN_SIDE, MAX_SIDE)
  return { v: 2, cols: c, rows: r, floor: Array.from({ length: r }, () => '0'.repeat(c)), terrain: Array.from({ length: r }, () => '.'.repeat(c)), openings: [], walls: [], objects: [], lights: [], labels: [], foes: [], theme }
}

export const inside = (d: MapDoc, x: number, y: number) => x >= 0 && y >= 0 && x < d.cols && y < d.rows
export const isFloor = (d: MapDoc, x: number, y: number) => inside(d, x, y) && d.floor[y][x] !== '0'
export const terrainAt = (d: MapDoc, x: number, y: number) => (inside(d, x, y) ? d.terrain[y][x] : '.')
/** The material id of a floor cell, or null where there is none. */
export function materialAt(d: MapDoc, x: number, y: number): MaterialId | null {
  if (!inside(d, x, y)) return null
  const ch = d.floor[y][x]
  if (ch === '0') return THEMES[d.theme].outdoor ? THEMES[d.theme].material : null
  if (ch === '1') return THEMES[d.theme].material
  return MATERIAL_BY_CH.get(ch)?.id ?? THEMES[d.theme].material
}

// ---- painting ------------------------------------------------------------------------------------------------------------------------------

export type Layer = 'floor' | 'terrain'
/** What clears a cell of a layer. */
export const CLEAR: Record<Layer, string> = { floor: '0', terrain: '.' }

/** Sets every cell of the box for which `hit` is true to `ch`. The one place both layers are painted. */
function paintWhere(d: MapDoc, layer: Layer, x0: number, y0: number, x1: number, y1: number, hit: (x: number, y: number) => boolean, ch: string): MapDoc {
  const a = clamp(Math.floor(Math.min(x0, x1)), 0, d.cols - 1), b = clamp(Math.ceil(Math.max(x0, x1)), 0, d.cols - 1)
  const c = clamp(Math.floor(Math.min(y0, y1)), 0, d.rows - 1), e = clamp(Math.ceil(Math.max(y0, y1)), 0, d.rows - 1)
  const rows = d[layer].slice()
  let changed = false
  for (let y = c; y <= e; y++) {
    const row = rows[y].split('')
    let any = false
    for (let x = a; x <= b; x++) if (row[x] !== ch && hit(x, y)) { row[x] = ch; any = true }
    if (any) { rows[y] = row.join(''); changed = true }
  }
  return changed ? { ...d, [layer]: rows } : d
}

/** The rectangle between two cells, corners included. */
export const paintRect = (d: MapDoc, x0: number, y0: number, x1: number, y1: number, ch: string, layer: Layer = 'floor') =>
  paintWhere(d, layer, x0, y0, x1, y1, () => true, ch)

/** The cells whose middle is inside the ellipse that fills the box between two cells. */
export function paintEllipse(d: MapDoc, x0: number, y0: number, x1: number, y1: number, ch: string, layer: Layer = 'floor'): MapDoc {
  const l = Math.min(x0, x1), r = Math.max(x0, x1) + 1, t = Math.min(y0, y1), b = Math.max(y0, y1) + 1
  const cx = (l + r) / 2, cy = (t + b) / 2, rx = (r - l) / 2, ry = (b - t) / 2
  return paintWhere(d, layer, l, t, r - 1, b - 1, (x, y) => ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1.0001, ch)
}

/** Is a point inside a closed shape? */
export function inPolygon(px: number, py: number, pts: { x: number; y: number }[]) {
  let hit = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j]
    if ((a.y > py) !== (b.y > py) && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) hit = !hit
  }
  return hit
}

/** The cells whose middle is inside a shape drawn corner to corner (points in cells). */
export function paintPolygon(d: MapDoc, pts: { x: number; y: number }[], ch: string, layer: Layer = 'floor'): MapDoc {
  if (pts.length < 3) return d
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y)
  return paintWhere(d, layer, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (x, y) => inPolygon(x + 0.5, y + 0.5, pts), ch)
}

/** A corridor between two cells, `width` cells wide, along the longer way first and then across. */
export function paintCorridor(d: MapDoc, x0: number, y0: number, x1: number, y1: number, width: number, ch: string): MapDoc {
  const w = clamp(Math.round(width), 1, 8), half = Math.floor((w - 1) / 2)
  if (Math.abs(x1 - x0) >= Math.abs(y1 - y0)) {
    const out = paintRect(d, x0, y0 - half, x1, y0 - half + w - 1, ch)
    return paintRect(out, x1 - half, y0, x1 - half + w - 1, y1, ch)
  }
  const out = paintRect(d, x0 - half, y0, x0 - half + w - 1, y1, ch)
  return paintRect(out, x0, y1 - half, x1, y1 - half + w - 1, ch)
}

/** A round brush of `size` cells across centred on a cell: the freehand way to draw a cave or a pond. */
export function paintBrush(d: MapDoc, cx: number, cy: number, size: number, ch: string, layer: Layer = 'floor'): MapDoc {
  const n = clamp(Math.round(size), 1, 15), r = n / 2
  return paintWhere(d, layer, cx - n, cy - n, cx + n, cy + n, (x, y) => (n === 1 ? x === cx && y === cy : Math.hypot(x - cx, y - cy) < r), ch)
}

/** Fills the patch of touching cells that have the same value as the one clicked (the paint bucket). */
export function floodFill(d: MapDoc, x: number, y: number, ch: string, layer: Layer = 'floor'): MapDoc {
  if (!inside(d, x, y)) return d
  const grid = d[layer].map((r) => r.split(''))
  const from = grid[y][x]
  if (from === ch) return d
  // the bucket on the floor layer stays on floor, so a room is filled and not the darkness around it
  if (layer === 'floor' && from === '0' && !THEMES[d.theme].outdoor) return d
  const stack = [[x, y]]
  let n = 0
  while (stack.length && n < 40000) {
    const [px, py] = stack.pop()!
    if (px < 0 || py < 0 || px >= d.cols || py >= d.rows || grid[py][px] !== from) continue
    grid[py][px] = ch; n++
    stack.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1])
  }
  return { ...d, [layer]: grid.map((r) => r.join('')) }
}

/** The cells on the straight line between two cells, ends included, so a fast stroke leaves no gaps. */
export function cellsBetween(x0: number, y0: number, x1: number, y1: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = []
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))
  for (let i = 0; i <= n; i++) out.push({ x: Math.round(x0 + ((x1 - x0) * i) / (n || 1)), y: Math.round(y0 + ((y1 - y0) * i) / (n || 1)) })
  return out
}

// ---- openings --------------------------------------------------------------------------------------------------------------------------------

/** The cell edges an opening covers, as keys "n:x,y" / "w:x,y". */
export const openingEdges = (o: Pick<DocOpening, 'x' | 'y' | 'side' | 'len'>) =>
  Array.from({ length: o.len }, (_, i) => (o.side === 'n' ? `n:${o.x + i},${o.y}` : `w:${o.x},${o.y + i}`))

/**
 * The opening that a drag along the grid lines makes: from the edge nearest the start, along its line to the point nearest the end. Its side is
 * the start edge's; the length is at least one cell and stays on the map.
 */
export function openingFromDrag(d: MapDoc, ax: number, ay: number, bx: number, by: number): Pick<DocOpening, 'x' | 'y' | 'side' | 'len'> {
  const e = nearestEdge(ax, ay)
  if (e.side === 'n') {
    const y = clamp(e.y, 0, d.rows), x0 = clamp(e.x, 0, d.cols - 1), x1 = clamp(Math.floor(bx), 0, d.cols - 1)
    return { x: Math.min(x0, x1), y, side: 'n', len: Math.abs(x1 - x0) + 1 }
  }
  const x = clamp(e.x, 0, d.cols), y0 = clamp(e.y, 0, d.rows - 1), y1 = clamp(Math.floor(by), 0, d.rows - 1)
  return { x, y: Math.min(y0, y1), side: 'w', len: Math.abs(y1 - y0) + 1 }
}

/** Which edge of a cell a point is closest to: top and left are the cell's own, bottom and right belong to the cell below and to the right. */
export function nearestEdge(fx: number, fy: number): { x: number; y: number; side: 'n' | 'w' } {
  const x = Math.floor(fx), y = Math.floor(fy), dx = fx - x, dy = fy - y
  const dist = [dy, dx, 1 - dy, 1 - dx], at = dist.indexOf(Math.min(...dist))
  return at === 0 ? { x, y, side: 'n' } : at === 1 ? { x, y, side: 'w' } : at === 2 ? { x, y: y + 1, side: 'n' } : { x: x + 1, y, side: 'w' }
}

/** Does the opening touch floor on one side of at least one of its edges (or is the map outdoors, where every edge can have one)? */
export function openingFits(d: MapDoc, o: Pick<DocOpening, 'x' | 'y' | 'side' | 'len'>) {
  if (THEMES[d.theme].outdoor) return true
  for (let i = 0; i < o.len; i++) {
    const [x, y] = o.side === 'n' ? [o.x + i, o.y] : [o.x, o.y + i]
    const [ox, oy] = o.side === 'n' ? [x, y - 1] : [x - 1, y]
    if (isFloor(d, x, y) || isFloor(d, ox, oy)) return true
  }
  return false
}

/**
 * Puts an opening on the map, replacing any that overlap it on the same line. Clicking an opening of the same kind and size again takes it away.
 * One that touches no floor is refused (the map comes back unchanged).
 */
export function placeOpening(d: MapDoc, o: Omit<DocOpening, 'id'> & { id?: string }): MapDoc {
  const len = clamp(Math.round(o.len), 1, 30)
  const want: DocOpening = { id: o.id ?? newId(), x: o.x, y: o.y, side: o.side, len, kind: o.kind }
  const edges = new Set(openingEdges(want))
  const overlapping = d.openings.filter((x) => openingEdges(x).some((k) => edges.has(k)))
  if (overlapping.length === 1 && overlapping[0].kind === want.kind && overlapping[0].x === want.x && overlapping[0].y === want.y && overlapping[0].side === want.side && overlapping[0].len === want.len)
    return { ...d, openings: d.openings.filter((x) => x !== overlapping[0]) }
  if (!openingFits(d, want) || d.openings.length - overlapping.length >= LIMITS.openings) return d
  return { ...d, openings: [...d.openings.filter((x) => !overlapping.includes(x)), want] }
}

// ---- walls ------------------------------------------------------------------------------------------------------------------------------------

/** A wall on the table: a wall, a door, a secret door, a window (sight and light pass, walking does not) or a low wall (terrain: half sight). */
export type TableWallKind = 'wall' | 'door' | 'secret' | 'window' | 'terrain'
export interface DocWall { x1: number; y1: number; x2: number; y2: number; kind: TableWallKind }

/** Where floor meets no floor, as runs of edges joined into single lines (in cells), leaving out the edges an opening covers. Indoor maps only. */
export function floorWalls(d: MapDoc): DocWall[] {
  if (THEMES[d.theme].outdoor) return []
  if (d.edges) {
    const out: DocWall[] = []
    for (const l of floorLoops(d)) for (const p of l.pieces) {
      if (p.opening) continue
      const pts = l.closed ? [...p.pts, p.pts[0]] : p.pts
      for (let i = 1; i < pts.length; i++) out.push({ x1: pts[i - 1].x, y1: pts[i - 1].y, x2: pts[i].x, y2: pts[i].y, kind: 'wall' })
    }
    return out
  }
  const covered = new Set(d.openings.flatMap(openingEdges))
  const out: DocWall[] = []
  for (let y = 0; y <= d.rows; y++) {
    let run = -1
    const flush = (end: number) => { if (run >= 0) out.push({ x1: run, y1: y, x2: end, y2: y, kind: 'wall' }); run = -1 }
    for (let x = 0; x < d.cols; x++) {
      if (covered.has(`n:${x},${y}`)) { flush(x); continue }
      if (isFloor(d, x, y - 1) !== isFloor(d, x, y)) { if (run < 0) run = x } else flush(x)
    }
    flush(d.cols)
  }
  for (let x = 0; x <= d.cols; x++) {
    let run = -1
    const flush = (end: number) => { if (run >= 0) out.push({ x1: x, y1: run, x2: x, y2: end, kind: 'wall' }); run = -1 }
    for (let y = 0; y < d.rows; y++) {
      if (covered.has(`w:${x},${y}`)) { flush(y); continue }
      if (isFloor(d, x - 1, y) !== isFloor(d, x, y)) { if (run < 0) run = y } else flush(y)
    }
    flush(d.rows)
  }
  return out
}

const loopCache = new WeakMap<string[], { openings: DocOpening[]; edges: Edges | undefined; loops: Loop[] }>()
/** The loops round the floor (on their right), with its edges cut or smooth as the map says; worked out once for each floor. */
export function floorLoops(d: MapDoc): Loop[] {
  const c = loopCache.get(d.floor)
  if (c && c.openings === d.openings && c.edges === d.edges) return c.loops
  const fixed = new Set(d.openings.filter((o) => openingFits(d, o)).flatMap(openingEdges))
  const loops = regionLoops(d.cols, d.rows, (x, y) => d.floor[y][x] !== '0', d.edges, fixed)
  loopCache.set(d.floor, { openings: d.openings, edges: d.edges, loops })
  return loops
}

/** The ends of an opening, in cells. */
export const openingLine = (o: DocOpening) => (o.side === 'n' ? { x1: o.x, y1: o.y, x2: o.x + o.len, y2: o.y } : { x1: o.x, y1: o.y, x2: o.x, y2: o.y + o.len })

/** What an opening is on the table: nothing for an arch, two doors for a double door. */
export function openingWalls(o: DocOpening): DocWall[] {
  const l = openingLine(o)
  switch (o.kind) {
    case 'arch': return []
    case 'double': {
      const mx = (l.x1 + l.x2) / 2, my = (l.y1 + l.y2) / 2
      return [{ x1: l.x1, y1: l.y1, x2: mx, y2: my, kind: 'door' }, { x1: mx, y1: my, x2: l.x2, y2: l.y2, kind: 'door' }]
    }
    case 'portcullis': case 'bars': case 'window': return [{ ...l, kind: 'window' }]
    case 'secret': return [{ ...l, kind: 'secret' }]
    default: return [{ ...l, kind: 'door' }]
  }
}

/** The corners of an object's box, turned, in cells. Round objects get eight corners. */
export function objectOutline(o: DocObject, round = false): { x: number; y: number }[] {
  const a = (o.rot * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a)
  const pts = round
    ? Array.from({ length: 8 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 4 + Math.PI / 8) * o.w / 2, y: Math.sin((i * Math.PI) / 4 + Math.PI / 8) * o.h / 2 }))
    : [{ x: -o.w / 2, y: -o.h / 2 }, { x: o.w / 2, y: -o.h / 2 }, { x: o.w / 2, y: o.h / 2 }, { x: -o.w / 2, y: o.h / 2 }]
  return pts.map((p) => ({ x: o.x + p.x * cos - p.y * sin, y: o.y + p.x * sin + p.y * cos }))
}

export const objectBlocks = (o: DocObject) => o.blocks ?? catalogItem(o.kind)?.blocks ?? false
export const objectLight = (o: DocObject) => (o.lit ?? !!catalogItem(o.kind)?.glow) ? catalogItem(o.kind)?.glow ?? { radius: 3, color: '#ffc477' } : null

const FREE_KIND: Record<FreeWallKind, TableWallKind> = { wall: 'wall', low: 'terrain', glass: 'window' }

/** Every wall the map makes, in pixels for a cell `px` wide: floor edges, openings, walls drawn by hand and the outline of blocking objects. */
export function wallSegments(d: MapDoc, px: number): DocWall[] {
  const scale = (w: DocWall): DocWall => ({ x1: Math.round(w.x1 * px), y1: Math.round(w.y1 * px), x2: Math.round(w.x2 * px), y2: Math.round(w.y2 * px), kind: w.kind })
  const out = floorWalls(d)
  for (const o of d.openings) if (openingFits(d, o)) out.push(...openingWalls(o))
  for (const w of d.walls) out.push({ x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2, kind: FREE_KIND[w.kind] ?? 'wall' })
  for (const o of d.objects) {
    if (!objectBlocks(o)) continue
    const pts = objectOutline(o, !!catalogItem(o.kind)?.round)
    pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; out.push({ x1: p.x, y1: p.y, x2: q.x, y2: q.y, kind: 'wall' }) })
  }
  return out.map(scale).filter((w) => w.x1 !== w.x2 || w.y1 !== w.y2)
}

/** The lights of a map for the table, from the light tool and from objects that burn: radius in cells becomes bright and dim light in the scene's units. */
export function tableLights(d: MapDoc, px: number, dist: number): { x: number; y: number; bright: number; dim: number; color: string }[] {
  const all = [...d.lights.map((l) => ({ x: l.x, y: l.y, radius: l.radius, color: l.color })), ...d.objects.flatMap((o) => { const g = objectLight(o); return g ? [{ x: o.x, y: o.y, ...g }] : [] })]
  return all.slice(0, LIMITS.lights).map((l) => ({ x: Math.round(l.x * px), y: Math.round(l.y * px), bright: Math.round(l.radius * dist), dim: Math.round(l.radius * dist * 2), color: l.color }))
}

/** Difficult terrain as rectangles of cells (rows of cells joined, then rows of the same span stacked), in pixels as two opposite corners. */
export function terrainAreas(d: MapDoc, px: number): { kind: TerrainId; points: { x: number; y: number }[] }[] {
  const difficult = new Set<string>(TERRAINS.filter((t) => t.difficult).map((t) => t.ch))
  type Box = { ch: string; x0: number; x1: number; y0: number; y1: number }
  const open = new Map<string, Box>(), done: Box[] = []
  for (let y = 0; y < d.rows; y++) {
    const runs: Box[] = []
    let x = 0
    while (x < d.cols) {
      const ch = d.terrain[y][x]
      if (!difficult.has(ch)) { x++; continue }
      let e = x
      while (e + 1 < d.cols && d.terrain[y][e + 1] === ch) e++
      runs.push({ ch, x0: x, x1: e, y0: y, y1: y })
      x = e + 1
    }
    const next = new Map<string, Box>()
    for (const r of runs) {
      const k = `${r.ch}:${r.x0}:${r.x1}`, prev = open.get(k)
      if (prev) { prev.y1 = y; next.set(k, prev); open.delete(k) } else next.set(k, r)
    }
    done.push(...open.values())
    open.clear()
    for (const [k, v] of next) open.set(k, v)
  }
  done.push(...open.values())
  return done.map((b) => ({ kind: TERRAIN_BY_CH.get(b.ch)!.id, points: [{ x: b.x0 * px, y: b.y0 * px }, { x: (b.x1 + 1) * px, y: (b.y1 + 1) * px }] }))
}

// ---- selecting and changing items -----------------------------------------------------------------------------------------------------------

export type ItemType = 'object' | 'light' | 'label' | 'opening' | 'wall' | 'foe'
export interface Ref { t: ItemType; id: string }
const LIST: Record<ItemType, 'objects' | 'lights' | 'labels' | 'openings' | 'walls' | 'foes'> = { object: 'objects', light: 'lights', label: 'labels', opening: 'openings', wall: 'walls', foe: 'foes' }
export const sameRef = (a: Ref, b: Ref) => a.t === b.t && a.id === b.id
export const hasRef = (refs: Ref[], r: Ref) => refs.some((x) => sameRef(x, r))
export function itemOf(d: MapDoc, r: Ref): DocObject | DocLight | DocLabel | DocOpening | DocWallLine | DocFoe | undefined {
  return (d[LIST[r.t]] as { id: string }[]).find((x) => x.id === r.id) as never
}

/** How far a point is from the line between two points. */
export function segDistance(px: number, py: number, g: { x1: number; y1: number; x2: number; y2: number }) {
  const dx = g.x2 - g.x1, dy = g.y2 - g.y1, t = clamp(((px - g.x1) * dx + (py - g.y1) * dy) / (dx * dx + dy * dy || 1), 0, 1)
  return Math.hypot(px - (g.x1 + t * dx), py - (g.y1 + t * dy))
}

/** Is the point inside the object's (turned) box? */
export function inObject(o: DocObject, fx: number, fy: number) {
  const a = (-o.rot * Math.PI) / 180, dx = fx - o.x, dy = fy - o.y
  const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a)
  return Math.abs(lx) <= Math.max(o.w, 0.3) / 2 && Math.abs(ly) <= Math.max(o.h, 0.3) / 2
}

export type ItemFilter = Partial<Record<ItemType | 'floorObjects' | 'topObjects', boolean>>
const objLayer = (o: DocObject) => o.layer ?? catalogItem(o.kind)?.layer ?? 'object'

/** The item under a point (in cells), the one on top first: creatures, labels, lights, objects from the top layer down, openings, walls. `skip` leaves kinds out (hidden or locked layers). */
export function itemAt(d: MapDoc, fx: number, fy: number, skip: ItemFilter = {}): Ref | null {
  if (!skip.foe) for (let i = d.foes.length - 1; i >= 0; i--) { const f = d.foes[i]; if (Math.hypot(fx - f.x, fy - f.y) <= Math.max(0.35, f.size * 0.45)) return { t: 'foe', id: f.id } }
  if (!skip.label) for (let i = d.labels.length - 1; i >= 0; i--) { const l = d.labels[i]; if (Math.abs(fx - l.x) <= Math.max(0.4, (l.text.length * l.size) / 3.2) && Math.abs(fy - l.y) <= Math.max(0.3, l.size / 2)) return { t: 'label', id: l.id } }
  if (!skip.light) for (let i = d.lights.length - 1; i >= 0; i--) { const l = d.lights[i]; if (Math.hypot(fx - l.x, fy - l.y) <= 0.35) return { t: 'light', id: l.id } }
  if (!skip.object) {
    for (const layer of ['top', 'object', 'floor'] as const) {
      if ((layer === 'top' && skip.topObjects) || (layer === 'floor' && skip.floorObjects)) continue
      for (let i = d.objects.length - 1; i >= 0; i--) { const o = d.objects[i]; if (objLayer(o) === layer && inObject(o, fx, fy)) return { t: 'object', id: o.id } }
    }
  }
  if (!skip.opening) for (const o of d.openings) if (segDistance(fx, fy, openingLine(o)) <= 0.3) return { t: 'opening', id: o.id }
  if (!skip.wall) for (const w of d.walls) if (segDistance(fx, fy, w) <= 0.3) return { t: 'wall', id: w.id }
  return null
}

/** The middle of an item, in cells. */
export function itemCentre(d: MapDoc, r: Ref): { x: number; y: number } | null {
  const it = itemOf(d, r)
  if (!it) return null
  if (r.t === 'opening') { const l = openingLine(it as DocOpening); return { x: (l.x1 + l.x2) / 2, y: (l.y1 + l.y2) / 2 } }
  if (r.t === 'wall') { const w = it as DocWallLine; return { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 } }
  return { x: (it as DocObject).x, y: (it as DocObject).y }
}

/** Every item whose middle is inside a box (in cells). */
export function itemsIn(d: MapDoc, x0: number, y0: number, x1: number, y1: number, skip: ItemFilter = {}): Ref[] {
  const [l, r, t, b] = [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)]
  const out: Ref[] = []
  for (const type of ['object', 'light', 'label', 'opening', 'wall', 'foe'] as const) {
    if (skip[type]) continue
    for (const it of d[LIST[type]] as { id: string }[]) {
      if (type === 'object' && ((objLayer(it as DocObject) === 'top' && skip.topObjects) || (objLayer(it as DocObject) === 'floor' && skip.floorObjects))) continue
      const c = itemCentre(d, { t: type, id: it.id })!
      if (c.x >= l && c.x <= r && c.y >= t && c.y <= b) out.push({ t: type, id: it.id })
    }
  }
  return out
}

function mapItems(d: MapDoc, refs: Ref[], f: (it: any, t: ItemType) => any): MapDoc {
  const out = { ...d }
  for (const t of new Set(refs.map((r) => r.t))) {
    const ids = new Set(refs.filter((r) => r.t === t).map((r) => r.id))
    ;(out as any)[LIST[t]] = (d[LIST[t]] as { id: string }[]).map((it) => (ids.has(it.id) ? f(it, t) : it))
  }
  return out
}

/** Moves items by a number of cells. Openings move by whole cells and stay where they fit. */
export function moveItems(d: MapDoc, refs: Ref[], dx: number, dy: number): MapDoc {
  const ox = Math.round(dx), oy = Math.round(dy)
  return mapItems(d, refs, (it, t) => {
    if (t === 'opening') { const n = { ...it, x: clamp(it.x + ox, 0, d.cols), y: clamp(it.y + oy, 0, d.rows) }; return n }
    if (t === 'wall') return { ...it, x1: clamp(it.x1 + dx, 0, d.cols), y1: clamp(it.y1 + dy, 0, d.rows), x2: clamp(it.x2 + dx, 0, d.cols), y2: clamp(it.y2 + dy, 0, d.rows) }
    return { ...it, x: clamp(it.x + dx, 0, d.cols), y: clamp(it.y + dy, 0, d.rows) }
  })
}

export const deleteItems = (d: MapDoc, refs: Ref[]): MapDoc => {
  const out = { ...d }
  for (const t of new Set(refs.map((r) => r.t))) {
    const ids = new Set(refs.filter((r) => r.t === t).map((r) => r.id))
    ;(out as any)[LIST[t]] = (d[LIST[t]] as { id: string }[]).filter((it) => !ids.has(it.id))
  }
  return out
}

/** Changes one item's fields (the inspector). */
export const patchItem = (d: MapDoc, r: Ref, patch: Record<string, unknown>): MapDoc => mapItems(d, [r], (it) => ({ ...it, ...patch }))

/** Turns objects by some degrees about their own middles; doors and walls are left alone. */
export const rotateItems = (d: MapDoc, refs: Ref[], deg: number): MapDoc =>
  mapItems(d, refs.filter((r) => r.t === 'object'), (it: DocObject) => ({ ...it, rot: (((Math.round((it.rot + deg) * 100) / 100) % 360) + 360) % 360 }))

/** Grows or shrinks objects (and light radii, label sizes) by a factor. */
export const scaleItems = (d: MapDoc, refs: Ref[], f: number): MapDoc =>
  mapItems(d, refs, (it, t) => t === 'object' ? { ...it, w: clamp(+(it.w * f).toFixed(3), 0.1, 40), h: clamp(+(it.h * f).toFixed(3), 0.1, 40) }
    : t === 'light' ? { ...it, radius: clamp(Math.round(it.radius * f * 2) / 2, 1, 30) }
    : t === 'label' ? { ...it, size: clamp(+(it.size * f).toFixed(2), 0.2, 6) } : it)

/** What a copy holds: the items, ready to be pasted into this or another map. */
export interface Clip { objects: DocObject[]; lights: DocLight[]; labels: DocLabel[]; openings: DocOpening[]; walls: DocWallLine[]; foes?: DocFoe[] }
export function copyItems(d: MapDoc, refs: Ref[]): Clip {
  const pick = <T extends { id: string }>(t: ItemType, list: T[]) => list.filter((it) => hasRef(refs, { t, id: it.id }))
  return { objects: pick('object', d.objects), lights: pick('light', d.lights), labels: pick('label', d.labels), openings: pick('opening', d.openings), walls: pick('wall', d.walls), foes: pick('foe', d.foes) }
}
/** Adds copied items, moved by some cells and with new ids, and says which they are so they can be selected. */
export function pasteItems(d: MapDoc, clip: Clip, dx: number, dy: number): { doc: MapDoc; refs: Ref[] } {
  const refs: Ref[] = []
  const fresh = <T extends { id: string }>(t: ItemType, list: T[], move: (it: T) => T) => list.map((it) => { const n = { ...move(it), id: newId() }; refs.push({ t, id: n.id }); return n })
  const ix = Math.round(dx), iy = Math.round(dy)
  const doc: MapDoc = {
    ...d,
    objects: [...d.objects, ...fresh('object', clip.objects, (o) => ({ ...o, x: o.x + dx, y: o.y + dy }))].slice(0, LIMITS.objects),
    lights: [...d.lights, ...fresh('light', clip.lights, (o) => ({ ...o, x: o.x + dx, y: o.y + dy }))].slice(0, LIMITS.lights),
    labels: [...d.labels, ...fresh('label', clip.labels, (o) => ({ ...o, x: o.x + dx, y: o.y + dy }))].slice(0, LIMITS.labels),
    openings: [...d.openings, ...fresh('opening', clip.openings, (o) => ({ ...o, x: o.x + ix, y: o.y + iy }))].slice(0, LIMITS.openings),
    walls: [...d.walls, ...fresh('wall', clip.walls, (o) => ({ ...o, x1: o.x1 + dx, y1: o.y1 + dy, x2: o.x2 + dx, y2: o.y2 + dy }))].slice(0, LIMITS.walls),
    foes: [...d.foes, ...fresh('foe', clip.foes ?? [], (o) => ({ ...o, x: o.x + dx, y: o.y + dy }))].slice(0, LIMITS.foes),
  }
  return { doc, refs }
}

// ---- size --------------------------------------------------------------------------------------------------------------------------------------

/** Grows or shrinks the grid. `left` and `top` are cells added on those sides (negative takes some away); what falls off the map is dropped. */
export function resizeDoc(d: MapDoc, cols: number, rows: number, left = 0, top = 0): MapDoc {
  const c = clamp(Math.round(cols), MIN_SIDE, MAX_SIDE), r = clamp(Math.round(rows), MIN_SIDE, MAX_SIDE)
  const shift = (layer: string[], empty: string) => Array.from({ length: r }, (_, y) => {
    const src = layer[y - top] ?? ''
    return Array.from({ length: c }, (_, x) => src[x - left] ?? empty).join('')
  })
  const inPt = (x: number, y: number) => x >= 0 && y >= 0 && x <= c && y <= r
  return {
    ...d, cols: c, rows: r, floor: shift(d.floor, '0'), terrain: shift(d.terrain, '.'),
    openings: d.openings.map((o) => ({ ...o, x: o.x + left, y: o.y + top })).filter((o) => { const l = openingLine(o); return inPt(l.x1, l.y1) && inPt(l.x2, l.y2) }),
    walls: d.walls.map((w) => ({ ...w, x1: w.x1 + left, y1: w.y1 + top, x2: w.x2 + left, y2: w.y2 + top })).filter((w) => inPt(w.x1, w.y1) && inPt(w.x2, w.y2)),
    objects: d.objects.map((o) => ({ ...o, x: o.x + left, y: o.y + top })).filter((o) => inPt(o.x, o.y)),
    lights: d.lights.map((o) => ({ ...o, x: o.x + left, y: o.y + top })).filter((o) => inPt(o.x, o.y)),
    labels: d.labels.map((o) => ({ ...o, x: o.x + left, y: o.y + top })).filter((o) => inPt(o.x, o.y)),
    foes: d.foes.map((o) => ({ ...o, x: o.x + left, y: o.y + top })).filter((o) => inPt(o.x, o.y)),
    ...(d.rooms ? {
      rooms: d.rooms.map((room) => ({
        ...room,
        cells: room.cells.map((i) => ({ x: (i % d.cols) + left, y: Math.floor(i / d.cols) + top })).filter((p) => p.x >= 0 && p.y >= 0 && p.x < c && p.y < r).map((p) => p.y * c + p.x),
      })).filter((room) => room.cells.length),
    } : {}),
  }
}

/** Counts for the status line. */
export function docStats(d: MapDoc) {
  let floor = 0
  for (const row of d.floor) for (const ch of row) if (ch !== '0') floor++
  return { floor, openings: d.openings.length, walls: d.walls.length, objects: d.objects.length, lights: d.lights.length, labels: d.labels.length, foes: d.foes.length }
}

// ---- reading documents ----------------------------------------------------------------------------------------------------------------------

const num = (v: unknown, lo: number, hi: number, dflt: number) => { const n = Number(v); return Number.isFinite(n) ? clamp(n, lo, hi) : dflt }
const isId = (v: unknown) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v)
const colour = (v: unknown, dflt: string) => (/^#[0-9a-fA-F]{6}$/.test(String(v)) ? String(v) : dflt)
/** A picture an object may show: an upload of the world, or a picture of an asset pack. */
export const PICTURE_URL = /^(?!.*\.\.)\/api\/(uploads\/[A-Za-z0-9-]+|asset-packs\/[A-Za-z0-9_-]+\/[A-Za-z0-9_\-/.!'()*~%]+\.(png|webp|jpg|jpeg))$/i

/** A map from before materials, terrain and free objects (version 1): whole-cell props and doors, all one cell wide. */
function upgradeV1(d: any): MapDoc | null {
  const { cols, rows } = d
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < MIN_SIDE || rows < MIN_SIDE || cols > 100 || rows > 100) return null
  if (!Array.isArray(d.floor) || d.floor.length !== rows || d.floor.some((r: unknown) => typeof r !== 'string' || r.length !== cols || /[^01]/.test(r))) return null
  return {
    v: 2, cols, rows, floor: d.floor, terrain: Array.from({ length: rows }, () => '.'.repeat(cols)),
    openings: (Array.isArray(d.doors) ? d.doors : []).map((o: any) => ({ id: newId(), x: o?.x, y: o?.y, side: o?.side, len: 1, kind: o?.kind === 'secret' || o?.kind === 'window' ? o.kind : 'door' })),
    walls: (Array.isArray(d.diag) ? d.diag : []).map((g: any) => ({ id: newId(), x1: g?.x1, y1: g?.y1, x2: g?.x2, y2: g?.y2, kind: 'wall' })),
    objects: (Array.isArray(d.props) ? d.props : []).map((p: any) => {
      const old = OLD_PROPS[p?.kind as keyof typeof OLD_PROPS]
      const base = { id: newId(), x: Number(p?.x) + 0.5, y: Number(p?.y) + 0.5, rot: ((Number(p?.turn) || 0) % 4) * 90 }
      if (p?.kind === 'picture') return { ...base, kind: 'image', image: p.image, w: Number(p.size) || 1, h: Number(p.size) || 1 }
      // the old props never made walls or light on the table, and an upgraded map should play as it did
      return old ? { ...base, kind: old.kind, w: old.w, h: old.h, blocks: false, lit: false, ...('layer' in old ? { layer: old.layer } : {}) } : null
    }).filter(Boolean),
    lights: (Array.isArray(d.lights) ? d.lights : []).map((l: any) => ({ id: newId(), x: Number(l?.x) + 0.5, y: Number(l?.y) + 0.5, radius: l?.radius, color: l?.color })),
    labels: [], foes: [],
    theme: d.theme,
  }
}

/** A look that came from somewhere else, cleaned; undefined when it has nothing to draw. */
export function cleanLook(raw: unknown): MapLook | undefined {
  const l = raw as any
  if (!l || typeof l !== 'object') return undefined
  const pic = (v: unknown) => typeof v === 'string' && v.length <= 600 && PICTURE_URL.test(v)
  const floors: MapLook['floors'] = {}
  for (const m of MATERIALS) {
    const f = l.floors?.[m.id]
    if (f && pic(f.image)) floors[m.id] = { image: f.image, cells: num(f.cells, 0.25, 40, 4) }
  }
  const wall = l.wall && pic(l.wall.image) ? { image: l.wall.image as string, cells: num(l.wall.cells, 0.25, 40, 4), thick: num(l.wall.thick, 0.1, 4, 1) } : undefined
  if (!Object.keys(floors).length && !wall) return undefined
  return { ...(typeof l.name === 'string' && l.name.trim() ? { name: l.name.slice(0, 80) } : {}), floors, ...(wall ? { wall } : {}) }
}

/** Checks a document that came from somewhere else (storage, a file, an older version) and returns it cleaned, or null when it cannot be used. */
export function cleanDoc(raw: unknown): MapDoc | null {
  let d = raw as any
  if (!d || typeof d !== 'object') return null
  if (d.v === 1) d = upgradeV1(d)
  if (!d || d.v !== 2) return null
  const { cols, rows } = d
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < MIN_SIDE || rows < MIN_SIDE || cols > MAX_SIDE || rows > MAX_SIDE) return null
  const floorOk = new RegExp(`^[01${MATERIAL_CHARS}]*$`), terrainOk = new RegExp(`^[.${TERRAIN_CHARS}]*$`)
  if (!Array.isArray(d.floor) || d.floor.length !== rows || d.floor.some((r: unknown) => typeof r !== 'string' || r.length !== cols || !floorOk.test(r))) return null
  const terrain = Array.isArray(d.terrain) && d.terrain.length === rows && d.terrain.every((r: unknown) => typeof r === 'string' && r.length === cols && terrainOk.test(r)) ? d.terrain : Array.from({ length: rows }, () => '.'.repeat(cols))
  const theme: ThemeId = d.theme in THEMES ? d.theme : 'stone'
  const cell = (x: unknown, y: unknown) => Number.isInteger(x) && Number.isInteger(y) && (x as number) >= 0 && (y as number) >= 0 && (x as number) <= cols && (y as number) <= rows
  const pt = (x: unknown, y: unknown) => Number.isFinite(x) && Number.isFinite(y) && (x as number) >= 0 && (y as number) >= 0 && (x as number) <= cols && (y as number) <= rows
  const id = (v: unknown) => (isId(v) ? (v as string) : newId())
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((o) => o && typeof o === 'object') : [])
  const openings: DocOpening[] = list(d.openings)
    .filter((o: any) => cell(o.x, o.y) && (o.side === 'n' || o.side === 'w') && OPENING_IDS.includes(o.kind))
    .map((o: any) => ({ id: id(o.id), x: o.x, y: o.y, side: o.side, len: Math.round(num(o.len, 1, 30, 1)), kind: o.kind }))
    .filter((o) => { const l = openingLine(o); return cell(l.x2, l.y2) })
    .slice(0, LIMITS.openings)
  const walls: DocWallLine[] = list(d.walls)
    .filter((w: any) => pt(w.x1, w.y1) && pt(w.x2, w.y2) && (w.x1 !== w.x2 || w.y1 !== w.y2))
    .map((w: any) => ({ id: id(w.id), x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2, kind: WALL_KINDS.some((k) => k.id === w.kind) ? w.kind : 'wall' }))
    .slice(0, LIMITS.walls)
  const objects: DocObject[] = list(d.objects)
    .filter((o: any) => pt(o.x, o.y) && (o.kind === 'image' ? typeof o.image === 'string' && PICTURE_URL.test(o.image) : !!catalogItem(o.kind)))
    .map((o: any): DocObject => ({
      id: id(o.id), kind: o.kind, x: o.x, y: o.y, w: num(o.w, 0.1, 40, 1), h: num(o.h, 0.1, 40, 1), rot: ((num(o.rot, -3600, 3600, 0) % 360) + 360) % 360,
      ...(o.flip === true ? { flip: true } : {}), ...(o.kind === 'image' ? { image: o.image } : {}),
      ...(o.layer === 'floor' || o.layer === 'object' || o.layer === 'top' ? { layer: o.layer } : {}),
      ...(typeof o.blocks === 'boolean' ? { blocks: o.blocks } : {}), ...(typeof o.lit === 'boolean' ? { lit: o.lit } : {}),
    }))
    .slice(0, LIMITS.objects)
  const lights: DocLight[] = list(d.lights).filter((l: any) => pt(l.x, l.y))
    .map((l: any) => ({ id: id(l.id), x: l.x, y: l.y, radius: num(l.radius, 1, 30, 4), color: colour(l.color, '#ffd9a0') })).slice(0, LIMITS.lights)
  const labels: DocLabel[] = list(d.labels).filter((l: any) => pt(l.x, l.y) && typeof l.text === 'string' && l.text.trim())
    .map((l: any) => ({ id: id(l.id), x: l.x, y: l.y, text: String(l.text).slice(0, 80), size: num(l.size, 0.2, 6, 0.8), gm: l.gm === true })).slice(0, LIMITS.labels)
  const foes: DocFoe[] = list(d.foes).filter((f: any) => pt(f.x, f.y) && typeof f.ref === 'string' && FOE_REF.test(f.ref) && typeof f.name === 'string' && f.name.trim())
    .map((f: any) => ({
      id: id(f.id), x: f.x, y: f.y, ref: f.ref, name: String(f.name).slice(0, 80), size: num(f.size, 0.5, 4, 1), role: FOE_ROLES.includes(f.role) ? f.role : 'melee',
      ...(Number.isInteger(f.room) && f.room > 0 && f.room < 1000 ? { room: f.room } : {}),
    })).slice(0, LIMITS.foes)
  const look = cleanLook(d.look)
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? { value: v.slice(0, 4000) } : null)
  const rooms: DocRoom[] = list(d.rooms).filter((r: any) => Number.isInteger(r.n) && r.n > 0 && r.n < 1000 && Array.isArray(r.cells))
    .map((r: any) => {
      const t = text(r.text), n = text(r.notes)
      return {
        n: r.n, name: typeof r.name === 'string' ? r.name.slice(0, 80) : '', role: typeof r.role === 'string' ? r.role.slice(0, 30) : '',
        cells: r.cells.filter((i: unknown) => Number.isInteger(i) && (i as number) >= 0 && (i as number) < cols * rows),
        ...(t ? { text: t.value } : {}), ...(n ? { notes: n.value } : {}),
      }
    }).filter((r) => r.cells.length).slice(0, 60)
  return { v: 2, cols, rows, floor: d.floor, terrain, openings, walls, objects, lights, labels, foes, ...(rooms.length ? { rooms } : {}), theme, ...(look ? { look } : {}), ...(d.edges === 'cut' || d.edges === 'smooth' ? { edges: d.edges } : {}) }
}

/** A catalog object placed at a point, at the catalog's size. */
export function newObject(kind: string, x: number, y: number, extra: Partial<DocObject> = {}): DocObject {
  const c = catalogItem(kind)
  return { id: newId(), kind, x, y, w: c?.w ?? 1, h: c?.h ?? 1, rot: 0, ...extra }
}

