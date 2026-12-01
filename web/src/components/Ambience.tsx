import { useEffect, useRef, useState } from 'react'

// The moving layer behind the app (embers, stars). One canvas, at most 30 frames a second, stopped while the window
// is hidden. "still" (the Appearance setting, or the system asking for reduced motion) draws a single frame.
// Colours come from the theme's --amb-1 and --amb-2, so a theme decides how its ambience looks.

type Kind = 'embers' | 'stars'

function current(): { kind: Kind | null; still: boolean } {
  const v = document.documentElement.dataset.ambience ?? ''
  const kind = v.includes('embers') ? 'embers' : v.includes('stars') ? 'stars' : null
  const still = v.includes('still') || window.matchMedia('(prefers-reduced-motion: reduce)').matches
  return { kind, still }
}

/** "#rrggbb" or "rgb(r, g, b)" from a CSS variable, as an [r, g, b] triple. */
function rgb(name: string, fallback: [number, number, number]): [number, number, number] {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  const hex = /^#([0-9a-f]{6})$/i.exec(v)
  if (hex) { const n = parseInt(hex[1], 16); return [n >> 16, (n >> 8) & 255, n & 255] }
  const m = /rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(v)
  return m ? [+m[1], +m[2], +m[3]] : fallback
}

interface Scene { frame: (t: number) => void }

function embers(ctx: CanvasRenderingContext2D, w: number, h: number, c1: number[], c2: number[]): Scene {
  type P = { x: number; y: number; r: number; vy: number; sway: number; phase: number; life: number; hot: boolean }
  const count = Math.min(70, Math.round((w * h) / 26000))
  const spawn = (p?: P, anywhere = false): P => {
    const q = p ?? ({} as P)
    q.x = Math.random() * w
    q.y = anywhere ? Math.random() * h : h + 10
    q.r = 0.7 + Math.random() * 1.9
    q.vy = 14 + Math.random() * 30
    q.sway = 8 + Math.random() * 22
    q.phase = Math.random() * Math.PI * 2
    q.life = 0.45 + Math.random() * 0.5
    q.hot = Math.random() < 0.35
    return q
  }
  const ps = Array.from({ length: count }, () => spawn(undefined, true))
  let last = 0
  return {
    frame(t) {
      const dt = last ? Math.min(0.1, (t - last) / 1000) : 0
      last = t
      ctx.clearRect(0, 0, w, h)
      ctx.globalCompositeOperation = 'lighter'
      for (const p of ps) {
        p.y -= p.vy * dt
        const risen = 1 - p.y / h
        if (risen > p.life) spawn(p)
        const fade = Math.max(0, 1 - risen / p.life)
        const flicker = 0.75 + 0.25 * Math.sin(t / 140 + p.phase * 7)
        const x = p.x + Math.sin(t / 1800 + p.phase) * p.sway
        const [r, g, b] = p.hot ? c2 : c1
        ctx.fillStyle = `rgba(${r},${g},${b},${0.12 * fade * flicker})`
        ctx.beginPath(); ctx.arc(x, p.y, p.r * 4, 0, Math.PI * 2); ctx.fill()
        ctx.fillStyle = `rgba(${r},${g},${b},${0.85 * fade * flicker})`
        ctx.beginPath(); ctx.arc(x, p.y, p.r, 0, Math.PI * 2); ctx.fill()
      }
      ctx.globalCompositeOperation = 'source-over'
    },
  }
}

