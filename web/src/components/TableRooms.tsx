import { BookOpen, Eye, MapPinned, ScrollText } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../api'
import { alertDialog } from '../lib/dialog'
import { useStore } from '../store'
import type { DocRoom, MapDoc } from '../tabletop/mapdoc'
import { boxOf, chunksOf, roomRects } from '../tabletop/rooms'
import { sendTable, useTable, type Scene } from '../tabletop/state'

// The room key of a dungeon made with the generator, while playing it: each room with the text to read aloud and the GM's notes,
// read out at the table, shown through the fog, made a region that does both when the party walks in, or written into a page.
// The rooms are kept with the map (its map document), which only the owner account reads and writes.

export function RoomKey({ scene, wsId, again }: { scene: Scene; wsId: string; /** changes when the map was edited, to load it again */ again: unknown }) {
  const owner = useStore((s) => s.user?.role === 'owner')
  const triggers = useTable((s) => s.triggers)
  const [doc, setDoc] = useState<MapDoc | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  useEffect(() => {
    if (!owner) return
    let live = true
    api.getMapDoc(wsId, scene.id).then((r) => { const d = r.doc as MapDoc | null; if (live) setDoc(d?.v === 2 ? d : null) }).catch(() => live && setDoc(null))
    return () => { live = false }
  }, [wsId, scene.id, owner, again])
  if (!owner) return null
  const rooms = doc?.rooms ?? []
  if (!doc || !rooms.length) return <p className="muted tt-hint">A dungeon made with the generator (Edit map, Dungeon) brings its rooms here: what to read aloud, your notes, and each room shown through the fog in one click.</p>

  const save = async (n: number, patch: Partial<DocRoom>) => {
    const next = { ...doc, rooms: rooms.map((r) => (r.n === n ? { ...r, ...patch } : r)) }
    setDoc(next)
    try { await api.putMapDoc(wsId, scene.id, next) } catch (e) { await alertDialog(`The room was not saved: ${(e as Error).message}`) }
  }
  const grid = { cols: doc.cols, size: scene.gridSize, x: scene.gridX ?? 0, y: scene.gridY ?? 0 }
  const title = (r: DocRoom) => `${r.n} ${r.name}`
  const regionOf = (r: DocRoom) => triggers.find((t) => t.scene === scene.id && t.name === `Room ${title(r)}`.slice(0, 60))
  const foes = (r: DocRoom) => doc.foes.filter((f) => f.room === r.n).length

  const readAloud = (r: DocRoom) => { for (const line of chunksOf(r.text ?? '')) sendTable({ t: 'chat', text: line, as: title(r).slice(0, 60) }) }
  const reveal = (r: DocRoom) => {
    const rects = roomRects(r.cells, grid)
    if (!rects.length) return
    sendTable({ t: 'fog.reveal', sceneId: scene.id, ...boxOf(rects), shape: { kind: 'cells', rects: rects.slice(0, 3000) } })
  }
  // a region over the room's box: shown through the fog when a player's token comes in, and its text said
  const makeRegion = (r: DocRoom) => {
    const b = boxOf(roomRects(r.cells, grid))
    const text = (r.text ?? '').replace(/\s+/g, ' ').trim()
    sendTable({
      t: 'trigger.save', name: `Room ${title(r)}`.slice(0, 60), scene: scene.id, x: b.x + b.w / 2, y: b.y + b.h / 2,
      radius: Math.min(50, Math.max(0.5, Math.max(b.w, b.h) / 2 / scene.gridSize)),
      shape: [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }],
      behaviours: [{ on: 'enter', do: 'reveal', arg: '', once: true }, ...(text ? [{ on: 'enter', do: 'say', arg: text.length > 300 ? `${text.slice(0, 297)}...` : text, once: true }] : [])],
    })
  }
  // the key as a page of the wiki: a heading for each room, its text in a read-aloud box and the notes in a secret box
  const writePage = async () => {
    const para = (text: string) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] })
    const box = (kind: string, text: string) => ({ type: 'callout', attrs: { kind }, content: text.split(/\n\s*\n/).map((p) => para(p.trim())) })
    const content = {
      type: 'doc',
      content: rooms.flatMap((r) => [
        { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: title(r) }] },
        ...(r.text?.trim() ? [box('aloud', r.text.trim())] : []),
        ...(r.notes?.trim() ? [box('secret', r.notes.trim())] : []),
        ...(foes(r) ? [para(`${foes(r)} ${foes(r) === 1 ? 'creature waits' : 'creatures wait'} here.`)] : []),
      ]),
    }
    const page = await useStore.getState().createPage({ title: `${scene.name}: room key`, content, open: false })
    if (page) await alertDialog(`The room key is in the page “${page.title}”.`, 'Room key')
  }

  return (
    <div className="tt-rooms">
      <ol className="tt-people" aria-label="Rooms of this map">
        {rooms.map((r) => (
          <li key={r.n} className="tt-room">
            <div className="tt-row">
              <button className="btn ghost sm grow tt-room-name" aria-expanded={open === r.n} onClick={() => setOpen(open === r.n ? null : r.n)}>
                <b>{r.n}</b> {r.name}{foes(r) ? <small className="muted"> {foes(r)} {foes(r) === 1 ? 'creature' : 'creatures'}</small> : null}
              </button>
              <button className="btn ghost sm" disabled={!r.text?.trim()} aria-label={`Read room ${r.n} aloud`} title={r.text?.trim() ? 'Say its text at the table' : 'Write what to read aloud first'} onClick={() => readAloud(r)}><BookOpen size={13} /></button>
              <button className="btn ghost sm" disabled={!scene.fog} aria-label={`Show room ${r.n} through the fog`} title={scene.fog ? 'Show it through the fog' : 'This scene has no fog'} onClick={() => reveal(r)}><Eye size={13} /></button>
            </div>
            {open === r.n && (
              <div className="tt-form">
                <label>Read aloud<textarea className="input" rows={3} maxLength={4000} key={`${scene.id}${r.n}t`} defaultValue={r.text ?? ''} placeholder="What the players see, hear and smell as they come in."
                  onBlur={(e) => e.target.value !== (r.text ?? '') && void save(r.n, { text: e.target.value })} /></label>
                <label>Notes for you<textarea className="input" rows={2} maxLength={4000} key={`${scene.id}${r.n}n`} defaultValue={r.notes ?? ''} placeholder="What is hidden, what the creatures do."
                  onBlur={(e) => e.target.value !== (r.notes ?? '') && void save(r.n, { notes: e.target.value })} /></label>
                <div className="tt-row">
                  {regionOf(r)
                    ? <span className="muted">A region of this room shows it and says its text when the party comes in (under Regions).</span>
                    : <button className="btn sm" title="A region over the room: when a player's token comes in, the room is shown through the fog and its text is said" onClick={() => makeRegion(r)}><MapPinned size={13} /> When they come in…</button>}
                </div>
              </div>
            )}
          </li>
        ))}
      </ol>
      <button className="btn sm" onClick={() => void writePage()}><ScrollText size={13} /> Write the key into a page</button>
    </div>
  )
}
