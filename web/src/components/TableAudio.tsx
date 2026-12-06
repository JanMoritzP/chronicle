import { Music, Play, Square, Trash2, Volume2, VolumeX, Zap } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { alertDialog, askText } from '../lib/dialog'
import { Select } from './Select'
import { useStore } from '../store'
import { sendTable, useTable } from '../tabletop/state'
import { pickSound, uploadSound } from '../tabletop/upload'

// The jukebox: sound files the GM keeps in the world and plays for everyone (a looping rain, a tavern, a battle theme). Several can play together.
// Every person has their own volume and can mute it; the first sound needs one click in the page, because browsers do not start sound on their own.

const loadVolume = () => { try { const v = Number(localStorage.getItem('tt-volume') ?? '0.6'); return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.6 } catch { return 0.6 } }

/** Moves a sound's loudness to `to` over `ms`, then calls `done`. A new ramp on the same sound replaces the one before. */
const ramps = new WeakMap<HTMLAudioElement, number>()
function ramp(el: HTMLAudioElement, to: number, ms: number, done?: () => void) {
  const before = ramps.get(el)
  if (before) window.clearInterval(before)
  if (ms <= 0) { el.volume = to; ramps.delete(el); done?.(); return }
  const from = el.volume, start = performance.now()
  const id = window.setInterval(() => {
    const k = Math.min(1, (performance.now() - start) / ms)
    el.volume = Math.max(0, Math.min(1, from + (to - from) * k))
    if (k >= 1) { window.clearInterval(id); ramps.delete(el); done?.() }
  }, 50)
  ramps.set(el, id)
}

/** Plays what the GM has switched on. Rendered once per table, shows controls only while something plays or the browser holds the sound back. */
export function AudioPlayer() {
  const tracks = useTable((s) => s.jukebox.tracks)
  const playing = useTable((s) => s.jukebox.playing)
  const sound = useTable((s) => s.sound)
  const [volume, setVolume] = useState(loadVolume)
  const [muted, setMuted] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const els = useRef(new Map<string, HTMLAudioElement>())
  const level = useRef(0)
  level.current = muted ? 0 : volume
  const loudness = (id: string) => level.current * (tracks.find((x) => x.id === id)?.volume ?? 1)

  useEffect(() => {
    const map = els.current
    const fade = (useTable.getState().jukebox.fade ?? 0) * 1000
    for (const [id, el] of map) if (!playing.includes(id)) { map.delete(id); ramp(el, 0, fade, () => el.pause()) }
    for (const id of playing) {
      const t = tracks.find((x) => x.id === id)
      if (!t) continue
      const have = map.get(id)
      if (have) { have.loop = t.loop; if (!ramps.has(have)) have.volume = loudness(id); continue }
      const el = new Audio(t.url)
      el.loop = t.loop
      el.volume = fade ? 0 : loudness(id)
      el.onended = () => { if (map.get(id) === el) map.delete(id); if (useTable.getState().role === 'gm' && t.name.includes('/')) sendTable({ t: 'jukebox.next', id }) }
      map.set(id, el)
      // only a refusal to start sound counts as held back: a track stopped while it was starting also rejects (AbortError)
      el.play().then(() => { setBlocked(false); if (fade) ramp(el, loudness(id), fade) }).catch((e) => { if (map.get(id) === el && e?.name === 'NotAllowedError') setBlocked(true) })
    }
    if (!playing.length) setBlocked(false)
  }, [playing, tracks])

  useEffect(() => {
    for (const [id, el] of els.current) if (!ramps.has(el)) el.volume = loudness(id)
    try { localStorage.setItem('tt-volume', String(volume)) } catch { /* private window */ }
  }, [volume, muted])
  // a sound of the board, once, over whatever plays
  useEffect(() => {
    if (!sound || !level.current) return
    const el = new Audio(sound.url)
    el.volume = Math.min(1, level.current * sound.volume)
    void el.play().catch(() => undefined)
  }, [sound?.n])
  useEffect(() => () => { for (const el of els.current.values()) el.pause(); els.current.clear() }, [])

  if (!playing.length && !blocked) return null
  return (
    <div className="tt-audio" role="group" aria-label="Sound">
      <Music size={13} />
      {blocked && <button className="btn sm primary" onClick={() => { for (const el of els.current.values()) void el.play().then(() => setBlocked(false)).catch(() => undefined) }}>Turn the sound on</button>}
      <button className="btn ghost sm" aria-label={muted ? 'Unmute' : 'Mute'} onClick={() => setMuted(!muted)}>{muted ? <VolumeX size={13} /> : <Volume2 size={13} />}</button>
      <input type="range" min={0} max={100} aria-label="Volume" value={Math.round(volume * 100)} onChange={(e) => { setVolume(Number(e.target.value) / 100); setMuted(false) }} />
    </div>
  )
}

