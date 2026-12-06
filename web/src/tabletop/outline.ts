// The outline of a region of cells (the floor, or a pool of water) as loops of lines, the way a person would draw it rather than square by
// square. "cut": a step in an edge and the outer corner of a narrow turn are cut at 45 degrees, and the inner corner of the turn is filled, so a
// diagonal is a straight line and a corridor bends instead of turning on the spot; the corners of rooms stay square. "smooth": the same, then
// rounded (caves, pools). Doorways are never cut: an opening's edge and its ends stay where they are, so walls still meet the door.
// The walls on the table come from the same loops as the picture, so they cannot disagree. Pure functions (scripts/test-mapdoc.ts).

export type Edges = 'cut' | 'smooth'
export interface Pt { x: number; y: number }
/** A loop round a region, walked with the region on the right (on screen, y down): pieces in order, an opening's piece a straight edge.
 * A loop with no opening is one closed piece. */
export interface Loop { pieces: { pts: Pt[]; opening: boolean }[]; closed: boolean }

/** the corners of a cell, clockwise on screen: NW, NE, SE, SW */
const CORNER = [[0, 0], [1, 0], [1, 1], [0, 1]]
/** the cells across the two edges that meet at each corner */
const EDGE_NB = [[[0, -1], [-1, 0]], [[0, -1], [1, 0]], [[0, 1], [1, 0]], [[0, 1], [-1, 0]]]
const FULL = -1, EMPTY = -2

/** The keys of the two edges of cell (x, y) that meet at corner k, as openings name them ("n:x,y" the top edge, "w:x,y" the left). */
function cornerEdges(x: number, y: number, k: number) {
  const n = `n:${x},${y}`, s = `n:${x},${y + 1}`, w = `w:${x},${y}`, e = `w:${x + 1},${y}`
  return [[n, w], [n, e], [s, e], [s, w]][k]
}

/**
 * What each cell is: whole, empty, or a triangle (the index of the corner where its right angle is). Floor cells on a step or the outside
 * of a narrow turn lose the corner that sticks out; an empty cell on the inside of such a turn gains the half next to the turn.
 */
export function cellShapes(cols: number, rows: number, has: (x: number, y: number) => boolean, fixed: { edges: Set<string>; points: Set<string> } = { edges: new Set(), points: new Set() }) {
  const F = (x: number, y: number) => x >= 0 && y >= 0 && x < cols && y < rows && has(x, y)
  const shape = new Int8Array(cols * rows)
  const free = (x: number, y: number, k: number) => !cornerEdges(x, y, k).some((e) => fixed.edges.has(e)) && !fixed.points.has(`${x + CORNER[k][0]},${y + CORNER[k][1]}`)
  const diag = (k: number) => [CORNER[k][0] * 2 - 1, CORNER[k][1] * 2 - 1]
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const i = y * cols + x
    if (!F(x, y)) { shape[i] = EMPTY; continue }
    shape[i] = FULL
    for (let k = 0; k < 4; k++) {
      const [a, b] = EDGE_NB[k], [c, d] = EDGE_NB[(k + 2) % 4]
      if (F(x + a[0], y + a[1]) || F(x + b[0], y + b[1]) || !F(x + c[0], y + c[1]) || !F(x + d[0], y + d[1])) continue
      const [kx, ky] = diag(k), [px, py] = diag((k + 1) % 4), [qx, qy] = diag((k + 3) % 4), [ox, oy] = diag((k + 2) % 4)
      // something diagonal at the corner itself: cutting would part them
      if (F(x + kx, y + ky)) continue
      // a step (the edge goes on diagonally either way) or a narrow turn (nothing in the inside corner); a room's corner is neither
      if (!(F(x + px, y + py) || F(x + qx, y + qy) || !F(x + ox, y + oy))) continue
      if (!free(x, y, k)) continue
      shape[i] = (k + 2) % 4
      break
    }
  }
  // the inside of a narrow turn: the empty cell whose corner touches the cut cell of the turn
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const i = y * cols + x
    if (shape[i] !== EMPTY) continue
    for (let k = 0; k < 4; k++) {
      const [a, b] = EDGE_NB[k], [c, d] = EDGE_NB[(k + 2) % 4]
      if (!F(x + a[0], y + a[1]) || !F(x + b[0], y + b[1]) || F(x + c[0], y + c[1]) || F(x + d[0], y + d[1])) continue
      const [kx, ky] = diag(k), dx = x + kx, dy = y + ky
      if (dx < 0 || dy < 0 || dx >= cols || dy >= rows || shape[dy * cols + dx] !== (k + 2) % 4) continue
      if (!free(x, y, k)) continue
      shape[i] = k
      break
    }
  }
  return shape
}

