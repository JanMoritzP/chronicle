import { Color, MeshSimple, Texture } from 'pixi.js'
import type { Pt } from './grid'

// The pictures the table's effects are made of, painted once in the browser and kept: soft light, glow, clouds, beams of light,
// patterns for spell areas, and the colour of the light at each time of day. Nothing here is sent anywhere.

const cache = new Map<string, Texture>()
function painted(key: string, size: number, paint: (ctx: CanvasRenderingContext2D, size: number) => void, h = size): Texture {
  let t = cache.get(key)
  if (!t) {
    const c = document.createElement('canvas')
    c.width = size; c.height = h
    paint(c.getContext('2d')!, size)
    t = Texture.from(c)
    cache.set(key, t)
  }
  return t
}

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a || 1))); return t * t * (3 - 2 * t) }

/** A white disc whose strength falls off from the middle as `f` says (0 in the middle, 1 at the edge). */
function radial(key: string, f: (t: number) => number, size = 256) {
  return painted(key, size, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2)
    for (let i = 0; i <= 24; i++) { const t = i / 24; g.addColorStop(t, `rgba(255,255,255,${Math.max(0, Math.min(1, f(t))).toFixed(3)})`) }
    ctx.fillStyle = g
    ctx.fillRect(0, 0, s, s)
  })
}

/** How much light there is from the middle of a light to the end of its dim light: full in the bright part, half in the dim part, fading out at the end. */
const DIM = 0.55
export function lightTexture(brightShare: number) {
  const b = Math.round(Math.max(0, Math.min(1, brightShare)) * 20) / 20
  return radial(`light:${b}`, (t) => {
    if (b >= 0.99) return 1 - smooth(0.7, 1, t)
    if (t <= b) return 1 - (1 - DIM) * smooth(b * 0.55, b, t)
    return DIM * Math.pow(1 - smooth(b, 1, t), 1.4)
  })
}
/** A halo around a light, strongest in the middle. */
export const glowTexture = () => radial('glow', (t) => Math.exp(-t * t * 5) * (1 - t))
/** Even all the way, with a soft edge: darkvision, and shadows under tokens. */
export const flatTexture = () => radial('flat', (t) => 1 - smooth(0.82, 1, t))
export const blobTexture = () => radial('blob', (t) => Math.pow(1 - smooth(0, 1, t), 1.6))
/** Clear in the middle, dark at the corners of the screen. */
export const vignetteTexture = () => radial('vignette', (t) => 0.85 * smooth(0.45, 1, t), 128)

/** A beam of light through a window: bright where it comes in, gone further on, with a few brighter streaks. */
export function shaftTexture() {
  return painted('shaft', 64, (ctx, s) => {
    const img = ctx.createImageData(s, s)
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const u = x / (s - 1), v = y / (s - 1)
      const streak = 0.65 + 0.35 * Math.sin(u * 23.0 + Math.sin(u * 7) * 2) * Math.sin(u * 11.0 + 1.3)
      const a = Math.pow(1 - v, 1.6) * smooth(0, 0.18, u) * smooth(0, 0.18, 1 - u) * streak
      const i = (y * s + x) * 4
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255
      img.data[i + 3] = Math.round(255 * Math.max(0, Math.min(1, a)))
    }
    ctx.putImageData(img, 0, 0)
  })
}

/** Value noise that wraps at its edges, so a picture made from it tiles without a seam. */
function noise(size: number, octaves: number, seed: number): Float32Array {
  const out = new Float32Array(size * size)
  let amp = 1, total = 0
  let rnd = seed
  const next = () => { rnd = (rnd * 16807) % 2147483647; return rnd / 2147483647 }
  for (let o = 0; o < octaves; o++) {
    const cells = 4 << o
    const grid = Array.from({ length: cells * cells }, next)
    const at = (x: number, y: number) => grid[((y % cells) + cells) % cells * cells + (((x % cells) + cells) % cells)]
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells, fy = (y / size) * cells
      const x0 = Math.floor(fx), y0 = Math.floor(fy)
      const tx = smooth(0, 1, fx - x0), ty = smooth(0, 1, fy - y0)
      const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx
      const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx
      out[y * size + x] += (a + (b - a) * ty) * amp
    }
    total += amp
    amp *= 0.5
  }
  for (let i = 0; i < out.length; i++) out[i] /= total
  return out
}

