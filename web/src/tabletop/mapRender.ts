import { catalogItem } from './mapObjects'
import { FOE_COLOURS, floorLoops, floorWalls, isFloor, materialAt, objectLight, openingFits, openingLine, TERRAIN_BY_CH, THEMES, type DocObject, type DocOpening, type MapDoc, type MaterialId } from './mapdoc'
import { loopPoints, regionLoops, type Loop } from './outline'

// Draws a map document: the picture the scene will use, and in the editor the parts only the GM sees (secret doors marked, GM labels, lights).
// Canvas 2D. Textures are worked out from the cell's position, so a map looks the same every time it is drawn.

export type MapLayer = 'floor' | 'terrain' | 'walls' | 'objects' | 'lights' | 'labels' | 'creatures'
export interface DrawOpts {
  /** the editor: lights and their reach, secret doors marked, GM labels */
  editor?: boolean
  grid?: boolean
  hidden?: ReadonlySet<MapLayer>
  /** only the cells in this box need drawing (in cells) */
  view?: { x0: number; y0: number; x1: number; y1: number }
  /** called when a picture has loaded and the map should be drawn again */
  onLoad?: () => void
}

const hash = (x: number, y: number, s = 0) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s + 1, 1442695041)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** A colour made lighter (f > 0) or darker (f < 0). */
function tone(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16)
  const ch = (v: number) => Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f))
  return `rgb(${ch((n >> 16) & 255)},${ch((n >> 8) & 255)},${ch(n & 255)})`
}
const toneCache = new Map<string, string>()
const toned = (hex: string, f: number) => { const k = `${hex}${f.toFixed(2)}`; let v = toneCache.get(k); if (!v) { v = tone(hex, f); toneCache.set(k, v) } return v }

const MAT_COLOUR: Record<MaterialId, string> = {
  flagstone: '#8f8a80', tiles: '#9b968d', checker: '#bdb6a6', marble: '#d8d4cc', cobbles: '#7d7a74', bricks: '#8a5a46', planks: '#a47a4a', carpet: '#7e2b33',
  dirt: '#7a6248', rock: '#6f5f4c', moss: '#6b7858', grass: '#5e7f3c', sand: '#cdb486', ice: '#a9c7d8',
}

/** One cell of a material, its top left corner at (X, Y). */
function materialCell(ctx: CanvasRenderingContext2D, m: MaterialId, x: number, y: number, X: number, Y: number, p: number) {
  const base = MAT_COLOUR[m], r = hash(x, y), q = (f: number) => toned(base, f)
  const line = (x1: number, y1: number, x2: number, y2: number) => { ctx.moveTo(X + x1 * p, Y + y1 * p); ctx.lineTo(X + x2 * p, Y + y2 * p) }
  const dots = (n: number, size: number, f: number, salt: number) => {
    ctx.fillStyle = q(f)
    for (let i = 0; i < n; i++) ctx.fillRect(X + hash(x, y, salt + i) * p, Y + hash(x, y, salt + 50 + i) * p, size * p, size * p)
  }
  ctx.fillStyle = q((r - 0.5) * 0.12)
  ctx.fillRect(X, Y, p, p)
  ctx.lineWidth = Math.max(1, p * 0.03)
  switch (m) {
    case 'flagstone': case 'moss': {
      // one or two slabs a cell, split one way or the other
      ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath()
      const at = 0.35 + hash(x, y, 2) * 0.3
      if (r < 0.4) line(0, at, 1, at); else if (r < 0.8) line(at, 0, at, 1)
      ctx.rect(X + 0.5, Y + 0.5, p - 1, p - 1); ctx.stroke()
      if (r > 0.4 && r < 0.6) { ctx.fillStyle = q(-0.08); ctx.fillRect(X + at * p, Y, (1 - at) * p, p) }
      if (m === 'moss') { ctx.fillStyle = 'rgba(70,110,50,0.45)'; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(X + hash(x, y, 9 + i) * p, Y + hash(x, y, 19 + i) * p, p * (0.08 + hash(x, y, 29 + i) * 0.14), 0, 7); ctx.fill() } }
      break
    }
    case 'tiles': ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.strokeRect(X + p * 0.04, Y + p * 0.04, p * 0.92, p * 0.92); break
    case 'checker': ctx.fillStyle = (x + y) % 2 ? '#3d3a36' : q(0.05); ctx.fillRect(X, Y, p, p); break
    case 'marble': {
      if (r < 0.45) { ctx.strokeStyle = 'rgba(120,115,110,0.4)'; ctx.beginPath(); ctx.moveTo(X, Y + hash(x, y, 3) * p); ctx.quadraticCurveTo(X + p * 0.5, Y + hash(x, y, 4) * p, X + p, Y + hash(x, y, 5) * p); ctx.stroke() }
      ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.strokeRect(X + 0.5, Y + 0.5, p - 1, p - 1); break
    }
    case 'cobbles': {
      ctx.fillStyle = q(-0.35); ctx.fillRect(X, Y, p, p)
      for (let i = 0; i < 4; i++) {
        const cx = X + ((i % 2) * 0.5 + 0.25 + (hash(x, y, i) - 0.5) * 0.1) * p, cy = Y + (Math.floor(i / 2) * 0.5 + 0.25 + (hash(x, y, i + 9) - 0.5) * 0.1) * p
        ctx.fillStyle = q((hash(x, y, i + 20) - 0.5) * 0.25); ctx.beginPath(); ctx.ellipse(cx, cy, p * 0.21, p * 0.19, hash(x, y, i + 30) * 3, 0, 7); ctx.fill()
      }
      break
    }
    case 'bricks': {
      ctx.strokeStyle = 'rgba(30,20,15,0.5)'; ctx.beginPath()
      for (let row = 0; row < 3; row++) { line(0, row / 3, 1, row / 3); const off = (row + y * 3) % 2 ? 0.25 : 0.75; line(off, row / 3, off, (row + 1) / 3) }
      ctx.stroke(); break
    }
    case 'planks': {
      ctx.strokeStyle = 'rgba(40,22,8,0.5)'; ctx.beginPath()
      for (let k = 0; k < 3; k++) { line(0, k / 3, 1, k / 3); const j = hash(x, y, k + 7); if (j < 0.35) line(j * 2.5, k / 3, j * 2.5, (k + 1) / 3) }
      ctx.stroke()
      ctx.strokeStyle = 'rgba(40,22,8,0.15)'; ctx.beginPath(); line(0, 0.17 + r * 0.05, 1, 0.16 + r * 0.06); line(0, 0.5 + r * 0.04, 1, 0.51); line(0, 0.84, 1, 0.83 + r * 0.05); ctx.stroke()
      break
    }
    case 'carpet': dots(5, 0.05, 0.12, 3); break
    case 'dirt': dots(7, 0.05, -0.2, 3); dots(4, 0.04, 0.15, 40); break
    case 'sand': dots(8, 0.03, 0.18, 3); if (r < 0.3) { ctx.strokeStyle = 'rgba(120,90,50,0.25)'; ctx.beginPath(); ctx.moveTo(X, Y + p * 0.6); ctx.quadraticCurveTo(X + p * 0.5, Y + p * 0.4, X + p, Y + p * 0.6); ctx.stroke() } break
    case 'rock': {
      for (let i = 0; i < 3; i++) { ctx.fillStyle = q((hash(x, y, i + 3) - 0.5) * 0.3); ctx.beginPath(); ctx.arc(X + hash(x, y, i + 13) * p, Y + hash(x, y, i + 23) * p, p * (0.15 + hash(x, y, i + 33) * 0.2), 0, 7); ctx.fill() }
      break
    }
    case 'grass': {
      ctx.strokeStyle = q(0.18); ctx.beginPath()
      for (let i = 0; i < 6; i++) { const gx = hash(x, y, i) , gy = hash(x, y, i + 9); line(gx, gy, gx + 0.04, gy - 0.12); line(gx + 0.04, gy, gx + 0.1, gy - 0.1) }
      ctx.stroke(); if (r < 0.25) dots(3, 0.04, -0.25, 60); break
    }
    case 'ice': {
      if (r < 0.5) { ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.beginPath(); const a = hash(x, y, 2), b = hash(x, y, 3); line(a, 0, b, 0.5); line(b, 0.5, hash(x, y, 4), 1); ctx.stroke() }
      break
    }
  }
}

