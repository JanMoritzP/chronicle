import { BookOpen, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api } from '../api'
import { alertDialog } from '../lib/dialog'
import { loadHomebrew, type HomebrewOption } from '../lib/homebrew'
import { open5eColumns, type ClassInfos, type Column } from '../lib/levelup'
import { editionFilter, preferEdition, useLibrary } from '../lib/library'
import type { Sheet, SpellEntry } from '../lib/sheet'
import { levelFromSub, newSpell, spellCounts, spellRules, spellsFromText, spellsOf, type ClassSpellRules } from '../lib/spells'
import { useStore } from '../store'
import type { ClassSpell } from '../types'
import { infoOf, open5eClass } from './LevelUpPanel'
import { LibraryInput } from './LibraryInput'
import { Select } from './Select'
import { EntryLink, SpellLinks } from './SheetLinks'
import { CastButton } from './CastButton'
import type { SheetPatch } from './SheetView'

// The spells of a character, laid out like the spell page of the paper sheet: a block for each level, cantrips first, each with its
// slots in the head (`slotHead`), what each casting class may have (known or prepared, see lib/spells.ts), a box to prepare a spell
// for the day, and a picker with the spells of the class from the library.

const key = (s: string) => s.trim().toLowerCase()
const levelName = (l: number) => (l === 0 ? 'Cantrips' : `Level ${l}`)
const same = (a: { name: string; key?: string }, b: { name: string; key?: string }) => (a.key && b.key ? a.key === b.key : key(a.name) === key(b.name))

/** The casting classes of the sheet and what their rules allow, with what the library and homebrew bring for classes the tables here do not know. */
function useSpellRules(sheet: Sheet): ClassSpellRules[] {
  const ruleset = sheet.ruleset === '5e-2024' ? '5e-2024' : '5e'
  const index = useLibrary((s) => s.index)
  const loaded = useLibrary((s) => s.loaded)
  const pages = useStore((s) => s.data.pages)
  useEffect(() => { if (!loaded) useLibrary.getState().load().catch(() => {}) }, [loaded])
  const [known, setKnown] = useState<HomebrewOption[]>([])
  useEffect(() => { let live = true; loadHomebrew(pages).then((h) => live && setKnown(h.filter((o) => o.category === 'class'))).catch(() => {}); return () => { live = false } }, [pages])
  const names = (sheet.classes ?? []).map((c) => c.name.trim()).filter(Boolean)
  const namesKey = names.join('|')
  const [brought, setBrought] = useState<Record<string, Column[]>>({})
  useEffect(() => {
    let live = true
    Promise.all(names.map(async (n) => [key(n), open5eColumns((await open5eClass(index, n, ruleset).catch(() => null))?.data)] as const))
      .then((pairs) => live && setBrought(Object.fromEntries(pairs.filter(([, cols]) => cols.length))))
    return () => { live = false }
  }, [namesKey, index, ruleset])
  const infos = useMemo<ClassInfos>(() => {
    const out: ClassInfos = {}
    for (const n of names) { const i = infoOf(known.find((o) => key(o.name) === key(n))); if (i) out[key(n)] = i }
    return out
  }, [known, namesKey])
  return useMemo(() => spellRules(sheet, infos, brought), [sheet, infos, brought])
}

function Limits({ rules, list }: { rules: ClassSpellRules[]; list: SpellEntry[] }) {
  if (!rules.length) return null
  return (
    <div className="spell-limits">
      {rules.map((r) => {
        const n = spellCounts(spellsOf(list, r.name, rules), r)
        const part = (label: string, have: number, max: number | null) => max == null ? null
          : <span className={have > max ? 'over' : ''} title={have > max ? 'More than the rules allow' : undefined}>{label} {have} of {max}</span>
        return (
          <div key={r.name} className="spell-limit">
            <b>{r.name} {r.level}</b>
            {part('cantrips', n.cantrips, r.cantrips)}
            {part(r.mode === 'prepared' ? 'prepared' : 'known', n.spells, r.spells)}
            {r.maxLevel > 0 && <span className="muted">spells up to level {r.maxLevel}</span>}
          </div>
        )
      })}
    </div>
  )
}