/** A round cloud of fog or magical darkness, thick in the middle and ragged at the edge. */
export function cloudTexture(kind: 'fog' | 'darkness', layer: 0 | 1 = 0) {
  return painted(`cloud:${kind}:${layer}`, 256, (ctx, s) => {
    const n = noise(s, 5, layer ? 9871 : 4211)
    const img = ctx.createImageData(s, s)
    const [r, g, b] = kind === 'fog' ? [222, 226, 232] : [10, 6, 16]
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const dx = x / s - 0.5, dy = y / s - 0.5, t = Math.hypot(dx, dy) * 2
      const v = n[y * s + x]
      const edge = 1 - smooth(0.55 + v * 0.3, 1, t)
      const body = kind === 'fog' ? 0.55 + 0.6 * v : 0.8 + 0.35 * v
      const i = (y * s + x) * 4
      const shade = kind === 'fog' ? 0.85 + 0.3 * v : 1 + v * 2
      img.data[i] = Math.min(255, r * shade); img.data[i + 1] = Math.min(255, g * shade); img.data[i + 2] = Math.min(255, b * shade + (kind === 'darkness' ? v * 30 : 0))
      img.data[i + 3] = Math.round(255 * Math.max(0, Math.min(1, edge * body)))
    }
    ctx.putImageData(img, 0, 0)
  })
}

/** Banks of fog rolling across the screen: soft, wide and seamless. */
export function bankTexture() {
  return painted('bank', 256, (ctx, s) => {
    const n = noise(s, 4, 777)
    const img = ctx.createImageData(s, s)
    for (let i = 0; i < s * s; i++) {
      img.data[i * 4] = 226; img.data[i * 4 + 1] = 230; img.data[i * 4 + 2] = 236
      img.data[i * 4 + 3] = Math.round(255 * smooth(0.35, 0.85, n[i]))
    }
    ctx.putImageData(img, 0, 0)
  })
}

/** Fresh snow lying on the ground: a fine white dusting, seamless. */
export function snowTexture() {
  return painted('snowfall', 256, (ctx, s) => {
    const n = noise(s, 5, 31337)
    const img = ctx.createImageData(s, s)
    for (let i = 0; i < s * s; i++) {
      img.data[i * 4] = img.data[i * 4 + 1] = 250; img.data[i * 4 + 2] = 255
      img.data[i * 4 + 3] = Math.round(255 * smooth(0.42, 0.75, n[i]) * (0.7 + 0.3 * Math.random()))
    }
    ctx.putImageData(img, 0, 0)
  })
}

/** What a spell area looks like inside, from its colour: warm colours burn, greens bubble, blues freeze, purples carry runes, yellows crackle. */
export type Element = 'fire' | 'storm' | 'acid' | 'frost' | 'arcane' | 'plain'
export function elementOf(color: number): Element {
  const r = ((color >> 16) & 255) / 255, g = ((color >> 8) & 255) / 255, b = (color & 255) / 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  if (max === 0 || d / max < 0.25) return 'plain'
  const h = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60
  return h < 42 || h >= 335 ? 'fire' : h < 70 ? 'storm' : h < 165 ? 'acid' : h < 255 ? 'frost' : 'arcane'
}