/** One cell of terrain over the floor. */
function terrainCell(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, X: number, Y: number, p: number) {
  const blob = (n: number, fill: string, rMin: number, rMax: number, salt: number) => {
    ctx.fillStyle = fill
    for (let i = 0; i < n; i++) { ctx.beginPath(); ctx.arc(X + hash(x, y, salt + i) * p, Y + hash(x, y, salt + 20 + i) * p, p * (rMin + hash(x, y, salt + 40 + i) * (rMax - rMin)), 0, 7); ctx.fill() }
  }
  switch (id) {
    case 'water': case 'deep': {
      ctx.fillStyle = id === 'deep' ? 'rgba(18,58,104,0.85)' : 'rgba(58,122,160,0.55)'; ctx.fillRect(X, Y, p, p)
      ctx.strokeStyle = 'rgba(220,240,255,0.25)'; ctx.lineWidth = Math.max(1, p * 0.03); ctx.beginPath()
      const a = hash(x, y, 1) * 0.6, b = hash(x, y, 2) * 0.7 + 0.15
      ctx.moveTo(X + a * p, Y + b * p); ctx.quadraticCurveTo(X + (a + 0.15) * p, Y + (b - 0.08) * p, X + (a + 0.3) * p, Y + b * p); ctx.stroke()
      break
    }
    case 'mud': ctx.fillStyle = 'rgba(78,58,34,0.7)'; ctx.fillRect(X, Y, p, p); blob(3, 'rgba(40,28,14,0.5)', 0.08, 0.2, 5); break
    case 'rubble': blob(6, 'rgba(70,68,66,0.9)', 0.05, 0.13, 5); blob(4, 'rgba(150,146,140,0.9)', 0.04, 0.09, 50); break
    case 'brush': blob(4, 'rgba(48,92,34,0.85)', 0.14, 0.26, 5); blob(3, 'rgba(84,130,52,0.85)', 0.08, 0.16, 50); break
    case 'web': {
      ctx.strokeStyle = 'rgba(235,235,235,0.6)'; ctx.lineWidth = Math.max(1, p * 0.02); ctx.beginPath()
      const cx = X + p / 2, cy = Y + p / 2
      for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3 + hash(x, y) ; ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * p * 0.6, cy + Math.sin(a) * p * 0.6) }
      for (const rr of [0.18, 0.34]) { ctx.moveTo(cx + rr * p, cy); ctx.arc(cx, cy, rr * p, 0, 7) }
      ctx.stroke(); break
    }
    case 'slick': ctx.fillStyle = 'rgba(200,230,250,0.45)'; ctx.fillRect(X, Y, p, p); ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.beginPath(); ctx.moveTo(X + p * 0.2, Y + p * 0.8); ctx.lineTo(X + p * 0.5, Y + p * 0.5); ctx.stroke(); break
    case 'lava': {
      ctx.fillStyle = '#7a1c0a'; ctx.fillRect(X, Y, p, p); blob(3, 'rgba(255,120,20,0.9)', 0.15, 0.3, 5); blob(2, 'rgba(255,220,90,0.9)', 0.05, 0.12, 50)
      break
    }
    case 'pit': {
      const g = ctx.createRadialGradient(X + p / 2, Y + p / 2, p * 0.1, X + p / 2, Y + p / 2, p * 0.75)
      g.addColorStop(0, '#000'); g.addColorStop(1, '#1b1716'); ctx.fillStyle = g; ctx.fillRect(X, Y, p, p); break
    }
    case 'blood': blob(3, 'rgba(110,10,14,0.75)', 0.06, 0.2, 5); break
  }
}

// ---- objects -------------------------------------------------------------------------------------------------------------------------------

const pictures = new Map<string, HTMLImageElement | 'loading' | 'failed'>()
/** A picture for an object: drawn once it has loaded (`onLoad` asks for the map to be drawn again), and waited for by `loadPictures`. */
function pictureFor(url: string, onLoad?: () => void): HTMLImageElement | null {
  const have = pictures.get(url)
  if (have && have !== 'loading' && have !== 'failed') return have
  if (!have) {
    pictures.set(url, 'loading')
    const img = new Image()
    img.onload = () => { pictures.set(url, img); onLoad?.() }
    img.onerror = () => pictures.set(url, 'failed')
    img.src = url
  }
  return null
}
/** How tall a picture is for its width, once it has loaded (1 until then). */
export const pictureAspect = (url: string) => { const p = pictures.get(url); return p && typeof p !== 'string' ? p.naturalHeight / (p.naturalWidth || 1) : 1 }
/** Every picture a map is drawn with: its objects' and its look's floors and wall. */
const docPictures = (d: MapDoc) => [
  ...d.objects.filter((o) => o.kind === 'image' && o.image).map((o) => o.image!),
  ...Object.values(d.look?.floors ?? {}).map((f) => f!.image), ...(d.look?.wall ? [d.look.wall.image] : []),
]
export const loadPictures = (d: MapDoc) => Promise.all([...new Set(docPictures(d))].map((u) => new Promise<void>((resolve) => {
  if (pictureFor(u, resolve)) resolve(); else if (pictures.get(u) === 'failed') resolve()
  else setTimeout(resolve, 8000)
})))

const WOOD = '#8a5a2b', DARKWOOD = '#5e3b1c', STONE = '#9a9aa2', DARKSTONE = '#6c6c74', METAL = '#5d6169', GOLD = '#d4af37', CLOTH = '#7e2b33', PAPER = '#e8e2d4', LEAF = '#3e6b2c', LEAF2 = '#5c8f3a', BONE = '#e6dfcc'

