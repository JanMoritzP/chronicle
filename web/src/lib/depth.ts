import { atmosphereLevel } from '../themes'

// The pointer's part in a theme's 3D: cards lean toward it and catch a sheen (--rx, --ry, --mx, --my on the card), and the
// ambience behind the app shifts a little the other way (--lxn, --lyn on <html>, the pointer from -1 to 1), so the layers sit at different depths.
// Only with a mouse or pen, only at the Full atmosphere and never when the system asks for less motion. Themes without a
// material ("plain") have no depth rules, so the variables do nothing there.

const TILT = 5

/** Where the pointer is, 0 to 1 across the window, for the backdrop shader. */
export const pointer = { x: 0.5, y: 0.3 }
let card: HTMLElement | null = null
let frame = 0

function release() {
  if (card) for (const v of ['--rx', '--ry', '--mx', '--my']) card.style.removeProperty(v)
  card = null
}

export function startDepth() {
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)')
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)')
  const root = document.documentElement
  let last: PointerEvent | null = null

  const apply = () => {
    frame = 0
    const e = last
    if (!e) return
    pointer.x = e.clientX / window.innerWidth
    pointer.y = e.clientY / window.innerHeight
    // the one light of the app: every raised surface casts its shadow away from it and lights its edge facing it
    root.style.setProperty('--lxn', ((pointer.x - 0.5) * 2).toFixed(2))
    root.style.setProperty('--lyn', ((pointer.y - 0.5) * 2).toFixed(2))
    root.style.setProperty('--lx', `${e.clientX}px`)
    root.style.setProperty('--ly', `${e.clientY}px`)
    const target = (e.target as Element | null)?.closest<HTMLElement>('.card')
    if (target !== card) release()
    if (!target) return
    card = target
    const r = target.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height
    // a wide card leans less, or it would look sheared
    const k = TILT * Math.min(1, 300 / Math.max(r.width, r.height))
    target.style.setProperty('--rx', `${((0.5 - y) * k).toFixed(2)}deg`)
    target.style.setProperty('--ry', `${((x - 0.5) * k * 1.4).toFixed(2)}deg`)
    target.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`)
    target.style.setProperty('--my', `${(y * 100).toFixed(1)}%`)
  }

  document.addEventListener('pointermove', (e) => {
    if (!fine.matches || calm.matches || atmosphereLevel() !== 'full') return
    last = e
    root.dataset.depth = 'on'
    if (!frame) frame = requestAnimationFrame(apply)
  }, { passive: true })
  document.addEventListener('pointerleave', () => { last = null; release() })
}