const turn = (a: Pt, b: Pt, c: Pt) => { const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y; return Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy) }
const key = (p: Pt) => `${p.x},${p.y}`

/** The opening an edge of the grid is, if it is one: "n:x,y" or "w:x,y". */
function edgeKey(a: Pt, b: Pt) {
  if (a.y === b.y && Math.abs(a.x - b.x) === 1) return `n:${Math.min(a.x, b.x)},${a.y}`
  if (a.x === b.x && Math.abs(a.y - b.y) === 1) return `w:${a.x},${Math.min(a.y, b.y)}`
  return ''
}

/** Drops points where the line goes straight on. */
function straighten(pts: Pt[], closed: boolean) {
  const out: Pt[] = []
  const n = pts.length
  for (let i = 0; i < n; i++) {
    if (!closed && (i === 0 || i === n - 1)) { out.push(pts[i]); continue }
    const a = pts[(i - 1 + n) % n], b = pts[i], c = pts[(i + 1) % n]
    if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) !== 0) out.push(b)
  }
  return out.length >= (closed ? 3 : 2) ? out : pts
}

/** Corner cutting (Chaikin): each line keeps its middle half; an open line keeps its ends. */
function chaikin(pts: Pt[], closed: boolean, rounds: number) {
  let p = pts
  for (let r = 0; r < rounds; r++) {
    const out: Pt[] = []
    const n = p.length, last = closed ? n : n - 1
    if (!closed) out.push(p[0])
    for (let i = 0; i < last; i++) {
      const a = p[i], b = p[(i + 1) % n]
      const q = { x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 }, s = { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 }
      if (closed || i > 0) out.push(q)
      if (closed || i < last - 1) out.push(s)
    }
    if (!closed) out.push(p[n - 1])
    p = out
  }
  return p
}

/** Fewer points where the line hardly bends (Douglas and Peucker), so the table gets few walls. */
function simplify(pts: Pt[], tol: number): Pt[] {
  if (pts.length < 3) return pts
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack: [number, number][] = [[0, pts.length - 1]]
  while (stack.length) {
    const [i, j] = stack.pop()!
    const a = pts[i], b = pts[j], len = Math.hypot(b.x - a.x, b.y - a.y) || 1
    let far = -1, fd = tol
    for (let k = i + 1; k < j; k++) {
      const d = Math.abs((b.x - a.x) * (a.y - pts[k].y) - (a.x - pts[k].x) * (b.y - a.y)) / len
      if (d > fd) { fd = d; far = k }
    }
    if (far >= 0) { keep[far] = 1; stack.push([i, far], [far, j]) }
  }
  return pts.filter((_, k) => keep[k])
}
const round3 = (p: Pt) => ({ x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 })

