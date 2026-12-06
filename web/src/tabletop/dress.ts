import type { DressFn, MapAsset } from './assets'
import { newId, type DocObject } from './mapdoc'

// Furnishing a room: where each thing goes so that the room makes sense. Things stand with their back to a wall, the thing a room is about
// (an altar, a throne) stands at the wall facing the way in, seats go round tables and face a desk, a chest stands at the foot of a bed, a rug
// lies under the table, candles stand in a ring round a magic circle. The doorways and the way between them are kept clear, so nothing that
// blocks stands where people walk.
// A formal room (a temple, a throne room, a hall) is planned round its middle line, from the way in to the far wall: the altar or throne on
// it, the carpet along it, the pews and pillars either side of it, and what stands by the walls in pairs, one each side.
// Everything is in cells; an object's back is its top edge (turn 0 is against a north wall).

/** How a step places its things in the room. */
export type Place =
  | 'wall' | 'focus' | 'flank' | 'corner' | 'centre' | 'around' | 'rows' | 'pillars' | 'ring' | 'under' | 'walkway' | 'free' | 'cluster'
  | 'foot' | 'beside'

/** `of`: what 'foot' and 'beside' stand next to (a chest at the foot of a bed). */
export interface Step { fn: DressFn; place: Place; n: [number, number]; need?: boolean; alt?: DressFn; chance?: number; of?: DressFn }

/** 0 up (north), 1 right (east), 2 down (south), 3 left (west) */
export type Dir = 0 | 1 | 2 | 3
export const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0]
/** the turn that puts an object's back against the wall on that side */
const WALL_ROT = [0, 90, 180, 270]

export interface RoomShape {
  cols: number
  /** is the cell part of the room */
  has: (x: number, y: number) => boolean
  x: number; y: number; w: number; h: number
  /** the room cell inside each doorway and the way you walk in */
  doors: { x: number; y: number; dir: Dir }[]
}

interface Box { x0: number; y0: number; x1: number; y1: number }
const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0
const grow = (b: Box, m: number): Box => ({ x0: b.x0 - m, y0: b.y0 - m, x1: b.x1 + m, y1: b.y1 + m })

/** The box an object takes, at its turn (any angle). */
function boxOf(x: number, y: number, w: number, h: number, rot: number): Box {
  const r = (rot * Math.PI) / 180, c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r))
  const hw = (w * c + h * s) / 2, hh = (w * s + h * c) / 2
  return { x0: x - hw, y0: y - hh, x1: x + hw, y1: y + hh }
}

/** A placed thing: o as the furnisher thinks of it (back at the top when not turned), out as it goes on the map (the picture turned by its facing). */
export interface Placed { o: DocObject; out: DocObject; fn: DressFn; box: Box; layer: 'floor' | 'object' | 'top'; blocks: boolean }

/**
 * Makes a placed object show an asset's picture: one of its variants, on its layer, turned so that the picture's own back (its facing) is
 * where the object's back was meant to be. The object's w and h are as if the back were at the top, so they are swapped for a picture drawn sideways.
 */
export function asPicture(o: DocObject, a: MapAsset, rnd: () => number) {
  if (!a.image) return
  o.image = a.variants?.length ? a.variants[Math.floor(rnd() * a.variants.length)] : a.image
  o.layer = a.layer ?? 'object'
  if (a.blocks) o.blocks = true
  if (a.glow) o.lit = true
  const turn = ((a.facing ?? 0) % 360 + 360) % 360
  if (turn) {
    o.rot = (((o.rot - turn) % 360) + 360) % 360
    if (turn % 180) { const w = o.w; o.w = o.h; o.h = w }
  }
}

type Spot = { x: number; y: number; rot: number; w?: number; h?: number }

/** Ways of placing whose things a formal room sets in pairs, one either side of its middle line. */
const PAIRED = new Set<Place>(['wall', 'corner', 'cluster'])

