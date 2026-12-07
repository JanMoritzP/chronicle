// The room key of a generated dungeon at the table: where a room lies on the scene, and its text cut to what a chat line holds. Pure.

/** Where the map's cells are on the scene: the size of a cell and where the grid starts. */
export interface CellGrid { cols: number; size: number; x?: number; y?: number }

/** A room's cells as rectangles on the scene, one for each run of cells along a row. */
export function roomRects(cells: number[], g: CellGrid): [number, number, number, number][] {
  const rows = new Map<number, number[]>()
  for (const i of cells) { const y = Math.floor(i / g.cols); rows.set(y, [...(rows.get(y) ?? []), i % g.cols]) }
  const out: [number, number, number, number][] = []
  for (const [y, xs] of [...rows].sort((a, b) => a[0] - b[0])) {
    const sorted = [...new Set(xs)].sort((a, b) => a - b)
    let start = sorted[0], prev = sorted[0]
    for (const x of [...sorted.slice(1), Infinity]) {
      if (x === prev + 1) { prev = x; continue }
      out.push([(g.x ?? 0) + start * g.size, (g.y ?? 0) + y * g.size, (prev - start + 1) * g.size, g.size])
      start = x; prev = x
    }
  }
  return out
}

/** The box round some rectangles. */
export function boxOf(rects: [number, number, number, number][]) {
  const x = Math.min(...rects.map((r) => r[0])), y = Math.min(...rects.map((r) => r[1]))
  return { x, y, w: Math.max(...rects.map((r) => r[0] + r[2])) - x, h: Math.max(...rects.map((r) => r[1] + r[3])) - y }
}

/** Text cut into pieces of at most `max` characters, at the end of a paragraph or a sentence where it can be. */
export function chunksOf(text: string, max = 600): string[] {
  const out: string[] = []
  for (const para of text.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean)) {
    let rest = para
    while (rest.length > max) {
      const part = rest.slice(0, max)
      const cut = Math.max(part.lastIndexOf('. '), part.lastIndexOf('! '), part.lastIndexOf('? '))
      const at = cut > max / 3 ? cut + 1 : part.lastIndexOf(' ') > max / 3 ? part.lastIndexOf(' ') : max
      out.push(rest.slice(0, at).trim())
      rest = rest.slice(at).trim()
    }
    if (rest) out.push(rest)
  }
  return out
}