const FADES = [0, 2, 5, 10]
const loadFade = () => { try { const v = Number(localStorage.getItem('tt-fade') ?? '2'); return FADES.includes(v) ? v : 2 } catch { return 2 } }

/** Sounds the GM plays once for everyone with a click: a door, thunder, a scream. */
export function SoundBoard() {
  const tracks = useTable((s) => s.jukebox.tracks)
  const board = tracks.filter((t) => t.board)
  if (!board.length) return null
  return (
    <section aria-label="Sound board">
      <b>Sound board</b>
      <div className="tt-soundboard">
        {board.map((t) => <button key={t.id} className="btn sm" title={`Everyone hears ${t.name} once`} onClick={() => sendTable({ t: 'sound.play', id: t.id })}><Zap size={12} /> {t.name}</button>)}
      </div>
    </section>
  )
}

/** The list of tracks and what is playing; the GM adds, plays and removes them. */
export function Jukebox() {
  const tracks = useTable((s) => s.jukebox.tracks)
  const playing = useTable((s) => s.jukebox.playing)
  const role = useTable((s) => s.role)
  const wsId = useStore((s) => s.wsId)
  const gm = role === 'gm'
  const scenes = useTable((s) => s.scenes)
  const [fade, setFadeState] = useState(loadFade)
  const setFade = (v: number) => { setFadeState(v); try { localStorage.setItem('tt-fade', String(v)) } catch { /* not kept */ } }
  if (!gm && !tracks.filter((t) => !t.board).length) return null
  const addStream = async () => {
    const url = await askText('Play a stream', { label: 'Address of the sound (https)', placeholder: 'https://example.com/tavern.ogg', okLabel: 'Next' })
    if (!url?.trim()) return
    if (!/^https:\/\/[^\s]{4,280}$/.test(url.trim())) { await alertDialog('The address must start with https:// and point at a sound file or stream.'); return }
    const name = await askText('Name this track', { label: 'Name (Playlist/Track puts it in a playlist)', okLabel: 'Add' })
    if (name?.trim()) sendTable({ t: 'jukebox.add', name: name.trim(), url: url.trim(), loop: false })
  }
  const add = async () => {
    const f = await pickSound()
    if (!f || !wsId) return
    const name = await askText('Name this track', { label: 'Name (Playlist/Track puts it in a playlist)', initial: f.name.replace(/\.[a-z0-9]+$/i, ''), okLabel: 'Add' })
    if (!name?.trim()) return
    const url = await uploadSound(wsId, f)
    if (url) sendTable({ t: 'jukebox.add', name: name.trim(), url, loop: /loop|ambient|rain|wind|tavern|forest|cave/i.test(name) })
  }
  const playlists = [...new Set(tracks.filter((t) => t.name.includes('/')).map((t) => t.name.split('/')[0].trim()))].filter(Boolean)
  const track = (t: (typeof tracks)[number], shown: string) => {
    const on = playing.includes(t.id)
    return (
      <li key={t.id}>
        <span className="grow">{shown}{t.loop ? <small className="muted"> loops</small> : null}{on ? <small className="muted"> playing</small> : null}</span>
        {gm && (
          <Select className="input tt-type" value={t.scene ?? ''} title={`Scene for ${t.name}`} onChange={(v) => sendTable({ t: 'jukebox.scene', id: t.id, scene: v || null })}>
            <option value="">Any scene</option>
            {scenes.map((sc) => <option key={sc.id} value={sc.id}>{sc.name}</option>)}
          </Select>
        )}
        {gm && <input type="range" className="tt-trackvol" min={0} max={100} aria-label={`Volume of ${t.name}`} title="How loud it plays for everyone" defaultValue={Math.round((t.volume ?? 1) * 100)} onPointerUp={(e) => sendTable({ t: 'jukebox.set', id: t.id, volume: Number((e.target as HTMLInputElement).value) / 100 })} onKeyUp={(e) => sendTable({ t: 'jukebox.set', id: t.id, volume: Number((e.target as HTMLInputElement).value) / 100 })} />}
        {gm && <button className={`btn ghost sm${t.board ? ' on' : ''}`} aria-pressed={!!t.board} aria-label={`${t.name} on the sound board`} title={t.board ? 'On the sound board: a click plays it once for everyone' : 'Put it on the sound board'} onClick={() => sendTable({ t: 'jukebox.set', id: t.id, board: !t.board })}><Zap size={12} /></button>}
        {gm && !t.board && (on
          ? <button className="btn sm" aria-label={`Stop ${t.name}`} onClick={() => sendTable({ t: 'jukebox.stop', id: t.id, fade })}><Square size={12} /></button>
          : <button className="btn sm" aria-label={`Play ${t.name}`} onClick={() => sendTable({ t: 'jukebox.play', id: t.id, fade })}><Play size={12} /></button>)}
        {gm && <button className="btn ghost sm" aria-label={`Remove ${t.name}`} onClick={() => sendTable({ t: 'jukebox.remove', id: t.id })}><Trash2 size={12} /></button>}
      </li>
    )
  }
  return (
    <section aria-label="Jukebox">
      <b>Jukebox</b>
      <ul className="tt-people" aria-label="Tracks">
        {tracks.filter((t) => !t.name.includes('/') && (gm || !t.board)).map((t) => track(t, t.name))}
        {playlists.map((p) => {
          const mine = tracks.filter((t) => t.name.includes('/') && t.name.split('/')[0].trim().toLowerCase() === p.toLowerCase())
          const any = mine.some((t) => playing.includes(t.id))
          return (
            <li key={`pl-${p}`} className="tt-playlist" aria-label={`Playlist ${p}`}>
              <b className="grow">{p} <small className="muted">playlist of {mine.length}</small></b>
              {gm && (any
                ? <button className="btn sm" aria-label={`Stop the playlist ${p}`} onClick={() => { for (const t of mine) if (playing.includes(t.id)) sendTable({ t: 'jukebox.stop', id: t.id, fade }) }}><Square size={12} /> Stop</button>
                : <button className="btn sm" aria-label={`Play the playlist ${p}`} onClick={() => sendTable({ t: 'jukebox.playlist', name: p, fade })}><Play size={12} /> Play all</button>)}
            </li>
          )
        }).flatMap((header, i) => [header, ...tracks.filter((t) => t.name.includes('/') && t.name.split('/')[0].trim().toLowerCase() === playlists[i].toLowerCase()).map((t) => track(t, t.name.slice(t.name.indexOf('/') + 1).trim()))])}
        {!tracks.length && <li className="muted">No tracks yet.</li>}
      </ul>
      {gm && (
        <label className="tt-row">Fade in and out
          <Select className="input tt-type" value={String(fade)} onChange={(v) => setFade(Number(v))}>
            {FADES.map((f) => <option key={f} value={String(f)}>{f ? `${f} seconds` : 'None'}</option>)}
          </Select>
        </label>
      )}
      {gm && (
        <div className="tt-row">
          <button className="btn sm" onClick={add}>Add a sound file</button>
          <button className="btn sm" onClick={addStream}>Add a stream</button>
          {playing.length > 0 && <button className="btn sm" onClick={() => sendTable({ t: 'jukebox.stop', id: 'all', fade })}>Stop everything</button>}
        </div>
      )}
    </section>
  )
}
