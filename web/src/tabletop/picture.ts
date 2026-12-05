// Large map pictures on weaker graphics cards: a picture wider or taller than the card can hold in one texture is cut into
// pieces that it can hold, drawn side by side. The cutting is worked out here, without the browser, so it can be tested.

export interface Piece { x: number; y: number; w: number; h: number }

/** The largest picture side drawn as one piece: what the card allows, but never more than 8192 pixels. */
export const pieceLimit = (maxTexture: number) => Math.max(1024, Math.min(8192, Math.floor(maxTexture) || 4096))

/** Whether a picture of this size has to be cut. */
export const needsPieces = (w: number, h: number, maxTexture: number) => w > pieceLimit(maxTexture) || h > pieceLimit(maxTexture)

/** The pieces of a picture: a grid of rectangles of at most `size` pixels a side that cover it exactly, row by row. */
export function pieces(w: number, h: number, size: number): Piece[] {
  const s = Math.max(1, Math.floor(size))
  const out: Piece[] = []
  for (let y = 0; y < h; y += s) for (let x = 0; x < w; x += s) out.push({ x, y, w: Math.min(s, w - x), h: Math.min(s, h - y) })
  return out
}

/** The size of a copy of the picture that fits in `limit` pixels a side, keeping its shape (for the darkvision view). */
export function fitInside(w: number, h: number, limit: number): { w: number; h: number } {
  const k = Math.min(1, limit / Math.max(w, h))
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) }
}
