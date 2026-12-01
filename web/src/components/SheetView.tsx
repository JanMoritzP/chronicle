import { useRules } from '../lib/pack'
import { BookOpen, Pencil, Plus, Trash2 } from 'lucide-react'
import { Fragment, useState, type ReactNode } from 'react'
import { creatureSheet, legendaryIntro, weaponAction } from '../lib/creature'
import { confirmDialog } from '../lib/dialog'
import { editionFilter, useLibrary } from '../lib/library'
import { ABILITIES, FEATURE_GROUPS, SENSES, SPEED_MODES, abilityMod, crFromText, crText, passivePerception, profBonus, signed, speedText, wholeSheetPatch, type Ability, type Feature, type FeatureGroup, type Sheet } from '../lib/sheet'
import { xpOfCr } from '../tabletop/encounter'
import { Select } from './Select'
import { LibraryInput, type Picked } from './LibraryInput'
import type { LibraryCategory, LibraryRow } from '../types'
import { EntryLink, ListLinks, SheetLinksHost } from './SheetLinks'
import { makeLinker, useAutoLinks, type Linker } from './useAutoLinks'

// The sheet of a creature as the printed stat block. People who may change it read it as a stat block and open the form with
// "Edit stat block" (a blank creature opens as the form). Every change is one or two field paths ("hp.max", "abilities.str"),
// saved by the page. Derived values (modifiers, passive Perception, proficiency) are shown, never typed.
// The library helps on both sides: its terms are linked in the stat block, the form suggests them (sizes, creature types,
// damage types, conditions, languages, weapons and spells), a weapon picked for an action writes its attack line, and a whole
// creature of the library can fill the sheet.

export type SheetPatch = Record<string, unknown>
const GROUP_TITLE: Record<FeatureGroup, string> = { traits: 'Traits', actions: 'Actions', bonus: 'Bonus actions', reactions: 'Reactions', legendary: 'Legendary actions' }
const title = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase())
/** What a name in a group of features is likely to be in the library. */
const FEATURE_CATEGORIES: Record<FeatureGroup, LibraryCategory[] | undefined> = { traits: undefined, actions: ['item', 'spell'], bonus: ['item', 'spell'], reactions: ['spell'], legendary: ['spell'] }

function Num({ value, onChange, label, min = 0, max, placeholder, width }: { value: number | undefined; onChange: (n: number | null) => void; label: string; min?: number; max?: number; placeholder?: string; width?: number }) {
  return (
    <input type="number" className="sv-num" aria-label={label} min={min} max={max} placeholder={placeholder} style={width ? { width } : undefined} value={value ?? ''}
      onChange={(e) => { const raw = e.target.value; if (raw === '') return onChange(null); const n = Math.round(Number(raw)); if (Number.isFinite(n)) onChange(n) }} />
  )
}

function Txt({ value, onChange, label, placeholder, className }: { value: string; onChange: (v: string) => void; label: string; placeholder?: string; className?: string }) {
  return <input className={`sv-text${className ? ` ${className}` : ''}`} aria-label={label} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
}

/** A list of terms written out ("fire, cold"), with a box that adds one from the library. */
function ListField({ value, onChange, label, categories, addLabel }: { value: string; onChange: (v: string) => void; label: string; categories: LibraryCategory[]; addLabel: string }) {
  const [adding, setAdding] = useState('')
  return (
    <div className="sv-block">
      <b>{label}</b>
      <div className="sv-list-field">
        <Txt value={value} label={label} placeholder="None" onChange={onChange} />
        <LibraryInput className="sv-text sv-add" value={adding} onChange={setAdding} label={addLabel} placeholder="Add…" categories={categories}
          onAdd={(p) => { if (!value.toLowerCase().split(/[,;]\s*/).includes(p.name.toLowerCase())) onChange(value.trim() ? `${value.trim()}, ${p.name.toLowerCase()}` : p.name.toLowerCase()) }} />
      </div>
    </div>
  )
}

