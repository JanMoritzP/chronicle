import { useEffect, useRef, useState } from 'react'
import type { Ambience as Kind } from '../themes'

// The moving layers of the app: the theme's ambience behind it, and the mood a GM lays over it (rain, snow…). One canvas
// each, at most 30 frames a second, stopped while the window is hidden (the ambience also on the tabletop). "still" (the Appearance
// setting, or the system asking for reduced motion) draws a single frame. Colours come from CSS variables: the theme's
// --amb-1 and --amb-2 for the ambience, the mood's --mood-1 and --mood-2 for the mood.

type RGB = [number, number, number]
type Scene = (t: number) => void
interface Stage { ctx: CanvasRenderingContext2D; w: number; h: number; c1: RGB; c2: RGB; dpr: number }

const LAYERS = {
  ambience: { attr: 'ambience', colours: ['--amb-1', '--amb-2'] },
  mood: { attr: 'moodAmbience', colours: ['--mood-1', '--mood-2'] },
} as const
type Layer = keyof typeof LAYERS

function current(layer: Layer): { kind: Kind; still: boolean } {
  const [first = 'none', ...rest] = (document.documentElement.dataset[LAYERS[layer].attr] ?? 'none').split(' ')
  const kind = (first in SCENES ? first : 'none') as Kind
  const still = rest.includes('still') || window.matchMedia('(prefers-reduced-motion: reduce)').matches
  return { kind, still }
}

/** "#rrggbb" or "rgb(r, g, b)" from a CSS variable. */
function rgb(name: string, fallback: RGB): RGB {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  const hex = /^#([0-9a-f]{6})$/i.exec(v)
  if (hex) { const n = parseInt(hex[1], 16); return [n >> 16, (n >> 8) & 255, n & 255] }
  const m = /rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(v)
  return m ? [+m[1], +m[2], +m[3]] : fallback
}
const rgba = ([r, g, b]: RGB, a: number) => `rgba(${r},${g},${b},${a})`
const rand = (a: number, b: number) => a + Math.random() * (b - a)
const area = (s: Stage, per: number, max: number) => Math.min(max, Math.max(6, Math.round((s.w * s.h) / per)))

/** A soft round glow, drawn once and stamped with drawImage (much cheaper than a gradient per particle per frame). */
function glow(c: RGB, size = 128): HTMLCanvasElement {
  const el = document.createElement('canvas')
  el.width = el.height = size
  const g = el.getContext('2d')!
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  grad.addColorStop(0, rgba(c, 1))
  grad.addColorStop(0.35, rgba(c, 0.45))
  grad.addColorStop(1, rgba(c, 0))
  g.fillStyle = grad
  g.fillRect(0, 0, size, size)
  return el
}

/** Time since the previous frame in seconds, capped so a stalled tab does not make everything jump. */
function clock() {
  let last = 0
  return (t: number) => { const dt = last ? Math.min(0.1, (t - last) / 1000) : 0; last = t; return dt }
}

function embers(s: Stage): Scene {
  const { ctx, w, h, c1, c2 } = s
  type P = { x: number; y: number; r: number; vy: number; sway: number; phase: number; life: number; hot: boolean }
  const spawn = (p: P = {} as P, anywhere = false): P => Object.assign(p, {
    x: Math.random() * w, y: anywhere ? Math.random() * h : h + 10, r: rand(0.7, 2.6), vy: rand(14, 44),
    sway: rand(8, 30), phase: rand(0, 6.3), life: rand(0.45, 0.95), hot: Math.random() < 0.35,
  })
  const ps = Array.from({ length: area(s, 26000, 70) }, () => spawn(undefined, true))
  const tick = clock()
  return (t) => {
    const dt = tick(t)
    ctx.clearRect(0, 0, w, h)
    ctx.globalCompositeOperation = 'lighter'
    for (const p of ps) {
      p.y -= p.vy * dt
      const risen = 1 - p.y / h
      if (risen > p.life) spawn(p)
      const a = Math.max(0, 1 - risen / p.life) * (0.75 + 0.25 * Math.sin(t / 140 + p.phase * 7))
      const x = p.x + Math.sin(t / 1800 + p.phase) * p.sway
      const c = p.hot ? c2 : c1
      ctx.fillStyle = rgba(c, 0.12 * a); ctx.beginPath(); ctx.arc(x, p.y, p.r * 4, 0, 6.3); ctx.fill()
      ctx.fillStyle = rgba(c, 0.85 * a); ctx.beginPath(); ctx.arc(x, p.y, p.r, 0, 6.3); ctx.fill()
    }
    ctx.globalCompositeOperation = 'source-over'
  }
}

