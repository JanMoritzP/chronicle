import { Dice5, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { AssetLibrary } from '../tabletop/assets'
import { DEFAULT_CONTENT, DUNGEON_KINDS, generateDungeon, LAYOUTS, type DungeonKind, type RequiredRoom } from '../tabletop/dungeon'
import { THEMES, type MapLook, type ThemeId } from '../tabletop/mapdoc'
import { drawMap, loadPictures } from '../tabletop/mapRender'

// A small dungeon of a kind, made on the spot and drawn next to the list of kinds, so the GM sees its colours, rooms and furnishing at a glance.

const W = 340, H = 250

export interface PreviewOf {
  kind: DungeonKind
  /** what the list calls it (a preset of the GM's has its own name) */
  name: string
  /** the rooms a preset asks for */
  required?: RequiredRoom[]
  /** the option it was opened from: the preview stands beside it */
  at: DOMRect
}

export function DungeonPreview({ of, theme, look, libraries, onClose }: {
  of: PreviewOf; theme: ThemeId; look?: MapLook; libraries: AssetLibrary[]; onClose: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [seed, setSeed] = useState(17)
  const [drawn, setDrawn] = useState(0)
  const k = DUNGEON_KINDS[of.kind]
  // the panel makes its lists anew each time it draws: made again only when what is in them changes
  const libKey = libraries.map((l) => `${l.id}:${l.assets.length}`).join(), lookKey = JSON.stringify(look ?? null)
  // three rooms of the kind: its entrance, its boss's room and one more, joined, furnished from the chosen libraries
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const r = useMemo(() => generateDungeon(26, 20, {
    seed, rooms: 3, kind: of.kind, intensity: 'normal', content: DEFAULT_CONTENT, libraries, numbers: 'none', loops: 0, theme, look,
    required: (of.required ?? []).map((x) => ({ role: x.role, min: Math.min(1, x.min ?? x.count ?? 0), max: Math.min(1, x.max ?? x.count ?? 0) })),
  }), [seed, of.kind, of.required, libKey, theme, lookKey])

  useEffect(() => { let live = true; void loadPictures(r.doc).then(() => { if (live) setDrawn((n) => n + 1) }); return () => { live = false } }, [r])
  useEffect(() => {
    const c = canvas.current, ctx = c?.getContext('2d')
    if (!c || !ctx) return
    // only the part with floor, as big as fits
    const d = r.doc
    let x0 = d.cols, y0 = d.rows, x1 = 0, y1 = 0
    for (let y = 0; y < d.rows; y++) for (let x = 0; x < d.cols; x++) if (d.floor[y][x] !== '0') { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1) }
    if (x1 <= x0) { x0 = 0; y0 = 0; x1 = d.cols; y1 = d.rows }
    x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(d.cols, x1 + 1); y1 = Math.min(d.rows, y1 + 1)
    const dpr = window.devicePixelRatio || 1
    const px = Math.min(W / (x1 - x0), H / (y1 - y0))
    c.width = W * dpr; c.height = H * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = THEMES[d.theme].bg; ctx.fillRect(0, 0, W, H)
    ctx.translate((W - (x1 - x0) * px) / 2 - x0 * px, (H - (y1 - y0) * px) / 2 - y0 * px)
    drawMap(ctx, d, px, { grid: true, view: { x0, y0, x1, y1 }, onLoad: () => setDrawn((n) => n + 1) })
  }, [r, drawn])

  // beside the list it was opened from, on the side with room
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: -9999, top: 0 })
  useLayoutEffect(() => {
    const w = box.current?.offsetWidth ?? W + 24, h = box.current?.offsetHeight ?? H + 90
    const list = document.querySelector('.select-list')?.getBoundingClientRect() ?? of.at
    const left = list.left - w - 10 >= 8 ? list.left - w - 10 : Math.min(window.innerWidth - w - 8, list.right + 10)
    setPos({ left, top: Math.max(8, Math.min(window.innerHeight - h - 8, of.at.top + of.at.height / 2 - h / 2)) })
  }, [of])
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    const down = (e: MouseEvent) => {
      const t = e.target as Element
      if (box.current?.contains(t) || t.closest?.('.select-list')) return
      onClose()
    }
    document.addEventListener('keydown', key, true)
    document.addEventListener('mousedown', down)
    return () => { document.removeEventListener('keydown', key, true); document.removeEventListener('mousedown', down) }
  }, [onClose])

  return createPortal(
    <div ref={box} className="dg-preview" role="dialog" aria-label={`Preview: ${of.name}`} style={pos} onMouseDown={(e) => e.preventDefault()}>
      <div className="dg-preview-head">
        <b className="grow">{of.name}</b>
        <button className="btn ghost sm" title="Another one" aria-label="Another sample" onClick={() => setSeed((s) => s + 1)}><Dice5 size={14} /></button>
        <button className="btn ghost sm" title="Close" aria-label="Close the preview" onClick={onClose}><X size={14} /></button>
      </div>
      <canvas ref={canvas} style={{ width: W, height: H }} aria-label={`A sample of ${of.name}: ${r.rooms.map((x) => x.name).join(', ')}`} />
      <p className="dg-preview-text">{k.hint[0].toUpperCase() + k.hint.slice(1)}. {LAYOUTS[('layout' in k && k.layout) || 'scatter']}.</p>
      <p className="dg-preview-text muted">Drawn in the {THEMES[theme].name.toLowerCase()} look{look ? ' with floors and walls from your packs' : ''}. Rooms here: {r.rooms.map((x) => x.name).join(', ')}.</p>
    </div>,
    document.body,
  )
}