function usageText(f: Feature) {
  const u = f.usage
  const parts = [u?.type === 'recharge' ? `Recharge ${u.min}${u.min < 6 ? '–6' : ''}` : u?.type === 'perDay' ? `${u.times}/Day` : u?.type === 'rest' ? 'Recharges after a Short or Long Rest' : '', f.cost && f.cost > 1 ? `Costs ${f.cost} Actions` : ''].filter(Boolean)
  return parts.length ? ` (${parts.join(', ')})` : ''
}

/** A line of text with its **bold** parts, the rest linked. */
function inline(s: string, lk?: Linker): ReactNode {
  return s.split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? <b key={i}>{lk ? lk(part, false) : part}</b> : <Fragment key={i}>{lk ? lk(part, false) : part}</Fragment>))
}

/** A line of a spell list ("Cantrips (at will): mage hand, light" or "**At Will:** Command"): the spells link to the library. */
function spellLine(line: string, lk?: Linker): ReactNode {
  const m = /^((?:\*\*)?[^:*]{1,60}:(?:\*\*)?)\s*(.+)$/.exec(line)
  if (!m) return inline(line, lk)
  return <>{inline(m[1], lk)} <ListLinks text={m[2].replace(/\*/g, '')} categories={['spell']} /></>
}

/** A trait or an action as printed: its name, then its text, where lines starting with "- " are a list (a spell list). */
function FeatureBody({ f, lk }: { f: Feature; lk?: Linker }) {
  const spells = /spellcasting/i.test(f.name)
  if (!f.text.trim()) return <p>{f.name}</p>
  const blocks: { list: boolean; lines: string[] }[] = []
  for (const line of f.text.split('\n')) {
    const item = line.startsWith('- ')
    const last = blocks[blocks.length - 1]
    if (item && last?.list) last.lines.push(line.slice(2))
    else blocks.push({ list: item, lines: [item ? line.slice(2) : line] })
  }
  const first = blocks[0] && !blocks[0].list ? blocks.shift()!.lines[0] : ''
  return (
    <div className="sb-feature">
      <p><b><i>{f.name}{usageText(f)}.</i></b> {inline(first, lk)}</p>
      {blocks.map((b, i) => b.list
        ? <ul key={i}>{b.lines.map((l, k) => <li key={k}>{spells ? spellLine(l, lk) : inline(l, lk)}</li>)}</ul>
        : <p key={i}>{inline(b.lines[0], lk)}</p>)}
    </div>
  )
}

/**
 * With `categories`, the name suggests entries of the library (a weapon, a spell, a feat) so that the sheet links it;
 * `onPicked` hears which entry was chosen, to fill in more than the name.
 */
