import { Dice5, Save, Wand2, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { alertDialog } from '../lib/dialog'
import { totalLevel } from '../lib/levelup'
import { useLibrary } from '../lib/library'
import { crText } from '../lib/sheet'
import { useStore } from '../store'
import { xpOfCr, type Difficulty, type RuleSystem } from '../tabletop/encounter'
import { dedupe, difficulties, generateEncounter, PRESETS, readSub, SHAPES, whyNothing, type Candidate, type GenResult, type Shape } from '../tabletop/encounterGen'
import type { Encounter } from '../types'
import { importToWorld } from './Library'
import { Select } from './Select'
import { loadSheet } from './TableSheet'

// "Generate an encounter" in the Encounters panel: a fight for the party from the world's creatures and the libraries, of the kind of foe, the
// difficulty and the shape the GM asks for. It can be made again until it suits, and saved as an encounter: creatures from a library become
// pages of the world then. The settings are kept in this browser.

/** who the fight is for: the world's current party (the default when there is one), or the levels the GM types, kept for next time */
interface Settings { preset: string; difficulty: Difficulty | ''; shape: Shape; max: number; world: boolean; sources: string[] | null; party: 'current' | 'custom' | null; levels: number[] }
const KEY = 'chronicle.encounterGenerator'
const DEFAULTS: Settings = { preset: 'any', difficulty: '', shape: 'any', max: 10, world: true, sources: null, party: null, levels: [] }
const load = (): Settings => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return DEFAULTS } }

/** The world's own creatures: pages of monsters (and other pages with stat blocks), read from their sheets once. */
function useWorldCreatures(on: boolean) {
  const pages = useStore((s) => s.data.pages)
  const index = useLibrary((s) => s.index)
  const [list, setList] = useState<Candidate[] | null>(null)
  const key = pages.filter((p) => p.type === 'monster' || p.hasStats).map((p) => p.id).join()
  useEffect(() => {
    if (!on) return
    let live = true
    const subs = new Map((index?.rows ?? []).filter((r) => r[1] === 'creature').map((r) => [r[0], r[4]]))
    const mine = pages.filter((p) => p.type === 'monster' || (p.hasStats && p.type !== 'character')).slice(0, 400)
    Promise.all(mine.map(async (p): Promise<Candidate | null> => {
      const r = await loadSheet(p.id)
      const s = r.sheet
      if (s?.kind === 'character') return null
      const fromLib = p.library ? subs.get(p.library) : undefined
      const sub = fromLib ? readSub(fromLib) : null
      const cr = s?.cr ?? sub?.cr ?? null
      const level = s?.pf2e?.level ?? null
      if (cr == null && level == null) return null
      return { id: p.id, name: p.title, cr, xp: s?.xp ?? xpOfCr(cr), level, type: (s?.type || sub?.type || '').toLowerCase(), source: 'world' }
    })).then((l) => { if (live) setList(l.filter((x): x is Candidate => !!x)) })
    return () => { live = false }
  }, [on, key, index])
  return list
}

