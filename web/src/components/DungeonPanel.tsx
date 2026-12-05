import { Dice5, Eye, Plus, Save, Swords, Trash2, Wand2, X } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from '../api'
import { askText, alertDialog, confirmDialog } from '../lib/dialog'
import { BUILT_IN_LIBRARY, CONTENT_GROUPS, picturesLibrary, type AssetLibrary, type ContentGroup } from '../tabletop/assets'
import { DEFAULT_CONTENT, DUNGEON_KINDS, fitSize, generateDungeon, INTENSITIES, kindDefaults, LAYOUTS, ROOM_TYPES, searchRooms, type DungeonKind, type DungeonPreset, type DungeonResult, type DungeonRoom, type Intensity, type RoleId, type RoomNumbers } from '../tabletop/dungeon'
import { packLookFor, type PackLooks } from '../lib/assetPacks'
import { useCandidates, useParty, useSystem } from '../lib/creatures'
import { dungeonFoes, FIGHTS, type Fights, type RoomFight } from '../tabletop/dungeonFoes'
import { difficulties, PRESET_FOR_DUNGEON, PRESETS } from '../tabletop/encounterGen'
import { THEMES, type DocFoe, type ThemeId } from '../tabletop/mapdoc'
import { PartyPicker, partyLevels, type PartyMode } from './PartyPicker'
import { DungeonPreview, type PreviewOf } from './DungeonPreview'
import type { WorldPicture } from './MapEditorPanels'
import { Select } from './Select'

// The map editor's Dungeon tab: what kind of dungeon and how big a map, the buttons and what came out at the top, and below them in sections
// that fold away: how many rooms, how full and with what, and from which asset libraries the rooms are
// furnished. The settings are kept in this browser; the seed is kept with the last dungeon so the same rooms can be furnished again differently.
// Picking a kind of dungeon sets its own room counts; the GM can save the settings as a preset of their own, picked like the built-in kinds.

interface Required { role: RoleId; min: number; max: number }
interface Settings {
  kind: DungeonKind
  /** the GM's preset the settings came from ('' none) */
  preset: string
  /** how many rooms, from and to */
  rooms: [number, number]
  loops: number; intensity: Intensity; content: Record<ContentGroup, boolean>
  libraries: string[]; numbers: RoomNumbers; matchLook: boolean
  /** floors and walls from the asset packs, when there are any */
  packLook: boolean
  /** rooms it must have, from and to (0 to 0: never) */
  required: Required[]
  /** enemies: how many fights, of what kind of foe ('' fits the dungeon), for whom */
  fights: Fights; foePreset: string; party: PartyMode; levels: number[]
  /** the map as big as the rooms need, or the size it has */
  size: 'fit' | 'map'
  /** the sections of the tab that are open */
  open: Section[]
}
type Section = 'layout' | 'furnishing' | 'enemies' | 'labels'
const SECTIONS: Section[] = ['layout', 'furnishing', 'enemies', 'labels']
const KEY = 'chronicle.dungeonGenerator'
const LOOPS = [0, 0.15, 0.3, 0.6]
const LOOP_NAMES: Record<string, string> = { 0: 'One way to each room (no loops)', 0.15: 'A few loops', 0.3: 'Some loops', 0.6: 'Many loops' }
/** Fights for a party nobody has described: four characters of level 3. */
const STAND_IN = [3, 3, 3, 3]
const snapLoops = (v: number) => LOOPS.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a))
const DEFAULTS: Settings = {
  kind: 'classic', preset: '', ...kindDefaults('classic'), loops: snapLoops(kindDefaults('classic').loops), intensity: 'normal', content: { ...DEFAULT_CONTENT }, libraries: ['chronicle'],
  numbers: 'gm', matchLook: true, packLook: true, fights: 'some', foePreset: '', party: null, levels: [], size: 'fit', open: ['layout'],
}

