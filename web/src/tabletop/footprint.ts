// Where on a token counts for seeing it. A token is seen when any part of it is in view and in light, not only its very centre:
// a shadow edge or the corner of a wall that runs through the middle of a creature must not hide all of it.
// The server (server/src/sight.ts, what a player is sent) and the GM's "see as" preview (engine.ts) use the same points.

/** The centre, and eight points around it a little inside the token's edge, so a token pressed against a wall is not seen through it. */
export function footprintPoints(t: { x: number; y: number; size?: number }, gridSize: number): { x: number; y: number }[] {
  const pts = [{ x: t.x, y: t.y }]
  const r = 0.35 * Math.max(0.25, t.size ?? 1) * gridSize
  if (!(r > 0)) return pts
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4
    pts.push({ x: t.x + r * Math.cos(a), y: t.y + r * Math.sin(a) })
  }
  return pts
}