/** Draws a catalog object filling a box w by h pixels centred on the origin. `u` is a tenth of a cell, for line widths and small parts. */
export function drawShape(ctx: CanvasRenderingContext2D, kind: string, w: number, h: number, u: number) {
  const hw = w / 2, hh = h / 2
  ctx.lineWidth = Math.max(1, u * 0.3); ctx.strokeStyle = 'rgba(0,0,0,0.65)'
  const box = (x: number, y: number, bw: number, bh: number, fill: string, r = u * 0.6) => { ctx.beginPath(); ctx.roundRect(x, y, bw, bh, Math.min(r, bw / 2, bh / 2)); ctx.fillStyle = fill; ctx.fill(); ctx.stroke() }
  const rect = (bw: number, bh: number, fill: string, r?: number) => box(-bw / 2, -bh / 2, bw, bh, fill, r)
  const oval = (x: number, y: number, rx: number, ry: number, fill: string, stroke = true) => { ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.5, rx), Math.max(0.5, ry), 0, 0, 7); ctx.fillStyle = fill; ctx.fill(); if (stroke) ctx.stroke() }
  const seg = (x1: number, y1: number, x2: number, y2: number, style?: string, width?: number) => { ctx.save(); if (style) ctx.strokeStyle = style; if (width) ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.restore() }
  const flame = (x: number, y: number, r: number) => { oval(x, y, r, r, '#e8741f', false); oval(x, y, r * 0.55, r * 0.55, '#ffd24a', false) }
  switch (kind) {
    case 'table': case 'long-table': case 'desk': case 'workbench': {
      rect(w, h, kind === 'desk' ? DARKWOOD : WOOD)
      for (let i = 1; i < 3; i++) seg(-hw + u, -hh + (h * i) / 3, hw - u, -hh + (h * i) / 3, 'rgba(0,0,0,0.25)')
      if (kind === 'desk') { box(hw - w * 0.35, -hh + h * 0.2, w * 0.22, h * 0.35, PAPER, u * 0.2); oval(-hw + w * 0.2, -hh + h * 0.35, u * 0.6, u * 0.6, '#222') }
      if (kind === 'workbench') { rect(w * 0.18, h * 0.3, METAL, u * 0.2) }
      break
    }
    case 'round-table': case 'stool': oval(0, 0, hw, hh, kind === 'stool' ? DARKWOOD : WOOD); oval(0, 0, hw * 0.7, hh * 0.7, 'rgba(0,0,0,0.1)', false); break
    case 'chair': rect(w * 0.9, h * 0.8, WOOD, u * 0.3); box(-hw * 0.9, -hh, w * 0.9, h * 0.25, DARKWOOD, u * 0.2); break
    case 'bench': case 'pews': rect(w, h, WOOD, u * 0.3); if (kind === 'pews') box(-hw, -hh, w, h * 0.3, DARKWOOD, u * 0.2); break
    case 'bed': rect(w, h, '#6d3b3b'); box(-hw + w * 0.12, -hh + h * 0.06, w * 0.76, h * 0.22, PAPER, u * 0.8); box(-hw, -hh + h * 0.4, w, h * 0.6, '#8c4a4a', u * 0.3); break
    case 'bunk': rect(w, h, '#6a6450', u * 1); box(-hw + w * 0.15, -hh + h * 0.05, w * 0.7, h * 0.18, '#8c8670', u * 0.6); break
    case 'bookshelf': case 'shelf': {
      rect(w, h, DARKWOOD, u * 0.2)
      const n = Math.max(3, Math.round(w / (u * 1.2)))
      const cols = ['#7e2b33', '#2f4f7a', '#3f6b3a', '#8a6d2b', '#5a3d6b']
      for (let i = 0; i < n; i++) { ctx.fillStyle = kind === 'shelf' ? (i % 3 ? '#a47a4a' : '#7a7066') : cols[i % cols.length]; ctx.fillRect(-hw + u * 0.4 + (i * (w - u * 0.8)) / n, -hh + h * 0.2, (w - u * 0.8) / n - u * 0.15, h * 0.6) }
      break
    }
    case 'wardrobe': rect(w, h, DARKWOOD, u * 0.3); seg(0, -hh, 0, hh, 'rgba(0,0,0,0.5)'); oval(-u * 0.5, 0, u * 0.25, u * 0.25, GOLD, false); oval(u * 0.5, 0, u * 0.25, u * 0.25, GOLD, false); break
    case 'throne': rect(w, h, GOLD, u * 0.8); box(-hw + w * 0.15, -hh + h * 0.3, w * 0.7, h * 0.6, CLOTH, u * 0.5); box(-hw, -hh, w, h * 0.25, '#b8932a', u * 0.5); break
    case 'counter': rect(w, h, WOOD, u * 0.3); for (let i = 0; i < 4; i++) oval(-hw + w * (0.15 + i * 0.23), 0, u * 0.6, u * 0.6, '#c9a46a'); break
    case 'chest': rect(w, h, '#8a5a2b'); seg(-hw, -h * 0.15, hw, -h * 0.15); rect(w * 0.12, h * 0.3, GOLD, u * 0.2); seg(-hw + w * 0.2, -hh, -hw + w * 0.2, hh, 'rgba(40,30,20,0.8)'); seg(hw - w * 0.2, -hh, hw - w * 0.2, hh, 'rgba(40,30,20,0.8)'); break
    case 'barrel': oval(0, 0, hw, hh, WOOD); ctx.beginPath(); ctx.ellipse(0, 0, hw * 0.7, hh * 0.7, 0, 0, 7); ctx.stroke(); seg(-hw * 0.7, 0, hw * 0.7, 0, 'rgba(0,0,0,0.3)'); break
    case 'crate': rect(w, h, '#a47a4a', u * 0.2); seg(-hw, -hh, hw, hh, 'rgba(60,35,15,0.7)'); seg(hw, -hh, -hw, hh, 'rgba(60,35,15,0.7)'); ctx.strokeRect(-hw + u * 0.6, -hh + u * 0.6, w - u * 1.2, h - u * 1.2); break
    case 'sack': oval(0, h * 0.05, hw, hh * 0.9, '#b59a6b'); oval(0, -hh * 0.75, hw * 0.3, hh * 0.2, '#8f7750'); break
    case 'weapon-rack': rect(w, h * 0.5, DARKWOOD, u * 0.2); for (let i = 0; i < 4; i++) { const x = -hw + w * (0.15 + i * 0.23); seg(x, -hh, x, hh, '#c0c4cc', u * 0.5) } break
    case 'coins': for (let i = 0; i < 14; i++) oval(Math.cos(i * 2.4) * hw * 0.6 * ((i % 4) / 4 + 0.2), Math.sin(i * 2.4) * hh * 0.6 * ((i % 4) / 4 + 0.2), u * 0.9, u * 0.9, i % 3 ? GOLD : '#f0d36a'); break
    case 'torch': box(-w * 0.2, -hh, w * 0.4, h * 0.6, DARKWOOD, u * 0.2); flame(0, -hh * 0.2, Math.min(hw, hh) * 0.6); break
    case 'brazier': oval(0, 0, hw, hh, METAL); oval(0, 0, hw * 0.75, hh * 0.75, '#2a2a2e', false); flame(0, 0, hw * 0.55); break
    case 'candles': oval(0, 0, hw, hh, '#8f7a3a'); for (const [x, y] of [[0, -0.5], [-0.45, 0.3], [0.45, 0.3]]) { oval(x * hw, y * hh, u * 0.6, u * 0.6, '#f4efe0'); oval(x * hw, y * hh, u * 0.3, u * 0.3, '#ffd24a', false) } break
    case 'chandelier': {
      ctx.beginPath(); ctx.ellipse(0, 0, hw * 0.8, hh * 0.8, 0, 0, 7); ctx.strokeStyle = '#8f7a3a'; ctx.lineWidth = u * 0.5; ctx.stroke()
      for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; oval(Math.cos(a) * hw * 0.8, Math.sin(a) * hh * 0.8, u * 0.6, u * 0.6, '#ffd24a', false) }
      oval(0, 0, u * 1.2, u * 1.2, '#8f7a3a'); break
    }
    case 'lantern': rect(w * 0.7, h * 0.7, METAL, u * 0.3); oval(0, 0, w * 0.22, h * 0.22, '#ffd24a', false); break
    case 'fire-pit': case 'campfire': {
      for (let i = 0; i < 9; i++) { const a = (i * Math.PI * 2) / 9; oval(Math.cos(a) * hw * 0.8, Math.sin(a) * hh * 0.8, hw * 0.2, hh * 0.2, DARKSTONE) }
      if (kind === 'campfire') { seg(-hw * 0.5, -hh * 0.3, hw * 0.5, hh * 0.3, DARKWOOD, u * 1.2); seg(-hw * 0.5, hh * 0.3, hw * 0.5, -hh * 0.3, DARKWOOD, u * 1.2) }
      flame(0, 0, Math.min(hw, hh) * 0.45); break
    }
    case 'fireplace': rect(w, h, DARKSTONE, u * 0.2); box(-hw + w * 0.15, -hh + h * 0.3, w * 0.7, h * 0.6, '#1a1412', u * 0.2); flame(0, hh * 0.25, Math.min(w * 0.18, h * 0.25)); break
    case 'altar': rect(w, h, '#b9b4aa'); rect(w * 0.85, h * 0.7, '#cfcac0', u * 0.3); seg(0, -h * 0.25, 0, h * 0.25, '#7a6a2a', u * 0.4); seg(-w * 0.08, -h * 0.05, w * 0.08, -h * 0.05, '#7a6a2a', u * 0.4); break
    case 'statue': oval(0, 0, hw, hh, '#c3c3c8'); ctx.beginPath(); ctx.moveTo(0, -hh * 0.65); ctx.lineTo(hw * 0.5, 0); ctx.lineTo(0, hh * 0.65); ctx.lineTo(-hw * 0.5, 0); ctx.closePath(); ctx.fillStyle = '#8f8f96'; ctx.fill(); ctx.stroke(); break
    case 'sarcophagus': rect(w, h, '#a8a293', u * 0.8); rect(w * 0.75, h * 0.85, '#bcb6a6', u * 0.6); oval(0, -h * 0.3, w * 0.18, w * 0.18, '#a8a293'); seg(0, -h * 0.1, 0, h * 0.35, 'rgba(0,0,0,0.35)'); break
    case 'coffin': ctx.beginPath(); ctx.moveTo(-hw * 0.6, -hh); ctx.lineTo(hw * 0.6, -hh); ctx.lineTo(hw, -hh * 0.5); ctx.lineTo(hw * 0.55, hh); ctx.lineTo(-hw * 0.55, hh); ctx.lineTo(-hw, -hh * 0.5); ctx.closePath(); ctx.fillStyle = DARKWOOD; ctx.fill(); ctx.stroke(); seg(0, -hh * 0.6, 0, hh * 0.2, '#b8a77a', u * 0.4); seg(-hw * 0.3, -hh * 0.35, hw * 0.3, -hh * 0.35, '#b8a77a', u * 0.4); break
    case 'magic-circle': {
      ctx.strokeStyle = 'rgba(180,140,255,0.85)'; ctx.lineWidth = u * 0.4
      for (const k of [1, 0.82]) { ctx.beginPath(); ctx.ellipse(0, 0, hw * k, hh * k, 0, 0, 7); ctx.stroke() }
      ctx.beginPath(); for (let i = 0; i <= 5; i++) { const a = (i * 4 * Math.PI) / 5 - Math.PI / 2; const x = Math.cos(a) * hw * 0.82, y = Math.sin(a) * hh * 0.82; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y) } ctx.stroke()
      break
    }
    case 'crystal': ctx.beginPath(); ctx.moveTo(0, -hh); ctx.lineTo(hw * 0.6, -hh * 0.2); ctx.lineTo(hw * 0.35, hh); ctx.lineTo(-hw * 0.35, hh); ctx.lineTo(-hw * 0.6, -hh * 0.2); ctx.closePath(); ctx.fillStyle = '#7fc6f0'; ctx.fill(); ctx.stroke(); seg(0, -hh, 0, hh, 'rgba(255,255,255,0.6)'); break
    case 'lectern': rect(w, h, DARKWOOD, u * 0.3); box(-w * 0.35, -h * 0.3, w * 0.7, h * 0.55, PAPER, u * 0.1); seg(0, -h * 0.3, 0, h * 0.25, 'rgba(0,0,0,0.4)'); break
    case 'cauldron': oval(0, 0, hw, hh, '#2b2b30'); oval(0, 0, hw * 0.75, hh * 0.75, '#5fa04a', false); oval(hw * 0.2, -hh * 0.2, hw * 0.12, hh * 0.12, '#b5f08f', false); break
    case 'bones': ctx.strokeStyle = BONE; ctx.lineWidth = u * 0.7; ctx.lineCap = 'round'; seg(-hw * 0.6, -hh * 0.4, hw * 0.5, hh * 0.5, BONE, u * 0.7); seg(-hw * 0.5, hh * 0.4, hw * 0.3, -hh * 0.5, BONE, u * 0.7); ctx.strokeStyle = 'rgba(0,0,0,0.6)'; oval(hw * 0.45, -hh * 0.35, w * 0.14, h * 0.13, BONE); break
    case 'skull-pile': for (let i = 0; i < 7; i++) { const a = i * 2.1, k = i === 0 ? 0 : 0.55; oval(Math.cos(a) * hw * k, Math.sin(a) * hh * k, w * 0.17, h * 0.15, BONE); oval(Math.cos(a) * hw * k - u * 0.4, Math.sin(a) * hh * k, u * 0.3, u * 0.3, '#333', false); oval(Math.cos(a) * hw * k + u * 0.4, Math.sin(a) * hh * k, u * 0.3, u * 0.3, '#333', false) } break
    case 'rubble': for (let i = 0; i < 9; i++) oval(Math.cos(i * 2.6) * hw * 0.6 * ((i % 3) / 3 + 0.3), Math.sin(i * 2.6) * hh * 0.6 * ((i % 3) / 3 + 0.3), w * (0.1 + (i % 3) * 0.04), h * (0.1 + (i % 2) * 0.05), i % 2 ? STONE : DARKSTONE); break
    case 'cage': rect(w, h, 'rgba(0,0,0,0.15)', u * 0.2); ctx.strokeStyle = METAL; ctx.lineWidth = u * 0.4; for (let i = 1; i < 6; i++) { seg(-hw + (w * i) / 6, -hh, -hw + (w * i) / 6, hh, METAL, u * 0.35) } ctx.strokeRect(-hw, -hh, w, h); break
    case 'manacles': ctx.lineWidth = u * 0.4; ctx.strokeStyle = METAL; ctx.beginPath(); ctx.arc(-hw * 0.5, 0, hh * 0.6, 0, 7); ctx.moveTo(hw * 0.5 + hh * 0.6, 0); ctx.arc(hw * 0.5, 0, hh * 0.6, 0, 7); ctx.moveTo(-hw * 0.5 + hh * 0.6, 0); ctx.lineTo(hw * 0.5 - hh * 0.6, 0); ctx.stroke(); break
    case 'rack': rect(w, h, DARKWOOD, u * 0.3); seg(-hw * 0.5, -hh * 0.9, -hw * 0.5, hh * 0.9, '#5a4a3a', u * 0.3); seg(hw * 0.5, -hh * 0.9, hw * 0.5, hh * 0.9, '#5a4a3a', u * 0.3); oval(0, -hh * 0.85, w * 0.2, w * 0.2, METAL); oval(0, hh * 0.85, w * 0.2, w * 0.2, METAL); break
    case 'trapdoor': rect(w * 0.9, h * 0.9, WOOD, u * 0.2); for (let i = 1; i < 4; i++) seg(-hw * 0.9 + (w * 0.9 * i) / 4, -hh * 0.9, -hw * 0.9 + (w * 0.9 * i) / 4, hh * 0.9, 'rgba(0,0,0,0.35)'); oval(hw * 0.5, 0, u * 0.6, u * 0.6, METAL); break
    case 'pressure-plate': rect(w * 0.8, h * 0.8, 'rgba(110,105,98,0.9)', u * 0.2); rect(w * 0.6, h * 0.6, 'rgba(130,125,118,0.9)', u * 0.2); break
    case 'spikes': rect(w * 0.9, h * 0.9, '#1d1a18', u * 0.2); for (let i = 0; i < 9; i++) { const x = -hw * 0.6 + (i % 3) * hw * 0.6, y = -hh * 0.6 + Math.floor(i / 3) * hh * 0.6; ctx.beginPath(); ctx.moveTo(x, y - u * 1.2); ctx.lineTo(x + u, y + u); ctx.lineTo(x - u, y + u); ctx.closePath(); ctx.fillStyle = '#a7a9ad'; ctx.fill() } break
    case 'web': {
      ctx.strokeStyle = 'rgba(240,240,240,0.7)'; ctx.lineWidth = Math.max(1, u * 0.15); ctx.beginPath()
      for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * hw, Math.sin(a) * hh) }
      for (const k of [0.3, 0.55, 0.8]) { for (let i = 0; i <= 8; i++) { const a = (i * Math.PI) / 4; const x = Math.cos(a) * hw * k, y = Math.sin(a) * hh * k; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y) } }
      ctx.stroke(); break
    }
    case 'anvil': ctx.beginPath(); ctx.moveTo(-hw, -hh * 0.4); ctx.lineTo(hw * 0.6, -hh * 0.4); ctx.lineTo(hw, 0); ctx.lineTo(hw * 0.6, hh * 0.4); ctx.lineTo(-hw, hh * 0.4); ctx.closePath(); ctx.fillStyle = '#4a4d54'; ctx.fill(); ctx.stroke(); break
    case 'forge': rect(w, h, DARKSTONE, u * 0.3); box(-hw + w * 0.1, -hh + h * 0.2, w * 0.5, h * 0.6, '#3a1a10', u * 0.3); flame(-hw + w * 0.35, 0, Math.min(w * 0.18, h * 0.25)); break
    case 'pillar': oval(0, 0, hw, hh, STONE); oval(-hw * 0.25, -hh * 0.25, hw * 0.35, hh * 0.35, 'rgba(255,255,255,0.25)', false); break
    case 'broken-pillar': oval(0, 0, hw, hh, STONE); seg(-hw * 0.6, -hh * 0.2, hw * 0.4, hh * 0.5, 'rgba(0,0,0,0.5)'); oval(hw * 0.9, hh * 0.7, hw * 0.25, hh * 0.2, DARKSTONE); break
    case 'stairs': { const n = 6; for (let i = 0; i < n; i++) { ctx.fillStyle = `rgba(40,36,44,${0.12 + (i / n) * 0.7})`; ctx.fillRect(-hw, -hh + (i * h) / n, w, h / n); ctx.strokeRect(-hw, -hh + (i * h) / n, w, h / n) } break }
    case 'spiral-stairs': {
      oval(0, 0, hw, hh, '#4a4650')
      for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * hw, Math.sin(a) * hh); ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.stroke() }
      oval(0, 0, hw * 0.2, hh * 0.2, STONE); break
    }
    case 'ladder': seg(-hw * 0.7, -hh, -hw * 0.7, hh, WOOD, u * 0.6); seg(hw * 0.7, -hh, hw * 0.7, hh, WOOD, u * 0.6); for (let i = 1; i < 6; i++) seg(-hw * 0.7, -hh + (h * i) / 6, hw * 0.7, -hh + (h * i) / 6, WOOD, u * 0.4); break
    case 'well': oval(0, 0, hw, hh, STONE); oval(0, 0, hw * 0.65, hh * 0.65, '#1d2c3a'); seg(-hw, 0, hw, 0, DARKWOOD, u * 0.6); break
    case 'fountain': oval(0, 0, hw, hh, STONE); oval(0, 0, hw * 0.82, hh * 0.82, '#3f7fa6'); oval(0, 0, hw * 0.25, hh * 0.25, '#c3c3c8'); ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.beginPath(); ctx.ellipse(0, 0, hw * 0.5, hh * 0.5, 0, 0, 7); ctx.stroke(); break
    case 'bridge': rect(w, h, WOOD, u * 0.2); for (let i = 1; i < 10; i++) seg(-hw, -hh + (h * i) / 10, hw, -hh + (h * i) / 10, 'rgba(40,20,8,0.5)'); seg(-hw, -hh, -hw, hh, DARKWOOD, u * 0.8); seg(hw, -hh, hw, hh, DARKWOOD, u * 0.8); break
    case 'banner': rect(w, h, CLOTH, u * 0.1); seg(-hw, -hh, hw, -hh, GOLD, u * 0.5); break
    case 'tree': case 'pine': {
      ctx.save(); ctx.globalAlpha = 0.92
      if (kind === 'pine') { for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a - 0.35) * hw, Math.sin(a - 0.35) * hh); ctx.lineTo(Math.cos(a + 0.35) * hw, Math.sin(a + 0.35) * hh); ctx.closePath(); ctx.fillStyle = i % 2 ? '#2d5a2f' : '#24492a'; ctx.fill() } }
      else { for (let i = 0; i < 7; i++) { const a = i * 0.9; const k = i ? 0.45 : 0; oval(Math.cos(a) * hw * k, Math.sin(a) * hh * k, hw * 0.6, hh * 0.6, i % 2 ? LEAF : LEAF2, false) } }
      ctx.restore(); oval(0, 0, hw * 0.12, hh * 0.12, '#4a3220', false); break
    }
    case 'bush': for (let i = 0; i < 5; i++) { const a = i * 1.3, k = i ? 0.4 : 0; oval(Math.cos(a) * hw * k, Math.sin(a) * hh * k, hw * 0.55, hh * 0.55, i % 2 ? LEAF : LEAF2) } break
    case 'rock': ctx.beginPath(); ctx.moveTo(-hw, 0); ctx.lineTo(-hw * 0.4, -hh); ctx.lineTo(hw * 0.6, -hh * 0.8); ctx.lineTo(hw, hh * 0.1); ctx.lineTo(hw * 0.3, hh); ctx.lineTo(-hw * 0.7, hh * 0.8); ctx.closePath(); ctx.fillStyle = '#85827c'; ctx.fill(); ctx.stroke(); seg(-hw * 0.3, -hh * 0.5, hw * 0.2, hh * 0.2, 'rgba(255,255,255,0.25)'); break
    case 'boulder': oval(0, 0, hw, hh, '#77746e'); oval(-hw * 0.3, -hh * 0.3, hw * 0.4, hh * 0.3, 'rgba(255,255,255,0.18)', false); seg(-hw * 0.1, -hh * 0.1, hw * 0.5, hh * 0.4, 'rgba(0,0,0,0.3)'); break
    case 'stump': oval(0, 0, hw, hh, '#6b4a2c'); oval(0, 0, hw * 0.75, hh * 0.75, '#b08a5a'); ctx.beginPath(); ctx.ellipse(0, 0, hw * 0.4, hh * 0.4, 0, 0, 7); ctx.stroke(); break
    case 'log': rect(w, h, '#6b4a2c', h / 2); oval(hw - h * 0.4, 0, h * 0.35, h * 0.4, '#b08a5a'); seg(-hw * 0.7, -h * 0.15, hw * 0.4, -h * 0.15, 'rgba(0,0,0,0.3)'); break
    case 'mushrooms': for (let i = 0; i < 5; i++) { const x = Math.cos(i * 2.3) * hw * 0.55, y = Math.sin(i * 2.3) * hh * 0.55; oval(x, y, w * 0.13, h * 0.13, i % 2 ? '#c4553f' : '#9b6cc4'); oval(x - u * 0.3, y - u * 0.3, u * 0.3, u * 0.3, '#f4efe0', false) } break
    case 'stalagmite': oval(0, 0, hw, hh, '#5c5148'); oval(0, 0, hw * 0.55, hh * 0.55, '#7a6c5e'); oval(0, 0, hw * 0.2, hh * 0.2, '#a39482'); break
    case 'flowers': for (let i = 0; i < 8; i++) oval(Math.cos(i * 2.4) * hw * 0.6 * ((i % 3) / 3 + 0.3), Math.sin(i * 2.4) * hh * 0.6 * ((i % 3) / 3 + 0.3), u * 0.8, u * 0.8, ['#e8d34a', '#d9534f', '#f2f2f2', '#9b6cc4'][i % 4], false); break
    case 'tent': ctx.beginPath(); ctx.moveTo(-hw, -hh); ctx.lineTo(hw, -hh); ctx.lineTo(hw, hh); ctx.lineTo(-hw, hh); ctx.closePath(); ctx.fillStyle = '#b8a27a'; ctx.fill(); ctx.stroke(); seg(-hw, -hh, hw, hh, 'rgba(0,0,0,0.25)'); seg(hw, -hh, -hw, hh, 'rgba(0,0,0,0.25)'); seg(0, -hh, 0, hh, 'rgba(60,40,20,0.6)', u * 0.5); break
    case 'cart': rect(w * 0.8, h * 0.75, WOOD, u * 0.3); for (const [x, y] of [[-1, -0.5], [1, -0.5], [-1, 0.5], [1, 0.5]]) box(x * hw * 0.85 - w * 0.08, y * hh * 0.7 - h * 0.12, w * 0.16, h * 0.24, '#3b2a1a', u * 0.2); seg(0, -hh * 0.75, 0, -hh, DARKWOOD, u * 0.6); break
    case 'hay': rect(w, h, '#d8b860', u * 0.5); for (let i = 1; i < 4; i++) seg(-hw, -hh + (h * i) / 4, hw, -hh + (h * i) / 4, 'rgba(120,90,30,0.4)'); break
    case 'trough': rect(w, h, WOOD, u * 0.3); rect(w * 0.85, h * 0.6, '#3f7fa6', u * 0.2); break
    case 'boat': ctx.beginPath(); ctx.moveTo(0, -hh); ctx.quadraticCurveTo(hw * 1.1, -hh * 0.3, hw * 0.8, hh); ctx.lineTo(-hw * 0.8, hh); ctx.quadraticCurveTo(-hw * 1.1, -hh * 0.3, 0, -hh); ctx.fillStyle = WOOD; ctx.fill(); ctx.stroke(); seg(-hw * 0.7, 0, hw * 0.7, 0, DARKWOOD, u * 0.5); seg(-hw * 0.7, hh * 0.5, hw * 0.7, hh * 0.5, DARKWOOD, u * 0.5); break
    case 'rug': case 'runner': rect(w, h, '#8e2f3a', u * 0.4); ctx.strokeStyle = '#e6c27a'; ctx.lineWidth = u * 0.4; ctx.strokeRect(-hw + u * 1.2, -hh + u * 1.2, w - u * 2.4, h - u * 2.4); if (kind === 'rug') { ctx.beginPath(); ctx.ellipse(0, 0, w * 0.2, h * 0.2, 0, 0, 7); ctx.stroke() } break
    case 'round-rug': oval(0, 0, hw, hh, '#2f4f7a'); ctx.strokeStyle = '#e6c27a'; ctx.lineWidth = u * 0.4; ctx.beginPath(); ctx.ellipse(0, 0, hw * 0.8, hh * 0.8, 0, 0, 7); ctx.stroke(); break
    case 'blood': ctx.fillStyle = 'rgba(110,10,14,0.85)'; ctx.beginPath(); ctx.ellipse(0, 0, hw * 0.8, hh * 0.7, 0.3, 0, 7); ctx.fill(); oval(hw * 0.7, -hh * 0.5, hw * 0.15, hh * 0.15, 'rgba(110,10,14,0.85)', false); oval(-hw * 0.75, hh * 0.6, hw * 0.1, hh * 0.1, 'rgba(110,10,14,0.85)', false); break
    case 'puddle': ctx.fillStyle = 'rgba(70,120,150,0.55)'; ctx.beginPath(); ctx.ellipse(0, 0, hw, hh * 0.8, 0.2, 0, 7); ctx.fill(); oval(-hw * 0.3, -hh * 0.2, hw * 0.3, hh * 0.15, 'rgba(255,255,255,0.18)', false); break
    case 'grate': rect(w * 0.85, h * 0.85, '#1b1c1f', u * 0.2); for (let i = 1; i < 5; i++) seg(-hw * 0.85 + (w * 0.85 * i) / 5, -hh * 0.85, -hw * 0.85 + (w * 0.85 * i) / 5, hh * 0.85, METAL, u * 0.4); break
    default: rect(w, h, '#888')
  }
}

