import { Pause, Play, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { alertDialog } from '../lib/dialog'
import { useStore } from '../store'
import { describe, mainScene, standingAt } from '../tabletop/replay'
import { momentsOf } from '../tabletop/battle'
import { canRecord, drawStanding, fightsOf, recordFight, saveFile, writeReport, FRAME_W, type ReplayData } from '../tabletop/battleReport'
import { Select } from './Select'

// The last session played back: tokens moving over the map as they did, with the chat beside it. The GM account only.

type Data = ReplayData

export function Replay({ wsId, tableId, onClose }: { wsId: string; tableId?: string | null; onClose: () => void }) {
  const [data, setData] = useState<Data | null>(null)
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [sceneId, setSceneId] = useState<string | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const bg = useRef<HTMLImageElement | null>(null)
  const [bgReady, setBgReady] = useState(0)
  const [fightAt, setFightAt] = useState<number | null>(null)
  const [busy, setBusy] = useState('')
  const fights = useMemo(() => (data ? fightsOf(data.events) : []), [data])
  const fight = fightAt !== null ? fights[fightAt] ?? null : null
  const moments = useMemo(() => (data && fight ? momentsOf(data.events, data.chat, fight) : []), [data, fight])

  useEffect(() => { fetch(`/api/workspaces/${wsId}/replay${tableId ? `?table=${encodeURIComponent(tableId)}` : ''}`).then((r) => r.json()).then((d: Data) => { setData(d); setSceneId(mainScene(d.events)); setAt(0) }).catch(() => setData({ events: [], chat: [], scenes: [] })) }, [wsId, tableId])
  const scene = data?.scenes.find((s) => s.id === sceneId) ?? null
  useEffect(() => {
    bg.current = null
    if (!scene?.bg) { setBgReady((n) => n + 1); return }
    const img = new Image()
    img.onload = () => { bg.current = img; setBgReady((n) => n + 1) }
    img.src = scene.bg
  }, [scene?.id, scene?.bg])
  useEffect(() => {
    if (!playing || !data) return
    const t = window.setInterval(() => setAt((a) => { if (a >= data.events.length) { setPlaying(false); return a } return a + 1 }), 220)
    return () => clearInterval(t)
  }, [playing, data])

  const stand = useMemo(() => (data ? standingAt(data.events, at, sceneId) : []), [data, at, sceneId])
  useEffect(() => {
    const c = canvas.current
    if (!c || !scene) return
    c.width = FRAME_W; c.height = Math.round((FRAME_W * scene.height) / scene.width)
    drawStanding(c.getContext('2d')!, scene, bg.current, stand)
  }, [stand, scene, bgReady])

  const pickFight = (v: string) => {
    if (v === '') { setFightAt(null); return }
    const f = fights[Number(v)]
    setFightAt(Number(v)); setPlaying(false)
    if (f) { if (f.scene) setSceneId(f.scene); setAt(f.from + 1) }
  }
  const report = async () => {
    const wsId = useStore.getState().wsId
    if (!data || !fight || !wsId) return
    setBusy('Writing the report…')
    try { if (await writeReport(wsId, data, fight)) onClose() } catch (e: any) { alertDialog(e.message ?? 'The report could not be written.') } finally { setBusy('') }
  }
  const video = async () => {
    if (!data || !fight) return
    setBusy('Recording… 0%')
    try {
      const blob = await recordFight(data, fight, (f) => setBusy(`Recording… ${Math.round(f * 100)}%`))
      if (!blob?.size) { alertDialog('This browser could not record the fight.'); return }
      const name = (data.scenes.find((s) => s.id === fight.scene)?.name ?? 'fight').replace(/[^\w -]+/g, '').trim() || 'fight'
      saveFile(blob, `Battle at ${name}.webm`)
    } finally { setBusy('') }
  }

  const now = at > 0 ? data?.events[at - 1] : undefined
  const atEnd = !!data && at >= data.events.length
  const said = (data?.chat ?? []).filter((m) => atEnd || (now && m.ts <= now.ts + 1)).slice(-10)
  const sceneIds = [...new Set((data?.events ?? []).map((e) => e.scene).filter((s): s is string => !!s))]
  return (
    <div className="map-editor-overlay" role="dialog" aria-label="Session replay">
      <div className="map-editor-bar">
        <b>Replay of the last session</b>
        {data && data.events.length > 0 && (
          <>
            <button className="btn sm" aria-label={playing ? 'Pause' : 'Play'} onClick={() => { if (at >= data.events.length) setAt(0); setPlaying(!playing) }}>{playing ? <Pause size={14} /> : <Play size={14} />}</button>
            <input type="range" min={0} max={data.events.length} aria-label="Position in the session" value={at} style={{ flex: 1, minWidth: 160 }} onChange={(e) => { setAt(Number(e.target.value)); setPlaying(false) }} />
            <span className="muted" style={{ fontSize: 12 }}>{at} of {data.events.length}</span>
            {sceneIds.length > 1 && (
              <span className="seg" role="group" aria-label="Scene to watch">
                {sceneIds.map((id) => <button key={id} className={sceneId === id ? 'on' : ''} onClick={() => setSceneId(id)}>{data.scenes.find((s) => s.id === id)?.name ?? 'Scene'}</button>)}
              </span>
            )}
          </>
        )}
        {fights.length > 0 && (
          <Select value={fightAt === null ? '' : String(fightAt)} onChange={pickFight} title="Fights in this session">
            <option value="">All of the session</option>
            {fights.map((f, i) => <option key={i} value={String(i)}>Fight {i + 1}: {data?.scenes.find((s) => s.id === f.scene)?.name ?? 'a scene'}, {f.rounds} {f.rounds === 1 ? 'round' : 'rounds'}</option>)}
          </Select>
        )}
        {fight && !busy && <button className="btn sm" title="A page with how the fight went, a picture of how it ended and its key moments" onClick={report}>Battle report</button>}
        {fight && !busy && canRecord() && <button className="btn sm" title="A short video of the fight to share" onClick={video}>Save as a video</button>}
        {busy && <span className="muted" role="status" style={{ fontSize: 12 }}>{busy}</span>}
        <span className="grow" />
        <button className="btn" aria-label="Close the replay" onClick={onClose}><X size={14} /></button>
      </div>
      <div className="map-editor-scroll" style={{ background: 'var(--bg)' }}>
        {!data && <p className="muted">Opening the session…</p>}
        {data && !data.events.length && <p className="muted">Nothing has been played at this table yet. Moves, new tokens and hit point changes are noted as they happen.</p>}
        {data && data.events.length > 0 && (
          <div className="replay">
            <div>
              <canvas ref={canvas} aria-label="The map" style={{ width: '100%', maxWidth: 880, borderRadius: 8 }} />
              <p role="status" aria-live="polite">{now ? describe(now) : 'The start of the session'}</p>
            </div>
            {fight ? (
              <ul className="replay-chat" aria-label="Key moments of the fight">
                {moments.map((m, i) => <li key={i} className={data.events[at - 1] && m.ts <= data.events[at - 1].ts ? '' : 'muted'}><b>Round {m.round}</b> {m.text}</li>)}
                {!moments.length && <li className="muted">Nobody was hurt in this fight.</li>}
              </ul>
            ) : (
            <ul className="replay-chat" aria-label="What was said">
              {said.map((m, i) => <li key={i}><b>{m.name}</b> {m.kind === 'whisper' ? <em>(whispers)</em> : null} {m.text}</li>)}
              {!said.length && <li className="muted">Nothing said yet.</li>}
            </ul>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