export function EncounterGenerator({ system, onSaved, onClose }: { system: RuleSystem; onSaved: (e: Encounter) => void; onClose: () => void }) {
  const wsId = useStore((s) => s.wsId)!
  const { index, loaded } = useLibrary()
  useEffect(() => { if (!loaded) useLibrary.getState().load().catch(() => undefined) }, [loaded])
  const [s, setS] = useState(load)
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* private window */ } }, [s])
  const set = (p: Partial<Settings>) => setS((o) => ({ ...o, ...p }))
  const diffs = difficulties(system)
  const difficulty = (diffs.some((d) => d.id === s.difficulty) ? s.difficulty : diffs[1].id) as Difficulty

  // the party: the world's current party when it has one, or levels the GM gives
  const [members, setMembers] = useState<{ name: string; level: number }[] | null>(null)
  useEffect(() => {
    api.party(wsId).then((ps) => setMembers(ps.map((p) => ({ name: p.title, level: totalLevel(p.sheet?.classes) })).filter((m) => m.level >= 1 && m.level <= 20)))
      .catch(() => setMembers([]))
  }, [wsId])
  const useParty = members === null ? s.party !== 'custom' : members.length > 0 && s.party !== 'custom'
  const levels: number[] | null = useParty ? (members === null ? null : members.map((m) => m.level)) : s.levels

  // where creatures come from: the world, and each library that has creatures (Pathfinder only has the world's: the libraries are 5e)
  const libSources = useMemo(() => {
    if (!index) return []
    const n = new Map<string, number>()
    for (const r of index.rows) if (r[1] === 'creature' && readSub(r[4]).cr != null) n.set(r[3], (n.get(r[3]) ?? 0) + 1)
    return [...n].map(([id, count]) => ({ id, name: index.sources[id] ?? id, count })).sort((a, b) => a.name.localeCompare(b.name))
  }, [index])
  const chosen = s.sources ?? libSources.map((x) => x.id)
  const world = useWorldCreatures(s.world)
  const cands = useMemo(() => {
    const lib: Candidate[] = system === 'pf2e' ? [] : (index?.rows ?? []).filter((r) => r[1] === 'creature' && chosen.includes(r[3])).flatMap((r) => {
      const sub = readSub(r[4])
      return sub.cr == null ? [] : [{ id: `lib:${r[0]}`, name: r[2], cr: sub.cr, xp: xpOfCr(sub.cr), type: sub.type, size: sub.size, source: r[3] }]
    })
    return dedupe([...(s.world ? world ?? [] : []), ...lib], system)
  }, [index, chosen.join(), s.world, world, system])

  const [result, setResult] = useState<GenResult | null>(null)
  const [why, setWhy] = useState('')
  const [saving, setSaving] = useState(false)
  const opts = (seed: number) => ({ levels: levels ?? [], difficulty, system, preset: s.preset, shape: s.shape, max: s.max, seed })
  const generate = () => {
    const seed = Math.floor(Math.random() * 1e9)
    const r = generateEncounter(cands, opts(seed))
    setResult(r)
    setWhy(r ? '' : whyNothing(cands, opts(seed)))
  }
  const preset = PRESETS.find((p) => p.id === s.preset) ?? PRESETS[0]

  const save = async () => {
    if (!result) return
    setSaving(true)
    try {
      // creatures from a library become pages of the world (once: a page made before is used again)
      const monsters: { pageId: string; count: number }[] = []
      for (const m of result.monsters) {
        const id = m.c.id.startsWith('lib:') ? (await importToWorld(m.c.id.slice(4)))?.id : m.c.id
        if (!id) throw new Error(`“${m.c.name}” could not be added to the world.`)
        monsters.push({ pageId: id, count: m.count })
      }
      const name = `${preset.id === 'any' ? result.monsters.map((m) => m.c.name).slice(0, 2).join(' and ') : preset.name}, ${diffs.find((d) => d.id === difficulty)!.name.toLowerCase()}`
      const e = await api.createEncounter(wsId, { name, party: levels ?? [], notes: '', monsters })
      onSaved(e)
    } catch (e) { await alertDialog((e as Error).message, 'The encounter could not be saved') }
    setSaving(false)
  }

  const total = result?.monsters.reduce((n, m) => n + m.count, 0) ?? 0
  return (
    <section className="tt-form tt-gen" aria-label="Generate an encounter">
      <div className="tt-row">
        <b className="grow"><Wand2 size={13} /> Generate an encounter</b>
        <button className="btn ghost sm" aria-label="Close the generator" onClick={onClose}><X size={13} /></button>
      </div>
      <fieldset className="me-fieldset">
        <legend>For whom</legend>
        <label className="tt-check"><input type="radio" name="tt-gen-party" checked={useParty} disabled={!members?.length} onChange={() => set({ party: 'current' })} />
          The current party <span className="muted">{members === null ? '(…)' : members.length ? `(${members.map((m) => `${m.name} ${m.level}`).join(', ')})` : '(the world has no party yet)'}</span></label>
        <label className="tt-check"><input type="radio" name="tt-gen-party" checked={!useParty} onChange={() => set({ party: 'custom' })} />Other levels</label>
        {!useParty && (
          <input className="input" placeholder="3, 3, 4, 4" aria-label="Party levels for the generator" defaultValue={s.levels.join(', ')}
            onBlur={(e) => set({ levels: e.target.value.split(/[ ,]+/).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 20).slice(0, 12) })} />
        )}
      </fieldset>
      <label className="sv-mini">Kind of foe
        <Select className="input" value={s.preset} onChange={(v) => set({ preset: v })} title="Kind of foe">
          {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      </label>
      {preset.id !== 'any' && <p className="muted tt-hint">{preset.hint.charAt(0).toUpperCase() + preset.hint.slice(1)}.</p>}
      <div className="tt-row">
        <label className="sv-mini grow">Difficulty
          <Select className="input" value={difficulty} onChange={(v) => set({ difficulty: v as Difficulty })} title="Difficulty">
            {diffs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </label>
        <label className="sv-mini">At most<input className="input tt-num" type="number" min={1} max={30} aria-label="At most this many creatures" value={s.max} onChange={(e) => set({ max: Math.min(30, Math.max(1, Math.round(Number(e.target.value) || 1))) })} /></label>
      </div>
      <label className="sv-mini">How they come
        <Select className="input" value={s.shape} onChange={(v) => set({ shape: v as Shape })} title="How they come">
          {SHAPES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </Select>
      </label>
      <fieldset className="me-fieldset">
        <legend>Take the creatures from</legend>
        <label className="tt-check"><input type="checkbox" checked={s.world} onChange={(e) => set({ world: e.target.checked })} />This world's creatures <span className="muted">({world === null ? '…' : world.length})</span></label>
        {system !== 'pf2e' && libSources.map((x) => (
          <label key={x.id} className="tt-check"><input type="checkbox" checked={chosen.includes(x.id)} onChange={(e) => set({ sources: e.target.checked ? [...chosen, x.id] : chosen.filter((c) => c !== x.id) })} />{x.name} <span className="muted">({x.count})</span></label>
        ))}
        {system !== 'pf2e' && loaded && !libSources.length && <p className="muted tt-hint">The library is empty: download it from the Library (Alt+L) to choose from hundreds of creatures.</p>}
        {system === 'pf2e' && <p className="muted tt-hint">Pathfinder creatures come from the world's own pages with a Pathfinder sheet.</p>}
      </fieldset>
      <div className="tt-row">
        <button className="btn sm primary" disabled={!cands.length && !!index} onClick={generate}><Wand2 size={13} /> {result ? 'Another one' : 'Generate'}</button>
        {result && <button className="btn sm" disabled={saving} onClick={() => void save()}><Save size={13} /> {saving ? 'Saving…' : 'Save as an encounter'}</button>}
      </div>
      {why && <p className="tt-hint me-warn" role="status">{why}</p>}
      {result && (
        <div className="tt-gen-result" aria-live="polite">
          <ul aria-label="Generated creatures">
            {result.monsters.map((m) => (
              <li key={m.c.id}>
                <b>{m.count} ×</b> {m.c.name} <small className="muted">{system === 'pf2e' ? `level ${m.c.level}` : `CR ${crText(m.c.cr ?? undefined)} · ${m.c.xp} XP`}{m.c.source === 'world' ? ' · in this world' : ''}</small>
              </li>
            ))}
          </ul>
          <small className="muted">
            {diffs.find((d) => d.id === result.rated.difficulty)?.name ?? result.rated.difficulty}: {total} {total === 1 ? 'creature' : 'creatures'}, {result.rated.method === '5e' ? `${result.rated.adjusted} adjusted XP` : `${result.rated.total} XP`}
            {result.rated.method !== 'pf2e' && result.rated.perCharacter > 0 ? `, ${result.rated.perCharacter} XP for each character` : ''}
          </small>
          {result.notes.map((n) => <p key={n} className="muted tt-hint">{n}</p>)}
        </div>
      )}
    </section>
  )
}