const clamp = (v: unknown, lo: number, hi: number, or: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : or }
const roomRange = (r: unknown): [number, number] => {
  const [a, b] = Array.isArray(r) ? r : [r, r]
  const lo = clamp(a, 1, 40, 8)
  return [lo, Math.max(lo, clamp(b, 1, 40, lo))]
}
/** Rooms it must have, from settings of any version (a count was exactly that many), leaving out kinds of room this version does not know. */
const cleanRequired = (list: unknown): Required[] => (Array.isArray(list) ? list : [])
  .filter((r) => ROOM_TYPES.some((t) => t.id === r?.role))
  .map((r) => { const min = clamp(r.min ?? r.count, 0, 20, 1); return { role: r.role as RoleId, min, max: Math.max(min, clamp(r.max ?? r.count, 0, 20, min)) } })
  .filter((r, i, all) => all.findIndex((x) => x.role === r.role) === i)

function load(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>
    return {
      ...DEFAULTS, ...s, content: { ...DEFAULTS.content, ...s.content }, kind: s.kind && s.kind in DUNGEON_KINDS ? s.kind : DEFAULTS.kind,
      preset: typeof s.preset === 'string' ? s.preset : '', rooms: roomRange(s.rooms ?? DEFAULTS.rooms), loops: snapLoops(Number(s.loops ?? DEFAULTS.loops) || 0),
      required: cleanRequired(s.required ?? DEFAULTS.required),
      fights: FIGHTS.some((f) => f.id === s.fights) ? s.fights! : DEFAULTS.fights, foePreset: PRESETS.some((p) => p.id === s.foePreset) ? s.foePreset! : '',
      size: s.size === 'map' ? 'map' : 'fit', open: Array.isArray(s.open) ? s.open.filter((x) => SECTIONS.includes(x)) : DEFAULTS.open,
    }
  } catch { return DEFAULTS }
}

/** The settings a preset of the GM's sets; what this version does not know is left as it is. */
function fromPreset(p: DungeonPreset, id: string): Partial<Settings> {
  const kind = (p.kind in DUNGEON_KINDS ? p.kind : 'classic') as DungeonKind
  return {
    kind, preset: id, rooms: roomRange(p.rooms), loops: snapLoops(p.loops), required: cleanRequired(p.required),
    ...(INTENSITIES.some((i) => i.id === p.intensity) && { intensity: p.intensity as Intensity }),
    ...(p.content && { content: { ...DEFAULT_CONTENT, ...Object.fromEntries(Object.entries(p.content).filter(([k]) => k in DEFAULT_CONTENT)) } }),
    ...(FIGHTS.some((f) => f.id === p.fights) && { fights: p.fights as Fights }),
    ...(p.foePreset !== undefined && { foePreset: PRESETS.some((x) => x.id === p.foePreset) ? p.foePreset : '' }),
  }
}