export function drawObject(ctx: CanvasRenderingContext2D, o: DocObject, px: number, onLoad?: () => void) {
  ctx.save()
  ctx.translate(o.x * px, o.y * px)
  ctx.rotate((o.rot * Math.PI) / 180)
  if (o.flip) ctx.scale(-1, 1)
  const w = o.w * px, h = o.h * px
  if (o.kind === 'image' && o.image) {
    const img = pictureFor(o.image, onLoad)
    if (img) {
      // fitted inside its box, keeping the picture's own shape
      const k = Math.min(w / img.naturalWidth, h / img.naturalHeight), iw = img.naturalWidth * k, ih = img.naturalHeight * k
      ctx.drawImage(img, -iw / 2, -ih / 2, iw, ih)
    }
  } else {
    const floorish = (o.layer ?? catalogItem(o.kind)?.layer) === 'floor'
    if (!floorish) { ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = px * 0.12; ctx.shadowOffsetX = px * 0.04; ctx.shadowOffsetY = px * 0.06 }
    drawShape(ctx, o.kind, w, h, px / 10)
  }
  ctx.restore()
}

/** A small picture of a catalog object, for the palette. */
const thumbs = new Map<string, string>()
export function catalogThumb(kind: string, size = 44): string {
  const k = `${kind}:${size}`
  const have = thumbs.get(k)
  if (have) return have
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d')!
  const it = catalogItem(kind)
  const big = Math.max(it?.w ?? 1, it?.h ?? 1)
  const cell = (size * 0.86) / big
  ctx.translate(size / 2, size / 2)
  drawShape(ctx, kind, (it?.w ?? 1) * cell, (it?.h ?? 1) * cell, Math.max(cell, size * 0.4) / 10)
  const url = c.toDataURL()
  thumbs.set(k, url)
  return url
}