/** The inside of a spell area as a seamless white picture, coloured by the area's own colour where it is used. */
export function patternTexture(kind: Element) {
  return painted(`pattern:${kind}`, 128, (ctx, s) => {
    const n = noise(s, 4, kind.length * 1013 + 7)
    const img = ctx.createImageData(s, s)
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const v = n[y * s + x]
      const a = kind === 'fire' ? smooth(0.42, 0.72, v) : kind === 'frost' ? 0.25 + 0.5 * smooth(0.45, 0.6, v) : kind === 'acid' ? 0.3 + 0.4 * v : 0.2 + 0.5 * v
      const i = (y * s + x) * 4
      const light = kind === 'fire' ? 200 + 55 * v : 230
      img.data[i] = img.data[i + 1] = img.data[i + 2] = light
      img.data[i + 3] = Math.round(255 * a)
    }
    ctx.putImageData(img, 0, 0)
    // marks drawn three times over the edges so the picture still tiles
    const each = (draw: (ox: number, oy: number) => void) => { for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) draw(ox, oy) }
    let seed = 99
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    if (kind === 'frost') {
      ctx.lineWidth = 1.2
      for (let i = 0; i < 7; i++) {
        const x = rnd() * s, y = rnd() * s, l = 6 + rnd() * 12
        each((ox, oy) => { for (let k = 0; k < 3; k++) { const a = (k * Math.PI) / 3; ctx.beginPath(); ctx.moveTo(x + ox - Math.cos(a) * l, y + oy - Math.sin(a) * l); ctx.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); ctx.stroke() } })
      }
    } else if (kind === 'acid') {
      ctx.lineWidth = 1.4
      for (let i = 0; i < 14; i++) {
        const x = rnd() * s, y = rnd() * s, r = 2 + rnd() * 6
        each((ox, oy) => { ctx.beginPath(); ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.arc(x + ox - r * 0.35, y + oy - r * 0.35, r * 0.25, 0, Math.PI * 2); ctx.fill() })
      }
    } else if (kind === 'arcane') {
      ctx.lineWidth = 1.3
      for (let i = 0; i < 9; i++) {
        const x = rnd() * s, y = rnd() * s, r = 4 + rnd() * 4, sides = 3 + Math.floor(rnd() * 3)
        each((ox, oy) => { ctx.beginPath(); for (let k = 0; k <= sides; k++) { const a = (k / sides) * Math.PI * 2; ctx.lineTo(x + ox + Math.cos(a) * r, y + oy + Math.sin(a) * r) } ctx.moveTo(x + ox, y + oy - r); ctx.lineTo(x + ox, y + oy + r); ctx.stroke() })
      }
    } else if (kind === 'storm') {
      ctx.lineWidth = 1.6
      for (let i = 0; i < 6; i++) {
        let x = rnd() * s, y = rnd() * s
        const pts: Pt[] = [{ x, y }]
        for (let k = 0; k < 5; k++) { x += (rnd() - 0.5) * 14; y += 5 + rnd() * 6; pts.push({ x, y }) }
        each((ox, oy) => { ctx.beginPath(); pts.forEach((p, k) => (k ? ctx.lineTo(p.x + ox, p.y + oy) : ctx.moveTo(p.x + ox, p.y + oy))); ctx.stroke() })
      }
    } else if (kind === 'fire') {
      for (let i = 0; i < 18; i++) {
        const x = rnd() * s, y = rnd() * s, r = 0.8 + rnd() * 1.6
        each((ox, oy) => { ctx.beginPath(); ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2); ctx.fill() })
      }
    }
  })
}