export function FeatureEditor({ group, list, set, categories, onPicked, filter }: { group: FeatureGroup; list: Feature[]; set: (next: Feature[]) => void; categories?: LibraryCategory[]; onPicked?: (f: Feature, p: Picked) => Feature; filter?: (row: LibraryRow) => boolean }) {
  const change = (i: number, p: Partial<Feature>) => set(list.map((f, j) => (j === i ? { ...f, ...p } : f)))
  return (
    <div className="sv-features">
      {list.map((f, i) => (
        <div key={i} className="sv-feature">
          <div className="sv-feature-head">
            {categories
              ? <LibraryInput className="sv-text sv-fname" value={f.name} label={`Name of ${GROUP_TITLE[group].toLowerCase()} ${i + 1}`} placeholder="Name" categories={categories} filter={filter} onChange={(v) => change(i, { name: v })}
                  onPick={onPicked ? (p) => set(list.map((x, j) => (j === i ? onPicked({ ...x, name: p.name }, p) : x))) : undefined} />
              : <Txt className="sv-fname" value={f.name} label={`Name of ${GROUP_TITLE[group].toLowerCase()} ${i + 1}`} placeholder="Name" onChange={(v) => change(i, { name: v })} />}
            <Select className="sv-usage" title="How often" value={f.usage?.type ?? ''} onChange={(t) => {
              const { usage: _drop, ...rest } = f
              set(list.map((x, j) => (j === i ? (t === 'recharge' ? { ...rest, usage: { type: 'recharge' as const, min: 5 } } : t === 'perDay' ? { ...rest, usage: { type: 'perDay' as const, times: 3 } } : t === 'rest' ? { ...rest, usage: { type: 'rest' as const } } : rest) : x)))
            }}>
              <option value="">At will</option><option value="recharge">Recharge</option><option value="perDay">Per day</option><option value="rest">After a rest</option>
            </Select>
            {f.usage?.type === 'recharge' && <Num label="Recharges on" value={f.usage.min} min={2} max={6} width={44} onChange={(n) => n && change(i, { usage: { type: 'recharge', min: Math.min(6, Math.max(2, n)) } })} />}
            {f.usage?.type === 'perDay' && <Num label="Times per day" value={f.usage.times} min={1} width={44} onChange={(n) => n && change(i, { usage: { type: 'perDay', times: n } })} />}
            {group === 'legendary' && <Num label="Cost in actions" value={f.cost ?? 1} min={1} max={10} width={44} onChange={(n) => change(i, { cost: n && n > 1 ? n : undefined })} />}
            <button className="icon-btn" title="Remove" aria-label={`Remove ${f.name || 'this entry'}`} onClick={() => set(list.filter((_, j) => j !== i))}><Trash2 size={13} /></button>
          </div>
          <textarea className="sv-area" aria-label={`Text of ${f.name || 'entry'}`} rows={2} placeholder="What it does" value={f.text} onChange={(e) => change(i, { text: e.target.value })} />
        </div>
      ))}
      <button className="btn sm" onClick={() => set([...list, { name: '', text: '' }])}><Plus size={12} /> Add {group === 'traits' ? 'a trait' : group === 'actions' ? 'an action' : group === 'bonus' ? 'a bonus action' : group === 'reactions' ? 'a reaction' : 'a legendary action'}</button>
    </div>
  )
}

/** A creature with nothing in it yet (no challenge rating, no traits or actions) opens as the form. */
const isBlank = (s: Sheet) => s.cr == null && FEATURE_GROUPS.every((g) => !s.features[g].length)

export function SheetView({ sheet, set, libraryLinks }: { sheet: Sheet; set?: (patch: SheetPatch) => void; libraryLinks?: boolean }) {
  return (
    <SheetLinksHost ruleset={sheet.ruleset} origins={[]}>
      <CreatureSheet sheet={sheet} set={set} libraryLinks={libraryLinks} />
    </SheetLinksHost>
  )
}

