import { Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isLightSource, sendTable, useTable, type Behaviour, type Scene, type Trigger } from '../tabletop/state'
import { Select } from './Select'

// Regions: places on a scene (an outline clicked on the map, or a circle) where things happen by themselves, and what the place is
// like. A player's token comes in or goes out, a turn starts there, a round of combat begins, a token goes down; then something is
// said at the table, a handout is shown, a track starts or stops, the token is taken elsewhere, hurt, or given a condition.
// A region can also be difficult terrain, or keep the weather out. Only the GM sees them (on the map they are coloured outlines).

const EVENTS: Record<Behaviour['on'], string> = {
  enter: 'A player token comes in', leave: 'A player token goes out', turn: 'A turn starts in it',
  round: 'A new round of combat begins', down: 'A token goes down to 0 hit points',
}
const ACTIONS: Record<Behaviour['do'], string> = {
  say: 'Say something at the table', handout: 'Show a handout to everyone', play: 'Play a track', stop: 'Stop a track',
  travel: 'Take the token to another scene (stairs)', teleport: 'Take the token to another place on this scene', damage: 'Hurt the token', condition: 'Give the token a condition', light: 'Light a light or put it out', reveal: 'Show this region through the fog',
}
/** Events that need the region to have a place on the map. */
const PLACED = new Set<Behaviour['on']>(['enter', 'leave', 'turn'])
const fresh = (): Behaviour => ({ on: 'enter', do: 'say', arg: '', once: true })