/** A colour as a number, or null when it is not one. */
export function colorNum(c: string | undefined | null): number | null {
  if (!c || !/^#[0-9a-fA-F]{3,8}$/.test(c)) return null
  try { return new Color(c.length > 7 ? c.slice(0, 7) : c).toNumber() } catch { return null }
}

/** Two colours mixed: `t` of the way from a to b. */
export function mix(a: number, b: number, t: number): number {
  const ch = (s: number) => Math.round(((a >> s) & 255) + ((((b >> s) & 255) - ((a >> s) & 255)) * t))
  return (ch(16) << 16) | (ch(8) << 8) | ch(0)
}
const scale = (c: number, k: number) => mix(0, c, Math.max(0, Math.min(1, k)))

/** The colour of the light everywhere no lamp reaches: the sky at this hour, as bright as the scene's darkness lets it be.
 * Without an hour, darker scenes turn towards moonlight blue. */
export function skyLight(darkness: number, hour: number | null): number {
  const bright = 1 - darkness
  let tint: number
  if (hour == null) tint = mix(0xffffff, 0x9fb4ff, smooth(0.15, 0.8, darkness))
  else {
    const h = Math.floor(hour)
    tint = h >= 21 || h < 5 ? 0x9fb4ff : h < 7 ? 0xffc6b4 : h < 9 ? 0xfff0d8 : h < 17 ? 0xffffff : h < 19 ? 0xffe2b8 : 0xffb27a
  }
  // the dark is never pitch black where a player can see: a little of the sky is always left, so the map can still be made out
  return scale(tint, Math.max(bright, 0.05))
}

/** A fan of triangles from a light to the edge of what it reaches, with the light's picture stretched over it. */
export function fan(o: Pt, poly: Pt[], reach: number, k: number, texture: Texture): MeshSimple {
  const n = poly.length
  const pos = new Float32Array((n + 1) * 2), uv = new Float32Array((n + 1) * 2), idx = new Uint32Array(n * 3)
  pos[0] = o.x * k; pos[1] = o.y * k; uv[0] = uv[1] = 0.5
  for (let i = 0; i < n; i++) {
    pos[2 + i * 2] = poly[i].x * k; pos[3 + i * 2] = poly[i].y * k
    uv[2 + i * 2] = 0.5 + (poly[i].x - o.x) / (2 * reach); uv[3 + i * 2] = 0.5 + (poly[i].y - o.y) / (2 * reach)
    idx[i * 3] = 0; idx[i * 3 + 1] = 1 + i; idx[i * 3 + 2] = 1 + ((i + 1) % n)
  }
  return new MeshSimple({ texture, vertices: pos, uvs: uv, indices: idx })
}

/** Makes a fan's light reach `f` times as far (flicker, pulse) without working out the walls again. */
export function stretchFan(m: MeshSimple, base: Float32Array, f: number) {
  const uv = m.geometry.uvs
  for (let i = 0; i < uv.length; i++) uv[i] = 0.5 + (base[i] - 0.5) / f
  m.geometry.getBuffer('aUV').update()
}

/** A four-cornered piece with a picture laid over it from the first edge (a to b) to the far edge (c to d). */
export function quad(a: Pt, b: Pt, c: Pt, d: Pt, k: number, texture: Texture): MeshSimple {
  return new MeshSimple({
    texture,
    vertices: new Float32Array([a.x * k, a.y * k, b.x * k, b.y * k, d.x * k, d.y * k, c.x * k, c.y * k]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  })
}

/** How a light moves at a moment: how strong (around 1) and how far it reaches (around 1). Each light has its own rhythm. */
export function wave(anim: string | undefined, now: number, phase: number): { power: number; reach: number } {
  if (anim === 'flicker') {
    const t = now / 1000 + phase
    const n = Math.sin(t * 9.1) * 0.5 + Math.sin(t * 15.7 + 1.3) * 0.3 + Math.sin(t * 27.3 + 2.1) * 0.2
    return { power: 0.9 + 0.1 * n, reach: 0.985 + 0.02 * n }
  }
  if (anim === 'pulse') {
    const s = 0.5 + 0.5 * Math.sin(now / 700 + phase)
    return { power: 0.75 + 0.25 * s, reach: 0.92 + 0.08 * s }
  }
  return { power: 1, reach: 1 }
}

/** A stable number from 0 to 2π for an id, so lights started together do not flicker in step. */
export function phaseOf(id: string) {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 6283
  return h / 1000
}

/** The moving effect a condition shows on a token, by its name in any rules. */
export type ConditionFx = 'embers' | 'haze' | 'haste' | 'fear' | 'charm' | 'stun' | 'sleep' | 'focus' | 'holy'
const FX_NAMES: [RegExp, ConditionFx][] = [
  [/burn|fire|ablaze|ignit/i, 'embers'],
  [/poison|sicken|disease|nause/i, 'haze'],
  [/hast|quicken/i, 'haste'],
  [/fright|fear|flee|doom/i, 'fear'],
  [/charm|fascinat/i, 'charm'],
  [/stun|daze|confus|stupef/i, 'stun'],
  [/unconscious|asleep|sleep/i, 'sleep'],
  [/concentrat/i, 'focus'],
  [/bless|inspir|sanctuar/i, 'holy'],
]
export const conditionFx = (name: string): ConditionFx | null => FX_NAMES.find(([re]) => re.test(name))?.[1] ?? null