/** The spells of a class from the library, to tick onto the sheet. */
function SpellPicker({ sheet, rules, setList, onClose }: { sheet: Sheet; rules: ClassSpellRules[]; setList: (l: SpellEntry[]) => void; onClose: () => void }) {
  const [cls, setCls] = useState(rules[0]?.name ?? '')
  const [all, setAll] = useState<ClassSpell[] | null>(null)
  const [q, setQ] = useState('')
  const [higher, setHigher] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const r = rules.find((x) => x.name === cls)
  const list = sheet.spellList ?? []
  const several = rules.length > 1
  useEffect(() => {
    setAll(null)
    let live = true
    // the library has a 2014 and a 2024 copy of many spells: the one of the character's rules
    api.librarySpells(cls).then((s) => live && setAll(preferEdition(s, sheet.ruleset))).catch((e) => { if (live) { setAll([]); alertDialog(e.message) } })
    return () => { live = false }
  }, [cls])
  useEffect(() => { search.current?.focus() }, [])
  const shown = (all ?? []).filter((s) => (higher || !r || s.level <= r.maxLevel) && (!q.trim() || s.name.toLowerCase().includes(q.trim().toLowerCase())))
  const levels = [...new Set(shown.map((s) => s.level))]
  const mine = spellsOf(list, cls, rules)
  const toggle = (s: ClassSpell) => {
    const on = mine.find((x) => same(x, s))
    setList(on ? list.filter((x) => x !== on) : [...list, newSpell(s, r, several)].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)))
  }
  return (
    <div className="overlay" onMouseDown={onClose} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}>
      <div className="dialog spell-picker" role="dialog" aria-label="Class spells" onMouseDown={(e) => e.stopPropagation()}>
        <div className="spell-picker-head">
          <h3><BookOpen size={16} /> {cls} spells</h3>
          {several && (
            <Select className="input" style={{ width: 'auto' }} value={cls} aria-label="Class" onChange={setCls}>
              {rules.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
            </Select>
          )}
          <button className="icon-btn" aria-label="Close" title="Close (Esc)" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="spell-picker-tools">
          <input ref={search} className="input" aria-label="Find a spell" placeholder="Find a spell" value={q} onChange={(e) => setQ(e.target.value)} />
          {r && r.maxLevel < 9 && <label className="tt-check"><input type="checkbox" checked={higher} onChange={(e) => setHigher(e.target.checked)} />Show higher levels</label>}
        </div>
        <Limits rules={rules.filter((x) => x.name === cls)} list={list} />
        <div className="spell-picker-list">
          {all == null ? <p className="muted">Loading the {cls.toLowerCase()} spells…</p>
            : !all.length ? <p className="muted">The library has no {cls.toLowerCase()} spells. The owner can download the library in Library, and homebrew spells join a class through the classes line of their stat block.</p>
              : !shown.length ? <p className="muted">No spell matches.</p>
                : levels.map((l) => (
                  <section key={l} aria-label={levelName(l)}>
                    <h5>{levelName(l)}</h5>
                    {shown.filter((s) => s.level === l).map((s) => {
                      const on = mine.some((x) => same(x, s))
                      return (
                        <label key={s.key} className={`spell-pick${on ? ' on' : ''}`}>
                          <input type="checkbox" checked={on} onChange={() => toggle(s)} aria-label={s.name} />
                          <span className="spell-pick-name" data-lib-key={s.key}>{s.name}</span>
                          <span className="muted">{[s.school, s.ritual && 'ritual', s.concentration && 'concentration'].filter(Boolean).join(' · ')}</span>
                        </label>
                      )
                    })}
                  </section>
                ))}
        </div>
      </div>
    </div>
  )
}

/**
 * The spell list of a character sheet. `canSet`: the person may change the sheet (preparing works outside the form too).
 * `slotHead` draws the slots of a level in its block's head.
 */