function stars(s: Stage): Scene {
  const { ctx, w, h, c1, c2, dpr } = s
  // the stars that do not twinkle are drawn once onto their own canvas
  const field = document.createElement('canvas')
  field.width = w * dpr; field.height = h * dpr
  const f = field.getContext('2d')!
  f.scale(dpr, dpr)
  const twinkling: { x: number; y: number; r: number; phase: number; speed: number; c: RGB }[] = []
  for (let i = 0; i < area(s, 6500, 260); i++) {
    const x = Math.random() * w, y = Math.random() * h
    const r = Math.random() < 0.9 ? rand(0.4, 1.1) : rand(1, 1.8)
    const c = Math.random() < 0.3 ? c2 : c1
    if (Math.random() < 0.22) { twinkling.push({ x, y, r, phase: rand(0, 6.3), speed: rand(0.6, 2.2), c }); continue }
    f.fillStyle = rgba(c, rand(0.25, 0.7)); f.beginPath(); f.arc(x, y, r, 0, 6.3); f.fill()
  }
  let shot: { x: number; y: number; vx: number; vy: number; born: number } | null = null
  let next = rand(4000, 12000)
  return (t) => {
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(field, 0, 0, w, h)
    for (const p of twinkling) {
      const a = 0.2 + 0.7 * (0.5 + 0.5 * Math.sin((t / 1000) * p.speed + p.phase))
      ctx.fillStyle = rgba(p.c, a); ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.3); ctx.fill()
      if (p.r > 1.1) { ctx.fillStyle = rgba(p.c, a * 0.12); ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 4, 0, 6.3); ctx.fill() }
    }
    if (!shot && t > next) shot = { x: w * rand(0.2, 0.9), y: h * rand(0, 0.4), vx: -rand(260, 460), vy: rand(120, 200), born: t }
    if (!shot) return
    const age = (t - shot.born) / 1000
    if (age > 0.9) { shot = null; next = t + rand(9000, 23000); return }
    const x = shot.x + shot.vx * age, y = shot.y + shot.vy * age
    const a = Math.sin((age / 0.9) * Math.PI)
    const grad = ctx.createLinearGradient(x, y, x - shot.vx * 0.25, y - shot.vy * 0.25)
    grad.addColorStop(0, rgba(c1, 0.9 * a)); grad.addColorStop(1, rgba(c1, 0))
    ctx.strokeStyle = grad; ctx.lineWidth = 1.3
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - shot.vx * 0.25, y - shot.vy * 0.25); ctx.stroke()
  }
}

/** Specks of dust drifting slowly, brighter inside the sunbeam the CSS draws. */
function dust(s: Stage): Scene {
  const { ctx, w, h, c1, c2 } = s
  const ps = Array.from({ length: area(s, 16000, 90) }, () => ({ x: rand(0, w), y: rand(0, h), r: rand(0.8, 2.2), vx: rand(-5, 5), vy: rand(-4, 6), phase: rand(0, 6.3) }))
  const tick = clock()
  // the beam runs from the top left down to the right, like the gradient in styles.css
  const inBeam = (x: number, y: number) => { const d = Math.abs((x / w) * 0.55 - (y / h) * 0.45 - 0.05); return Math.max(0, 1 - d * 5) }
  return (t) => {
    const dt = tick(t)
    ctx.clearRect(0, 0, w, h)
    for (const p of ps) {
      p.x += (p.vx + Math.sin(t / 2600 + p.phase) * 4) * dt
      p.y += (p.vy + Math.cos(t / 3100 + p.phase) * 3) * dt
      if (p.x < -5) p.x = w + 5; else if (p.x > w + 5) p.x = -5
      if (p.y < -5) p.y = h + 5; else if (p.y > h + 5) p.y = -5
      const lit = inBeam(p.x, p.y)
      const a = (0.3 + 0.6 * lit) * (0.7 + 0.3 * Math.sin(t / 900 + p.phase))
      if (lit > 0.3) { ctx.fillStyle = rgba(c2, a * 0.6); ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 3, 0, 6.3); ctx.fill() }
      ctx.fillStyle = rgba(c1, a); ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.3); ctx.fill()
    }
  }
}