// ---- walls and openings ------------------------------------------------------------------------------------------------------------------

/** the cells round a cell, the four beside it first */
const NEAR = [[0, -1], [1, 0], [0, 1], [-1, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]]

const paths = new WeakMap<Loop[], Map<number, Path2D>>()
/** Loops as a path to fill or clip with, made once for each size of cell. */
function pathOf(loops: Loop[], px: number) {
  let m = paths.get(loops)
  if (!m) paths.set(loops, (m = new Map()))
  let p = m.get(px)
  if (!p) {
    p = new Path2D()
    for (const l of loops) {
      loopPoints(l).forEach((q, i) => (i ? p!.lineTo(q.x * px, q.y * px) : p!.moveTo(q.x * px, q.y * px)))
      p.closePath()
    }
    m.set(px, p)
  }
  return p
}

const terrainCache = new WeakMap<string[], { floor: string[]; loops: Map<string, Loop[]> }>()
/** Each kind of terrain on a map with cut or smooth edges as smooth areas (on the floor, or anywhere outdoors). */
function terrainLoops(d: MapDoc): Map<string, Loop[]> {
  const c = terrainCache.get(d.terrain)
  if (c && c.floor === d.floor) return c.loops
  const outdoor = THEMES[d.theme].outdoor, kinds = new Set(d.terrain.join('').replace(/\./g, ''))
  const loops = new Map<string, Loop[]>()
  for (const ch of kinds) loops.set(ch, regionLoops(d.cols, d.rows, (x, y) => d.terrain[y][x] === ch && (outdoor || d.floor[y][x] !== '0'), 'smooth'))
  terrainCache.set(d.terrain, { floor: d.floor, loops })
  return loops
}