export function TriggersSection({ scene }: { scene: Scene }) {
  const triggers = useTable((s) => s.triggers)
  const handouts = useTable((s) => s.handouts)
  const tracks = useTable((s) => s.jukebox.tracks)
  const tokens = useTable((s) => s.tokens)
  const selected = useTable((s) => s.selected)
  const scenes = useTable((s) => s.scenes)
  const [editing, setEditing] = useState<Trigger | 'new' | null>(null)
  const [name, setName] = useState('')
  const [list, setList] = useState<Behaviour[]>([fresh()])
  const [radius, setRadius] = useState('1.5')
  const [here, setHere] = useState(true)
  const [place, setPlace] = useState<{ x: number; y: number } | null>(null)
  const [shape, setShape] = useState<{ x: number; y: number }[] | null>(null)
  const [terrain, setTerrain] = useState(false)
  const [quiet, setQuiet] = useState(false)

  // the outline clicked out on the map with the region tool
  useEffect(() => {
    if (!editing) return
    const on = (e: Event) => { const pts = (e as CustomEvent<{ x: number; y: number }[]>).detail.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })); setShape(pts); setHere(true) }
    window.addEventListener('tt-region-shape', on)
    return () => window.removeEventListener('tt-region-shape', on)
  }, [editing])

  const mine = triggers.filter((t) => !t.scene || t.scene === scene.id)
  const start = (t: Trigger | 'new') => {
    setEditing(t)
    setName(t === 'new' ? '' : t.name)
    setList(t === 'new' ? [fresh()] : t.behaviours.length ? t.behaviours.map(({ fired: _f, ...b }) => b) : [])
    setRadius(String(t === 'new' ? 1.5 : t.radius)); setHere(t === 'new' ? true : !!t.scene)
    setPlace(t === 'new' ? null : { x: t.x, y: t.y }); setShape(t === 'new' ? null : t.shape)
    setTerrain(t !== 'new' && t.terrain); setQuiet(t !== 'new' && t.noWeather)
  }
  const selectedAt = () => { const t = tokens.find((x) => x.id === selected[0]); return t ? { x: Math.round(t.x), y: Math.round(t.y) } : null }
  const change = (i: number, p: Partial<Behaviour>) => setList(list.map((b, j) => (j === i ? { ...b, ...p } : b)))
  const placed = !!shape || (!!place && (place.x !== 0 || place.y !== 0))
  const needsPlace = terrain || quiet || list.some((b) => PLACED.has(b.on))
  const argOk = (b: Behaviour) => (b.do === 'say' || b.do === 'condition' || b.do === 'damage' ? !!b.arg.trim() : !!b.arg)
  const valid = !!name.trim() && (list.length > 0 || terrain || quiet) && list.every(argOk) && (!needsPlace || placed) && Number(radius) >= 0.5
  const save = () => {
    const at = shape ? shape[0] : place
    sendTable({
      t: 'trigger.save', ...(editing && editing !== 'new' ? { id: editing.id } : {}), name: name.trim(), scene: here || shape ? scene.id : null,
      x: at?.x ?? 0, y: at?.y ?? 0, radius: Math.min(50, Math.max(0.5, Number(radius) || 1)), shape,
      ...(list.length ? { behaviours: list.map((b) => ({ ...b, arg: b.do === 'say' || b.do === 'condition' || b.do === 'damage' ? b.arg.trim() : b.arg })) } : {}),
      terrain, noWeather: quiet,
    })
    setEditing(null)
  }
  const what = (b: Behaviour) => {
    if (b.do === 'travel') return `goes to ${scenes.find((s) => s.id === b.arg.split('|')[0])?.name ?? 'another scene'}`
    if (b.do === 'say') return `says “${b.arg}”`
    if (b.do === 'handout') return `shows ${handouts.find((h) => h.id === b.arg)?.title ?? 'a handout'}`
    if (b.do === 'play' || b.do === 'stop') return `${b.do === 'play' ? 'plays' : 'stops'} ${tracks.find((x) => x.id === b.arg)?.name ?? 'a track'}`
    if (b.do === 'teleport') return 'moves the token'
    if (b.do === 'damage') return `deals ${b.arg}`
    if (b.do === 'reveal') return 'shows itself through the fog'
    if (b.do === 'light') return 'switches a light'
    return `makes it ${b.arg}`
  }
  const summary = (t: Trigger) => [
    ...t.behaviours.map((b) => `${EVENTS[b.on].toLowerCase()}: ${what(b)}${b.once ? (b.fired ? ' (used)' : ' (once)') : ''}`),
    ...(t.terrain ? ['difficult terrain'] : []), ...(t.noWeather ? ['no weather'] : []),
  ].join('; ')

  return (
    <div className="tt-form" role="region" aria-label="Regions">
      <b>Regions</b>
      <ul className="tt-people" aria-label="Region list">
        {mine.map((t) => (
          <li key={t.id} className="tt-handout-row">
            <span className="grow"><b>{t.name}</b><br /><small className="muted">{summary(t)}</small></span>
            {t.behaviours.some((b) => b.once && b.fired) && <button className="btn ghost sm" aria-label={`Arm ${t.name} again`} title="Let it happen again" onClick={() => sendTable({ t: 'trigger.reset', id: t.id })}><RotateCcw size={12} /></button>}
            <button className="btn ghost sm" aria-label={`Edit ${t.name}`} onClick={() => start(t)}><Pencil size={12} /></button>
            <button className="btn ghost sm" aria-label={`Delete ${t.name}`} onClick={() => sendTable({ t: 'trigger.delete', id: t.id })}><Trash2 size={12} /></button>
          </li>
        ))}
        {!mine.length && <li className="muted">No regions yet.</li>}
      </ul>
      {!editing && <button className="btn sm" onClick={() => start('new')}><Plus size={12} /> New region</button>}
      {editing && (
        <>
          <input className="input" aria-label="Region name" placeholder="Name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          <div className="tt-row">
            <button className="btn sm" title="Click the corners of the region on the map" onClick={() => window.dispatchEvent(new CustomEvent('tt-tool', { detail: 'region' }))}>Draw the outline on the map</button>
            <button className="btn sm" disabled={!selected.length} onClick={() => { const p = selectedAt(); if (p) { setPlace(p); setShape(null) } }}>A circle round the selected token</button>
          </div>
          <div className="tt-row">
            <span className="muted grow">{shape ? `An outline with ${shape.length} corners` : placed ? `A circle at ${place!.x}, ${place!.y}` : 'No place yet: only rounds and fallen tokens set it off'}</span>
            {!shape && placed && <label>Radius (cells)<input className="input tt-num" type="number" min={0.5} max={50} step={0.5} aria-label="Radius in cells" value={radius} onChange={(e) => setRadius(e.target.value)} /></label>}
            {(shape || placed) && <button className="btn ghost sm" onClick={() => { setShape(null); setPlace(null) }}>No place</button>}
          </div>
          <label className="tt-check"><input type="checkbox" checked={terrain} onChange={(e) => setTerrain(e.target.checked)} />Difficult terrain: walking in it costs double</label>
          <label className="tt-check"><input type="checkbox" checked={quiet} onChange={(e) => setQuiet(e.target.checked)} />No weather: rain and snow do not fall here (a roof, a cave)</label>
          <div role="group" aria-label="What happens">
            {list.map((b, i) => (
              <div key={i} className="tt-region-step">
                <div className="tt-row">
                  <Select className="input" value={b.on} onChange={(v) => change(i, { on: v as Behaviour['on'] })} title={`When ${i + 1}`}>
                    {(Object.keys(EVENTS) as Behaviour['on'][]).map((k) => <option key={k} value={k}>{EVENTS[k]}</option>)}
                  </Select>
                  <button className="btn ghost sm" aria-label={`Remove step ${i + 1}`} onClick={() => setList(list.filter((_, j) => j !== i))}><Trash2 size={12} /></button>
                </div>
                <Select className="input" value={b.do} onChange={(v) => change(i, { do: v as Behaviour['do'], arg: '' })} title={`Then ${i + 1}`}>
                  {(Object.keys(ACTIONS) as Behaviour['do'][]).map((k) => <option key={k} value={k}>{ACTIONS[k]}</option>)}
                </Select>
                <StepArg b={b} scene={scene} set={(arg) => change(i, { arg })} pick={selectedAt} />
                <label className="tt-check"><input type="checkbox" checked={b.once} onChange={(e) => change(i, { once: e.target.checked })} />Only the first time</label>
              </div>
            ))}
            {list.length < 8 && <button className="btn sm" onClick={() => setList([...list, fresh()])}><Plus size={12} /> Something else that happens</button>}
          </div>
          {!shape && <label className="tt-check"><input type="checkbox" checked={here} onChange={(e) => setHere(e.target.checked)} />Only on this scene</label>}
          {needsPlace && !placed && <p className="muted tt-hint">Give the region a place on the map: an outline or a circle.</p>}
          <div className="tt-row">
            <button className="btn sm primary" disabled={!valid} onClick={save}>Save region</button>
            <button className="btn sm" onClick={() => setEditing(null)}>Cancel</button>
          </div>
          {list.some((b) => b.do === 'say') && <p className="muted" style={{ fontSize: 12, margin: 0 }}>{'{name}'} is replaced by the name of the token.</p>}
        </>
      )}
    </div>
  )
}

