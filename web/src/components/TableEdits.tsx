import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { useStore } from '../store'
import { isLightSource, sendTable, useTable, type Drawing, type Pin } from '../tabletop/state'
import { Select } from './Select'
import { confirmDialog } from '../lib/dialog'
import type { PageMeta } from '../types'
import { PagePicker } from './PagePicker'

// Changing a drawing or a pin after it was placed: clicked on the map with the Select tool, edited here in the side panel.

const SWATCHES = ['#ff5252', '#ffb300', '#66bb6a', '#29b6f6', '#ab47bc', '#ffffff', '#212121']
const AREAS = new Set(['cone', 'beam', 'blast', 'cube'])
const FILLABLE = new Set(['rect', 'ellipse', 'polygon'])
const NAMES: Record<string, string> = { free: 'Pen line', line: 'Line', arrow: 'Arrow', polygon: 'Shape', rect: 'Box', ellipse: 'Circle', text: 'Text', cone: 'Cone', beam: 'Ray', blast: 'Burst', cube: 'Cube' }

export const drawingTitle = (d: Drawing) => (AREAS.has(d.kind) ? `Spell area: ${NAMES[d.kind]}` : NAMES[d.kind] ?? 'Drawing')

/** Direction (degrees clockwise from the top) and length (in the scene's unit) of a spell area drawn from its first point to its last. */
export function areaAim(d: Pick<Drawing, 'points'>, gridSize: number, dist: number) {
  const a = d.points[0], b = d.points[d.points.length - 1]
  const dx = b.x - a.x, dy = b.y - a.y
  const deg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360
  return { dir: Math.round(deg), len: Math.round((Math.hypot(dx, dy) / gridSize) * dist * 10) / 10 }
}

/** The points of a spell area aimed another way, or made longer or shorter, from the same origin. */
export function aimedPoints(d: Pick<Drawing, 'points'>, dir: number, len: number, gridSize: number, dist: number) {
  const a = d.points[0]
  const px = (len / dist) * gridSize
  const r = (dir * Math.PI) / 180
  return [a, { x: Math.round(a.x + Math.sin(r) * px), y: Math.round(a.y - Math.cos(r) * px) }]
}

export function DrawingPanel({ drawing }: { drawing: Drawing }) {
  const gm = useTable((s) => s.role === 'gm')
  const scene = useTable((s) => s.scenes.find((x) => x.id === s.sceneId))
  const patch = (p: Record<string, unknown>) => sendTable({ t: 'draw.update', id: drawing.id, patch: p })
  const [text, setText] = useState(drawing.text)
  useEffect(() => setText(drawing.text), [drawing.id, drawing.text])
  const aim = scene && AREAS.has(drawing.kind) ? areaAim(drawing, scene.gridSize, scene.dist) : null
  const colour = drawing.color.slice(0, 7)
  const fillAlpha = drawing.fill.length === 9 ? drawing.fill.slice(7) : '59'
  return (
    <div className="tt-form" role="group" aria-label="Change the drawing">
      <div className="tt-swatches" role="group" aria-label="Colour">
        {SWATCHES.map((c) => <button key={c} className={`tt-swatch${colour.toLowerCase() === c ? ' on' : ''}`} style={{ background: c }} title={c} aria-label={`Colour ${c}`} onClick={() => patch({ color: c, ...(drawing.fill ? { fill: c + fillAlpha } : {}) })} />)}
      </div>
      {drawing.kind === 'text'
        ? <label>Words<input className="input" maxLength={200} value={text} aria-label="Words on the map" onChange={(e) => setText(e.target.value)} onBlur={() => text.trim() && text !== drawing.text && patch({ text: text.trim() })} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} /></label>
        : <label>Width<input type="range" min={1} max={16} aria-label="Line width" value={drawing.width} onChange={(e) => patch({ width: Number(e.target.value) })} /></label>}
      {FILLABLE.has(drawing.kind) && <label className="tt-check"><input type="checkbox" checked={!!drawing.fill} onChange={(e) => patch({ fill: e.target.checked ? colour + '59' : '' })} />Filled</label>}
      {aim && scene && (
        <div className="tt-row">
          <label>Points to (degrees)<input className="input tt-num" type="number" min={0} max={359} aria-label="Direction in degrees" defaultValue={aim.dir} key={`d${aim.dir}`} onBlur={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && n !== aim.dir) patch({ points: aimedPoints(drawing, ((n % 360) + 360) % 360, aim.len, scene.gridSize, scene.dist) }) }} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} /></label>
          <label>{drawing.kind === 'blast' ? 'Radius' : 'Length'} ({scene.unit})<input className="input tt-num" type="number" min={1} aria-label="Length" defaultValue={aim.len} key={`l${aim.len}`} onBlur={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && n > 0 && n !== aim.len) patch({ points: aimedPoints(drawing, aim.dir, n, scene.gridSize, scene.dist) }) }} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} /></label>
        </div>
      )}
      {aim && <div className="tt-row">
        <button className="btn sm" title="Turn it 45 degrees to the left" onClick={() => scene && patch({ points: aimedPoints(drawing, (aim.dir + 315) % 360, aim.len, scene.gridSize, scene.dist) })}>↺ 45°</button>
        <button className="btn sm" title="Turn it 45 degrees to the right" onClick={() => scene && patch({ points: aimedPoints(drawing, (aim.dir + 45) % 360, aim.len, scene.gridSize, scene.dist) })}>↻ 45°</button>
      </div>}
      {AREAS.has(drawing.kind) && <AreaCarrier drawing={drawing} />}
      {gm && <label className="tt-check"><input type="checkbox" checked={drawing.gmOnly} onChange={(e) => patch({ gmOnly: e.target.checked })} />GM only</label>}
      {gm && FILLABLE.has(drawing.kind) && <label className="tt-check"><input type="checkbox" checked={!!drawing.terrain} onChange={(e) => patch({ terrain: e.target.checked })} />Difficult terrain</label>}
      <p className="muted tt-hint">Drag it on the map to move it.</p>
      <button className="btn sm danger" onClick={() => { sendTable({ t: 'draw.delete', ids: [drawing.id] }); useTable.setState({ selectedDrawing: null }) }}><Trash2 size={13} /> Remove</button>
    </div>
  )
}

