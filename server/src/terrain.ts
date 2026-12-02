// Difficult terrain: areas the GM drew and marked, where walking costs double. The browser has the same rule
// (web/src/tabletop/terrain.ts) for the drag ruler; the server's count is what combat keeps.

export interface TerrainArea { kind: string; points: { x: number; y: number }[] }
interface TPt { x: number; y: number }

/** Is the point inside a box, an ellipse or a closed shape drawn as difficult terrain? */
export function inTerrain(p: TPt, area: TerrainArea): boolean {
  const pts = area.points
  if (!pts.length) return false
  const a = pts[0], b = pts[pts.length - 1]
  if (area.kind === 'rect') return p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x) && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y)
  if (area.kind === 'ellipse') {
    const rx = Math.abs(b.x - a.x) / 2, ry = Math.abs(b.y - a.y) / 2
    if (!rx || !ry) return false
    const dx = (p.x - (a.x + b.x) / 2) / rx, dy = (p.y - (a.y + b.y) / 2) / ry
    return dx * dx + dy * dy <= 1
  }
  if (area.kind === 'polygon' && pts.length > 2) {
    let inside = false
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const pi = pts[i], pj = pts[j]
      if ((pi.y > p.y) !== (pj.y > p.y) && p.x < ((pj.x - pi.x) * (p.y - pi.y)) / (pj.y - pi.y) + pi.x) inside = !inside
    }
    return inside
  }
  return false
}

/**
 * The extra cost of a walk through difficult terrain, in cells: every cell stepped into whose centre is in a terrain
 * area costs one more (5e: each foot costs an extra foot). `steps` is how many cells the walk counts; on a gridless
 * scene the walk is cut into quarter cells and the part inside counts again.
 */
export function terrainExtra(a: TPt, b: TPt, steps: number, gridless: boolean, gridSize: number, areas: TerrainArea[]): number {
  if (!areas.length || (a.x === b.x && a.y === b.y)) return 0
  const inAny = (p: TPt) => areas.some((t) => inTerrain(p, t))
  if (gridless) {
    const len = Math.hypot(b.x - a.x, b.y - a.y) / gridSize
    const n = Math.max(1, Math.ceil(len * 4))
    let k = 0
    for (let i = 1; i <= n; i++) if (inAny({ x: a.x + ((b.x - a.x) * (i - 0.5)) / n, y: a.y + ((b.y - a.y) * (i - 0.5)) / n })) k++
    return (len * k) / n
  }
  let extra = 0
  for (let i = 1; i <= steps; i++) if (inAny({ x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps })) extra++
  return extra
}