/** One room being furnished. */
export class Furnisher {
  placed: Placed[] = []
  /** cells kept clear of things that stand on the floor: in front of the doors and the way between them */
  keep: Box[] = []
  private cx: number; private cy: number
  /** the wall the room faces (opposite the way in) and its middle line, across that wall (x for a north or south wall, else y) */
  readonly side: Dir; readonly mid: number
  /** what the room is about: the altar, the throne */
  private focusItem: Placed | null = null
  constructor(private room: RoomShape, private rnd: () => number, readonly formal = false) {
    let sx = 0, sy = 0, n = 0
    for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) if (room.has(x, y)) { sx += x + 0.5; sy += y + 0.5; n++ }
    this.cx = n ? sx / n : room.x + room.w / 2; this.cy = n ? sy / n : room.y + room.h / 2
    this.side = room.doors[0] ? room.doors[0].dir : 0
    // the middle line runs through the middle of the room, on a cell's middle or between two cells
    this.mid = Math.round((this.side % 2 ? this.cy : this.cx) * 2) / 2
    this.keepWays()
  }

  /** Points in the room by how far across the middle line (u, a map coordinate) and how far from the wall it faces (v). */
  private at(u: number, v: number) {
    const { room, side } = this
    return side === 0 ? { x: u, y: room.y + v } : side === 2 ? { x: u, y: room.y + room.h - v } : side === 3 ? { x: room.x + v, y: u } : { x: room.x + room.w - v, y: u }
  }
  /** how deep the room is from the wall it faces to the way in, and how wide across */
  private get depth() { return this.side % 2 ? this.room.w : this.room.h }
  private get across() { return this.side % 2 ? this.room.h : this.room.w }
  /** the turn of a thing that faces the wall the room faces (pews, a kneeling bench) */
  private get facing() { return (WALL_ROT[this.side] + 180) % 360 }

  /** The cells on the middle line, from the way in towards the wall it faces. */
  private midCells() {
    const { room, side, mid } = this, out: { x: number; y: number }[] = []
    for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) {
      if (!room.has(x, y)) continue
      const u = side % 2 ? y + 0.5 : x + 0.5
      if (Math.abs(u - mid) <= 0.5) out.push({ x, y })
    }
    const v = (c: { x: number; y: number }) => (side === 0 ? c.y : side === 2 ? -c.y : side === 3 ? c.x : -c.x)
    return out.sort((a, b) => v(b) - v(a))
  }

  /** In front of every door two cells stay clear, the way from each door to the next, and towards the middle; in a formal room its aisle. */
  private keepWays() {
    const { room } = this
    const cell = (x: number, y: number) => this.keep.push({ x0: x + 0.08, y0: y + 0.08, x1: x + 0.92, y1: y + 0.92 })
    for (const d of room.doors) {
      cell(d.x, d.y)
      const nx = d.x + DX[d.dir], ny = d.y + DY[d.dir]
      if (room.has(nx, ny)) cell(nx, ny)
    }
    if (room.w * room.h < 12) return
    const main = room.doors[0]
    if (!main) return
    if (this.formal) {
      // the aisle up the middle, short of the far wall where the altar or the throne goes, and the way to it from the door
      const line = this.midCells(), { side } = this
      const fromWall = (c: { x: number; y: number }) => (side === 0 ? c.y - room.y : side === 2 ? room.y + room.h - 1 - c.y : side === 3 ? c.x - room.x : room.x + room.w - 1 - c.x)
      for (const c of line) if (fromWall(c) >= 2) cell(c.x, c.y)
      if (line.length) for (const p of this.path(main, line[0])) cell(p.x, p.y)
    } else {
      // straight in from the main door to the far wall
      const aisle: [number, number][] = []
      for (let x = main.x, y = main.y; room.has(x, y); x += DX[main.dir], y += DY[main.dir]) aisle.push([x, y])
      for (const [x, y] of aisle.slice(0, Math.max(0, aisle.length - 2))) cell(x, y)
    }
    // between the doors; with one door, towards the middle but not onto it, where a table goes
    if (room.doors.length > 1) for (const t of room.doors.slice(1)) for (const p of this.path(main, t)) cell(p.x, p.y)
    else for (const p of this.path(main, { x: Math.floor(this.cx), y: Math.floor(this.cy) }).slice(2)) cell(p.x, p.y)
  }

  /** The cells from a to b, b first. */
  private path(a: { x: number; y: number }, b: { x: number; y: number }) {
    const { room } = this, key = (x: number, y: number) => `${x},${y}`
    const prev = new Map<string, string | null>([[key(a.x, a.y), null]]), q = [[a.x, a.y]]
    while (q.length) {
      const [x, y] = q.shift()!
      if (x === b.x && y === b.y) break
      for (let d = 0; d < 4; d++) {
        const nx = x + DX[d], ny = y + DY[d], k = key(nx, ny)
        if (!room.has(nx, ny) || prev.has(k)) continue
        prev.set(k, key(x, y)); q.push([nx, ny])
      }
    }
    const out: { x: number; y: number }[] = []
    for (let k: string | null | undefined = key(b.x, b.y); k; k = prev.get(k)) { const [x, y] = k.split(',').map(Number); out.push({ x, y }) }
    return prev.has(key(b.x, b.y)) ? out : []
  }

  /** Is every bit of the box on the room's floor, and clear of what is already there on the same layer. */
  fits(b: Box, layer: 'floor' | 'object' | 'top', pad = 0) {
    const { room } = this, e = 0.04
    for (let y = Math.floor(b.y0 + e); y <= Math.floor(b.y1 - e); y++) for (let x = Math.floor(b.x0 + e); x <= Math.floor(b.x1 - e); x++) if (!room.has(x, y)) return false
    if (layer === 'top') return !this.placed.some((p) => p.layer === 'top' && overlaps(p.box, b))
    if (layer === 'floor') return !this.placed.some((p) => p.layer === 'floor' && overlaps(p.box, b))
    const g = grow(b, pad)
    return !this.keep.some((k) => overlaps(k, b)) && !this.placed.some((p) => p.layer === 'object' && overlaps(p.box, g))
  }

  private put(a: MapAsset, fn: DressFn, x: number, y: number, rot: number, w = a.w, h = a.h): Placed {
    const layer = a.layer ?? 'object'
    const o: DocObject = { id: newId(), kind: a.kind, x: round(x), y: round(y), w: round(w), h: round(h), rot: ((Math.round(rot) % 360) + 360) % 360 }
    const out = { ...o }
    asPicture(out, a, this.rnd)
    const p: Placed = { o, out, fn, box: boxOf(x, y, w, h, rot), layer, blocks: !!a.blocks }
    this.placed.push(p)
    return p
  }

  /** Tries the spots in order and keeps the first that fits. */
  private first(a: MapAsset, fn: DressFn, spots: Spot[], pad = 0) {
    for (const s of spots) {
      const w = s.w ?? a.w, h = s.h ?? a.h
      if (this.fits(boxOf(s.x, s.y, w, h, s.rot), a.layer ?? 'object', pad)) return this.put(a, fn, s.x, s.y, s.rot, w, h)
    }
    return null
  }

  /** Of the spots that fit, the one furthest from things of the same kind (shelves and beds spread out along the walls), with a little chance. */
  private spread(a: MapAsset, fn: DressFn, spots: Spot[]) {
    const same = this.placed.filter((p) => p.fn === fn)
    let best: { s: Spot; score: number } | null = null
    for (const s of shuffle(spots, this.rnd).slice(0, 60)) {
      if (!this.fits(boxOf(s.x, s.y, a.w, a.h, s.rot), a.layer ?? 'object')) continue
      const d = same.length ? Math.min(...same.map((p) => Math.hypot(p.o.x - s.x, p.o.y - s.y))) : 3
      const score = Math.min(d, 6) + this.rnd() * 1.5
      if (!best || score > best.score) best = { s, score }
    }
    return best ? this.put(a, fn, best.s.x, best.s.y, best.s.rot) : null
  }

  /** Spots with the thing's back against a wall: on that side the room ends all along it. */
  private wallSpots(a: MapAsset, sides: Dir[] = [0, 1, 2, 3]) {
    const { room } = this, out: (Spot & { side: Dir })[] = []
    const k = Math.max(1, Math.ceil(a.w - 0.05)), gap = 0.04
    for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) {
      for (const s of sides) {
        const along = s === 0 || s === 2
        let ok = true
        for (let i = 0; i < k && ok; i++) {
          const cx = along ? x + i : x, cy = along ? y : y + i
          ok = room.has(cx, cy) && !room.has(cx + DX[s], cy + DY[s])
        }
        if (!ok) continue
        const mid = (along ? x : y) + k / 2
        if (s === 0) out.push({ x: mid, y: y + gap + a.h / 2, rot: 0, side: s })
        else if (s === 2) out.push({ x: mid, y: y + 1 - gap - a.h / 2, rot: 180, side: s })
        else if (s === 3) out.push({ x: x + gap + a.h / 2, y: mid, rot: 270, side: s })
        else out.push({ x: x + 1 - gap - a.h / 2, y: mid, rot: 90, side: s })
      }
    }
    return out
  }

  /** The side of the room facing the way in: the wall an altar or a throne stands against. */
  focusSide(): Dir { return this.side }

  /** The spot mirrored across the middle line. */
  private twinOf(p: Placed): Spot {
    const { o } = p
    return this.side % 2 ? { x: o.x, y: 2 * this.mid - o.y, rot: (540 - o.rot) % 360, w: o.w, h: o.h } : { x: 2 * this.mid - o.x, y: o.y, rot: (360 - o.rot) % 360, w: o.w, h: o.h }
  }

  /** Places up to n of a thing; a formal room sets them in pairs, so it may place one more. Returns how many were placed. */
  place(step: Step, a: MapAsset, n: number): number {
    let done = 0
    if (this.formal && step.place === 'rows') n += n % 2
    for (let i = 0; i < n && done < n; i++) {
      const p = this.one(step, a, i)
      if (!p) continue
      done++
      if (step.place === 'focus' && !this.focusItem) this.focusItem = p
      if (this.formal && PAIRED.has(step.place)) {
        const t = this.twinOf(p)
        if (Math.hypot(t.x - p.o.x, t.y - p.o.y) > 0.6 && this.first(a, step.fn, [t])) done++
      }
    }
    return done
  }

  private one(step: Step, a: MapAsset, i: number): Placed | null {
    const { fn } = step, { room, rnd } = this
    switch (step.place) {
      case 'wall': return this.spread(a, fn, this.wallSpots(a))
      case 'focus': {
        // on the wall facing the way in; in a formal room on the middle line
        const spots = this.wallSpots(a, [this.side])
        const off = (s: Spot) => this.formal ? Math.abs((this.side % 2 ? s.y : s.x) - this.mid) : Math.hypot(s.x - this.cx, s.y - this.cy)
        return this.first(a, fn, spots.sort((p, q) => off(p) - off(q))) ?? this.spread(a, fn, this.wallSpots(a))
      }
      case 'flank': {
        const f = this.focusItem ?? [...this.placed].reverse().find((p) => p.layer === 'object' && p.o.w >= 0.9)
        if (!f) return this.spread(a, fn, this.wallSpots(a))
        const r = (f.o.rot * Math.PI) / 180, off = f.o.w / 2 + a.w / 2 + 0.25, side = i % 2 ? -1 : 1
        const back = (f.o.h - a.h) / 2
        return this.first(a, fn, [
          { x: f.o.x + Math.cos(r) * off * side + Math.sin(r) * back, y: f.o.y + Math.sin(r) * off * side - Math.cos(r) * back, rot: f.o.rot },
          { x: f.o.x + Math.cos(r) * off * side, y: f.o.y + Math.sin(r) * off * side, rot: f.o.rot },
        ])
      }
      case 'corner': {
        const spots: Spot[] = []
        const m = 0.05, big = a.w > 1.3 || a.h > 1.3
        for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) {
          if (!room.has(x, y)) continue
          const n = !room.has(x, y - 1), e = !room.has(x + 1, y), so = !room.has(x, y + 1), w = !room.has(x - 1, y)
          if (!((n || so) && (e || w))) continue
          // small things face out of the corner; big ones stand square against one of its walls
          const rot = big ? (n ? 0 : 180) : n ? (w ? 315 : 45) : w ? 225 : 135
          const b = boxOf(0, 0, a.w, a.h, rot), hx = b.x1, hy = b.y1
          spots.push({ x: w ? x + m + hx : x + 1 - m - hx, y: n ? y + m + hy : y + 1 - m - hy, rot })
        }
        return this.first(a, fn, shuffle(spots, rnd))
      }
      case 'centre': {
        const rot = (room.w >= room.h) === (a.w >= a.h) ? 0 : 90
        const spots: Spot[] = []
        for (let y = room.y; y <= room.y + room.h; y += 0.5) for (let x = room.x; x <= room.x + room.w; x += 0.5) spots.push({ x, y, rot })
        // a formal room keeps its things on the middle line
        const cx = this.formal && this.side % 2 === 0 ? this.mid : this.cx, cy = this.formal && this.side % 2 ? this.mid : this.cy
        spots.sort((p, q) => Math.hypot(p.x - cx, p.y - cy) - Math.hypot(q.x - cx, q.y - cy) + (rnd() - 0.5) * 0.3)
        // tables keep a cell around them for the seats; when there is no such spot, one with a seat on two sides at least
        if (fn === 'table' || fn === 'long-table') return this.first(a, fn, spots, 0.9) ?? this.first(a, fn, spots, 0.5)
        return this.first(a, fn, spots, 0.3)
      }
      case 'around': {
        const tables = this.placed.filter((p) => p.fn === 'table' || p.fn === 'long-table' || p.fn === 'desk')
        const spots: Spot[] = []
        for (const t of tables) {
          if (t.fn === 'desk') {
            // a desk has its seat in front of it, facing it
            const r = (t.o.rot * Math.PI) / 180, d = t.o.h / 2 + a.h / 2 + 0.1
            spots.push({ x: t.o.x - Math.sin(r) * d, y: t.o.y + Math.cos(r) * d, rot: (t.o.rot + 180) % 360 })
            continue
          }
          // the table's size as it lies on the map; a seat faces it, its back away from the table
          const tw = t.o.rot % 180 ? t.o.h : t.o.w, th = t.o.rot % 180 ? t.o.w : t.o.h
          const kx = Math.max(1, Math.floor(tw / 0.95)), ky = Math.max(1, Math.floor(th / 0.95))
          const dy = th / 2 + a.h / 2 + 0.12, dx = tw / 2 + a.h / 2 + 0.12
          // seats opposite each other first, so a table half set is set evenly
          for (let j = 0; j < kx; j++) {
            const x = t.o.x - tw / 2 + (tw / kx) * (j + 0.5)
            spots.push({ x, y: t.o.y - dy, rot: 0 }, { x, y: t.o.y + dy, rot: 180 })
          }
          for (let j = 0; j < ky; j++) {
            const y = t.o.y - th / 2 + (th / ky) * (j + 0.5)
            spots.push({ x: t.o.x - dx, y, rot: 270 }, { x: t.o.x + dx, y, rot: 90 })
          }
        }
        return this.first(a, fn, spots)
      }
      case 'rows': {
        const fw = this.side % 2 ? a.h : a.w, fh = this.side % 2 ? a.w : a.h
        const along = this.side % 2 === 0
        const spots: Spot[] = []
        // lanes either side of the middle (a formal room's aisle), or one or two lanes across the room
        const lanes: number[] = []
        if (this.formal) {
          const half = this.mid % 1 ? 0.5 : 1
          for (let j = 0; j < 2; j++) { const o = half + 0.1 + fw / 2 + j * (fw + 0.4); lanes.push(this.mid - o, this.mid + o) }
        } else {
          const lo = along ? room.x : room.y
          if (this.across >= fw * 2 + 2) lanes.push(lo + this.across / 2 - 0.6 - fw / 2, lo + this.across / 2 + 0.6 + fw / 2)
          else lanes.push(lo + this.across / 2)
        }
        for (let r = 0; r < this.depth; r++) {
          const v = 2.2 + fh / 2 + r * (fh + 0.7)
          if (v + fh / 2 > this.depth - 0.6) break
          for (const u of lanes) { const p = this.at(u, v); spots.push({ ...p, rot: this.facing }) }
        }
        return this.first(a, fn, spots)
      }
      case 'pillars': {
        if (room.w < 5 || room.h < 5) return null
        // a formal room has its pillars in two rows along its middle line, in pairs; another room along its longer side
        const horiz = this.formal ? this.side % 2 === 1 : room.w >= room.h
        const len = horiz ? room.w : room.h, wid = horiz ? room.h : room.w
        const centre = this.formal ? this.mid : horiz ? room.y + room.h / 2 : room.x + room.w / 2
        const inset = wid >= 8 ? 2 : 1.5, step = len >= 12 ? 3 : 2, off = wid / 2 - inset
        const start = horiz ? room.x : room.y
        let k = 0
        for (let t = 1.5 + (((len - 3) % step) / 2); t <= len - 1.5 + 1e-6; t += step) {
          const pair = [centre - off, centre + off].map((s) => (horiz ? { x: start + t, y: s, rot: 0 } : { x: s, y: start + t, rot: 0 }))
          if (pair.every((s) => this.fits(boxOf(s.x, s.y, a.w, a.h, 0), a.layer ?? 'object'))) { for (const s of pair) this.put(a, fn, s.x, s.y, 0); k += 2 }
        }
        return k ? this.placed[this.placed.length - 1] : null
      }
      case 'ring': {
        const c = [...this.placed].reverse().find((p) => p.fn === 'ritual' || p.fn === 'altar' || p.fn === 'fire' || p.fn === 'alchemy')
        const x = c?.o.x ?? this.cx, y = c?.o.y ?? this.cy, r = (c ? Math.max(c.o.w, c.o.h) / 2 : 1) + a.w / 2 + 0.15
        const spots = Array.from({ length: 12 }, (_, j) => {
          const t = ((j * 5) % 12) * (Math.PI / 6)
          return { x: x + Math.cos(t) * r, y: y + Math.sin(t) * r, rot: 0 }
        })
        return this.first(a, fn, spots)
      }
      case 'under': {
        const t = this.placed.find((p) => p.fn === 'table' || p.fn === 'long-table' || p.fn === 'bed' || p.fn === 'desk')
        const x = t?.o.x ?? this.cx, y = t?.o.y ?? this.cy
        const rot = (room.w >= room.h) === (a.w >= a.h) ? 0 : 90
        return this.first(a, fn, [{ x, y, rot }, { x: this.cx, y: this.cy, rot }])
      }
      case 'walkway': {
        if (this.formal) {
          // along the middle line from the way in to what the room faces
          const line = this.midCells()
          if (!line.length) return null
          const f = this.focusItem?.o, wall = this.at(0, 0)
          // the front of the altar or throne: its back is at the wall, so its depth from the wall is its height
          const v0 = f ? Math.abs(this.side % 2 ? f.x - wall.x : f.y - wall.y) + f.h / 2 + 0.25 : 1.5, v1 = this.depth - 0.3
          if (v1 - v0 < 1.5) return null
          const p = this.at(this.mid, (v0 + v1) / 2), len = a.kind === 'image' ? a.h : v1 - v0
          return this.first(a, fn, [{ ...p, rot: this.side % 2 ? 90 : 0, w: a.w, h: len }])
        }
        const d = room.doors[0]
        if (!d) return null
        let len = 0
        for (let x = d.x, y = d.y; room.has(x, y); x += DX[d.dir], y += DY[d.dir]) len++
        const L = Math.max(2, len - 2.2)
        const mx = d.x + 0.5 + DX[d.dir] * (L / 2 + 0.3), my = d.y + 0.5 + DY[d.dir] * (L / 2 + 0.3)
        const h = a.kind === 'image' ? a.h : L
        return this.first(a, fn, [{ x: mx, y: my, rot: d.dir % 2 ? 90 : 0, w: a.w, h }])
      }
      case 'foot': case 'beside': {
        // next to another thing: at the foot of a bed (in front of it, facing the same way), or beside it along its wall
        const mates = this.placed.filter((p) => p.fn === step.of)
        if (!mates.length) return this.spread(a, fn, this.wallSpots(a))
        const m = mates[i % mates.length], r = (m.o.rot * Math.PI) / 180
        if (step.place === 'foot') {
          const d = m.o.h / 2 + a.h / 2 + 0.05
          return this.first(a, fn, [{ x: m.o.x - Math.sin(r) * d, y: m.o.y + Math.cos(r) * d, rot: m.o.rot }])
        }
        const d = m.o.w / 2 + a.w / 2 + 0.08, back = (m.o.h - a.h) / 2
        return this.first(a, fn, [1, -1].map((s) => ({ x: m.o.x + Math.cos(r) * d * s + Math.sin(r) * back, y: m.o.y + Math.sin(r) * d * s - Math.cos(r) * back, rot: m.o.rot })))
      }
      case 'cluster': {
        const mates = this.placed.filter((p) => p.fn === fn)
        if (!mates.length) {
          const near = [...this.wallSpots(a), ...shuffle(this.wallSpots(a), rnd)]
          return this.first(a, fn, shuffle(near, rnd).slice(0, 40))
        }
        const spots: Spot[] = []
        for (const m of mates) for (let j = 0; j < 10; j++) {
          const t = rnd() * Math.PI * 2, r = Math.max(m.o.w, m.o.h) / 2 + Math.max(a.w, a.h) / 2 + 0.05 + rnd() * 0.15
          spots.push({ x: m.o.x + Math.cos(t) * r, y: m.o.y + Math.sin(t) * r, rot: Math.floor(rnd() * 8) * 45 })
        }
        return this.first(a, fn, spots)
      }
      case 'free': {
        const spots: Spot[] = []
        const small = Math.max(a.w, a.h) <= 1.6
        for (let j = 0; j < 50; j++) spots.push({ x: room.x + 0.4 + rnd() * (room.w - 0.8), y: room.y + 0.4 + rnd() * (room.h - 0.8), rot: small ? Math.floor(rnd() * 24) * 15 : Math.floor(rnd() * 4) * 90 })
        return this.first(a, fn, spots)
      }
    }
  }

  objects(): DocObject[] { return this.placed.map((p) => p.out) }
}

const round = (n: number) => Math.round(n * 100) / 100

export function shuffle<T>(a: T[], rnd: () => number): T[] {
  const out = a.slice()
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]] }
  return out
}
