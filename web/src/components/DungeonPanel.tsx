import { Dice5, Plus, Wand2, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { BUILT_IN_LIBRARY, CONTENT_GROUPS, picturesLibrary, type AssetLibrary, type ContentGroup } from '../tabletop/assets'
import { DEFAULT_CONTENT, DUNGEON_KINDS, generateDungeon, INTENSITIES, ROOM_TYPES, searchRooms, type DungeonKind, type DungeonResult, type Intensity, type RoleId, type RoomNumbers } from '../tabletop/dungeon'
import { packLookFor, type PackLooks } from '../lib/assetPacks'
import { THEMES, type ThemeId } from '../tabletop/mapdoc'
import type { WorldPicture } from './MapEditorPanels'
import { Select } from './Select'

// The map editor's Dungeon tab: what kind of dungeon, how many rooms, how full and with what, and from which asset libraries the rooms are
// furnished. The settings are kept in this browser; the seed is kept with the last dungeon so the same rooms can be furnished again differently.

interface Settings {
  kind: DungeonKind; rooms: number; loops: number; intensity: Intensity; content: Record<ContentGroup, boolean>
  libraries: string[]; numbers: RoomNumbers; matchLook: boolean
  /** floors and walls from the asset packs, when there are any */
  packLook: boolean
  /** rooms it must have, exactly that many (0: never) */
  required: { role: RoleId; count: number }[]
}
const KEY = 'chronicle.dungeonGenerator'
const DEFAULTS: Settings = { kind: 'classic', rooms: 8, loops: 0.3, intensity: 'normal', content: { ...DEFAULT_CONTENT }, libraries: ['chronicle'], numbers: 'gm', matchLook: true, packLook: true, required: [] }

function load(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>
    return {
      ...DEFAULTS, ...s, content: { ...DEFAULTS.content, ...s.content }, kind: s.kind && s.kind in DUNGEON_KINDS ? s.kind : DEFAULTS.kind,
      required: (s.required ?? []).filter((r) => ROOM_TYPES.some((t) => t.id === r.role)),
    }
  } catch { return DEFAULTS }
}

export function DungeonPanel({ cols, rows, theme, pictures, packs = [], looks = null, onGenerate }: {
  cols: number; rows: number; theme: ThemeId; pictures: WorldPicture[] | null
  /** imported asset packs, when there are any */
  packs?: AssetLibrary[]
  /** the floors and walls of the imported packs */
  looks?: PackLooks | null
  onGenerate: (r: DungeonResult) => Promise<boolean>
}) {
  const [s, setS] = useState(load)
  const [seed, setSeed] = useState('')
  const [last, setLast] = useState<DungeonResult | null>(null)
  const [q, setQ] = useState('')
  const found = useMemo(() => (q.trim() ? searchRooms(q).filter((r) => !s.required.some((x) => x.role === r.id)).slice(0, 8) : []), [q, s.required])
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* private window */ } }, [s])
  const set = (p: Partial<Settings>) => setS((o) => ({ ...o, ...p }))

  const libraries = useMemo(() => [BUILT_IN_LIBRARY, ...packs, picturesLibrary(pictures ?? [])], [pictures, packs])
  const chosen = libraries.filter((l) => s.libraries.includes(l.id) && l.assets.length)
  const kind = DUNGEON_KINDS[s.kind]
  const hasLooks = !!looks && (looks.floors.length > 0 || looks.walls.length > 0)
  // the entrance, the boss's room and the vault are always made; rooms asked for beyond those may need more rooms
  const fixed = [kind.entrance, kind.boss, kind.vault] as RoleId[]
  const needed = 3 + s.required.reduce((n, r) => n + Math.max(0, r.count - fixed.filter((f) => f === r.role).length), 0)
  const setCount = (role: RoleId, count: number) => set({ required: s.required.map((r) => (r.role === role ? { ...r, count } : r)) })

  const run = async (newSeed: boolean) => {
    const n = !newSeed && seed ? Number(seed) : Math.floor(Math.random() * 1e9)
    const r = generateDungeon(cols, rows, {
      seed: n, rooms: s.rooms, kind: s.kind, intensity: s.intensity, content: s.content, libraries: chosen, numbers: s.numbers, loops: s.loops, required: s.required,
      theme: s.matchLook ? kind.theme : theme,
      look: s.packLook && looks ? packLookFor(looks, s.kind, kind.name) : undefined,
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
      <b>Rooms it must have</b>
      <input className="input" type="search" aria-label="Find a kind of room" placeholder="Find a kind of room: library, crypt, cells…" value={q} onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) { set({ required: [...s.required, { role: found[0].id, count: 1 }] }); setQ('') } }} />
      {q.trim() && (
        <ul className="me-rooms" role="listbox" aria-label="Kinds of room">
          {found.map((r) => (
            <li key={r.id}>
              <button role="option" aria-selected={false} onClick={() => { set({ required: [...s.required, { role: r.id, count: 1 }] }); setQ('') }}>
                <Plus size={12} /> <b>{r.name}</b> <span className="muted">{r.hint}</span>
              </button>
            </li>
          ))}
          {!found.length && <li className="muted tt-hint">No kind of room by that name. Try "books", "water" or "prison".</li>}
        </ul>
      )}
      {s.required.length > 0 && (
        <ul className="me-required" aria-label="Rooms it must have">
          {s.required.map((r) => {
            const t = ROOM_TYPES.find((x) => x.id === r.role)!
            return (
              <li key={r.role}>
                <span className="grow" title={t.hint}>{t.name}</span>
                <input className="input tt-num" type="number" min={0} max={20} aria-label={`How many: ${t.name}`} title="Exactly this many; 0 is never" value={r.count}
                  onChange={(e) => setCount(r.role, Math.min(20, Math.max(0, Math.round(Number(e.target.value) || 0))))} />
                <button className="btn ghost sm" aria-label={`Leave out: ${t.name}`} title="Back to chance" onClick={() => set({ required: s.required.filter((x) => x.role !== r.role) })}><X size={13} /></button>
              </li>
            )
          })}
        </ul>
      )}
      <p className="muted tt-hint">
        {s.required.length ? 'Exactly that many of each; 0 is never. ' : 'Any kind of room can be added to any dungeon. '}The entrance and the boss's room are always there.
        {needed > s.rooms && ` It gets ${Math.min(40, needed)} rooms to fit them.`}
      </p>
      <label className="tt-check"><input type="checkbox" checked={s.matchLook} onChange={(e) => set({ matchLook: e.target.checked })} />Use the look that fits ({THEMES[kind.theme].name})</label>
      {hasLooks && (
        <label className="tt-check" title="Floor textures and wall strips of the imported packs, chosen for this kind of dungeon. Which ones is set on the review screen of the asset packs.">
          <input type="checkbox" checked={s.packLook} onChange={(e) => set({ packLook: e.target.checked })} />Floors and walls from the asset packs
        </label>
      )}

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