/** The edge of an area of terrain: colour and width (in cells), drawn in order. */
const TERRAIN_RIM: Partial<Record<string, [string, number][]>> = {
  water: [['rgba(210,235,250,0.35)', 0.07]],
  deep: [['rgba(110,170,215,0.45)', 0.08]],
  lava: [['rgba(255,140,30,0.35)', 0.3], ['rgba(255,215,110,0.7)', 0.06]],
  pit: [['rgba(0,0,0,0.55)', 0.16]],
  slick: [['rgba(235,248,255,0.4)', 0.05]],
  mud: [['rgba(50,34,16,0.35)', 0.08]],
}

function wallPath(ctx: CanvasRenderingContext2D, d: MapDoc, px: number, rough: boolean) {
  ctx.beginPath()
  // cut or smooth edges: each wall one line, so its corners are joined
  if (d.edges && !THEMES[d.theme].outdoor) for (const l of floorLoops(d)) for (const p of l.pieces) {
    if (p.opening) continue
    p.pts.forEach((q, i) => (i ? ctx.lineTo(q.x * px, q.y * px) : ctx.moveTo(q.x * px, q.y * px)))
    if (l.closed) ctx.closePath()
  }
  else for (const w of floorWalls(d)) {
    const x1 = w.x1 * px, y1 = w.y1 * px, x2 = w.x2 * px, y2 = w.y2 * px
    ctx.moveTo(x1, y1)
    if (rough) {
      // a cave wall wanders a little either side of the cell edge
      const n = Math.max(1, Math.round(Math.hypot(w.x2 - w.x1, w.y2 - w.y1) * 2)), horiz = w.y1 === w.y2
      for (let i = 1; i < n; i++) {
        const t = i / n, j = (hash(Math.round(w.x1 * 2 + (w.x2 - w.x1) * 2 * t), Math.round(w.y1 * 2 + (w.y2 - w.y1) * 2 * t), 77) - 0.5) * px * 0.22
        ctx.lineTo(x1 + (x2 - x1) * t + (horiz ? 0 : j), y1 + (y2 - y1) * t + (horiz ? j : 0))
      }
    }
    ctx.lineTo(x2, y2)
  }
  for (const w of d.walls) if (w.kind === 'wall') { ctx.moveTo(w.x1 * px, w.y1 * px); ctx.lineTo(w.x2 * px, w.y2 * px) }
}