/** Leaves or petals falling, swaying and turning over. */
function falling(shape: 'leaf' | 'petal') {
  return (s: Stage): Scene => {
    const { ctx, w, h, c1, c2 } = s
    const leaf = shape === 'leaf'
    type P = { x: number; y: number; size: number; vy: number; sway: number; phase: number; rot: number; spin: number; flip: number; c: RGB; a: number }
    const spawn = (p: P = {} as P, anywhere = false): P => Object.assign(p, {
      x: rand(-20, w + 20), y: anywhere ? rand(-20, h) : -20, size: leaf ? rand(6, 12) : rand(5, 10), vy: leaf ? rand(20, 42) : rand(16, 34),
      sway: rand(20, 60), phase: rand(0, 6.3), rot: rand(0, 6.3), spin: rand(-1.2, 1.2), flip: rand(1, 2.6), c: Math.random() < 0.6 ? c1 : c2, a: rand(0.45, 0.8),
    })
    const ps = Array.from({ length: leaf ? area(s, 60000, 20) : area(s, 30000, 36) }, () => spawn(undefined, true))
    const tick = clock()
    return (t) => {
      const dt = tick(t)
      ctx.clearRect(0, 0, w, h)
      for (const p of ps) {
        p.y += p.vy * dt
        p.rot += p.spin * dt
        if (p.y > h + 24) spawn(p)
        const x = p.x + Math.sin(t / 2200 + p.phase) * p.sway
        const k = p.size
        ctx.save()
        ctx.translate(x, p.y)
        ctx.rotate(p.rot + Math.sin(t / 1500 + p.phase) * 0.6)
        ctx.scale(1, Math.max(0.15, Math.abs(Math.cos((t / 1000) * p.flip + p.phase))))
        ctx.fillStyle = rgba(p.c, p.a)
        ctx.beginPath()
        if (leaf) {
          ctx.moveTo(-k, 0); ctx.quadraticCurveTo(0, -k * 0.6, k, 0); ctx.quadraticCurveTo(0, k * 0.6, -k, 0)
          ctx.fill()
          ctx.strokeStyle = rgba(p.c, p.a * 0.9); ctx.lineWidth = 0.6
          ctx.beginPath(); ctx.moveTo(-k * 1.25, 0); ctx.lineTo(k * 0.9, 0); ctx.stroke()
        } else {
          ctx.moveTo(0, -k); ctx.bezierCurveTo(k * 0.9, -k * 0.6, k * 0.6, k * 0.7, 0, k); ctx.bezierCurveTo(-k * 0.6, k * 0.7, -k * 0.9, -k * 0.6, 0, -k)
          ctx.fill()
        }
        ctx.restore()
      }
    }
  }
}

/** Wide banks of mist drifting sideways. */
function fog(s: Stage): Scene {
  const { ctx, w, h, c1, c2 } = s
  const light = glow(c1, 256), shade = glow(c2, 256)
  const banks = Array.from({ length: 10 }, (_, i) => {
    const bw = rand(0.35, 0.8) * w
    return { x: rand(-bw, w), y: h * rand(0.15, 1.05), bw, bh: bw * rand(0.28, 0.45), vx: rand(5, 14) * (i % 2 ? 1 : -1), a: rand(0.5, 0.8), sprite: i % 2 ? shade : light, phase: rand(0, 6.3) }
  })
  const tick = clock()
  return (t) => {
    const dt = tick(t)
    ctx.clearRect(0, 0, w, h)
    for (const b of banks) {
      b.x += b.vx * dt
      if (b.vx > 0 && b.x > w + b.bw / 2) b.x = -b.bw / 2
      if (b.vx < 0 && b.x < -b.bw / 2) b.x = w + b.bw / 2
      ctx.globalAlpha = b.a * (0.8 + 0.2 * Math.sin(t / 7000 + b.phase))
      ctx.drawImage(b.sprite, b.x - b.bw / 2, b.y - b.bh / 2, b.bw, b.bh)
    }
    ctx.globalAlpha = 1
  }
}

