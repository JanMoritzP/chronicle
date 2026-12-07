import { ArrowDown, ArrowUp, Pencil, Play, Plus, SkipBack, SkipForward, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { confirmDialog } from '../lib/dialog'
import { sendTable, useTable, type Cue, type CueSteps } from '../tabletop/state'
import { Select } from './Select'

// The cue sheet: like the lighting cues of a theatre, the GM lines up the beats of a session beforehand (this scene, this music,
// this handout, these hidden creatures come out, these words) and plays them one after another with one key (N, and B to go back).

const HOURS = Array.from({ length: 24 }, (_, h) => h)
const blank = (): { name: string; steps: CueSteps } => ({ name: '', steps: {} })

export function CueSheet({ keyNext, keyBack }: { keyNext: string; keyBack: string }) {
  const { cues, at } = useTable((s) => s.cues)
  const scenes = useTable((s) => s.scenes)
  const tracks = useTable((s) => s.jukebox.tracks)
  const handouts = useTable((s) => s.handouts)
  const [editing, setEditing] = useState<{ id?: string; name: string; steps: CueSteps } | null>(null)
  const here = cues.findIndex((c) => c.id === at)
  const next = cues[here + 1]

  const summary = (c: Cue) => {
    const s = c.steps
    const parts = [
      s.hour != null ? `${String(s.hour).padStart(2, '0')}:00` : '',
      s.stopOthers ? 'sound stops' : '',
      s.scene ? `to ${scenes.find((x) => x.id === s.scene)?.name ?? 'a scene gone since'}` : '',
      ...(s.play ?? []).map((id) => `plays ${tracks.find((t) => t.id === id)?.name ?? 'a track'}`),
      s.show?.length ? `shows ${s.show.length} ${s.show.length === 1 ? 'token' : 'tokens'}` : '',
      s.hide?.length ? `hides ${s.hide.length} ${s.hide.length === 1 ? 'token' : 'tokens'}` : '',
      s.handout ? `shows ${handouts.find((h) => h.id === s.handout)?.title ?? 'a handout'}` : '',
      s.say?.trim() ? `says “${s.say.trim().slice(0, 40)}${s.say.trim().length > 40 ? '…' : ''}”` : '',
    ].filter(Boolean)
    return parts.length ? parts.join(', ') : 'does nothing yet'
  }

  if (editing) return <CueForm value={editing} onCancel={() => setEditing(null)} onSave={(v) => { sendTable({ t: 'cue.save', ...(v.id ? { id: v.id } : {}), name: v.name.trim(), steps: v.steps }); setEditing(null) }} />

  return (
    <div className="tt-form tt-cues">
      {cues.length > 0 && (
        <div className="tt-row">
          <button className="btn sm primary grow" disabled={!next} title={`Key ${keyNext.toUpperCase()}`} onClick={() => sendTable({ t: 'cue.go', id: 'next' })}>
            <SkipForward size={13} /> {next ? `Next: ${next.name}` : 'That was the last cue'}
          </button>
          <button className="btn sm" disabled={here <= 0} aria-label="Play the cue before again" title={`Key ${keyBack.toUpperCase()}`} onClick={() => sendTable({ t: 'cue.go', id: 'back' })}><SkipBack size={13} /></button>
        </div>
      )}
      <ol className="tt-people" aria-label="Cues">
        {cues.map((c, i) => (
          <li key={c.id} className={`tt-handout-row${c.id === at ? ' tt-cue-now' : ''}`} aria-current={c.id === at ? 'step' : undefined}>
            <span className="grow"><b>{i + 1}. {c.name}</b><br /><small className="muted">{summary(c)}</small></span>
            <button className="btn ghost sm" aria-label={`Play ${c.name}`} onClick={() => sendTable({ t: 'cue.go', id: c.id })}><Play size={12} /></button>
            <button className="btn ghost sm" aria-label={`Move ${c.name} up`} disabled={i === 0} onClick={() => sendTable({ t: 'cue.move', id: c.id, to: i - 1 })}><ArrowUp size={12} /></button>
            <button className="btn ghost sm" aria-label={`Move ${c.name} down`} disabled={i === cues.length - 1} onClick={() => sendTable({ t: 'cue.move', id: c.id, to: i + 1 })}><ArrowDown size={12} /></button>
            <button className="btn ghost sm" aria-label={`Edit ${c.name}`} onClick={() => setEditing({ id: c.id, name: c.name, steps: c.steps })}><Pencil size={12} /></button>
            <button className="btn ghost sm" aria-label={`Delete ${c.name}`} onClick={async () => { if (await confirmDialog(`Delete the cue ${c.name}?`, { okLabel: 'Delete', danger: true })) sendTable({ t: 'cue.delete', id: c.id }) }}><Trash2 size={12} /></button>
          </li>
        ))}
      </ol>
      {!cues.length && <p className="muted tt-hint">Line up the beats of the session: a scene, music, a handout, creatures that come out, words to say. Then play them one after another with {keyNext.toUpperCase()}.</p>}
      <button className="btn sm" onClick={() => setEditing(blank())}><Plus size={13} /> Add a cue</button>
    </div>
  )
}

function CueForm({ value, onSave, onCancel }: { value: { id?: string; name: string; steps: CueSteps }; onSave: (v: { id?: string; name: string; steps: CueSteps }) => void; onCancel: () => void }) {
  const scenes = useTable((s) => s.scenes)
  // the store gives back its own list; a list made in the selector would be new on every read and never settle
  const allTracks = useTable((s) => s.jukebox.tracks)
  const tracks = useMemo(() => allTracks.filter((t) => !t.board), [allTracks])
  const handouts = useTable((s) => s.handouts)
  const tokens = useTable((s) => s.tokens)
  const selected = useTable((s) => s.selected)
  const [name, setName] = useState(value.name)
  const [steps, setSteps] = useState<CueSteps>(value.steps)
  const set = (p: Partial<CueSteps>) => setSteps((s) => ({ ...s, ...p }))
  const named = (ids: string[] | undefined) => {
    const list = (ids ?? []).map((id) => tokens.find((t) => t.id === id)?.name || null)
    const here = list.filter((n): n is string => n !== null)
    const away = list.length - here.length
    return [here.join(', '), away ? `${away} on another scene` : ''].filter(Boolean).join(', ') || 'none'
  }
  const take = (key: 'show' | 'hide') => set({ [key]: selected.slice(0, 100) })

  return (
    <div className="tt-form" role="group" aria-label={value.id ? 'Edit the cue' : 'New cue'}>
      <label>Name<input className="input" maxLength={60} value={name} placeholder="The ambush" onChange={(e) => setName(e.target.value)} /></label>
      <label>Scene<Select className="input" value={steps.scene ?? ''} onChange={(v) => set({ scene: v || null })} title="The scene the table goes to">
        <option value="">Stay where the table is</option>
        {scenes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </Select></label>
      <label className="tt-check"><input type="checkbox" checked={!!steps.stopOthers} onChange={(e) => set({ stopOthers: e.target.checked })} />Stop the sound that is playing</label>
      {tracks.length > 0 && (
        <fieldset className="tt-fieldset"><legend>Play</legend>
          {tracks.map((t) => (
            <label key={t.id} className="tt-check"><input type="checkbox" checked={!!steps.play?.includes(t.id)}
              onChange={(e) => set({ play: e.target.checked ? [...(steps.play ?? []), t.id].slice(0, 10) : (steps.play ?? []).filter((x) => x !== t.id) })} />{t.name}</label>
          ))}
        </fieldset>
      )}
      <div className="tt-row">
        <span className="grow">Show: <span className="muted">{named(steps.show)}</span></span>
        <button className="btn sm" disabled={!selected.length} title="Select hidden tokens on the map first" onClick={() => take('show')}>Use the selected tokens</button>
        {!!steps.show?.length && <button className="btn ghost sm" onClick={() => set({ show: [] })}>None</button>}
      </div>
      <div className="tt-row">
        <span className="grow">Hide: <span className="muted">{named(steps.hide)}</span></span>
        <button className="btn sm" disabled={!selected.length} title="Select tokens on the map first" onClick={() => take('hide')}>Use the selected tokens</button>
        {!!steps.hide?.length && <button className="btn ghost sm" onClick={() => set({ hide: [] })}>None</button>}
      </div>
      <label>Handout<Select className="input" value={steps.handout ?? ''} onChange={(v) => set({ handout: v || null })} title="A handout shown to everyone">
        <option value="">No handout</option>
        {handouts.map((h) => <option key={h.id} value={h.id}>{h.title}</option>)}
      </Select></label>
      <label>Hour of the day<Select className="input" value={steps.hour == null ? '' : String(steps.hour)} onChange={(v) => set({ hour: v === '' ? null : Number(v) })} title="The hour at the table">
        <option value="">Leave the hour</option>
        {HOURS.map((h) => <option key={h} value={String(h)}>{String(h).padStart(2, '0')}:00</option>)}
      </Select></label>
      <label>Say<textarea className="input" rows={3} maxLength={600} value={steps.say ?? ''} placeholder="Words read out at the table (a chat command works too)" onChange={(e) => set({ say: e.target.value })} /></label>
      <div className="tt-row">
        <button className="btn sm primary" disabled={!name.trim()} onClick={() => onSave({ id: value.id, name, steps })}>Save the cue</button>
        <button className="btn sm ghost" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}