/** Which token a spell area moves with: a burst is centred on the token when it is picked, a cone keeps its place beside it. */
function AreaCarrier({ drawing }: { drawing: Drawing }) {
  const gm = useTable((s) => s.role === 'gm')
  const me = useTable((s) => s.you?.id)
  const all = useTable((s) => s.tokens)
  const tokens = all.filter((t) => !isLightSource(t) && (gm || (!!me && t.owners.includes(me))))
  const pick = (id: string) => {
    if (!id) return sendTable({ t: 'draw.update', id: drawing.id, patch: { tokenId: null } })
    const t = all.find((x) => x.id === id)
    if (!t) return
    const a = drawing.points[0]
    const points = drawing.kind === 'blast' ? drawing.points.map((p) => ({ x: p.x - a.x + t.x, y: p.y - a.y + t.y })) : undefined
    sendTable({ t: 'draw.update', id: drawing.id, patch: { tokenId: id, ...(points ? { points } : {}) } })
  }
  if (!tokens.length && !drawing.tokenId) return null
  return (
    <label>Moves with
      <Select className="input" value={drawing.tokenId ?? ''} title="The token this area moves with" onChange={pick}>
        <option value="">Stays where it is</option>
        {tokens.map((t) => <option key={t.id} value={t.id}>{t.name || 'Unnamed token'}</option>)}
      </Select>
    </label>
  )
}

/** The scene a pin leads to (the city on the world map), or none. */
export function PinSceneSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const scenes = useTable((s) => s.scenes)
  const here = useTable((s) => s.sceneId)
  return (
    <Select className="input" value={value} onChange={onChange} title="Scene the pin leads to">
      <option value="">Leads to no scene</option>
      {scenes.filter((s) => s.id !== here).map((s) => <option key={s.id} value={s.id}>{s.folder ? `${s.folder} › ${s.name}` : s.name}</option>)}
    </Select>
  )
}

export function PinPanel({ pin }: { pin: Pin }) {
  const [label, setLabel] = useState(pin.label)
  useEffect(() => setLabel(pin.label), [pin.id, pin.label])
  const page = useStore((s) => (pin.pageId ? s.data.pages.find((p) => p.id === pin.pageId) : undefined))
  const target = useTable((s) => (pin.goesTo ? s.scenes.find((x) => x.id === pin.goesTo) ?? null : null))
  const active = useTable((s) => s.active)
  const patch = (p: Record<string, unknown>) => sendTable({ t: 'pin.update', id: pin.id, patch: p })
  return (
    <div className="tt-form" role="group" aria-label="Change the pin">
      {target && (
        <div className="tt-row">
          {target.id === active
            ? <span className="grow muted">The players are on {target.name}.</span>
            : <button className="btn sm primary grow" title="Bring every player, and the table's screen, to that scene" onClick={() => sendTable({ t: 'scene.activate', id: target.id })}>Move the players to {target.name}</button>}
          <button className="btn sm" title="Look at that scene yourself; the players stay where they are" onClick={() => sendTable({ t: 'view', sceneId: target.id })}>Look at it</button>
        </div>
      )}
      <label>Label<input className="input" maxLength={60} value={label} aria-label="Pin label" onChange={(e) => setLabel(e.target.value)} onBlur={() => label.trim() && label !== pin.label && patch({ label: label.trim() })} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} /></label>
      <label>Leads to<PinSceneSelect value={pin.goesTo ?? ''} onChange={(v) => patch({ goesTo: v || null })} /></label>
      {pin.pageId
        ? <div className="tt-row"><span className="grow ellipsis">Opens “{page?.title || 'a page'}”</span><button className="btn sm" onClick={() => useStore.getState().navigate({ type: 'page', id: pin.pageId! })}>Open</button><button className="btn ghost sm" onClick={() => patch({ pageId: null })}>Not a page</button></div>
        : <PagePicker placeholder="Open a page when clicked…" onPick={(p: PageMeta) => patch({ pageId: p.id })} />}
      <label className="tt-check"><input type="checkbox" checked={pin.gmOnly} onChange={(e) => patch({ gmOnly: e.target.checked })} />Only I see this pin</label>
      <p className="muted tt-hint">Drag the pin on the map to move it.</p>
      <button className="btn sm danger" onClick={async () => { if (await confirmDialog(`The pin “${pin.label}” is removed.`, { title: 'Remove the pin', okLabel: 'Remove', danger: true })) { sendTable({ t: 'pin.delete', id: pin.id }); useTable.setState({ selectedPin: null }) } }}><Trash2 size={13} /> Remove</button>
    </div>
  )
}