/** Drops of ink blooming into the page and fading. */
function ink(s: Stage): Scene {
  const { ctx, w, h, c1, c2 } = s
  const sprites = [glow(c1), glow(c2)]
  type Bloom = { x: number; y: number; r: number; born: number; life: number; sprite: HTMLCanvasElement; parts: [number, number, number][] }
  const make = (born: number): Bloom => ({
    x: rand(0, w), y: rand(0, h), r: rand(70, 190), born, life: rand(9000, 14000), sprite: sprites[Math.random() < 0.65 ? 0 : 1],
    parts: Array.from({ length: 6 }, () => [rand(-0.5, 0.5), rand(-0.5, 0.5), rand(0.45, 1)] as [number, number, number]),
  })
  let blooms: Bloom[] | null = null
  let next = 0
  return (t) => {
    // start with a few already spreading, so the first frame (and the only one when still) is not empty
    blooms ??= Array.from({ length: 5 }, (_, i) => make(t - 1500 - i * 2600))
    if (t > next) { blooms.push(make(t)); next = t + rand(2200, 3600) }
    blooms = blooms.filter((b) => t - b.born < b.life)
    ctx.clearRect(0, 0, w, h)
    ctx.globalCompositeOperation = 'lighter'
    for (const b of blooms) {
      const age = Math.max(0, (t - b.born) / b.life)
      const grow = 1 - (1 - Math.min(1, age * 1.6)) ** 3
      ctx.globalAlpha = 0.26 * Math.sin(age * Math.PI)
      for (const [dx, dy, k] of b.parts) {
        const r = b.r * k * grow
        ctx.drawImage(b.sprite, b.x + dx * b.r * grow - r, b.y + dy * b.r * grow - r, r * 2, r * 2)
      }
    }
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
  }
}

/** Fireflies wandering and blinking. */
function fireflies(s: Stage): Scene {
  const { ctx, w, h, c1, c2 } = s
  const sprites = [glow(c1, 64), glow(c2, 64)]
  const flies = Array.from({ length: area(s, 30000, 40) }, () => ({
    x: rand(0, w), y: rand(h * 0.2, h), dir: rand(0, 6.3), speed: rand(8, 22), period: rand(2600, 6500), phase: rand(0, 1), sprite: sprites[Math.random() < 0.7 ? 0 : 1], turn: rand(0, 6.3),
  }))
  const tick = clock()
  return (t) => {
    const dt = tick(t)
    ctx.clearRect(0, 0, w, h)
    ctx.globalCompositeOperation = 'lighter'
    for (const f of flies) {
      f.dir += Math.sin(t / 1300 + f.turn) * 1.4 * dt
      f.x += Math.cos(f.dir) * f.speed * dt
      f.y += Math.sin(f.dir) * f.speed * dt
      if (f.x < -10) f.x = w + 10; else if (f.x > w + 10) f.x = -10
      if (f.y < h * 0.1) f.dir = rand(0.3, 2.8); else if (f.y > h + 10) f.y = h * 0.4
      // on for about a third of each cycle, with a soft rise and fall
      const cycle = ((t / f.period + f.phase) % 1) / 0.35
      const a = cycle < 1 ? Math.sin(cycle * Math.PI) : 0.04
      ctx.globalAlpha = a
      ctx.drawImage(f.sprite, f.x - 14, f.y - 14, 28, 28)
      ctx.globalAlpha = Math.min(1, a * 1.4)
      ctx.drawImage(f.sprite, f.x - 3, f.y - 3, 6, 6)
    }
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
  }
}

/** Slanting rain, two layers deep. */
function rain(s: Stage): Scene {
  const { ctx, w, h, c1, c2 } = s
  const slant = 0.2
  const drops = Array.from({ length: area(s, 8000, 180) }, () => {
    const near = Math.random() < 0.3
    return { x: rand(-h * slant, w), y: rand(-h, h), len: near ? rand(16, 26) : rand(8, 14), speed: near ? rand(700, 900) : rand(420, 560), near }
  })
  const tick = clock()
  return (t) => {
    const dt = tick(t)
    ctx.clearRect(0, 0, w, h)
    ctx.lineCap = 'round'
    for (const near of [false, true]) {
      ctx.strokeStyle = rgba(near ? c2 : c1, near ? 0.45 : 0.3)
      ctx.lineWidth = near ? 1.2 : 0.8
      ctx.beginPath()
      for (const d of drops) {
        if (d.near !== near) continue
        d.y += d.speed * dt
        d.x += d.speed * slant * dt
        if (d.y > h + 30) { d.y = rand(-60, -10); d.x = rand(-h * slant, w) }
        ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - d.len * slant, d.y - d.len)
      }
      ctx.stroke()
    }
  }
}