export function DungeonPanel({ wsId, cols, rows, theme, pictures, packs = [], looks = null, onGenerate, onFoes, onFocus }: {
  wsId: string; cols: number; rows: number; theme: ThemeId; pictures: WorldPicture[] | null
  /** imported asset packs, when there are any */
  packs?: AssetLibrary[]
  /** the floors and walls of the imported packs */
  looks?: PackLooks | null
  onGenerate: (r: DungeonResult) => Promise<boolean>
  /** puts other enemies into the map as it is */
  onFoes: (foes: DocFoe[]) => void
  /** shows a room of the dungeon on the map */
  onFocus?: (room: DungeonRoom) => void
}) {
  const [s, setS] = useState(load)
  const [seed, setSeed] = useState('')
  const [last, setLast] = useState<DungeonResult | null>(null)
  const [q, setQ] = useState('')
  const [fights, setFights] = useState<{ list: RoomFight[]; notes: string[] } | null>(null)
  const [presets, setPresets] = useState<{ id: string; name: string; data: DungeonPreset }[]>([])
  const [preview, setPreview] = useState<PreviewOf | null>(null)
  useEffect(() => { api.listDungeonPresets().then(setPresets).catch(() => setPresets([])) }, [])
  const system = useSystem()
  const members = useParty(wsId)
  const { cands } = useCandidates(system, true, null)
  const found = useMemo(() => (q.trim() ? searchRooms(q).filter((r) => !s.required.some((x) => x.role === r.id)).slice(0, 8) : []), [q, s.required])
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* private window */ } }, [s])
  const set = (p: Partial<Settings>) => setS((o) => ({ ...o, ...p }))

  const libraries = useMemo(() => [BUILT_IN_LIBRARY, ...packs, picturesLibrary(pictures ?? [])], [pictures, packs])
  const chosen = libraries.filter((l) => s.libraries.includes(l.id) && l.assets.length)
  const kind = DUNGEON_KINDS[s.kind]
  const hasLooks = !!looks && (looks.floors.length > 0 || looks.walls.length > 0)
  // the entrance, the boss's room and the vault are always made; rooms asked for beyond those may need more rooms
  const fixed = [kind.entrance, kind.boss, kind.vault] as RoleId[]
  const needed = 3 + s.required.reduce((n, r) => n + Math.max(0, r.max - fixed.filter((f) => f === r.role).length), 0)
  // fewest and most of a kind of room: the other end follows so that the fewest is never more than the most
  const setRange = (role: RoleId, end: 'min' | 'max', v: number) => set({
    required: s.required.map((r) => (r.role !== role ? r : end === 'min' ? { ...r, min: v, max: Math.max(v, r.max) } : { ...r, max: v, min: Math.min(v, r.min) })),
  })
  const setRooms = (end: 0 | 1, v: number) => set({ rooms: end === 0 ? [v, Math.max(v, s.rooms[1])] : [Math.min(v, s.rooms[0]), v] })
  const addRoom = (role: RoleId) => { set({ required: [...s.required, { role, min: 1, max: 1 }] }); setQ('') }
  const mine = presets.find((p) => p.id === s.preset)

  const pickKind = (v: string) => {
    if (v.startsWith('preset:')) {
      const p = presets.find((x) => x.id === v.slice(7))
      if (p) set(fromPreset(p.data, p.id))
      return
    }
    const d = kindDefaults(v as DungeonKind)
    set({ kind: v as DungeonKind, preset: '', rooms: d.rooms, loops: snapLoops(d.loops), required: d.required })
  }
  const savePreset = async () => {
    const name = (await askText('Save as a preset', { label: 'Name of the preset', initial: mine?.name ?? `My ${kind.name.toLowerCase()}`, okLabel: 'Save' }))?.trim()
    if (!name) return
    const taken = presets.find((p) => p.name.toLowerCase() === name.toLowerCase())
    if (taken && taken.id !== s.preset && !(await confirmDialog(`There is a preset called ${taken.name}. Replace it?`, { okLabel: 'Replace' }))) return
    const data: DungeonPreset = { kind: s.kind, rooms: s.rooms, loops: s.loops, required: s.required, intensity: s.intensity, content: s.content, fights: s.fights, foePreset: s.foePreset }
    try {
      const p = await api.saveDungeonPreset(name, data)
      setPresets((l) => [...l.filter((x) => x.id !== p.id), p].sort((a, b) => a.name.localeCompare(b.name)))
      set({ preset: p.id })
    } catch (e) { await alertDialog(`The preset was not saved: ${(e as Error).message}`) }
  }
  const deletePreset = async () => {
    if (!mine || !(await confirmDialog(`Delete the preset ${mine.name}? The settings stay as they are.`, { okLabel: 'Delete', danger: true }))) return
    try {
      await api.deleteDungeonPreset(mine.id)
      setPresets((l) => l.filter((x) => x.id !== mine.id)); set({ preset: '' })
    } catch (e) { await alertDialog(`The preset was not deleted: ${(e as Error).message}`) }
  }

  const run = async (newSeed: boolean) => {
    const n = !newSeed && seed ? Number(seed) : Math.floor(Math.random() * 1e9)
    const r = generateDungeon(cols, rows, {
      seed: n, rooms: s.rooms, kind: s.kind, intensity: s.intensity, content: s.content, libraries: chosen, numbers: s.numbers, loops: s.loops, required: s.required,
      theme: s.matchLook ? kind.theme : theme,
      look: s.packLook && looks ? packLookFor(looks, s.kind, kind.name) : undefined,
      fit: s.size === 'fit',
    })
    const f = enemies(r, n)
    if (!(await onGenerate({ ...r, doc: { ...r.doc, foes: f.list.flatMap((x) => x.foes) } }))) return
    setSeed(String(n)); setLast(r); setFights(f)
  }
  // the party the fights are for: the current party, the levels given, or else four characters of level 3 (said so)
  const party = partyLevels(members, s.party, s.levels)
  const forLevels = party.current && party.levels === null ? null : party.levels?.length ? party.levels : STAND_IN
  // enemies for the rooms: fights of the kind of foe that fits (or the one chosen), for the party
  const enemies = (r: DungeonResult, n: number) => {
    const f = dungeonFoes(r.doc, r.rooms, s.kind, cands, { levels: forLevels ?? [], system, preset: s.foePreset, fights: s.fights, seed: n })
    const standIn = forLevels === STAND_IN && f.fights.length > 0 ? ['There is no party yet, so the fights are for four characters of level 3. Say who the party is under Enemies.'] : []
    return { list: f.fights, notes: [...standIn, ...f.notes] }
  }
  const otherEnemies = () => {
    if (!last) return
    const f = enemies(last, Math.floor(Math.random() * 1e9))
    onFoes(f.list.flatMap((x) => x.foes)); setFights(f)
  }
  const diffName = (id: string) => difficulties(system).find((d) => d.id === id)?.name.toLowerCase() ?? id
  const fightIn = (n: number) => fights?.list.find((f) => f.room === n)

  const fitted = fitSize(s.kind, s.rooms[1])
  const toggle = (id: Section, open: boolean) => setS((o) => ({ ...o, open: open ? [...new Set([...o.open, id])] : o.open.filter((x) => x !== id) }))
  const section = (id: Section, title: string, sum: string, body: ReactNode) => (
    <details className="me-section" open={s.open.includes(id)} onToggle={(e) => { const open = (e.currentTarget as HTMLDetailsElement).open; if (open !== s.open.includes(id)) toggle(id, open) }}>
      <summary><b>{title}</b><span className="muted">{sum}</span></summary>
      <div className="me-section-body">{body}</div>
    </details>
  )
  const used = libraries.filter((l) => s.libraries.includes(l.id) && l.assets.length).map((l) => l.name)
  const allowed = CONTENT_GROUPS.filter((g) => s.content[g.id]).length
  const partyText = forLevels === null ? 'the current party' : party.current ? `the party (${forLevels.length})` : forLevels === STAND_IN ? 'four of level 3' : `levels ${forLevels.join(', ')}`

  return (
    <div className="tt-form me-dungeon">
      <label className="sv-mini">Kind of dungeon
        <Select className="input" value={mine ? `preset:${mine.id}` : s.kind} onChange={(v) => { setPreview(null); pickKind(v) }} title="Kind of dungeon"
          optionAction={{
            icon: <Eye size={14} />,
            label: (text) => `Preview: ${text}`,
            onClick: (v, text, el) => {
              const p = v.startsWith('preset:') ? presets.find((x) => x.id === v.slice(7)) : undefined
              const k = (p ? (p.data.kind in DUNGEON_KINDS ? p.data.kind : 'classic') : v) as DungeonKind
              setPreview({ kind: k, name: text, required: p ? cleanRequired(p.data.required) : kindDefaults(k).required, at: el.getBoundingClientRect() })
            },
          }}>
          <optgroup label="Built in">
            {Object.entries(DUNGEON_KINDS).map(([k, d]) => <option key={k} value={k}>{d.name}</option>)}
          </optgroup>
          {presets.length > 0 && (
            <optgroup label="Your presets">
              {presets.map((p) => <option key={p.id} value={`preset:${p.id}`}>{p.name}</option>)}
            </optgroup>
          )}
        </Select>
      </label>
      {preview && (
        <DungeonPreview of={preview} onClose={() => setPreview(null)} libraries={chosen}
          theme={s.matchLook ? DUNGEON_KINDS[preview.kind].theme : theme}
          look={s.packLook && looks ? packLookFor(looks, preview.kind, DUNGEON_KINDS[preview.kind].name) : undefined} />
      )}
      <p className="muted tt-hint" aria-label="About this kind of dungeon">
        {mine && <>Your preset, built on {kind.name.toLowerCase()}. </>}{kind.hint[0].toUpperCase() + kind.hint.slice(1)}. {LAYOUTS[('layout' in kind && kind.layout) || 'scatter']}.
      </p>
      <label className="sv-mini">Map size
        <Select className="input" value={s.size} onChange={(v) => set({ size: v as Settings['size'] })} title="Size of the map">
          <option value="fit">As big as the rooms need (up to {fitted.cols} × {fitted.rows})</option>
          <option value="map">This map as it is ({cols} × {rows})</option>
        </Select>
      </label>
      <div className="tt-row me-go">
        <button className="btn sm primary" title="A new dungeon with a new seed" onClick={() => void run(true)}><Wand2 size={13} /> Generate a dungeon</button>
        <button className="btn sm" disabled={!seed} title="The same rooms again with the settings as they are now (another furnishing, other numbers)" onClick={() => void run(false)}><Dice5 size={13} /> Same seed again</button>
        <label className="sv-mini">Seed<input className="input tt-num" aria-label="Seed of the dungeon" placeholder="random" value={seed} title="The same seed gives the same rooms. Enter makes the dungeon of this seed."
          onChange={(e) => setSeed(e.target.value.replace(/\D/g, '').slice(0, 9))} onKeyDown={(e) => { if (e.key === 'Enter' && seed) void run(false) }} /></label>
      </div>
      {last && (
        <div className="me-result" aria-live="polite">
          {[...last.notes, ...(fights?.notes ?? [])].map((n) => <p key={n} className="tt-hint me-warn">{n}</p>)}
          <ol aria-label="Rooms of the dungeon">{last.rooms.map((r) => {
            const f = fightIn(r.n)
            return (
              <li key={r.n} value={r.n}>
                <button type="button" title={onFocus ? `Show ${r.name} on the map` : undefined} disabled={!onFocus} onClick={() => onFocus?.(r)}>
                  {r.name}{f && <span className="muted">: {f.monsters.map((m) => `${m.count} × ${m.c.name}`).join(', ')} ({diffName(f.difficulty)})</span>}
                </button>
              </li>
            )
          })}</ol>
          {last.missing.length > 0 && <p className="muted tt-hint">Not in the chosen libraries, so left out: {last.missing.join(', ')}.</p>}
          {s.fights !== 'none' && <button className="btn sm" title="Other fights in the same rooms; the rest of the map stays as it is" onClick={otherEnemies}><Swords size={13} /> Other enemies</button>}
        </div>
      )}

      {section('layout', 'Rooms and corridors', `${s.rooms[0] === s.rooms[1] ? s.rooms[0] : `${s.rooms[0]} to ${s.rooms[1]}`} rooms, ${LOOP_NAMES[String(s.loops)]?.toLowerCase() ?? ''}`, <>
        <div className="tt-row">
          <label className="sv-mini">Rooms from<input className="input tt-num" type="number" min={1} max={40} aria-label="Fewest rooms" value={s.rooms[0]} onChange={(e) => setRooms(0, clamp(e.target.value, 1, 40, 1))} /></label>
          <label className="sv-mini">to<input className="input tt-num" type="number" min={1} max={40} aria-label="Most rooms" value={s.rooms[1]} onChange={(e) => setRooms(1, clamp(e.target.value, 1, 40, 1))} /></label>
        </div>
        <label className="sv-mini">Corridors
          <Select className="input" value={String(s.loops)} onChange={(v) => set({ loops: Number(v) })} title="How the rooms are joined">
            {LOOPS.map((v) => <option key={v} value={String(v)}>{LOOP_NAMES[String(v)]}</option>)}
          </Select>
        </label>
        <b>Rooms it must have</b>
        <input className="input" type="search" aria-label="Find a kind of room" placeholder="Find a kind of room: library, crypt, cells…" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) addRoom(found[0].id) }} />
        {q.trim() && (
          <ul className="me-rooms" role="listbox" aria-label="Kinds of room">
            {found.map((r) => (
              <li key={r.id}>
                <button role="option" aria-selected={false} onClick={() => addRoom(r.id)}>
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
                  <input className="input tt-num" type="number" min={0} max={20} aria-label={`Fewest: ${t.name}`} title="At least this many; 0 to 0 is never" value={r.min}
                    onChange={(e) => setRange(r.role, 'min', clamp(e.target.value, 0, 20, 0))} />
                  <span className="muted">to</span>
                  <input className="input tt-num" type="number" min={0} max={20} aria-label={`Most: ${t.name}`} title="At most this many" value={r.max}
                    onChange={(e) => setRange(r.role, 'max', clamp(e.target.value, 0, 20, 0))} />
                  <button className="btn ghost sm" aria-label={`Leave out: ${t.name}`} title="Back to chance" onClick={() => set({ required: s.required.filter((x) => x.role !== r.role) })}><X size={13} /></button>
                </li>
              )
            })}
          </ul>
        )}
        <p className="muted tt-hint">
          {s.required.length ? 'From and to of each, chosen by the seed; 0 to 0 is never. ' : 'Any kind of room can be added to any dungeon. '}The rest are chosen by chance. The entrance and the boss's room are always there.
          {needed > s.rooms[1] && ` It may get up to ${Math.min(40, needed)} rooms to fit them.`}
        </p>
        <label className="tt-check"><input type="checkbox" checked={s.matchLook} onChange={(e) => set({ matchLook: e.target.checked })} />Use the look that fits ({THEMES[kind.theme].name})</label>
        {hasLooks && (
          <label className="tt-check" title="Floor textures and wall strips of the imported packs, chosen for this kind of dungeon. Which ones is set on the review screen of the asset packs.">
            <input type="checkbox" checked={s.packLook} onChange={(e) => set({ packLook: e.target.checked })} />Floors and walls from the asset packs
          </label>
        )}
        <div className="tt-row">
          <button className="btn sm" title="Keep these settings as a preset of your own" onClick={() => void savePreset()}><Save size={13} /> Save as a preset</button>
          {mine && <button className="btn sm ghost" title={`Delete the preset ${mine.name}`} onClick={() => void deletePreset()}><Trash2 size={13} /> Delete the preset</button>}
        </div>
      </>)}

      {section('furnishing', 'Furnishing', s.intensity === 'bare' ? 'bare' : `${INTENSITIES.find((i) => i.id === s.intensity)?.name.split(':')[0].toLowerCase()}, ${allowed} of ${CONTENT_GROUPS.length} kinds of thing, ${used.length ? used.join(' and ') : 'no library'}`, <>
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
      </>)}

      {section('enemies', 'Enemies', s.fights === 'none' ? 'none' : `${FIGHTS.find((f) => f.id === s.fights)?.name.toLowerCase()}, for ${partyText}`, <>
        <label className="sv-mini">How many fights
          <Select className="input" value={s.fights} onChange={(v) => set({ fights: v as Fights })} title="Enemies in the dungeon">
            {FIGHTS.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </Select>
        </label>
        {s.fights !== 'none' && (
          <>
            <label className="sv-mini">Kind of foe
              <Select className="input" value={s.foePreset} onChange={(v) => set({ foePreset: v })} title="Kind of foe in the dungeon">
                <option value="">Fits the dungeon ({PRESETS.find((p) => p.id === PRESET_FOR_DUNGEON[s.kind])?.name ?? 'anything'})</option>
                {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </label>
            <PartyPicker members={members} mode={s.party} levels={s.levels} name="me-dungeon-party" levelsLabel="Party levels for the dungeon" onChange={set} />
            <p className="muted tt-hint">
              The creatures come from this world and the libraries ({cands.length}). The boss waits at the back of its room, those who shoot stand behind cover, sentries by the doors.
              Only you see them here; making the scene places them as hidden tokens.
            </p>
          </>
        )}
      </>)}

      {section('labels', 'Room numbers', { gm: 'number and kind, for the GM', picture: 'numbers in the picture', none: 'none' }[s.numbers], (
        <label className="sv-mini">Room numbers
          <Select className="input" value={s.numbers} onChange={(v) => set({ numbers: v as RoomNumbers })} title="Room numbers">
            <option value="gm">Number and kind, for the GM only</option><option value="picture">Numbers in the picture</option><option value="none">None</option>
          </Select>
        </label>
      ))}
    </div>
  )
}