/** A floor picture as a fill: `cells` cells wide for cells `px` wide; null until it has loaded. */
function lookPattern(ctx: CanvasRenderingContext2D, f: { image: string; cells: number } | undefined, px: number, onLoad?: () => void): CanvasPattern | null {
  const img = f ? pictureFor(f.image, onLoad) : null
  if (!img || !img.naturalWidth) return null
  const pat = ctx.createPattern(img, 'repeat')
  pat?.setTransform(new DOMMatrix().scale((f!.cells * px) / img.naturalWidth))
  return pat
}

/** Walls drawn with a strip picture: along each wall, repeated, the middle of the strip on the wall's line. A strip has a top side (a cliff's
 * high ground); along the edge of a floor it is turned so that side is away from the floor. Each piece runs on a little past its ends so
 * that corners close. */
function drawStrips(ctx: CanvasRenderingContext2D, d: MapDoc, px: number, img: HTMLImageElement, w: { cells: number; thick: number }) {
  const pat = ctx.createPattern(img, 'repeat-x')
  if (!pat || !img.naturalWidth) return
  const scale = (w.cells * px) / img.naturalWidth, h = img.naturalHeight * scale, ext = Math.min(h * 0.18, px * 0.2)
  const piece = (x1: number, y1: number, x2: number, y2: number, flip: boolean) => {
    const len = Math.hypot(x2 - x1, y2 - y1) * px
    ctx.save()
    ctx.translate(x1 * px, y1 * px)
    ctx.rotate(Math.atan2(y2 - y1, x2 - x1))
    if (flip) ctx.scale(1, -1)
    pat.setTransform(new DOMMatrix().translate(-ext, -h / 2).scale(scale))
    ctx.fillStyle = pat
    ctx.fillRect(-ext, -h / 2, len + ext * 2, h)
    ctx.restore()
  }
  for (const s of floorWalls(d)) {
    // which side of this wall the floor is on: below a wall that runs across, left of one that runs down; the outline of cut or smooth edges
    // always has the floor on its right, which is below a wall walked from left to right
    const floorAfter = d.edges ? true : s.y1 === s.y2 ? isFloor(d, Math.floor(s.x1), s.y1) : isFloor(d, s.x1 - 1, Math.floor(s.y1))
    piece(s.x1, s.y1, s.x2, s.y2, !floorAfter)
  }
  for (const l of d.walls) if (l.kind === 'wall') piece(l.x1, l.y1, l.x2, l.y2, false)
}

function drawOpening(ctx: CanvasRenderingContext2D, d: MapDoc, o: DocOpening, px: number, editor: boolean) {
  const t = THEMES[d.theme], l = openingLine(o)
  const x1 = l.x1 * px, y1 = l.y1 * px, x2 = l.x2 * px, y2 = l.y2 * px, len = Math.hypot(x2 - x1, y2 - y1), th = Math.max(3, px * 0.18)
  ctx.save()
  ctx.translate(x1, y1)
  ctx.rotate(Math.atan2(y2 - y1, x2 - x1))
  const jamb = () => { ctx.fillStyle = t.wall; ctx.fillRect(-th * 0.6, -th * 0.8, th * 1.2, th * 1.6); ctx.fillRect(len - th * 0.6, -th * 0.8, th * 1.2, th * 1.6) }
  const slab = (a: number, b: number) => {
    ctx.fillStyle = '#9b6a35'; ctx.strokeStyle = '#2a1a0c'; ctx.lineWidth = Math.max(1, px * 0.03)
    ctx.beginPath(); ctx.roundRect(a, -th * 0.55, b - a, th * 1.1, px * 0.03); ctx.fill(); ctx.stroke()
    ctx.strokeStyle = 'rgba(42,26,12,0.5)'; ctx.beginPath()
    for (let k = a + px * 0.25; k < b - px * 0.1; k += px * 0.25) { ctx.moveTo(k, -th * 0.5); ctx.lineTo(k, th * 0.5) }
    ctx.stroke()
  }
  switch (o.kind) {
    case 'door': slab(th * 0.6, len - th * 0.6); jamb(); break
    case 'double': slab(th * 0.6, len / 2 - 1); slab(len / 2 + 1, len - th * 0.6); jamb(); break
    case 'secret': {
      ctx.strokeStyle = t.wall; ctx.lineWidth = th; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, 0); ctx.stroke()
      if (editor) { ctx.setLineDash([px * 0.12, px * 0.08]); ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = Math.max(1.5, px * 0.05); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, 0); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = '#ffd23f'; ctx.font = `bold ${Math.max(9, px * 0.3)}px sans-serif`; ctx.textAlign = 'center'; ctx.fillText('S', len / 2, -th) }
      break
    }
    case 'window': {
      ctx.strokeStyle = t.wall; ctx.lineWidth = th; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, 0); ctx.stroke()
      ctx.strokeStyle = '#9fd6ee'; ctx.lineWidth = Math.max(2, th * 0.4); ctx.beginPath(); ctx.moveTo(th, 0); ctx.lineTo(len - th, 0); ctx.stroke(); break
    }
    case 'arch': jamb(); ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(th * 0.6, -th * 0.5, len - th * 1.2, th); break
    case 'portcullis': case 'bars': {
      jamb(); ctx.strokeStyle = o.kind === 'portcullis' ? '#3c3f45' : '#5d6169'; ctx.lineWidth = Math.max(1.5, px * 0.05)
      ctx.beginPath(); ctx.moveTo(th * 0.6, 0); ctx.lineTo(len - th * 0.6, 0)
      for (let k = th; k < len - th * 0.5; k += px * 0.16) { ctx.moveTo(k, -th * 0.5); ctx.lineTo(k, th * 0.5) }
      ctx.stroke(); break
    }
  }
  ctx.restore()
}

// ---- the whole map ----------------------------------------------------------------------------------------------------------------------