function stars(ctx: CanvasRenderingContext2D, w: number, h: number, c1: number[], c2: number[], dpr: number): Scene {
  // the stars that do not twinkle are drawn once onto their own canvas
  const field = document.createElement('canvas')
  field.width = w * dpr; field.height = h * dpr
  const f = field.getContext('2d')!
  f.scale(dpr, dpr)
  const count = Math.min(260, Math.round((w * h) / 6500))
  const twinkling: { x: number; y: number; r: number; phase: number; speed: number; tint: boolean }[] = []
  for (let i = 0; i < count; i++) {
    const x = Math.random() * w, y = Math.random() * h
    const r = Math.random() < 0.9 ? 0.4 + Math.random() * 0.7 : 1 + Math.random() * 0.8
    const tint = Math.random() < 0.3
    if (Math.random() < 0.22) { twinkling.push({ x, y, r, phase: Math.random() * 6.3, speed: 0.6 + Math.random() * 1.6, tint }); continue }
    const [cr, cg, cb] = tint ? c2 : c1
    f.fillStyle = `rgba(${cr},${cg},${cb},${0.25 + Math.random() * 0.45})`
    f.beginPath(); f.arc(x, y, r, 0, Math.PI * 2); f.fill()
  }
  let shooting: { x: number; y: number; vx: number; vy: number; born: number } | null = null
  let nextShot = 4000 + Math.random() * 8000
  return {
    frame(t) {
      ctx.clearRect(0, 0, w, h)
      ctx.drawImage(field, 0, 0, w, h)
      for (const s of twinkling) {
        const a = 0.2 + 0.7 * (0.5 + 0.5 * Math.sin(t / 1000 * s.speed + s.phase))
        const [r, g, b] = s.tint ? c2 : c1
        ctx.fillStyle = `rgba(${r},${g},${b},${a})`
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill()
        if (s.r > 1.1) { ctx.fillStyle = `rgba(${r},${g},${b},${a * 0.12})`; ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 4, 0, Math.PI * 2); ctx.fill() }
      }
      if (!shooting && t > nextShot) {
        shooting = { x: w * (0.2 + Math.random() * 0.7), y: h * Math.random() * 0.4, vx: -(260 + Math.random() * 200), vy: 120 + Math.random() * 80, born: t }
      }
      if (shooting) {
        const age = (t - shooting.born) / 1000
        if (age > 0.9) { shooting = null; nextShot = t + 9000 + Math.random() * 14000 } else {
          const x = shooting.x + shooting.vx * age, y = shooting.y + shooting.vy * age
          const a = Math.sin((age / 0.9) * Math.PI)
          const grad = ctx.createLinearGradient(x, y, x - shooting.vx * 0.25, y - shooting.vy * 0.25)
          grad.addColorStop(0, `rgba(${c1[0]},${c1[1]},${c1[2]},${0.9 * a})`)
          grad.addColorStop(1, `rgba(${c1[0]},${c1[1]},${c1[2]},0)`)
          ctx.strokeStyle = grad; ctx.lineWidth = 1.3
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - shooting.vx * 0.25, y - shooting.vy * 0.25); ctx.stroke()
        }
      }
    },
  }
}

export function Ambience() {
  const [state, setState] = useState(current)
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const update = () => setState(current())
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    window.addEventListener('chronicle-look', update)
    motion.addEventListener('change', update)
    return () => { window.removeEventListener('chronicle-look', update); motion.removeEventListener('change', update) }
  }, [])

  useEffect(() => {
    const el = canvas.current
    if (!el || !state.kind) return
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
      const c1 = rgb('--amb-1', [255, 200, 140]), c2 = rgb('--amb-2', [255, 140, 60])
      scene = state.kind === 'embers' ? embers(ctx, w, h, c1, c2) : stars(ctx, w, h, c1, c2, dpr)
      scene.frame(performance.now())
    }
    // the tabletop hides the layer (styles.css); drawing it there anyway would only cost the scene frames
    let covered = false
    let lastCheck = 0
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop)
      if (t - lastDraw < 33) return
      if (t - lastCheck > 1000) { lastCheck = t; covered = !!document.querySelector('.tt-bar') }
      if (covered) return
      lastDraw = t
      scene?.frame(t)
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
  }, [state.kind, state.still])

  if (!state.kind) return null
  return <div className="ambience" aria-hidden="true"><canvas ref={canvas} /></div>
}