function CreatureSheet({ sheet, set, libraryLinks }: { sheet: Sheet; set?: (patch: SheetPatch) => void; libraryLinks?: boolean }) {
  const an = useRules().abilities
  const links = useAutoLinks()
  const canSet = !!set
  const [editing, setEditing] = useState(() => isBlank(sheet))
  const edit = canSet && editing
  const lk: Linker | undefined = edit ? undefined : makeLinker(links, { selfName: sheet.name, preferPage: !libraryLinks })
  const modern = sheet.ruleset === '5e-2024'
  const [more, setMore] = useState(false)
  const [filling, setFilling] = useState('')
  const index = useLibrary((s) => s.index)
  const cr = sheet.cr
  const pb = cr != null ? profBonus(cr) : null

  const row = (label: string, value: ReactNode) => <div className="sb-row"><b>{label}</b><span>{value}</span></div>
  const skills = Object.entries(sheet.skills)
  const saves = ABILITIES.filter((a) => sheet.saves[a] != null)
  const senses = [...SENSES.filter((k) => sheet.senses[k]).map((k) => `${k} ${sheet.senses[k]} ft.`), `passive Perception ${passivePerception(sheet)}`].join(', ')
  const skillsText = skills.map(([k, v]) => `${title(k)} ${signed(v)}`).join(', ')
  const legendary = sheet.features.legendary

  /** A whole creature of the library replaces what the sheet holds. */
  const fill = async (p: Picked) => {
    setFilling('')
    const next = p.entry ? creatureSheet(p.entry) : null
    if (!next) return
    if (!isBlank(sheet) && !(await confirmDialog(`Replace this stat block with ${p.name} from the library?`, { okLabel: 'Replace' }))) return
    set!(wholeSheetPatch({ ...next, ruleset: next.ruleset }))
  }
  /** A weapon picked as an action writes its attack line, when the action has no text yet. */
  const picked = (f: Feature, p: Picked): Feature => {
    if (f.text.trim() || !p.entry) return f
    const w = p.entry.category === 'item' ? weaponAction(sheet, p.entry.data) : null
    return w ? { ...f, name: w.name, text: w.text } : f
  }

  return (
    <div className={`statblock sb-classic sb-font-serif sv${edit ? ' sb-editing' : ''}`} style={{ ['--sb-width' as string]: modern ? '500px' : '460px' }}>
      {canSet && (
        <div className="sv-tools">
          {edit && (
            <LibraryInput className="sv-text sv-fill" value={filling} onChange={setFilling} label="Fill from a library creature" placeholder="Fill from a library creature: goblin, adult red dragon"
              categories={['creature']} filter={editionFilter(index, sheet.ruleset)} onAdd={(p) => { fill(p).catch(() => {}) }} />
          )}
          <button className="btn sm" onClick={() => setEditing(!edit)}>{edit ? 'Done' : <><Pencil size={12} style={{ verticalAlign: -1 }} /> Edit stat block</>}</button>
        </div>
      )}
      {edit ? <input className="sb-name" aria-label="Name" value={sheet.name} placeholder="Creature name" onChange={(e) => set!({ name: e.target.value })} />
        : <div className="sb-name">{sheet.name || 'Unnamed'}</div>}
      {edit ? (
        <div className="sv-line">
          <LibraryInput className="sv-text" value={sheet.size} label="Size" placeholder="Medium" categories={['size']} onChange={(v) => set!({ size: v })} />
          <LibraryInput className="sv-text" value={sheet.type} label="Creature type" placeholder="humanoid" categories={['creaturetype']} onChange={(v) => set!({ type: v })} onPick={(p) => set!({ type: p.name.toLowerCase() })} />
          <LibraryInput className="sv-text" value={sheet.alignment} label="Alignment" placeholder="neutral" categories={['alignment']} onChange={(v) => set!({ alignment: v })} onPick={(p) => set!({ alignment: p.name.toLowerCase() })} />
        </div>
      ) : (
        <div className="sb-sub">
          {sheet.size && <EntryLink name={sheet.size} categories={['size']} />}{sheet.size && sheet.type ? ' ' : ''}
          {sheet.type && <EntryLink name={sheet.type} categories={['creaturetype']} />}
          {sheet.alignment && <>, <EntryLink name={sheet.alignment} categories={['alignment']} /></>}
        </div>
      )}
      <hr className="sb-rule" />

      {edit ? (
        <>
          <div className="sv-line"><b>Armor Class</b><Num label="Armor class" value={sheet.ac.value} max={99} onChange={(n) => n != null && set!({ 'ac.value': n })} /><Txt value={sheet.ac.note} label="Armor type" placeholder="natural armor" onChange={(v) => set!({ 'ac.note': v })} /></div>
          <div className="sv-line"><b>Hit Points</b><Num label="Hit points" value={sheet.hp.max} onChange={(n) => n != null && set!({ 'hp.max': n })} /><Txt value={sheet.hp.formula} label="Hit dice" placeholder="6d8 + 18" onChange={(v) => set!({ 'hp.formula': v })} /></div>
          <div className="sv-line"><b>Speed</b>{SPEED_MODES.map((m) => (
            <label key={m} className="sv-mini">{m}<Num label={`${m} speed`} value={sheet.speed[m]} width={52} onChange={(n) => set!({ [`speed.${m}`]: n && n > 0 ? n : null })} /></label>
          ))}<label className="sv-mini"><input type="checkbox" checked={!!sheet.speed.hover} onChange={(e) => set!({ 'speed.hover': e.target.checked ? true : null })} />hover</label></div>
        </>
      ) : (
        <div className="sb-vitals">
          {row(modern ? 'AC' : 'Armor Class', `${sheet.ac.value}${sheet.ac.note ? ` (${sheet.ac.note})` : ''}`)}
          {modern && row('Initiative', `${signed(sheet.initiative ?? abilityMod(sheet.abilities.dex))} (${10 + (sheet.initiative ?? abilityMod(sheet.abilities.dex))})`)}
          {row(modern ? 'HP' : 'Hit Points', `${sheet.hp.max}${sheet.hp.formula ? ` (${sheet.hp.formula})` : ''}`)}
          {row('Speed', speedText(sheet))}
        </div>
      )}
      <hr className="sb-rule" />

      <div className={modern ? 'sb-abilities2' : 'sb-abilities'}>
        {ABILITIES.map((a) => (
          <div key={a} className={modern ? 'sb-ab2' : 'sb-ab'}>
            <b>{an[a].short}</b>
            {edit ? <Num label={an[a].name} value={sheet.abilities[a]} max={60} width={52} onChange={(n) => n != null && set!({ [`abilities.${a}`]: n })} /> : <span>{modern ? sheet.abilities[a] : `${sheet.abilities[a]} (${signed(abilityMod(sheet.abilities[a]))})`}</span>}
            {modern && <span className="sb-mod">{signed(abilityMod(sheet.abilities[a]))}</span>}
            {modern && <><small>Save</small><span className="sb-mod">{signed(sheet.saves[a] ?? abilityMod(sheet.abilities[a]))}</span></>}
            {edit && !modern && <span className="sb-mod">{signed(abilityMod(sheet.abilities[a]))}</span>}
          </div>
        ))}
      </div>
      <hr className="sb-rule" />

      {edit ? (
        <>
          <button className="btn sm" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Hide' : 'Show'} saves, skills, senses and languages</button>
          {more && (
            <div className="sv-more">
              <div className="sv-line"><b>Saving throws</b>{ABILITIES.map((a) => <label key={a} className="sv-mini">{an[a].short}<Num label={`${an[a].name} saving throw bonus`} min={-30} value={sheet.saves[a]} placeholder={signed(abilityMod(sheet.abilities[a]))} width={52} onChange={(n) => set!({ [`saves.${a}`]: n })} /></label>)}</div>
              <label className="sv-block"><b>Skills</b><Txt value={skillsText} label="Skills" placeholder="Stealth +6, Perception +4" onChange={(v) => {
                const next: Record<string, number> = {}
                for (const part of v.split(',')) { const m = /^\s*([A-Za-z' ]+?)\s+([+\-−]\d+)\s*$/.exec(part); if (m) next[m[1].toLowerCase()] = Number(m[2].replace('−', '-')) }
                set!({ skills: next })
              }} /></label>
              <div className="sv-line"><b>Senses (ft.)</b>{SENSES.map((k) => <label key={k} className="sv-mini">{k}<Num label={`${k} range`} value={sheet.senses[k]} width={52} onChange={(n) => set!({ [`senses.${k}`]: n && n > 0 ? n : null })} /></label>)}<label className="sv-mini">passive Perception<Num label="Passive Perception" value={sheet.passivePerception} placeholder={String(passivePerception({ ...sheet, passivePerception: undefined }))} width={52} onChange={(n) => set!({ passivePerception: n })} /></label></div>
              <ListField value={sheet.vulnerabilities} label="Damage vulnerabilities" addLabel="Add a damage vulnerability" categories={['damagetype']} onChange={(v) => set!({ vulnerabilities: v })} />
              <ListField value={sheet.resistances} label="Damage resistances" addLabel="Add a damage resistance" categories={['damagetype']} onChange={(v) => set!({ resistances: v })} />
              <ListField value={sheet.immunities} label="Damage immunities" addLabel="Add a damage immunity" categories={['damagetype']} onChange={(v) => set!({ immunities: v })} />
              <ListField value={sheet.conditionImmunities} label="Condition immunities" addLabel="Add a condition immunity" categories={['condition']} onChange={(v) => set!({ conditionImmunities: v })} />
              <ListField value={sheet.languages} label="Languages" addLabel="Add a language" categories={['language']} onChange={(v) => set!({ languages: v })} />
              <label className="sv-block"><b>Habitat</b><Txt value={sheet.habitat ?? ''} label="Habitat" placeholder="Hills, Mountain" onChange={(v) => set!({ habitat: v.trim() ? v : null })} /></label>
            </div>
          )}
        </>
      ) : (
        <div className="sb-details">
          {saves.length > 0 && !modern && row('Saving Throws', saves.map((a) => `${title(a)} ${signed(sheet.saves[a]!)}`).join(', '))}
          {skills.length > 0 && row('Skills', skills.map(([k, v], i) => <Fragment key={k}>{i > 0 && ', '}<EntryLink name={k} categories={['skill']}>{title(k)}</EntryLink> {signed(v)}</Fragment>))}
          {sheet.vulnerabilities && row(modern ? 'Vulnerabilities' : 'Damage Vulnerabilities', <ListLinks text={sheet.vulnerabilities} categories={['damagetype']} />)}
          {sheet.resistances && row(modern ? 'Resistances' : 'Damage Resistances', <ListLinks text={sheet.resistances} categories={['damagetype']} />)}
          {sheet.immunities && row(modern ? 'Immunities' : 'Damage Immunities', <ListLinks text={modern && sheet.conditionImmunities ? `${sheet.immunities}; ${sheet.conditionImmunities}` : sheet.immunities} categories={['damagetype', 'condition']} />)}
          {sheet.conditionImmunities && (!modern || !sheet.immunities) && row(modern ? 'Immunities' : 'Condition Immunities', <ListLinks text={sheet.conditionImmunities} categories={['condition']} />)}
          {row('Senses', senses)}
          {row('Languages', sheet.languages ? <ListLinks text={sheet.languages} categories={['language']} /> : '—')}
          {sheet.habitat && row('Habitat', sheet.habitat)}
        </div>
      )}
      {edit ? (
        <div className="sv-line"><b>Challenge</b>
          <input className="sv-num" aria-label="Challenge rating" placeholder="1/4" style={{ width: 56 }} defaultValue={crText(sheet.cr)} key={`cr${sheet.cr}`}
            onBlur={(e) => { const v = crFromText(e.target.value); if (e.target.value.trim() === '') set!({ cr: null, xp: null }); else if (v != null && v >= 0 && v <= 30) set!({ cr: v, xp: xpOfCr(v) }) }} />
          <label className="sv-mini">XP<Num label="Experience points" value={sheet.xp} width={80} onChange={(n) => set!({ xp: n })} /></label>
          {pb != null && <span className="muted">proficiency {signed(pb)}</span>}
        </div>
      ) : cr != null && (
        <div className="sb-details">
          {row(modern ? 'CR' : 'Challenge', `${crText(cr)}${sheet.xp != null ? ` (${modern ? `XP ${sheet.xp.toLocaleString('en-US')}; PB ${signed(pb ?? 2)}` : `${sheet.xp.toLocaleString('en-US')} XP`})` : ''}`)}
          {!modern && pb != null && row('Proficiency Bonus', signed(pb))}
        </div>
      )}

      {FEATURE_GROUPS.map((g) => {
        const list = sheet.features[g]
        if (!edit && !list.length) return null
        return (
          <div key={g} className={`sb-long sb-${g}`}>
            {(g !== 'traits' || edit || modern) && <h4>{GROUP_TITLE[g]}</h4>}
            {g === 'legendary' && edit && <label className="sv-mini">Actions a round<Num label="Legendary actions a round" value={sheet.legendaryUses ?? 3} min={1} max={9} width={44} onChange={(n) => set!({ legendaryUses: n && n !== 3 ? n : null })} /></label>}
            {edit
              ? <FeatureEditor group={g} list={list} set={(next) => set!({ [`features.${g}`]: next })} categories={FEATURE_CATEGORIES[g]} filter={editionFilter(index, sheet.ruleset)} onPicked={picked} />
              : <div className="sb-rich">
                  {g === 'legendary' && legendary.length > 0 && !legendary.some((f) => !f.text.trim()) && <p className="sb-intro">{legendaryIntro(sheet)}</p>}
                  {list.map((f, i) => <FeatureBody key={i} f={f} lk={lk} />)}
                </div>}
          </div>
        )
      })}
      {!edit && libraryLinks && <div className="sb-source"><BookOpen size={12} /> From the library</div>}
    </div>
  )
}