export function SpellBook({ sheet, edit, canSet, act, roll, slotHead }: { sheet: Sheet; edit: boolean; canSet: boolean; act: (p: SheetPatch) => void; roll?: (expr: string, label: string) => void; slotHead?: (level: number) => ReactNode }) {
  const rules = useSpellRules(sheet)
  const index = useLibrary((s) => s.index)
  const list = sheet.spellList ?? []
  const [picking, setPicking] = useState(false)
  const [adding, setAdding] = useState('')
  const setList = (next: SpellEntry[]) => act({ spellList: next.length ? next : null })
  const several = rules.length > 1
  const ruleOf = (s: SpellEntry) => (s.class ? rules.find((r) => key(r.name) === key(s.class!)) : rules.length === 1 ? rules[0] : undefined)
  const change = (s: SpellEntry, patch: Partial<SpellEntry>) => setList(list.map((x) => (x === s ? { ...x, ...patch } : x)))
  /** A spell from the library by name, for the level of a line of the old text. */
  const lookup = (name: string) => {
    const fits = editionFilter(index, sheet.ruleset)
    const row = index?.rows.find((r) => r[1] === 'spell' && key(r[2]) === key(name) && fits(r))
    const level = row ? levelFromSub(row[4]) : null
    return row && level != null ? { level, key: row[0] } : null
  }
  const convert = () => {
    const { list: found, rest } = spellsFromText(sheet.spells ?? '', lookup)
    const added = found.filter((s) => !list.some((x) => same(x, s))).map((s) => (rules.length === 1 && rules[0].mode === 'known' ? { ...s, prepared: undefined } : s))
    act({ spellList: [...list, ...added].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)), spells: rest })
  }
  // the levels the character has spells or slots of, every level while the sheet is edited
  const slotted = (sheet.spellcasting?.slots ?? []).reduce((n, s, i) => (s.total > 0 ? i + 1 : n), 0)
  const top = edit ? 9 : Math.max(0, slotted, sheet.spellcasting?.pact?.level ?? 0, ...list.map((s) => s.level))
  const levels = Array.from({ length: top + 1 }, (_, l) => l)

  return (
    <>
      <Limits rules={rules} list={list} />
      <div className="pp-spellgrid">
      {levels.map((l) => (
        <div key={l} className="spell-level pp-box" role="group" aria-label={levelName(l)}>
          <div className="pp-spellhead"><span className="pp-lvl" aria-hidden>{l}</span>{l === 0 ? <b>Cantrips</b> : slotHead ? slotHead(l) : <b>{levelName(l)}</b>}</div>
          <ul className="spell-list">
            {list.filter((s) => s.level === l).map((s, i) => {
              const r = ruleOf(s)
              const prepares = !!r && r.mode === 'prepared' && s.level > 0
              return (
                <li key={`${s.key ?? s.name}-${i}`} className={prepares && !s.prepared && !s.always ? 'unprepared' : ''}>
                  {prepares && (s.always
                    ? <span className="spell-always" title="Always prepared">always</span>
                    : <input type="checkbox" checked={!!s.prepared} disabled={!canSet} aria-label={`Prepared: ${s.name}`} title="Prepared today" onChange={(e) => change(s, { prepared: e.target.checked || undefined })} />)}
                  <EntryLink name={s.name} categories={['spell']} />
                  {s.class && (several || !r) ? <span className="muted spell-class">{s.class}</span>
                    : s.always && s.level === 0 && <span className="muted spell-class" title="From the species or a feat: not counted with the class's cantrips">not counted</span>}
                  {!edit && <CastButton sheet={sheet} spell={s} set={canSet ? act : undefined} roll={roll} />}
                  {edit && prepares && (
                    <label className="tt-check spell-always-toggle" title="Always prepared, and not counted (a domain or oath spell)">
                      <input type="checkbox" checked={!!s.always} onChange={(e) => change(s, { always: e.target.checked || undefined, prepared: undefined })} />always
                    </label>
                  )}
                  {edit && <button className="icon-btn" aria-label={`Remove ${s.name}`} title="Remove" onClick={() => setList(list.filter((x) => x !== s))}><X size={13} /></button>}
                </li>
              )
            })}
          </ul>
        </div>
      ))}
      </div>
      {canSet && (
        <div className="spell-actions">
          {rules.length > 0 && <button className="btn sm" onClick={() => setPicking(true)}><BookOpen size={13} style={{ verticalAlign: -2 }} /> Class spells</button>}
          {edit && <LibraryInput value={adding} onChange={setAdding} label="Add a spell" placeholder="Add any spell: Fire Bolt, Shield" categories={['spell']} filter={editionFilter(index, sheet.ruleset)} onAdd={(p) => {
            const level = Number(p.entry?.data?.level ?? NaN)
            if (!Number.isInteger(level)) { act({ spells: `${sheet.spells ? `${sheet.spells}\n` : ''}${p.name}` }); return }
            if (list.some((x) => same(x, { name: p.name, key: p.entry?.key }))) return
            setList([...list, newSpell({ name: p.name, level, key: p.entry?.key }, rules[0], several)].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)))
          }} />}
        </div>
      )}
      {edit ? (
        <>
          <textarea className="sv-area" aria-label="Spells" rows={2} placeholder="Other spells and notes" value={sheet.spells ?? ''} onChange={(e) => act({ spells: e.target.value })} />
          {!!sheet.spells?.trim() && <button className="btn sm" title="Spells written as lines (“Level 1: Shield, Sleep”) become entries of the list; what is not a spell stays here" onClick={convert}>Turn these lines into the list</button>}
        </>
      ) : sheet.spells?.trim() ? <p className="cs-notes"><SpellLinks text={sheet.spells} /></p> : null}
      {picking && <SpellPicker sheet={sheet} rules={rules} setList={setList} onClose={() => setPicking(false)} />}
    </>
  )
}