/** What one step needs to know: the words, the handout, the track, where the token goes, the damage or the condition. */
function StepArg({ b, scene, set, pick }: { b: Behaviour; scene: Scene; set: (arg: string) => void; pick: () => { x: number; y: number } | null }) {
  const handouts = useTable((s) => s.handouts)
  const tracks = useTable((s) => s.jukebox.tracks)
  const scenes = useTable((s) => s.scenes)
  const tokens = useTable((s) => s.tokens)
  const [col, row] = [b.arg.split('|')[1] ?? '1', b.arg.split('|')[2] ?? '1']
  const setTravel = (to: string, c: string, r: string) => set(to ? `${to}|${c.replace(/\D/g, '').slice(0, 4) || '0'}|${r.replace(/\D/g, '').slice(0, 4) || '0'}` : '')
  if (b.do === 'say') return <textarea className="input" aria-label="What is said" rows={2} maxLength={300} placeholder="{name} hears a click." value={b.arg} onChange={(e) => set(e.target.value)} />
  if (b.do === 'damage') return <input className="input" aria-label="Damage" placeholder="2d6 fire" maxLength={40} value={b.arg} onChange={(e) => set(e.target.value)} />
  if (b.do === 'condition') return <input className="input" aria-label="Condition" placeholder="Prone" maxLength={40} value={b.arg} onChange={(e) => set(e.target.value)} />
  if (b.do === 'handout') return (
    <Select className="input" value={b.arg} onChange={set} title="Handout to show">
      <option value="">Choose a handout</option>
      {handouts.map((h) => <option key={h.id} value={h.id}>{h.title}</option>)}
    </Select>
  )
  if (b.do === 'play' || b.do === 'stop') return (
    <Select className="input" value={b.arg} onChange={set} title={b.do === 'play' ? 'Track to play' : 'Track to stop'}>
      <option value="">Choose a track</option>
      {tracks.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
    </Select>
  )
  if (b.do === 'light') {
    const [lid, how] = [b.arg.split('|')[0] ?? '', b.arg.split('|')[1] ?? 'toggle']
    const lights = tokens.filter((t) => isLightSource(t) && t.data.light)
    return (
      <div className="tt-row">
        <Select className="input" value={lid} onChange={(v) => set(v ? `${v}|${how}` : '')} title="Light">
          <option value="">Choose a light on this scene</option>
          {lights.map((t, i) => <option key={t.id} value={t.id}>{t.name || `Light ${i + 1}`}</option>)}
        </Select>
        <Select className="input" value={how} onChange={(v) => lid && set(`${lid}|${v}`)} title="What happens to it">
          <option value="on">Light it</option><option value="off">Put it out</option><option value="toggle">Turn it the other way</option>
        </Select>
      </div>
    )
  }
  if (b.do === 'reveal') return <span className="muted">The region is shown to the players, as if the GM had revealed it.</span>
  if (b.do === 'teleport') return (
    <div className="tt-row">
      <button className="btn sm" onClick={() => { const p = pick(); if (p) set(`${p.x}|${p.y}`) }}>To where the selected token stands</button>
      <span className="muted">{b.arg ? `at ${b.arg.replace('|', ', ')}` : 'nowhere yet'}</span>
    </div>
  )
  return (
    <div className="tt-row">
      <Select className="input" value={b.arg.split('|')[0] ?? ''} onChange={(v) => setTravel(v, col, row)} title="Scene to go to">
        <option value="">Choose a scene</option>
        {scenes.filter((s) => s.id !== scene.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </Select>
      <label>Column<input className="input tt-num" type="number" min={0} aria-label="Arrive in column" value={col} onChange={(e) => setTravel(b.arg.split('|')[0] ?? '', e.target.value, row)} /></label>
      <label>Row<input className="input tt-num" type="number" min={0} aria-label="Arrive in row" value={row} onChange={(e) => setTravel(b.arg.split('|')[0] ?? '', col, e.target.value)} /></label>
    </div>
  )
}