/** Paints the map into a canvas context for cells `px` wide, from the top left of the map. */
export function drawMap(ctx: CanvasRenderingContext2D, d: MapDoc, px: number, opts: DrawOpts = {}) {
  const t = THEMES[d.theme], hide = opts.hidden ?? new Set<MapLayer>()
  const v = opts.view ?? { x0: 0, y0: 0, x1: d.cols, y1: d.rows }
  const cx0 = Math.max(0, Math.floor(v.x0)), cy0 = Math.max(0, Math.floor(v.y0)), cx1 = Math.min(d.cols, Math.ceil(v.x1)), cy1 = Math.min(d.rows, Math.ceil(v.y1))
  ctx.fillStyle = t.bg
  ctx.fillRect(cx0 * px, cy0 * px, (cx1 - cx0) * px, (cy1 - cy0) * px)
  // cut or smooth edges: the floor is drawn a cell beyond its squares and clipped to its outline, which cuts some squares and reaches into others
  const shaped = !!d.edges && !t.outdoor
  const clip = shaped ? pathOf(floorLoops(d), px) : null
  const materialHere = (x: number, y: number): MaterialId | null => {
    const m = materialAt(d, x, y)
    if (m || !shaped) return m
    for (const [dx, dy] of NEAR) { const n = materialAt(d, x + dx, y + dy); if (n) return n }
    return null
  }

  if (!hide.has('floor')) {
    if (clip) { ctx.save(); ctx.clip(clip) }
    // a material the look has a picture for is filled with it, repeated from the map's top left so it runs on from cell to cell; the
    // others (and all of them until the pictures have loaded) are drawn as Chronicle draws them
    const fills = new Map<MaterialId, CanvasPattern | null>()
    const fillOf = (m: MaterialId) => {
      if (!fills.has(m)) fills.set(m, lookPattern(ctx, d.look?.floors[m], px, opts.onLoad))
      return fills.get(m)!
    }
    const areas = new Map<CanvasPattern, Path2D>()
    for (let y = cy0; y < cy1; y++) for (let x = cx0; x < cx1; x++) {
      const m = materialHere(x, y)
      if (!m) continue
      const f = fillOf(m)
      if (!f) { materialCell(ctx, m, x, y, x * px, y * px, px); continue }
      let a = areas.get(f)
      if (!a) areas.set(f, (a = new Path2D()))
      a.rect(x * px, y * px, px, px)
    }
    for (const [f, a] of areas) { ctx.fillStyle = f; ctx.fill(a) }
    if (opts.grid !== false) {
      ctx.strokeStyle = 'rgba(0,0,0,0.16)'; ctx.lineWidth = 1; ctx.beginPath()
      for (let y = cy0; y < cy1; y++) for (let x = cx0; x < cx1; x++) if (materialHere(x, y)) ctx.rect(x * px + 0.5, y * px + 0.5, px, px)
      ctx.stroke()
    }
    if (clip) ctx.restore()
  }
  if (!hide.has('terrain')) {
    if (d.edges) {
      // each kind of terrain as one smooth area, with an edge of its own: a shore, a glow of lava, the lip of a pit
      if (clip) { ctx.save(); ctx.clip(clip) }
      for (const [ch, loops] of terrainLoops(d)) {
        const tr = TERRAIN_BY_CH.get(ch)
        if (!tr) continue
        const area = pathOf(loops, px)
        ctx.save(); ctx.clip(area)
        for (let y = cy0; y < cy1; y++) for (let x = cx0; x < cx1; x++) {
          if (d.terrain[y][x] === ch || NEAR.some(([dx, dy]) => d.terrain[y + dy]?.[x + dx] === ch)) terrainCell(ctx, tr.id, x, y, x * px, y * px, px)
        }
        ctx.restore()
        const rim = TERRAIN_RIM[tr.id]
        if (rim) for (const [colour, w] of rim) { ctx.strokeStyle = colour; ctx.lineWidth = Math.max(1, px * w); ctx.stroke(area) }
      }
      if (clip) ctx.restore()
    } else for (let y = cy0; y < cy1; y++) for (let x = cx0; x < cx1; x++) {
      const tr = TERRAIN_BY_CH.get(d.terrain[y][x])
      if (tr) terrainCell(ctx, tr.id, x, y, x * px, y * px, px)
    }
  }
  const visible = (o: DocObject) => { const r = Math.max(o.w, o.h); return o.x + r > v.x0 && o.x - r < v.x1 && o.y + r > v.y0 && o.y - r < v.y1 }
  const layerOf = (o: DocObject) => o.layer ?? catalogItem(o.kind)?.layer ?? 'object'
  if (!hide.has('objects')) for (const o of d.objects) if (layerOf(o) === 'floor' && visible(o)) drawObject(ctx, o, px, opts.onLoad)

  if (!hide.has('walls')) {
    const wallW = Math.max(3, px * 0.18)
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'
    if (clip) {
      // the floor darkens towards the walls, so rooms have depth
      ctx.save(); ctx.clip(clip); wallPath(ctx, d, px, false)
      for (const [a, w] of [[0.07, 1.1], [0.08, 0.65], [0.1, 0.35]]) { ctx.strokeStyle = `rgba(0,0,0,${a})`; ctx.lineWidth = px * w; ctx.stroke() }
      ctx.restore()
    }
    // a soft shadow cast onto the floor, then the wall, then a lighter top edge
    const strip = d.look?.wall ? pictureFor(d.look.wall.image, opts.onLoad) : null
    if (strip && d.look?.wall) {
      // the look's wall: its strip repeated along each wall, with a soft shadow on the floor under it
      ctx.save(); wallPath(ctx, d, px, false); ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = wallW * 2.2; ctx.stroke(); ctx.restore()
      drawStrips(ctx, d, px, strip, d.look.wall)
    } else {
      wallPath(ctx, d, px, t.rough)
      ctx.save(); ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = wallW * 2.6; ctx.stroke(); ctx.restore()
      ctx.strokeStyle = t.wall; ctx.lineWidth = wallW; ctx.stroke()
      ctx.strokeStyle = t.edge; ctx.lineWidth = Math.max(1, wallW * 0.25); ctx.stroke()
    }
    for (const w of d.walls) {
      if (w.kind === 'wall') continue
      ctx.beginPath(); ctx.moveTo(w.x1 * px, w.y1 * px); ctx.lineTo(w.x2 * px, w.y2 * px)
      if (w.kind === 'low') { ctx.strokeStyle = t.wall; ctx.lineWidth = wallW * 0.7; ctx.stroke(); ctx.strokeStyle = t.edge; ctx.setLineDash([px * 0.2, px * 0.1]); ctx.lineWidth = wallW * 0.3; ctx.stroke(); ctx.setLineDash([]) }
      else { ctx.strokeStyle = '#2b3a44'; ctx.lineWidth = wallW * 0.6; ctx.stroke(); ctx.strokeStyle = '#a8dcf0'; ctx.lineWidth = wallW * 0.3; ctx.stroke() }
    }
    for (const o of d.openings) if (openingFits(d, o)) drawOpening(ctx, d, o, px, !!opts.editor)
  }
  if (!hide.has('objects')) {
    for (const o of d.objects) if (layerOf(o) === 'object' && visible(o)) drawObject(ctx, o, px, opts.onLoad)
    for (const o of d.objects) if (layerOf(o) === 'top' && visible(o)) drawObject(ctx, o, px, opts.onLoad)
  }
  if (!hide.has('labels')) {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    for (const l of d.labels) {
      if (l.gm && !opts.editor) continue
      ctx.font = `bold ${Math.max(8, l.size * px)}px Georgia, serif`
      ctx.lineWidth = Math.max(2, l.size * px * 0.16); ctx.strokeStyle = l.gm ? 'rgba(40,30,0,0.9)' : 'rgba(0,0,0,0.85)'; ctx.strokeText(l.text, l.x * px, l.y * px)
      ctx.fillStyle = l.gm ? '#ffd23f' : '#f4ecd8'; ctx.fillText(l.text, l.x * px, l.y * px)
    }
  }
  // creatures waiting for a fight: only in the editor, a coloured disc by what they do, with their initials
  if (opts.editor && !hide.has('creatures')) {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    for (const f of d.foes) {
      const r = f.size * px * 0.42
      ctx.beginPath(); ctx.arc(f.x * px, f.y * px, r, 0, Math.PI * 2)
      ctx.fillStyle = FOE_COLOURS[f.role] ?? '#c0392b'; ctx.fill()
      ctx.lineWidth = Math.max(1.5, px * 0.05); ctx.strokeStyle = f.role === 'boss' ? '#ffd23f' : '#1a0a0a'; ctx.stroke()
      const initials = f.name.split(/[\s-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('')
      ctx.font = `bold ${Math.max(7, r * 0.8)}px system-ui, sans-serif`; ctx.fillStyle = '#fff'; ctx.fillText(initials, f.x * px, f.y * px)
    }
  }
  if (opts.editor && !hide.has('lights')) {
    const glow = (x: number, y: number, radius: number, color: string, own: boolean) => {
      ctx.beginPath(); ctx.arc(x * px, y * px, radius * px, 0, Math.PI * 2); ctx.fillStyle = `${color}1c`; ctx.fill()
      ctx.strokeStyle = `${color}99`; ctx.setLineDash([4, 4]); ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([])
      if (own) { ctx.beginPath(); ctx.arc(x * px, y * px, Math.max(4, px * 0.2), 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = '#000'; ctx.stroke() }
    }
    for (const l of d.lights) glow(l.x, l.y, l.radius, l.color, true)
    for (const o of d.objects) { const g = objectLight(o); if (g) glow(o.x, o.y, g.radius, g.color, false) }
  }
}

/** The map as the picture a scene uses, with cells `px` wide (WebP where the browser can, which keeps big maps small). */
export async function mapPicture(d: MapDoc, px: number): Promise<Blob> {
  await loadPictures(d)
  const c = document.createElement('canvas')
  c.width = d.cols * px; c.height = d.rows * px
  drawMap(c.getContext('2d')!, d, px)
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture could not be made.'))), 'image/webp', 0.9))
}

