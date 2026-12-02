import { Dice5, Wand2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { BUILT_IN_LIBRARY, CONTENT_GROUPS, picturesLibrary, type AssetLibrary, type ContentGroup } from '../tabletop/assets'
import { DEFAULT_CONTENT, DUNGEON_KINDS, generateDungeon, INTENSITIES, type DungeonKind, type DungeonResult, type Intensity, type RoomNumbers } from '../tabletop/dungeon'
import { THEMES, type ThemeId } from '../tabletop/mapdoc'
import type { WorldPicture } from './MapEditorPanels'
import { Select } from './Select'

// The map editor's Dungeon tab: what kind of dungeon, how many rooms, how full and with what, and from which asset libraries the rooms are
// furnished. The settings are kept in this browser; the seed is kept with the last dungeon so the same rooms can be furnished again differently.

interface Settings {
  kind: DungeonKind; rooms: number; loops: number; intensity: Intensity; content: Record<ContentGroup, boolean>
  libraries: string[]; numbers: RoomNumbers; matchLook: boolean
}
const KEY = 'chronicle.dungeonGenerator'
const DEFAULTS: Settings = { kind: 'classic', rooms: 8, loops: 0.3, intensity: 'normal', content: { ...DEFAULT_CONTENT }, libraries: ['chronicle'], numbers: 'gm', matchLook: true }

function load(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>
    return { ...DEFAULTS, ...s, content: { ...DEFAULTS.content, ...s.content }, kind: s.kind && s.kind in DUNGEON_KINDS ? s.kind : DEFAULTS.kind }
  } catch { return DEFAULTS }
}

export function DungeonPanel({ cols, rows, theme, pictures, packs = [], onGenerate }: {
  cols: number; rows: number; theme: ThemeId; pictures: WorldPicture[] | null
  /** imported asset packs, when there are any */
  packs?: AssetLibrary[]
  onGenerate: (r: DungeonResult) => Promise<boolean>
}) {
  const [s, setS] = useState(load)
  const [seed, setSeed] = useState('')
  const [last, setLast] = useState<DungeonResult | null>(null)
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* private window */ } }, [s])
  const set = (p: Partial<Settings>) => setS((o) => ({ ...o, ...p }))

  const libraries = useMemo(() => [BUILT_IN_LIBRARY, ...packs, picturesLibrary(pictures ?? [])], [pictures, packs])
  const chosen = libraries.filter((l) => s.libraries.includes(l.id) && l.assets.length)
  const kind = DUNGEON_KINDS[s.kind]

  const run = async (newSeed: boolean) => {
    const n = !newSeed && seed ? Number(seed) : Math.floor(Math.random() * 1e9)
    const r = generateDungeon(cols, rows, {
      seed: n, rooms: s.rooms, kind: s.kind, intensity: s.intensity, content: s.content, libraries: chosen, numbers: s.numbers, loops: s.loops,
      theme: s.matchLook ? kind.theme : theme,
    })
    if (!(await onGenerate(r))) return
    setSeed(String(n)); setLast(r)
  }

  return (
    <div className="tt-form me-dungeon">
      <label className="sv-mini">Kind of dungeon
        <Select className="input" value={s.kind} onChange={(v) => set({ kind: v as DungeonKind })} title="Kind of dungeon">
          {Object.entries(DUNGEON_KINDS).map(([k, d]) => <option key={k} value={k}>{d.name}</option>)}
        </Select>
      </label>
      <div className="tt-row">
        <label className="sv-mini">Rooms<input className="input tt-num" type="number" min={1} max={40} aria-label="Rooms to generate" value={s.rooms} onChange={(e) => set({ rooms: Math.min(40, Math.max(1, Number(e.target.value) || 1)) })} /></label>
        <label className="sv-mini">Seed<input className="input tt-num" aria-label="Seed of the dungeon" placeholder="random" value={seed} onChange={(e) => setSeed(e.target.value.replace(/\D/g, '').slice(0, 9))} /></label>
      </div>
      <label className="sv-mini">Corridors
        <Select className="input" value={String(s.loops)} onChange={(v) => set({ loops: Number(v) })} title="How the rooms are joined">
          <option value="0">One way to each room (no loops)</option><option value="0.3">Some loops</option><option value="0.7">Many loops</option>
        </Select>
      </label>
      <label className="tt-check"><input type="checkbox" checked={s.matchLook} onChange={(e) => set({ matchLook: e.target.checked })} />Use the look that fits ({THEMES[kind.theme].name})</label>

      <b>Furnishing</b>
      <label className="sv-mini">How much is in the rooms
        <Select className="input" value={s.intensity} onChange={(v) => set({ intensity: v as Intensity })} title="How much is in the rooms">
          {INTENSITIES.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </Select>
      </label>
      <fieldset className="me-fieldset" disabled={s.intensity === 'bare'}>
        <legend>What may be in it</legend>
        {CONTENT_GROUPS.map((g) => (
          <label key={g.id} className="tt-check" title={g.hint}>
            <input type="checkbox" checked={s.content[g.id]} onChange={(e) => set({ content: { ...s.content, [g.id]: e.target.checked } })} />{g.name}
          </label>
        ))}
      </fieldset>
      <fieldset className="me-fieldset" disabled={s.intensity === 'bare'}>
        <legend>Take the things from</legend>
        {libraries.map((l) => (
          <label key={l.id} className="tt-check" title={l.note}>
            <input type="checkbox" disabled={!l.assets.length} checked={s.libraries.includes(l.id) && l.assets.length > 0}
              onChange={(e) => set({ libraries: e.target.checked ? [...s.libraries, l.id] : s.libraries.filter((x) => x !== l.id) })} />
            {l.name} <span className="muted">({l.assets.length ? `${l.assets.length} ${l.assets.length === 1 ? 'thing' : 'things'}` : l.id === 'pictures' ? 'none named yet' : 'empty'})</span>
          </label>
        ))}
        <p className="muted tt-hint">Pictures from packs are used before the drawings. Your own pictures count when their name or tags say what they are, like "barrel" or "altar 2x1".</p>
      </fieldset>
      <label className="sv-mini">Room numbers
        <Select className="input" value={s.numbers} onChange={(v) => set({ numbers: v as RoomNumbers })} title="Room numbers">
          <option value="gm">Number and kind, for the GM only</option><option value="picture">Numbers in the picture</option><option value="none">None</option>
        </Select>
      </label>
      <div className="tt-row">
        <button className="btn sm primary" title="A new dungeon with a new seed" onClick={() => void run(true)}><Wand2 size={13} /> Generate a dungeon</button>
        <button className="btn sm" disabled={!seed} title="The same rooms again with the settings as they are now (another furnishing, other numbers)" onClick={() => void run(false)}><Dice5 size={13} /> Same seed again</button>
      </div>
      {last && (
        <div className="me-result" aria-live="polite">
          {last.notes.map((n) => <p key={n} className="tt-hint me-warn">{n}</p>)}
          <ol>{last.rooms.map((r) => <li key={r.n} value={r.n}>{r.name}</li>)}</ol>
          {last.missing.length > 0 && <p className="muted tt-hint">Not in the chosen libraries, so left out: {last.missing.join(', ')}.</p>}
        </div>
      )}
    </div>
  )
}