/** Snow drifting down, near flakes larger, faster and brighter than far ones. */
function snow(s: Stage): Scene {
  const { ctx, w, h, c1, c2 } = s
  const flakes = Array.from({ length: area(s, 8000, 160) }, () => {
    const near = Math.random() < 0.3
    return { x: rand(0, w), y: rand(-h, h), r: near ? rand(1.8, 3.2) : rand(0.8, 1.8), vy: near ? rand(40, 70) : rand(18, 36), sway: rand(10, 30), phase: rand(0, 6.3), c: near ? c1 : c2, a: near ? rand(0.7, 0.95) : rand(0.4, 0.7) }
  })
  const tick = clock()
  return (t) => {
    const dt = tick(t)
    ctx.clearRect(0, 0, w, h)
    for (const f of flakes) {
      f.y += f.vy * dt
      if (f.y > h + 6) { f.y = -6; f.x = rand(0, w) }
      const x = f.x + Math.sin(t / 2400 + f.phase) * f.sway
      ctx.fillStyle = rgba(f.c, f.a); ctx.beginPath(); ctx.arc(x, f.y, f.r, 0, 6.3); ctx.fill()
    }
  }
}

const SCENES: Record<Exclude<Kind, 'none'>, (s: Stage) => Scene> = {
  embers, stars, dust, leaves: falling('leaf'), petals: falling('petal'), fog, ink, fireflies, rain, snow,
}

export function Ambience({ layer = 'ambience' }: { layer?: Layer }) {
  const [state, setState] = useState(() => current(layer))
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const update = () => setState(current(layer))
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    window.addEventListener('chronicle-look', update)
    motion.addEventListener('change', update)
    return () => { window.removeEventListener('chronicle-look', update); motion.removeEventListener('change', update) }
  }, [layer])

  // the colours belong to the theme and the mood, so changing either rebuilds the scene even when the kind stays the same
  const colours = `${document.documentElement.dataset.theme} ${document.documentElement.dataset.mood}`
  useEffect(() => {
    const el = canvas.current
    if (!el || state.kind === 'none') return
    const ctx = el.getContext('2d')
    if (!ctx) return
    let scene: Scene | null = null
    let raf = 0
    let lastDraw = 0
    const build = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const w = window.innerWidth, h = window.innerHeight
      el.width = w * dpr; el.height = h * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const [v1, v2] = LAYERS[layer].colours
      scene = SCENES[state.kind as Exclude<Kind, 'none'>]({ ctx, w, h, dpr, c1: rgb(v1, [255, 200, 140]), c2: rgb(v2, [255, 140, 60]) })
      scene(performance.now())
    }
    // the tabletop hides the ambience (styles.css); drawing it there anyway would only cost the scene frames. The mood stays.
    let covered = false
    let lastCheck = 0
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop)
      if (t - lastDraw < 33) return
      if (layer === 'ambience' && t - lastCheck > 1000) { lastCheck = t; covered = !!document.querySelector('.tt-bar') }
      if (covered) return
      lastDraw = t
      scene?.(t)
    }
    const start = () => { if (!state.still && !raf && !document.hidden) raf = requestAnimationFrame(loop) }
    const stop = () => { cancelAnimationFrame(raf); raf = 0 }
    const visibility = () => (document.hidden ? stop() : start())
    let resizeT: number | undefined
    const resize = () => { clearTimeout(resizeT); resizeT = window.setTimeout(build, 150) }
    build()
    start()
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('resize', resize)
    return () => { stop(); clearTimeout(resizeT); document.removeEventListener('visibilitychange', visibility); window.removeEventListener('resize', resize) }
  }, [layer, state.kind, state.still, colours])

  if (state.kind === 'none') return null
  return <div className={layer} aria-hidden="true"><canvas ref={canvas} /></div>
}
