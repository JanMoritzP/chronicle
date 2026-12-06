import { Armchair, Brush, CircleDashed, DoorOpen, Hexagon, HelpCircle, Lamp, Maximize, MousePointer2, PaintBucket, Redo2, Route, Ruler, Square, Trees, Type, Undo2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { packLookFor, packsApi, type PackLooks, type PackSummary } from '../lib/assetPacks'
import { alertDialog, askText, confirmDialog } from '../lib/dialog'
import type { AssetLibrary } from '../tabletop/assets'
import { DUNGEON_KINDS, type DungeonKind, type DungeonResult, type DungeonRoom } from '../tabletop/dungeon'
import {
  cellsBetween, cleanDoc, CLEAR, copyItems, deleteItems, docStats, emptyDoc, floodFill, hasRef, inObject, itemAt, itemOf, itemsIn, LIMITS, MATERIALS, moveItems, newId, newObject,
  openingFromDrag, openingLine, paintBrush, paintCorridor, paintEllipse, paintPolygon, paintRect, pasteItems, patchItem, placeOpening, resizeDoc, rotateItems, scaleItems,
  tableLights, terrainAreas, TERRAINS, THEMES, wallSegments, WALL_KINDS, OPENINGS, objectOutline, type Clip, type DocObject, type ItemFilter, type Layer, type MapDoc,
  type OpeningKind, type FreeWallKind, type Ref, type ThemeId,
} from '../tabletop/mapdoc'
import { catalogItem } from '../tabletop/mapObjects'
import { drawMap, drawObject, mapPicture, pictureAspect, type MapLayer } from '../tabletop/mapRender'
import { sendTable, useTable, type Scene } from '../tabletop/state'
import { pickImage, uploadImage } from '../tabletop/upload'
import { DungeonPanel } from './DungeonPanel'
import { importToWorld } from './Library'
import { Inspector, LayersPanel, ObjectPalette, type ObjectPick, type WorldPicture } from './MapEditorPanels'
import { Select } from './Select'

// The map editor: paint floors of many materials and terrain, draw rooms of any shape, put doors, windows and arches of any width on their edges,
// place objects anywhere at any size and angle, select, move, turn and copy them, and make the scene from it: the picture, the walls (worked out
// from where the floor ends), the doors, the lights and the difficult terrain. The map saves itself and opens again as it was left.

type Tool = 'select' | 'room' | 'round' | 'shape' | 'brush' | 'corridor' | 'fill' | 'terrain' | 'wall' | 'opening' | 'object' | 'light' | 'label'
const TOOLS: { id: Tool; label: string; key: string; icon: React.ReactNode }[] = [
  { id: 'select', label: 'Select and move', key: 'v', icon: <MousePointer2 size={15} /> },
  { id: 'room', label: 'Room', key: 'r', icon: <Square size={15} /> },
  { id: 'round', label: 'Round room', key: 'u', icon: <CircleDashed size={15} /> },
  { id: 'shape', label: 'Room of any shape', key: 'p', icon: <Hexagon size={15} /> },
  { id: 'brush', label: 'Brush (caves)', key: 'b', icon: <Brush size={15} /> },
  { id: 'corridor', label: 'Corridor', key: 'c', icon: <Route size={15} /> },
  { id: 'fill', label: 'Fill (paint a whole room)', key: 'f', icon: <PaintBucket size={15} /> },
  { id: 'terrain', label: 'Terrain', key: 't', icon: <Trees size={15} /> },
  { id: 'wall', label: 'Wall', key: 'w', icon: <Ruler size={15} /> },
  { id: 'opening', label: 'Doors and windows', key: 'd', icon: <DoorOpen size={15} /> },
  { id: 'object', label: 'Objects', key: 'o', icon: <Armchair size={15} /> },
  { id: 'light', label: 'Light', key: 'l', icon: <Lamp size={15} /> },
  { id: 'label', label: 'Label', key: 'n', icon: <Type size={15} /> },
]
const SHORTCUTS: [string, string][] = [
  ['V R U P B C F T W D O L N', 'Tools, in the order of the tool bar'], ['X', 'Paint or clear (floor and terrain tools)'], ['Space + drag, middle or right drag', 'Move the view'],
  ['Mouse wheel', 'Zoom'], ['0', 'Fit the map to the window'], ['G', 'Grid on or off'], ['Q / E', 'Turn the selection or the object to place (Shift: a quarter)'],
  ['[ / ]', 'Smaller or larger'], ['H', 'Mirror'], ['Arrow keys', 'Nudge the selection (Shift: a whole cell)'], ['Delete', 'Delete the selection'],
  ['Ctrl+C / Ctrl+V / Ctrl+D', 'Copy, paste, duplicate'], ['Ctrl+A', 'Select everything'], ['Ctrl+Z / Ctrl+Y', 'Undo, redo'], ['Alt while dragging', 'No snapping'],
  ['Enter or double click', 'Finish a shape or a wall'], ['Escape', 'Cancel, or select nothing'],
]
const SCENE_PX = 70
const LAYER_OF: Record<Ref['t'], MapLayer> = { object: 'objects', light: 'lights', label: 'labels', opening: 'walls', wall: 'walls', foe: 'creatures' }

type Pt = { x: number; y: number }
type Gesture =
  | { k: 'pan'; sx: number; sy: number; ox: number; oy: number }
  | { k: 'rect'; a: Pt; b: Pt }
  | { k: 'stroke'; last: Pt }
  | { k: 'move'; start: Pt; base: MapDoc; refs: Ref[]; moved: boolean }
  | { k: 'box'; a: Pt; b: Pt; add: boolean }
  | { k: 'rotate'; base: MapDoc; ref: Ref; c: Pt; a0: number; rot0: number }
  | { k: 'scale'; base: MapDoc; ref: Ref; c: Pt; d0: number; w0: number; h0: number }
  | { k: 'opening'; a: Pt; b: Pt }

export function MapEditor({ scene, wsId, onClose }: { scene: Scene; wsId: string; onClose: () => void }) {
  const [doc, setDoc] = useState<MapDoc | null>(null)
  const [past, setPast] = useState<MapDoc[]>([])
  const [future, setFuture] = useState<MapDoc[]>([])
  const [tool, setTool] = useState<Tool>('select')
  const [sel, setSel] = useState<Ref[]>([])
  const [gesture, setGesture] = useState<Gesture | null>(null)
  const [hover, setHover] = useState<Pt | null>(null)
  const [poly, setPoly] = useState<Pt[]>([])
  const [view, setView] = useState({ zoom: 28, ox: 20, oy: 20 })
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [grid, setGrid] = useState(true)
  const [snap, setSnap] = useState(true)
  const [hidden, setHidden] = useState<Set<MapLayer>>(new Set())
  const [locked, setLocked] = useState<Set<MapLayer>>(new Set())
  const [panel, setPanel] = useState<'objects' | 'layers' | 'map' | 'dungeon'>('objects')
  const [help, setHelp] = useState(false)
  // tool settings
  const [material, setMaterial] = useState('1')
  const [clearing, setClearing] = useState(false)
  const [brush, setBrush] = useState(3)
  const [width, setWidth] = useState(1)
  const [terrain, setTerrain] = useState('w')
  const [terrainShape, setTerrainShape] = useState<'rect' | 'brush' | 'fill'>('brush')
  const [wallKind, setWallKind] = useState<FreeWallKind>('wall')
  const [openKind, setOpenKind] = useState<OpeningKind>('door')
  const [openWidth, setOpenWidth] = useState(1)
  const [pick, setPick] = useState<ObjectPick>({ kind: 'table' })
  const [placeRot, setPlaceRot] = useState(0)
  const [pictureSize, setPictureSize] = useState(2)
  const [radius, setRadius] = useState(4)
  const [color, setColor] = useState('#ffd9a0')
  const [numbering, setNumbering] = useState(true)
  const [nextNumber, setNextNumber] = useState(1)
  const [labelGm, setLabelGm] = useState(true)
  // map settings
  const [size, setSize] = useState({ cols: '30', rows: '20' })
  const [anchor, setAnchor] = useState<'tl' | 'c'>('tl')
  const [pictures, setPictures] = useState<WorldPicture[] | null>(null)
  const [packs, setPacks] = useState<PackSummary[]>([])
  const [packLibs, setPackLibs] = useState<AssetLibrary[]>([])
  const [looks, setLooks] = useState<PackLooks | null>(null)
  const [saved, setSaved] = useState<'saved' | 'saving' | 'unsaved' | 'failed'>('saved')
  const [busy, setBusy] = useState(false)
  const [redraw, setRedraw] = useState(0)
  // the dungeon generator furnishes from imported packs too: what each can furnish with is fetched when the Dungeon tab is opened
  useEffect(() => {
    if (panel !== 'dungeon' || !packs.length) return
    let live = true
    Promise.all(packs.map((p) => packsApi.library(p).catch(() => null))).then((l) => { if (live) setPackLibs(l.filter((x): x is AssetLibrary => !!x)) })
    return () => { live = false }
  }, [panel, packs])
  // and the packs' floors and walls, for the Dungeon and Map tabs
  useEffect(() => {
    if ((panel !== 'dungeon' && panel !== 'map') || !packs.length) return
    let live = true
    packsApi.looks().then((l) => { if (live) setLooks(l) }).catch(() => undefined)
    return () => { live = false }
  }, [panel, packs])
  const canvas = useRef<HTMLCanvasElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const space = useRef(false)
  const clip = useRef<Clip | null>(null)
  /** the map as it was last made into the scene: tells which terrain and notes on the table came from the editor */
  const appliedDoc = useRef<MapDoc | null>(null)
  const savedDoc = useRef<MapDoc | null>(null)

  useEffect(() => {
    let live = true
    api.getMapDoc(wsId, scene.id).then((r) => {
      if (!live) return
      const cleaned = cleanDoc(r.doc)
      const fit = (n: number) => Math.min(100, Math.max(10, Math.round(n / SCENE_PX)))
      const d = cleaned ?? emptyDoc(fit(scene.width), fit(scene.height))
      appliedDoc.current = cleaned; savedDoc.current = d
      setDoc(d); setSize({ cols: String(d.cols), rows: String(d.rows) })
    }).catch(() => { if (live) setDoc(emptyDoc()) })
    fetch(`/api/workspaces/${wsId}/uploads`).then((r) => r.json()).then((l: { items?: { url: string; filename: string; tags?: string[]; kind?: string }[] }) => {
      if (live) setPictures((l.items ?? []).filter((a) => a.kind !== 'sound').map((a) => ({ url: a.url, filename: a.filename, tags: a.tags ?? [] })))
    }).catch(() => { if (live) setPictures([]) })
    packsApi.list().then((l) => { if (live) setPacks(l.filter((p) => p.status === 'ready')) }).catch(() => undefined)
    return () => { live = false }
  }, [wsId, scene.id])

  // the map saves itself a moment after each change
  useEffect(() => {
    if (!doc || doc === savedDoc.current) return
    setSaved('unsaved')
    const t = setTimeout(() => {
      setSaved('saving')
      api.putMapDoc(wsId, scene.id, doc).then(() => { savedDoc.current = doc; setSaved((s) => (s === 'saving' ? 'saved' : s)) }).catch(() => setSaved('failed'))
    }, 1500)
    return () => clearTimeout(t)
  }, [doc, wsId, scene.id])

  // the canvas fills the space it has
  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [doc === null])
  const fitView = (d = doc) => {
    if (!d) return
    const zoom = Math.max(6, Math.min(80, Math.min((box.w - 40) / d.cols, (box.h - 40) / d.rows)))
    setView({ zoom, ox: (box.w - d.cols * zoom) / 2, oy: (box.h - d.rows * zoom) / 2 })
  }
  const fitted = useRef(false)
  const generated = useRef<MapDoc | null>(null)
  useEffect(() => { if (doc && box.w > 100 && !fitted.current) { fitted.current = true; fitView(doc) } }, [doc, box])

  useEffect(() => { setPoly([]); setGesture(null) }, [tool])

  const commit = (next: MapDoc, base: MapDoc | null = doc) => {
    if (!base || next === base) { if (next !== doc) setDoc(next); return }
    setPast((p) => [...p.slice(-80), base]); setFuture([]); setDoc(next)
  }
  const undo = () => { const last = past.at(-1); if (!last || !doc) return; setPast(past.slice(0, -1)); setFuture([doc, ...future]); setDoc(last); setSel([]) }
  const redo = () => { const nx = future[0]; if (!nx || !doc) return; setFuture(future.slice(1)); setPast([...past, doc]); setDoc(nx); setSel([]) }

  const floorCh = clearing ? CLEAR.floor : material
  const terrainCh = clearing ? CLEAR.terrain : terrain
  const skip: ItemFilter = { object: hidden.has('objects') || locked.has('objects'), light: hidden.has('lights') || locked.has('lights'), label: hidden.has('labels') || locked.has('labels'), opening: hidden.has('walls') || locked.has('walls'), wall: hidden.has('walls') || locked.has('walls'), foe: hidden.has('creatures') || locked.has('creatures') }

  // the map on screen: the map, and what is being dragged
  const shown = useMemo(() => {
    if (!doc || !gesture || gesture.k !== 'rect') return doc
    const { a, b } = gesture
    if (tool === 'room') return paintRect(doc, a.x, a.y, b.x, b.y, floorCh)
    if (tool === 'round') return paintEllipse(doc, a.x, a.y, b.x, b.y, floorCh)
    if (tool === 'corridor') return paintCorridor(doc, a.x, a.y, b.x, b.y, width, floorCh)
    if (tool === 'terrain') return paintRect(doc, a.x, a.y, b.x, b.y, terrainCh, 'terrain')
    return doc
  }, [doc, gesture, tool, floorCh, terrainCh, width])

  useEffect(() => {
    const c = canvas.current
    if (!c || !shown) return
    const id = requestAnimationFrame(() => {
      const dpr = window.devicePixelRatio || 1
      c.width = Math.round(box.w * dpr); c.height = Math.round(box.h * dpr)
      c.style.width = `${box.w}px`; c.style.height = `${box.h}px`
      const ctx = c.getContext('2d')!
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.fillStyle = '#0c0b10'; ctx.fillRect(0, 0, box.w, box.h)
      const { zoom: z, ox, oy } = view
      ctx.save(); ctx.translate(ox, oy)
      const vw = { x0: -ox / z, y0: -oy / z, x1: (box.w - ox) / z, y1: (box.h - oy) / z }
      drawMap(ctx, shown, z, { editor: true, grid: false, hidden, view: vw, onLoad: () => setRedraw((n) => n + 1) })
      if (grid && z >= 8) {
        ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 1; ctx.beginPath()
        const x0 = Math.max(0, Math.floor(vw.x0)), x1 = Math.min(shown.cols, Math.ceil(vw.x1)), y0 = Math.max(0, Math.floor(vw.y0)), y1 = Math.min(shown.rows, Math.ceil(vw.y1))
        for (let x = x0; x <= x1; x++) { ctx.moveTo(x * z + 0.5, y0 * z); ctx.lineTo(x * z + 0.5, y1 * z) }
        for (let y = y0; y <= y1; y++) { ctx.moveTo(x0 * z, y * z + 0.5); ctx.lineTo(x1 * z, y * z + 0.5) }
        ctx.stroke()
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1; ctx.strokeRect(-0.5, -0.5, shown.cols * z + 1, shown.rows * z + 1)
      // what a tool is about to do
      const accent = '#ffd23f'
      if (poly.length) {
        ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.setLineDash([6, 4]); ctx.beginPath()
        poly.forEach((p, i) => (i ? ctx.lineTo(p.x * z, p.y * z) : ctx.moveTo(p.x * z, p.y * z)))
        if (hover) ctx.lineTo(hover.x * z, hover.y * z)
        ctx.stroke(); ctx.setLineDash([])
        for (const p of poly) { ctx.beginPath(); ctx.arc(p.x * z, p.y * z, 4, 0, 7); ctx.fillStyle = accent; ctx.fill() }
      }
      if (gesture?.k === 'box') { ctx.strokeStyle = accent; ctx.setLineDash([5, 4]); ctx.lineWidth = 1; ctx.strokeRect(Math.min(gesture.a.x, gesture.b.x) * z, Math.min(gesture.a.y, gesture.b.y) * z, Math.abs(gesture.b.x - gesture.a.x) * z, Math.abs(gesture.b.y - gesture.a.y) * z); ctx.setLineDash([]) }
      if (gesture?.k === 'opening' || (tool === 'opening' && hover && !gesture)) {
        const o = gesture?.k === 'opening' ? openingFromDrag(shown, gesture.a.x, gesture.a.y, gesture.b.x, gesture.b.y) : (() => { const s = openingFromDrag(shown, hover!.x, hover!.y, hover!.x, hover!.y); return { ...s, len: openWidth } })()
        const l = openingLine({ ...o, id: '', kind: openKind })
        ctx.strokeStyle = accent; ctx.lineWidth = Math.max(3, z * 0.22); ctx.globalAlpha = 0.7; ctx.beginPath(); ctx.moveTo(l.x1 * z, l.y1 * z); ctx.lineTo(l.x2 * z, l.y2 * z); ctx.stroke(); ctx.globalAlpha = 1
      }
      if (hover && (tool === 'brush' || (tool === 'terrain' && terrainShape === 'brush'))) { ctx.strokeStyle = accent; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc((Math.floor(hover.x) + 0.5) * z, (Math.floor(hover.y) + 0.5) * z, (brush / 2) * z, 0, 7); ctx.stroke() }
      if (hover && tool === 'object' && !gesture) {
        const ghost = ghostObject(hover)
        if (ghost) { ctx.globalAlpha = 0.55; drawObject(ctx, ghost, z, () => setRedraw((n) => n + 1)); ctx.globalAlpha = 1 }
      }
      // the selection, and the handles to turn and size one object
      for (const r of sel) {
        const it = itemOf(shown, r)
        if (!it) continue
        ctx.strokeStyle = '#4fc3ff'; ctx.lineWidth = 2
        if (r.t === 'object') {
          const pts = objectOutline(it as DocObject)
          ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x * z, p.y * z) : ctx.moveTo(p.x * z, p.y * z))); ctx.closePath(); ctx.stroke()
        } else if (r.t === 'opening' || r.t === 'wall') {
          const l = r.t === 'opening' ? openingLine(it as never) : (it as { x1: number; y1: number; x2: number; y2: number })
          ctx.lineWidth = 6; ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.moveTo(l.x1 * z, l.y1 * z); ctx.lineTo(l.x2 * z, l.y2 * z); ctx.stroke(); ctx.globalAlpha = 1
        } else {
          const p = it as { x: number; y: number }
          ctx.beginPath(); ctx.arc(p.x * z, p.y * z, Math.max(8, z * 0.4), 0, 7); ctx.stroke()
        }
      }
      const h = handles()
      if (h) {
        ctx.fillStyle = '#4fc3ff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1
        ctx.beginPath(); ctx.arc(h.rotate.x * z, h.rotate.y * z, 6, 0, 7); ctx.fill(); ctx.stroke()
        ctx.fillRect(h.scale.x * z - 5, h.scale.y * z - 5, 10, 10); ctx.strokeRect(h.scale.x * z - 5, h.scale.y * z - 5, 10, 10)
      }
      ctx.restore()
    })
    return () => cancelAnimationFrame(id)
  })

  // ---- pointer -------------------------------------------------------------------------------------------------------------------------------

  const at = (e: { clientX: number; clientY: number }): Pt => {
    const r = canvas.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left - view.ox) / view.zoom, y: (e.clientY - r.top - view.oy) / view.zoom }
  }
  const cellOf = (p: Pt): Pt => ({ x: Math.min(doc!.cols - 1, Math.max(0, Math.floor(p.x))), y: Math.min(doc!.rows - 1, Math.max(0, Math.floor(p.y))) })
  const snapHalf = (v: number, free: boolean) => (snap && !free ? Math.round(v * 2) / 2 : Math.round(v * 100) / 100)
  const corner = (p: Pt, free: boolean): Pt => ({ x: Math.min(doc!.cols, Math.max(0, snap && !free ? Math.round(p.x) : snapHalf(p.x, false))), y: Math.min(doc!.rows, Math.max(0, snap && !free ? Math.round(p.y) : snapHalf(p.y, false))) })
  /** The handles of a single selected object: turn (above it) and size (its lower right corner), in cells. */
  function handles() {
    if (!doc || sel.length !== 1 || sel[0].t !== 'object' || tool !== 'select') return null
    const o = itemOf(shown ?? doc, sel[0]) as DocObject | undefined
    if (!o) return null
    const a = (o.rot * Math.PI) / 180, up = o.h / 2 + 18 / view.zoom
    const pts = objectOutline(o)
    return { rotate: { x: o.x + Math.sin(a) * up, y: o.y - Math.cos(a) * up }, scale: pts[2], o }
  }
  function ghostObject(p: Pt): DocObject | null {
    if (!doc) return null
    const x = snapHalf(p.x, false), y = snapHalf(p.y, false)
    if (pick.kind === 'image') {
      if (!pick.image) return null
      // a picture of a pack comes at its own size; another picture as wide as asked
      if (pick.w && pick.h) return { id: 'ghost', kind: 'image', image: pick.image, x, y, w: pick.w, h: pick.h, rot: placeRot, ...(pick.layer && pick.layer !== 'object' ? { layer: pick.layer } : {}) }
      const k = pictureAspect(pick.image)
      return { id: 'ghost', kind: 'image', image: pick.image, x, y, w: pictureSize, h: pictureSize * k, rot: placeRot }
    }
    const c = catalogItem(pick.kind)
    // whole-cell objects sit on cells, others on the nearest half
    const cx = c && c.w % 2 === 1 && snap ? Math.floor(p.x) + 0.5 : x, cy = c && c.h % 2 === 1 && snap ? Math.floor(p.y) + 0.5 : y
    return newObject(pick.kind, cx, cy, { rot: placeRot, id: 'ghost' })
  }

  const down = (e: React.PointerEvent) => {
    if (!doc) return
    const p = at(e)
    if (e.button === 1 || e.button === 2 || (e.button === 0 && space.current)) {
      e.preventDefault(); (e.target as HTMLElement).setPointerCapture(e.pointerId)
      setGesture({ k: 'pan', sx: e.clientX, sy: e.clientY, ox: view.ox, oy: view.oy }); return
    }
    if (e.button !== 0) return
    const c = cellOf(p)
    const capture = () => (e.target as HTMLElement).setPointerCapture(e.pointerId)
    switch (tool) {
      case 'select': {
        const h = handles()
        if (h) {
          const near = (q: Pt) => Math.hypot(q.x - p.x, q.y - p.y) * view.zoom < 10
          if (near(h.rotate)) { capture(); setGesture({ k: 'rotate', base: doc, ref: sel[0], c: { x: h.o.x, y: h.o.y }, a0: Math.atan2(p.y - h.o.y, p.x - h.o.x), rot0: h.o.rot }); return }
          if (near(h.scale)) { capture(); setGesture({ k: 'scale', base: doc, ref: sel[0], c: { x: h.o.x, y: h.o.y }, d0: Math.max(0.05, Math.hypot(p.x - h.o.x, p.y - h.o.y)), w0: h.o.w, h0: h.o.h }); return }
        }
        // a click inside an object already selected keeps the whole selection, so several can be dragged together
        const inSel = sel.find((r) => r.t === 'object' && inObject(itemOf(doc, r) as DocObject, p.x, p.y))
        const hit = inSel ?? itemAt(doc, p.x, p.y, { ...skip, floorObjects: false })
        if (!hit) { capture(); if (!e.shiftKey) setSel([]); setGesture({ k: 'box', a: p, b: p, add: e.shiftKey }); return }
        if (e.shiftKey) { setSel(hasRef(sel, hit) ? sel.filter((r) => !(r.t === hit.t && r.id === hit.id)) : [...sel, hit]); return }
        const refs = hasRef(sel, hit) ? sel : [hit]
        setSel(refs); capture()
        setGesture({ k: 'move', start: p, base: doc, refs, moved: false })
        return
      }
      case 'room': case 'round': case 'corridor': capture(); setGesture({ k: 'rect', a: c, b: c }); return
      case 'shape': {
        const q = corner(p, e.altKey)
        if (poly.length >= 3 && Math.hypot(q.x - poly[0].x, q.y - poly[0].y) < 0.5) { commit(paintPolygon(doc, poly, floorCh)); setPoly([]); return }
        setPoly([...poly, q]); return
      }
      case 'brush': capture(); commit(paintBrush(doc, c.x, c.y, brush, floorCh)); setGesture({ k: 'stroke', last: c }); return
      case 'fill': commit(floodFill(doc, c.x, c.y, floorCh)); return
      case 'terrain':
        if (terrainShape === 'fill') { commit(floodFill(doc, c.x, c.y, terrainCh, 'terrain')); return }
        capture()
        if (terrainShape === 'rect') { setGesture({ k: 'rect', a: c, b: c }); return }
        commit(paintBrush(doc, c.x, c.y, brush, terrainCh, 'terrain')); setGesture({ k: 'stroke', last: c }); return
      case 'wall': {
        const q = { x: snapHalf(p.x, e.altKey), y: snapHalf(p.y, e.altKey) }
        const last = poly.at(-1)
        if (last && (last.x !== q.x || last.y !== q.y)) {
          if (doc.walls.length >= LIMITS.walls) { void alertDialog(`A map can have ${LIMITS.walls} walls drawn by hand.`); return }
          commit({ ...doc, walls: [...doc.walls, { id: newId(), x1: last.x, y1: last.y, x2: q.x, y2: q.y, kind: wallKind }] })
        }
        setPoly([...poly.slice(-1), q]); return
      }
      case 'opening': capture(); setGesture({ k: 'opening', a: p, b: p }); return
      case 'object': {
        const o = ghostObject(p)
        if (!o) { void alertDialog('Choose an object or a picture first.'); return }
        if (doc.objects.length >= LIMITS.objects) { void alertDialog(`A map can have ${LIMITS.objects} objects.`); return }
        const placed = { ...o, id: newId() }
        // each placed thing of a pack is one of its variants, so ten barrels are not all alike
        if (pick.variants && pick.variants.length > 1) placed.image = pick.variants[Math.floor(Math.random() * pick.variants.length)]
        commit({ ...doc, objects: [...doc.objects, placed] }); return
      }
      case 'light': {
        if (doc.lights.length >= LIMITS.lights) return
        const x = snap ? Math.floor(p.x) + 0.5 : snapHalf(p.x, true), y = snap ? Math.floor(p.y) + 0.5 : snapHalf(p.y, true)
        commit({ ...doc, lights: [...doc.lights, { id: newId(), x, y, radius, color }] }); return
      }
      case 'label': {
        const x = snapHalf(p.x, false), y = snapHalf(p.y, false)
        const place = (text: string) => { if (doc.labels.length < LIMITS.labels) commit({ ...doc, labels: [...doc.labels, { id: newId(), x, y, text: text.slice(0, 80), size: numbering ? 0.8 : 0.5, gm: labelGm }] }) }
        if (numbering) { place(String(nextNumber)); setNextNumber(nextNumber + 1); return }
        void askText('New label', { label: 'Text', placeholder: 'Collapsed shrine', okLabel: 'Place' }).then((t) => { if (t?.trim()) place(t.trim()) })
      }
    }
  }

  const move = (e: React.PointerEvent) => {
    if (!doc) return
    const p = at(e)
    if (tool === 'shape' || tool === 'wall') setHover(tool === 'shape' ? corner(p, e.altKey) : { x: snapHalf(p.x, e.altKey), y: snapHalf(p.y, e.altKey) })
    else setHover(p)
    const g = gesture
    if (!g) return
    switch (g.k) {
      case 'pan': setView({ ...view, ox: g.ox + e.clientX - g.sx, oy: g.oy + e.clientY - g.sy }); return
      case 'rect': { const c = cellOf(p); if (c.x !== g.b.x || c.y !== g.b.y) setGesture({ ...g, b: c }); return }
      case 'stroke': {
        const c = cellOf(p)
        if (c.x === g.last.x && c.y === g.last.y) return
        const layer: Layer = tool === 'terrain' ? 'terrain' : 'floor', ch = layer === 'terrain' ? terrainCh : floorCh
        setDoc((cur) => (cur ? cellsBetween(g.last.x, g.last.y, c.x, c.y).reduce((d, q) => paintBrush(d, q.x, q.y, brush, ch, layer), cur) : cur))
        setGesture({ ...g, last: c }); return
      }
      case 'move': {
        let dx = p.x - g.start.x, dy = p.y - g.start.y
        if (!g.moved && Math.hypot(dx, dy) * view.zoom < 3) return
        if (snap && !e.altKey) { dx = Math.round(dx * 2) / 2; dy = Math.round(dy * 2) / 2 }
        setDoc(moveItems(g.base, g.refs, dx, dy)); if (!g.moved) setGesture({ ...g, moved: true }); return
      }
      case 'box': setGesture({ ...g, b: p }); return
      case 'rotate': {
        let rot = g.rot0 + ((Math.atan2(p.y - g.c.y, p.x - g.c.x) - g.a0) * 180) / Math.PI
        if (snap && !e.altKey) rot = Math.round(rot / 15) * 15
        setDoc(patchItem(g.base, g.ref, { rot: ((rot % 360) + 360) % 360 })); return
      }
      case 'scale': {
        let f = Math.hypot(p.x - g.c.x, p.y - g.c.y) / g.d0
        const w = Math.max(0.1, g.w0 * f), h = Math.max(0.1, g.h0 * f)
        if (snap && !e.altKey) { const s = Math.round(w * 4) / 4 / g.w0; f = s }
        setDoc(patchItem(g.base, g.ref, { w: +Math.max(0.1, Math.min(40, snap && !e.altKey ? g.w0 * f : w)).toFixed(3), h: +Math.max(0.1, Math.min(40, snap && !e.altKey ? g.h0 * f : h)).toFixed(3) })); return
      }
      case 'opening': setGesture({ ...g, b: p })
    }
  }

  const up = () => {
    const g = gesture
    if (!g || !doc) return
    setGesture(null)
    switch (g.k) {
      case 'rect': {
        const { a, b } = g
        if (tool === 'room') commit(paintRect(doc, a.x, a.y, b.x, b.y, floorCh))
        else if (tool === 'round') commit(paintEllipse(doc, a.x, a.y, b.x, b.y, floorCh))
        else if (tool === 'corridor') commit(paintCorridor(doc, a.x, a.y, b.x, b.y, width, floorCh))
        else if (tool === 'terrain') commit(paintRect(doc, a.x, a.y, b.x, b.y, terrainCh, 'terrain'))
        return
      }
      case 'move': case 'rotate': case 'scale': if (doc !== g.base) commit(doc, g.base); return
      case 'box': { const found = itemsIn(doc, g.a.x, g.a.y, g.b.x, g.b.y, skip); setSel(g.add ? [...sel, ...found.filter((r) => !hasRef(sel, r))] : found); return }
      case 'opening': {
        const dragged = Math.hypot(g.b.x - g.a.x, g.b.y - g.a.y) > 0.5
        const o = openingFromDrag(doc, g.a.x, g.a.y, g.b.x, g.b.y)
        const next = placeOpening(doc, { ...o, len: dragged ? o.len : openWidth, kind: openKind })
        if (next === doc) void alertDialog('A door or window needs floor on at least one side.')
        else commit(next)
      }
    }
  }

  // ---- keys ---------------------------------------------------------------------------------------------------------------------------------

  const finishShape = () => { if (doc && tool === 'shape' && poly.length >= 3) commit(paintPolygon(doc, poly, floorCh)); setPoly([]) }
  const nudge = (dx: number, dy: number) => { if (doc && sel.length) commit(moveItems(doc, sel, dx, dy)) }
  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      if (!doc || (e.target as HTMLElement).closest('input, textarea, select, [role=listbox], [role=dialog] .dialog')) return
      const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey
      if (e.key === ' ') { space.current = true; e.preventDefault(); return }
      if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return }
      if (mod && k === 'y') { e.preventDefault(); redo(); return }
      if (mod && k === 's') { e.preventDefault(); api.putMapDoc(wsId, scene.id, doc).then(() => { savedDoc.current = doc; setSaved('saved') }).catch(() => setSaved('failed')); return }
      if (mod && k === 'a') { e.preventDefault(); setTool('select'); setSel(itemsIn(doc, -1, -1, doc.cols + 1, doc.rows + 1, skip)); return }
      if (mod && k === 'c' && sel.length) { e.preventDefault(); clip.current = copyItems(doc, sel); return }
      if (mod && (k === 'v' || k === 'd')) {
        e.preventDefault()
        const from = k === 'd' ? (sel.length ? copyItems(doc, sel) : null) : clip.current
        if (!from) return
        const { doc: next, refs } = pasteItems(doc, from, 1, 1)
        commit(next); setSel(refs); setTool('select'); if (k === 'v') clip.current = copyItems(next, refs)
        return
      }
      if (mod) return
      if (e.key === 'Escape') { if (poly.length) setPoly([]); else if (gesture) setGesture(null); else setSel([]); return }
      if (e.key === 'Enter') { if (tool === 'shape') finishShape(); else if (tool === 'wall') setPoly([]); return }
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) { e.preventDefault(); commit(deleteItems(doc, sel)); setSel([]); return }
      if (e.key.startsWith('Arrow') && sel.length) {
        e.preventDefault(); const s = e.shiftKey ? 1 : 0.5
        nudge(e.key === 'ArrowLeft' ? -s : e.key === 'ArrowRight' ? s : 0, e.key === 'ArrowUp' ? -s : e.key === 'ArrowDown' ? s : 0); return
      }
      if (k === 'q' || k === 'e') {
        const deg = (k === 'q' ? -1 : 1) * (e.shiftKey ? 90 : 15)
        if (tool === 'object') setPlaceRot((r) => (((r + deg) % 360) + 360) % 360)
        else if (sel.length) commit(rotateItems(doc, sel, deg))
        return
      }
      if ((e.key === '[' || e.key === ']') && sel.length) { commit(scaleItems(doc, sel, e.key === ']' ? 1.1 : 1 / 1.1)); return }
      if (k === 'h' && sel.some((r) => r.t === 'object')) { let d = doc; for (const r of sel.filter((x) => x.t === 'object')) d = patchItem(d, r, { flip: !(itemOf(d, r) as DocObject).flip || undefined }); commit(d); return }
      if (k === 'x') { setClearing((c) => !c); return }
      if (k === 'g') { setGrid((g) => !g); return }
      if (e.key === '0') { fitView(); return }
      if (e.key === '?') { setHelp((h) => !h); return }
      const t = TOOLS.find((x) => x.key === k)
      if (t) setTool(t.id)
    }
    const keyup = (e: KeyboardEvent) => { if (e.key === ' ') space.current = false }
    window.addEventListener('keydown', keydown); window.addEventListener('keyup', keyup)
    return () => { window.removeEventListener('keydown', keydown); window.removeEventListener('keyup', keyup) }
  })

  // the wheel zooms about the pointer (a listener of its own: React's is passive and cannot stop the page scrolling)
  useEffect(() => {
    const c = canvas.current
    if (!c) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = c.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top
      setView((v) => {
        const zoom = Math.max(4, Math.min(120, v.zoom * Math.exp(-e.deltaY * 0.0015)))
        return { zoom, ox: mx - ((mx - v.ox) / v.zoom) * zoom, oy: my - ((my - v.oy) / v.zoom) * zoom }
      })
    }
    c.addEventListener('wheel', wheel, { passive: false })
    return () => c.removeEventListener('wheel', wheel)
  }, [doc === null])

  if (!doc) return <div className="map-editor-overlay" role="dialog" aria-label="Map editor"><p className="muted" style={{ padding: 20 }}>Opening the map…</p></div>

  // ---- making the scene ------------------------------------------------------------------------------------------------------------------

  const apply = async () => {
    const walls = wallSegments(doc, SCENE_PX)
    if (!walls.length && !docStats(doc).floor && !doc.objects.length) { await alertDialog('The map is empty. Draw some rooms first.'); return }
    const st = useTable.getState()
    const sceneWalls = st.walls
    if (!(await confirmDialog(`This makes the picture of “${scene.name}” from the map and replaces its ${sceneWalls.length} walls and doors with the ones the map makes, and the lights, difficult terrain and GM notes the editor placed before.${doc.foes.length ? ` The map's ${doc.foes.length} creatures become hidden tokens; creatures placed before that nobody has moved are replaced.` : ''} Other tokens stay where they are.`, { title: 'Make the scene from the map', okLabel: 'Make the scene' }))) return
    setBusy(true)
    try {
      const blob = await mapPicture(doc, SCENE_PX)
      const url = await uploadImage(wsId, new File([blob], `${scene.name || 'map'}.${blob.type === 'image/webp' ? 'webp' : 'png'}`, { type: blob.type }))
      if (!url) { setBusy(false); return }
      await api.putMapDoc(wsId, scene.id, doc)
      savedDoc.current = doc
      sendTable({ t: 'scene.update', id: scene.id, patch: { bg: url, width: doc.cols * SCENE_PX, height: doc.rows * SCENE_PX, grid: 'square', gridSize: SCENE_PX, gridX: 0, gridY: 0, dist: 5, unit: 'ft' } })
      for (let i = 0; i < sceneWalls.length; i += 100) sendTable({ t: 'wall.delete', ids: sceneWalls.slice(i, i + 100).map((w) => w.id) })
      for (let i = 0; i < walls.length; i += 200) sendTable({ t: 'wall.add', sceneId: scene.id, walls: walls.slice(i, i + 200) })
      const old = st.tokens.filter((t) => t.data?.editorLight).map((t) => t.id)
      for (let i = 0; i < old.length; i += 100) sendTable({ t: 'token.delete', ids: old.slice(i, i + 100) })
      for (const l of tableLights(doc, SCENE_PX, 5)) sendTable({ t: 'token.add', sceneId: scene.id, token: { name: 'Light', hidden: true, x: l.x, y: l.y, data: { editorLight: true, lightSource: true, light: { bright: l.bright, dim: l.dim, color: l.color } } } })
      // the terrain and GM notes the editor made last time are found by their exact place, and replaced
      const prev = appliedDoc.current
      const key = (pts: { x: number; y: number }[]) => pts.map((q) => `${Math.round(q.x)},${Math.round(q.y)}`).join(';')
      const oldAreas = new Set(prev ? terrainAreas(prev, SCENE_PX).map((a) => key(a.points)) : [])
      const oldNotes = new Set(prev ? prev.labels.filter((l) => l.gm).map((l) => `${l.text}@${key([labelSpot(l)])}`) : [])
      const stale = st.drawings.filter((d) => (d.terrain && oldAreas.has(key(d.points))) || (d.kind === 'text' && d.gmOnly && oldNotes.has(`${d.text}@${key(d.points)}`))).map((d) => d.id)
      for (let i = 0; i < stale.length; i += 100) sendTable({ t: 'draw.delete', ids: stale.slice(i, i + 100) })
      for (const a of terrainAreas(doc, SCENE_PX)) sendTable({ t: 'draw.add', sceneId: scene.id, kind: 'rect', points: a.points, color: '#6fb3d9', width: 1, fill: '', gmOnly: true, terrain: true })
      for (const l of doc.labels.filter((x) => x.gm)) sendTable({ t: 'draw.add', sceneId: scene.id, kind: 'text', points: [labelSpot(l)], color: '#ffd23f', width: Math.min(40, Math.max(1, Math.round((l.size * SCENE_PX * 0.7 - 14) / 3))), text: l.text, gmOnly: true })
      await placeFoes(st.tokens)
      appliedDoc.current = doc
      onClose()
    } catch (e: any) { setBusy(false); await alertDialog(e.message ?? 'The map could not be applied.') }
  }

  // the map's creatures become hidden tokens: creatures of a library become pages of the world first. Those placed before that nobody has
  // moved are taken away and placed again; one the GM moved stays, and is not placed twice.
  const placeFoes = async (tokens: { id: string; x: number; y: number; data: Record<string, any> }[]) => {
    const before = tokens.filter((t) => t.data?.editorFoe)
    const moved = new Set(before.filter((t) => t.x !== t.data.editorFoe.x || t.y !== t.data.editorFoe.y).map((t) => t.data.editorFoe.id as string))
    const stale = before.filter((t) => !moved.has(t.data.editorFoe.id)).map((t) => t.id)
    for (let i = 0; i < stale.length; i += 100) sendTable({ t: 'token.delete', ids: stale.slice(i, i + 100) })
    const pages = new Map<string, string | null>()
    for (const ref of new Set(doc.foes.map((f) => f.ref))) pages.set(ref, ref.startsWith('lib:') ? (await importToWorld(ref.slice(4)))?.id ?? null : ref)
    const foes = doc.foes.filter((f) => !moved.has(f.id) && pages.get(f.ref))
      .map((f) => ({ id: f.id, pageId: pages.get(f.ref)!, x: Math.round(f.x * SCENE_PX), y: Math.round(f.y * SCENE_PX), size: f.size, role: f.role }))
    if (foes.length) sendTable({ t: 'foes.place', sceneId: scene.id, foes })
  }

  const close = async () => {
    if (doc !== savedDoc.current && saved !== 'saved') {
      try { await api.putMapDoc(wsId, scene.id, doc) } catch {
        if (!(await confirmDialog('The latest changes to the map could not be saved. Close anyway and lose them?', { title: 'Close the map editor', okLabel: 'Close without saving', danger: true }))) return
      }
    }
    onClose()
  }

  const stats = docStats(doc)
  const hasFloor = stats.floor > 0
  const toolOptions = (() => {
    const paintToggle = (
      <span className="seg" role="group" aria-label="Paint or clear">
        <button className={!clearing ? 'on' : ''} aria-pressed={!clearing} onClick={() => setClearing(false)}>Paint</button>
        <button className={clearing ? 'on' : ''} aria-pressed={clearing} title="Clear instead of painting (X)" onClick={() => setClearing(true)}>Clear</button>
      </span>
    )
    const materialPick = (
      <label className="sv-mini">Floor
        <Select className="input" style={{ width: 170 }} value={material} onChange={setMaterial} title="Floor material">
          {[<option key="1" value="1">The look's own ({MATERIALS.find((m) => m.id === THEMES[doc.theme].material)?.name})</option>, ...MATERIALS.map((m) => <option key={m.ch} value={m.ch}>{m.name}</option>)]}
        </Select>
      </label>
    )
    const brushSize = <label className="sv-mini">Brush<input className="input tt-num" type="number" min={1} max={15} aria-label="Brush size in cells" value={brush} onChange={(e) => setBrush(Math.min(15, Math.max(1, Number(e.target.value) || 1)))} /></label>
    switch (tool) {
      case 'select': return <span className="muted me-hint">Click to select, Shift to add, drag an empty spot to select an area. Drag the round handle to turn, the square one to size.</span>
      case 'room': case 'round': return <>{paintToggle}{!clearing && materialPick}<span className="muted me-hint">Drag from corner to corner.</span></>
      case 'shape': return <>{paintToggle}{!clearing && materialPick}<span className="muted me-hint">Click the corners. Click the first one again, press Enter or double click to finish.</span></>
      case 'brush': return <>{paintToggle}{!clearing && materialPick}{brushSize}</>
      case 'corridor': return <>{paintToggle}{!clearing && materialPick}<label className="sv-mini">Width<input className="input tt-num" type="number" min={1} max={8} aria-label="Corridor width in cells" value={width} onChange={(e) => setWidth(Math.min(8, Math.max(1, Number(e.target.value) || 1)))} /></label></>
      case 'fill': return <>{paintToggle}{!clearing && materialPick}<span className="muted me-hint">Click a room to give its whole floor another material.</span></>
      case 'terrain': return (
        <>
          {paintToggle}
          {!clearing && <label className="sv-mini">Terrain<Select className="input" style={{ width: 150 }} value={terrain} onChange={setTerrain} title="Kind of terrain">{TERRAINS.map((t) => <option key={t.ch} value={t.ch}>{t.name}{t.difficult ? ' (difficult)' : ''}</option>)}</Select></label>}
          <span className="seg" role="group" aria-label="Terrain shape">
            {(['brush', 'rect', 'fill'] as const).map((s) => <button key={s} className={terrainShape === s ? 'on' : ''} aria-pressed={terrainShape === s} onClick={() => setTerrainShape(s)}>{s === 'brush' ? 'Brush' : s === 'rect' ? 'Box' : 'Fill'}</button>)}
          </span>
          {terrainShape === 'brush' && brushSize}
        </>
      )
      case 'wall': return <><label className="sv-mini">Kind<Select className="input" style={{ width: 230 }} value={wallKind} onChange={(v) => setWallKind(v as FreeWallKind)} title="Kind of wall">{WALL_KINDS.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</Select></label><span className="muted me-hint">Click point after point. Enter, Escape or a double click ends the wall.</span></>
      case 'opening': return (
        <>
          <label className="sv-mini">Kind<Select className="input" style={{ width: 160 }} value={openKind} onChange={(v) => setOpenKind(v as OpeningKind)} title="Kind of opening">{OPENINGS.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</Select></label>
          <label className="sv-mini">Cells wide<input className="input tt-num" type="number" min={1} max={30} aria-label="Width of a clicked opening in cells" value={openWidth} onChange={(e) => setOpenWidth(Math.min(30, Math.max(1, Number(e.target.value) || 1)))} /></label>
          <span className="muted me-hint">Click an edge, or drag along a wall for any width. The same click again takes it away.</span>
        </>
      )
      case 'object': return (
        <>
          <b className="me-pick">{pick.kind === 'image' ? 'Picture' : catalogItem(pick.kind)?.name}</b>
          {pick.kind === 'image' && pick.w && pick.h ? <span className="muted me-hint">{pick.w} × {pick.h} cells{pick.variants && pick.variants.length > 1 ? `, one of ${pick.variants.length} variants each time` : ''}</span> : null}
          {pick.kind === 'image' && !(pick.w && pick.h) && <label className="sv-mini">Cells across<input className="input tt-num" type="number" min={0.5} max={40} step={0.5} aria-label="Picture size in cells" value={pictureSize} onChange={(e) => setPictureSize(Math.min(40, Math.max(0.5, Number(e.target.value) || 1)))} /></label>}
          <label className="sv-mini">Turn<input className="input tt-num" type="number" step={15} aria-label="Turn of new objects in degrees" value={placeRot} onChange={(e) => setPlaceRot(((Number(e.target.value) || 0) % 360 + 360) % 360)} /></label>
          <span className="muted me-hint">Click to place. Q and E turn it first. Pick another on the right.</span>
        </>
      )
      case 'light': return <><label className="sv-mini">Radius<input className="input tt-num" type="number" min={1} max={30} aria-label="Light radius in cells" value={radius} onChange={(e) => setRadius(Math.min(30, Math.max(1, Number(e.target.value) || 1)))} /></label><input className="tt-color" type="color" aria-label="Light colour for new lights" value={color} onChange={(e) => setColor(e.target.value)} /></>
      case 'label': return (
        <>
          <label className="tt-check"><input type="checkbox" checked={numbering} onChange={(e) => setNumbering(e.target.checked)} />Room numbers</label>
          {numbering && <label className="sv-mini">Next<input className="input tt-num" type="number" min={1} max={999} aria-label="Next room number" value={nextNumber} onChange={(e) => setNextNumber(Math.max(1, Number(e.target.value) || 1))} /></label>}
          <label className="tt-check"><input type="checkbox" checked={labelGm} onChange={(e) => setLabelGm(e.target.checked)} />Only the GM sees them</label>
        </>
      )
    }
  })()

  const resize = () => {
    const c = Number(size.cols), r = Number(size.rows)
    const left = anchor === 'c' ? Math.floor((c - doc.cols) / 2) : 0, top = anchor === 'c' ? Math.floor((r - doc.rows) / 2) : 0
    commit(resizeDoc(doc, c, r, left, top)); setSel([])
  }
  // a dungeon nobody has changed since it was made is replaced without asking, so trying one after another is quick
  const generate = async (r: DungeonResult) => {
    const resized = r.doc.cols !== doc.cols || r.doc.rows !== doc.rows ? ` The map becomes ${r.doc.cols} × ${r.doc.rows} cells.` : ''
    if (hasFloor && doc !== generated.current && !(await confirmDialog(`Everything on this map is replaced by a new dungeon.${resized} Undo brings it back.`, { title: 'Generate a dungeon', okLabel: 'Generate' }))) return false
    generated.current = r.doc
    commit(r.doc); setSel([])
    if (resized) fitView(r.doc)
    return true
  }
  const showRoom = (r: DungeonRoom) => {
    const zoom = Math.max(6, Math.min(80, Math.min((box.w - 40) / (r.w + 6), (box.h - 40) / (r.h + 6))))
    setView({ zoom, ox: box.w / 2 - (r.x + r.w / 2) * zoom, oy: box.h / 2 - (r.y + r.h / 2) * zoom })
  }
  const upload = async () => {
    const f = await pickImage()
    if (!f) return
    const url = await uploadImage(wsId, f)
    if (!url) return
    setPictures((l) => [{ url, filename: f.name, tags: [] }, ...(l ?? [])])
    setPick({ kind: 'image', image: url }); setTool('object')
  }

  return (
    <div className="map-editor-overlay" role="dialog" aria-label="Map editor">
      <div className="map-editor-bar">
        <b>Map editor</b>
        <span className="muted me-saved" aria-live="polite">{saved === 'saved' ? 'Saved' : saved === 'saving' ? 'Saving…' : saved === 'failed' ? 'Not saved: the server cannot be reached' : 'Changes not saved yet'}</span>
        <button className="btn sm" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!past.length} onClick={undo}><Undo2 size={14} /></button>
        <button className="btn sm" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={!future.length} onClick={redo}><Redo2 size={14} /></button>
        <label className="tt-check"><input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} />Grid</label>
        <label className="tt-check" title="Things snap to the grid and to half cells; hold Alt to place freely"><input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} />Snap</label>
        <button className="btn sm" title="Fit the map to the window (0)" aria-label="Fit the map to the window" onClick={() => fitView()}><Maximize size={14} /></button>
        <span className="muted" style={{ fontSize: 12 }}>{Math.round((view.zoom / SCENE_PX) * 100)}%</span>
        <button className="btn sm" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" onClick={() => setHelp(!help)}><HelpCircle size={14} /></button>
        <span className="grow" />
        <button className="btn primary" disabled={busy} onClick={apply}>{busy ? 'Making the scene…' : 'Make the scene'}</button>
        <button className="btn" aria-label="Close the map editor" onClick={() => void close()}><X size={14} /></button>
      </div>
      <div className="map-editor-bar me-options">{toolOptions}</div>
      <div className="me-body">
        <div className="me-tools" role="toolbar" aria-label="Tools" aria-orientation="vertical">
          {TOOLS.map((t) => <button key={t.id} className={tool === t.id ? 'on' : ''} aria-pressed={tool === t.id} title={`${t.label} (${t.key.toUpperCase()})`} aria-label={t.label} onClick={() => setTool(t.id)}>{t.icon}</button>)}
        </div>
        <div className="me-canvas" ref={wrap}>
          <canvas ref={canvas} aria-label="Map" data-view={fitted.current ? `${view.zoom} ${view.ox} ${view.oy}` : undefined} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={() => setHover(null)}
            onPointerCancel={() => setGesture(null)} onDoubleClick={() => { if (tool === 'shape') finishShape(); else if (tool === 'wall') setPoly([]) }} onContextMenu={(e) => e.preventDefault()}
            style={{ touchAction: 'none', cursor: gesture?.k === 'pan' ? 'grabbing' : tool === 'select' ? 'default' : 'crosshair' }} />
          <div className="me-status muted">
            {hover && `${Math.floor(hover.x) + 1}, ${Math.floor(hover.y) + 1} · `}{[count(stats.floor, 'cell of floor', 'cells of floor'), count(stats.openings, 'opening'), count(stats.walls, 'wall'), count(stats.objects, 'object'), count(stats.lights, 'light'), count(stats.labels, 'label'), ...(stats.foes ? [count(stats.foes, 'creature')] : [])].join(' · ')}
          </div>
          {help && (
            <div className="me-help" role="dialog" aria-label="Keyboard shortcuts">
              <b>Keyboard shortcuts</b>
              <table><tbody>{SHORTCUTS.map(([k, v]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{v}</td></tr>)}</tbody></table>
              <button className="btn sm" onClick={() => setHelp(false)}>Close</button>
            </div>
          )}
        </div>
        <aside className="me-side">
          <Inspector doc={doc} sel={sel.filter((r) => itemOf(doc, r))} onPatch={(r, p) => commit(patchItem(doc, r, p))} onDelete={() => { commit(deleteItems(doc, sel)); setSel([]) }} />
          <div className="seg me-tabs" role="tablist">
            {(['objects', 'layers', 'map', 'dungeon'] as const).map((p) => <button key={p} role="tab" aria-selected={panel === p} className={panel === p ? 'on' : ''} onClick={() => setPanel(p)}>{{ objects: 'Objects', layers: 'Layers', map: 'Map', dungeon: 'Dungeon' }[p]}</button>)}
          </div>
          {panel === 'objects' && <ObjectPalette pick={pick} pictures={pictures} packs={packs} onUpload={() => void upload()} onPick={(p) => { setPick(p); setTool('object') }} />}
          {panel === 'layers' && (
            <>
              <LayersPanel hidden={hidden} locked={locked} onToggle={(layer, what) => {
                const set = what === 'hidden' ? setHidden : setLocked
                set((s) => { const n = new Set(s); if (n.has(layer)) n.delete(layer); else n.add(layer); return n })
                setSel((cur) => cur.filter((r) => LAYER_OF[r.t] !== layer))
              }} />
              <p className="muted tt-hint">Hidden layers are still part of the map and its picture. Locked layers cannot be selected, so you can work on what lies under them.</p>
            </>
          )}
          {panel === 'dungeon' && <DungeonPanel wsId={wsId} onFoes={(foes) => { const next = { ...doc, foes }; if (doc === generated.current) generated.current = next; commit(next); setSel([]) }} cols={doc.cols} rows={doc.rows} theme={doc.theme} pictures={pictures} packs={packLibs} looks={looks} onGenerate={generate} onFocus={showRoom} />}
          {panel === 'map' && (
            <div className="tt-form">
              <label className="sv-mini">Look
                <Select className="input" value={doc.theme} onChange={(v) => commit({ ...doc, theme: v as ThemeId })} title="Look of the map">{Object.entries(THEMES).map(([k, t]) => <option key={k} value={k}>{t.name}</option>)}</Select>
              </label>
              <p className="muted tt-hint">{THEMES[doc.theme].outdoor ? 'Outdoors the ground is everywhere and only the walls you draw are walls. Paint floor for roads, paths and clearings.' : 'Indoors the walls are where the floor ends.'}</p>
              <label className="sv-mini">Edges
                <Select className="input" title="How the edges of floor and terrain run" value={doc.edges ?? 'square'}
                  onChange={(v) => { const { edges: _, ...rest } = doc; commit(v === 'cut' || v === 'smooth' ? { ...rest, edges: v } : rest) }}>
                  <option value="square">Square, along the grid</option>
                  <option value="cut">Steps and bends cut at an angle</option>
                  <option value="smooth">Smooth curves, for caves</option>
                </Select>
              </label>
              <p className="muted tt-hint">{doc.edges ? 'Walls on the table follow the same lines. Water, lava and other terrain get round edges. Doorways stay as they are.' : 'Every wall runs along the grid.'}</p>
              {(doc.look || (looks && (looks.floors.length > 0 || looks.walls.length > 0))) && (
                <label className="sv-mini">Floors and walls
                  <Select className="input" title="Floors and walls of the map" value={doc.look ? (Object.entries(DUNGEON_KINDS).find(([, k]) => k.name === doc.look!.name)?.[0] ?? 'own-look') : ''}
                    onChange={(v) => {
                      if (!v) { const { look: _, ...rest } = doc; commit(rest); return }
                      if (v === 'own-look' || !looks) return
                      const look = packLookFor(looks, v, DUNGEON_KINDS[v as DungeonKind].name)
                      if (look) commit({ ...doc, look })
                    }}>
                    <option value="">Drawn by Chronicle</option>
                    {doc.look && !Object.values(DUNGEON_KINDS).some((k) => k.name === doc.look!.name) && <option value="own-look">{doc.look.name ?? 'From asset packs'}</option>}
                    {looks && Object.entries(DUNGEON_KINDS).map(([k, d]) => <option key={k} value={k}>From the packs: {d.name}</option>)}
                  </Select>
                </label>
              )}
              <b>Size</b>
              <div className="tt-row">
                <label className="sv-mini">Cells wide<input className="input tt-num" type="number" min={5} max={150} aria-label="Cells wide" value={size.cols} onChange={(e) => setSize({ ...size, cols: e.target.value })} /></label>
                <label className="sv-mini">high<input className="input tt-num" type="number" min={5} max={150} aria-label="Cells high" value={size.rows} onChange={(e) => setSize({ ...size, rows: e.target.value })} /></label>
              </div>
              <div className="tt-row">
                <Select className="input" value={anchor} onChange={(v) => setAnchor(v as 'tl' | 'c')} title="Where the map grows or shrinks">
                  <option value="tl">Grow or shrink at the right and bottom</option><option value="c">Grow or shrink on every side</option>
                </Select>
                <button className="btn sm" onClick={resize}>Resize</button>
              </div>
              <p className="muted tt-hint">A dungeon made by itself, furnished from the libraries you choose, is on the Dungeon tab.</p>
              <b>Start again</b>
              <button className="btn sm danger" onClick={async () => { if (await confirmDialog('Every room, door, object, light and label on this map is removed. Undo brings them back.', { title: 'Clear the map', okLabel: 'Clear', danger: true })) { commit(emptyDoc(doc.cols, doc.rows, doc.theme)); setSel([]) } }}>Clear the map</button>
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Where a GM note on the table starts (its top left corner, in scene pixels), so its middle is where the label is. */
function labelSpot(l: { x: number; y: number; text: string; size: number }) {
  const fs = l.size * SCENE_PX * 0.7
  return { x: Math.round(l.x * SCENE_PX - (l.text.length * fs * 0.55) / 2), y: Math.round(l.y * SCENE_PX - fs * 0.6) }
}