/** The loops round the cells where `has` is true, with openings (edge keys "n:x,y", "w:x,y") left straight and where they are. */
export function regionLoops(cols: number, rows: number, has: (x: number, y: number) => boolean, edges: Edges | undefined, openings: Set<string> = new Set()): Loop[] {
  const points = new Set<string>()
  for (const o of openings) {
    const [side, xy] = o.split(':'), [x, y] = xy.split(',').map(Number)
    points.add(`${x},${y}`); points.add(side === 'n' ? `${x + 1},${y}` : `${x},${y + 1}`)
  }
  const shape = edges ? cellShapes(cols, rows, has, { edges: openings, points }) : null
  // every cell's outline, clockwise on screen; an edge two cells share is walked both ways and cancels out
  const segs = new Map<string, [Pt, Pt]>()
  const add = (a: Pt, b: Pt) => {
    const back = `${key(b)}>${key(a)}`
    if (segs.has(back)) segs.delete(back); else segs.set(`${key(a)}>${key(b)}`, [a, b])
  }
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const s = shape ? shape[y * cols + x] : has(x, y) ? FULL : EMPTY
    if (s === EMPTY) continue
    const ks = s === FULL ? [0, 1, 2, 3] : [0, 1, 2, 3].filter((k) => k !== (s + 2) % 4)
    const pts = ks.map((k) => ({ x: x + CORNER[k][0], y: y + CORNER[k][1] }))
    pts.forEach((p, i) => add(p, pts[(i + 1) % pts.length]))
  }
  const from = new Map<string, [Pt, Pt][]>()
  for (const s of segs.values()) { const k = key(s[0]); const l = from.get(k) ?? []; l.push(s); from.set(k, l) }
  const used = new Set<[Pt, Pt]>()
  const loops: Loop[] = []
  // start where the line does not touch another loop, so a loop closes where it began
  const starts = [...segs.values()].sort((a, b) => (from.get(key(a[0]))!.length > 1 ? 1 : 0) - (from.get(key(b[0]))!.length > 1 ? 1 : 0))
  for (const first of starts) {
    if (used.has(first)) continue
    const ring: Pt[] = []
    let s = first
    for (let guard = 0; guard < segs.size + 1; guard++) {
      used.add(s); ring.push(s[0])
      const end = s[1]
      // where two loops touch, turn the sharpest way to the right: each loop goes round its own cells
      const next = (from.get(key(end)) ?? []).filter((o) => !used.has(o) || o === first).sort((p, q) => turn(s[0], end, q[1]) - turn(s[0], end, p[1]))[0]
      if (!next || next === first) break
      s = next
    }
    loops.push(pieces(ring, edges, openings))
  }
  return loops
}

/** A ring of points cut into its pieces (the openings, the rest), straightened, and smoothed when asked. */
function pieces(ring: Pt[], edges: Edges | undefined, openings: Set<string>): Loop {
  const n = ring.length
  const isOpen = ring.map((p, i) => openings.has(edgeKey(p, ring[(i + 1) % n])))
  const smooth = (pts: Pt[], closed: boolean) => {
    const st = straighten(pts, closed)
    if (edges !== 'smooth') return st
    const c = chaikin(st, closed, 3).map(round3)
    if (!closed) return simplify(c, 0.04)
    // a closed line is simplified as two halves, so it keeps its shape
    const h = Math.floor(c.length / 2)
    return [...simplify(c.slice(0, h + 1), 0.04).slice(0, -1), ...simplify([...c.slice(h), c[0]], 0.04).slice(0, -1)]
  }
  if (!isOpen.some(Boolean)) return { pieces: [{ pts: smooth(ring, true), opening: false }], closed: true }
  // begin just after an opening, so no piece runs round the end of the list
  const s0 = isOpen.findIndex((o, i) => o && !isOpen[(i + 1) % n])
  const out: Loop['pieces'] = []
  let cur: Pt[] = [], open = false
  for (let k = 0; k < n; k++) {
    const i = (s0 + 1 + k) % n, a = ring[i], b = ring[(i + 1) % n]
    if (!cur.length) { cur = [a, b]; open = isOpen[i]; continue }
    if (isOpen[i] === open) { cur.push(b); continue }
    out.push({ pts: open ? cur : smooth(cur, false), opening: open })
    cur = [a, b]; open = isOpen[i]
  }
  if (cur.length) out.push({ pts: open ? cur : smooth(cur, false), opening: open })
  return { pieces: out, closed: false }
}

/** The loops as one path of points each (for filling and clipping). */
export const loopPoints = (l: Loop): Pt[] => l.pieces.flatMap((p, i) => (i === 0 ? p.pts : p.pts.slice(1)))
