import { useEffect, useState } from 'react'
import { Users } from 'lucide-react'
import { colorFor } from '../lib/collab'
import { sendTable, useTable, type Scene } from '../tabletop/state'

// The GM's strip of scenes: a card for each with its map, dragged into order, clicked to look at, and the people on it.

const ordered = (scenes: Scene[]) => [...scenes].sort((a, b) => (a.folder ?? '').localeCompare(b.folder ?? '') || a.sort - b.sort)

/** The map of the scene after the one the players are on is fetched ahead, so moving on shows it at once. */
export function PreloadNext() {
  const scenes = useTable((s) => s.scenes)
  const active = useTable((s) => s.active)
  const sceneId = useTable((s) => s.sceneId)
  useEffect(() => {
    const list = ordered(scenes)
    const want = new Set<string>()
    for (const id of [active, sceneId]) {
      const i = list.findIndex((x) => x.id === id)
      const next = i >= 0 ? list[i + 1] : undefined
      if (next?.bg) want.add(next.bg)
    }
    for (const url of want) { const img = new Image(); img.decoding = 'async'; img.src = url }
  }, [scenes, active, sceneId])
  return null
}

export function SceneStrip() {
  const scenes = useTable((s) => s.scenes)
  const active = useTable((s) => s.active)
  const sceneId = useTable((s) => s.sceneId)
  const online = useTable((s) => s.online)
  const you = useTable((s) => s.you)
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const list = ordered(scenes)
  const drop = (target: string) => {
    if (!dragging || dragging === target) return
    const ids = list.map((x) => x.id).filter((x) => x !== dragging)
    ids.splice(ids.indexOf(target), 0, dragging)
    // dropped into another folder, it joins that folder
    const moved = scenes.find((x) => x.id === dragging), into = scenes.find((x) => x.id === target)
    if (moved && into && (moved.folder ?? '') !== (into.folder ?? '')) sendTable({ t: 'scene.update', id: moved.id, patch: { folder: into.folder ?? '' } })
    sendTable({ t: 'scene.order', ids })
  }
  if (!list.length) return null
  return (
    <div className="tt-scenestrip" role="list" aria-label="Scenes">
      {list.map((s) => {
        const here = online.filter((u) => u.id !== you?.id && u.scene === s.id)
        return (
          <div key={s.id} role="listitem" className={`tt-scenecard${s.id === sceneId ? ' on' : ''}${over === s.id && dragging && dragging !== s.id ? ' drop' : ''}`}
            draggable onDragStart={(e) => { setDragging(s.id); e.dataTransfer.effectAllowed = 'move' }} onDragEnd={() => { setDragging(null); setOver(null) }}
            onDragOver={(e) => { if (dragging) { e.preventDefault(); setOver(s.id) } }} onDrop={(e) => { e.preventDefault(); drop(s.id); setDragging(null); setOver(null) }}>
            <button className="tt-scenepic" aria-label={`Look at ${s.name}`} aria-current={s.id === sceneId} title={s.folder ? `${s.folder} › ${s.name}` : s.name} onClick={() => sendTable({ t: 'view', sceneId: s.id })}
              style={s.bg ? { backgroundImage: `url(${s.bg})` } : undefined}>
              {!s.bg && <span className="muted">No map</span>}
              {s.id === active && <span className="tt-scenebadge">Players</span>}
            </button>
            <div className="tt-scenefoot">
              <span className="ellipsis">{s.name}</span>
              {s.id !== active && <button className="btn ghost sm square" title={`Bring every player to ${s.name}`} aria-label={`Move the players to ${s.name}`} onClick={() => sendTable({ t: 'scene.activate', id: s.id })}><Users size={12} /></button>}
            </div>
            {here.length > 0 && (
              <div className="tt-scenewho" aria-label={`On this scene: ${here.map((u) => u.username).join(', ')}`}>
                {here.map((u) => <span key={u.id} className="tt-scenedot" title={u.username} style={{ borderColor: colorFor(u.id) }}>{u.username.slice(0, 1).toUpperCase()}</span>)}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
