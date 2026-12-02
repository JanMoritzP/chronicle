import { clamp, emptyDoc, isFloor, newId, paintCorridor, paintRect, type DocOpening, type MapDoc, type ThemeId } from './mapdoc'

/**
 * A dungeon made by itself: rooms placed so that they do not touch, each joined to the next by a corridor, doors where a corridor meets a room
 * and a light in most rooms. The same seed gives the same dungeon. It is an ordinary map, ready to be changed by hand.
 */
export function generateDungeon(seed: number, cols = 40, rows = 28, rooms = 8, theme: ThemeId = 'stone'): MapDoc {
  let s = (Math.floor(seed) >>> 0) || 1
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296 }
  const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1))
  let d = emptyDoc(cols, rows, theme)
  type Room = { x: number; y: number; w: number; h: number }
  const placed: Room[] = []
  for (let tries = 0; tries < rooms * 30 && placed.length < clamp(rooms, 1, 30); tries++) {
    const w = int(4, 9), h = int(4, 8)
    if (w + 3 > d.cols || h + 3 > d.rows) continue
    const r = { x: int(1, d.cols - w - 1), y: int(1, d.rows - h - 1), w, h }
    if (placed.some((o) => r.x < o.x + o.w + 2 && r.x + r.w + 2 > o.x && r.y < o.y + o.h + 2 && r.y + r.h + 2 > o.y)) continue
    placed.push(r)
    d = paintRect(d, r.x, r.y, r.x + r.w - 1, r.y + r.h - 1, '1')
  }
  const roomCells = d.floor.slice()
  const mid = (r: Room) => ({ x: r.x + Math.floor(r.w / 2), y: r.y + Math.floor(r.h / 2) })
  for (let i = 1; i < placed.length; i++) { const a = mid(placed[i - 1]), b = mid(placed[i]); d = paintCorridor(d, a.x, a.y, b.x, b.y, 1, '1') }
  const inRoom = (x: number, y: number) => roomCells[y]?.[x] === '1'
  const kind = (): DocOpening['kind'] => (rnd() < 0.15 ? 'secret' : 'door')
  const doors: DocOpening[] = []
  for (const r of placed) {
    for (let x = r.x; x < r.x + r.w; x++) {
      if (!inRoom(x, r.y - 1) && isFloor(d, x, r.y - 1) && rnd() < 0.7) doors.push({ id: newId(), x, y: r.y, side: 'n', len: 1, kind: kind() })
      if (!inRoom(x, r.y + r.h) && isFloor(d, x, r.y + r.h) && rnd() < 0.7) doors.push({ id: newId(), x, y: r.y + r.h, side: 'n', len: 1, kind: kind() })
    }
    for (let y = r.y; y < r.y + r.h; y++) {
      if (!inRoom(r.x - 1, y) && isFloor(d, r.x - 1, y) && rnd() < 0.7) doors.push({ id: newId(), x: r.x, y, side: 'w', len: 1, kind: 'door' })
      if (!inRoom(r.x + r.w, y) && isFloor(d, r.x + r.w, y) && rnd() < 0.7) doors.push({ id: newId(), x: r.x + r.w, y, side: 'w', len: 1, kind: 'door' })
    }
  }
  return { ...d, openings: doors.slice(0, 400), lights: placed.filter(() => rnd() < 0.7).map((r) => ({ id: newId(), x: mid(r).x + 0.5, y: mid(r).y + 0.5, radius: 5, color: '#ffd9a0' })) }
}
