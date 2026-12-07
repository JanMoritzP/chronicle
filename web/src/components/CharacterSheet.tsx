import { useRules } from '../lib/pack'
import type { SheetSection } from '../lib/systems'
import { FileDown, ImageIcon, Moon, Plus, Trash2, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import {
  ABILITIES, SKILLS, abilityMod, armorClass, characterLevel, characterSpeedText, checkBonus, initiativeAdvantage, initiativeBonus, levelForXp, longRestPatch, passivePerception, patchSheetLocal, proficiency, saveBonus, signed, skillBonus, skillRoll, speedBonus, spellAttack, spellDC, walkSpeed, XP_LEVELS,
  usesLeft, usesOf, type Ability, type CharacterDetails, type Feature, type InventoryItem, type Proficiency, type Sheet,
} from '../lib/sheet'
import { acFromGear, attackDamage, attackNumbers, attacksPerAction, characterDerived } from '../lib/derived'
import { attunedCount, capacityOf, carriedWeight, loadOf, MAX_ATTUNED } from '../lib/levelup'
import { LevelUpPanel } from './LevelUpPanel'
import { LibraryInput, type Picked } from './LibraryInput'
import { PersonInput } from './PersonInput'
import { backgroundPatch, speciesPatch } from '../lib/origin'
import { homebrewBackgroundPatch, homebrewSpeciesPatch } from '../lib/homebrew'
import { useStore } from '../store'
import type { LibraryCategory, LibraryRow } from '../types'
import { api } from '../api'
import { editionFilter, fetchLibraryEntry, fitsRules, useLibrary } from '../lib/library'
import { HomebrewDialog } from './Homebrew'
import { exportCharacter } from '../lib/importers'
import { FeatureEditor, type SheetPatch } from './SheetView'
import { Select } from './Select'
import { EntryLink, FeatureLink, ListLinks, SheetLinksHost, type Origin } from './SheetLinks'
import { SpellBook } from './SpellBook'
import { makeLinker, useAutoLinks } from './useAutoLinks'
import { HpBar } from './HpBar'
import { alertDialog, confirmDialog } from '../lib/dialog'
import { useSheetPdf } from './SheetPdf'
import type { PdfImage } from '../lib/pdfSheet'

// A player character: the same sheet as a creature, with what a player tracks through a game. Editable by people who can edit the page;
// everything derived (modifiers, saves, skills, spell save DC) is worked out from the level and the proficiencies.

const title = (s: string) => s.replace(/\b\w+/g, (w) => (w === 'of' || w === 'and' ? w : w[0].toUpperCase() + w.slice(1)))

export function Num({ value, onChange, label, min = 0, max, width = 56, placeholder }: { value: number | undefined; onChange: (n: number) => void; label: string; min?: number; max?: number; width?: number; placeholder?: string }) {
  return (
    <input type="number" className="sv-num" aria-label={label} min={min} max={max} placeholder={placeholder} style={{ width }} value={value ?? ''}
      onChange={(e) => { if (e.target.value === '') return; const n = Math.round(Number(e.target.value)); if (Number.isFinite(n)) onChange(n) }} />
  )
}
export function Txt({ value, onChange, label, placeholder }: { value: string; onChange: (v: string) => void; label: string; placeholder?: string }) {
  return <input className="sv-text" aria-label={label} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
}

/** A row of small circles: the first `used` are filled. Clicking one sets how many are used. */
export function Bubbles({ total, used, onChange, label }: { total: number; used: number; onChange: (n: number) => void; label: string }) {
  return (
    <span className="cs-bubbles" role="group" aria-label={label}>
      {Array.from({ length: total }, (_, i) => (
        <button key={i} className={`cs-bubble${i < used ? ' on' : ''}`} aria-pressed={i < used} aria-label={`${label} ${i + 1}`} onClick={() => onChange(i + 1 === used ? i : i + 1)} />
      ))}
    </span>
  )
}

function saveFile(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

/** A picture as PNG or JPEG, the two kinds a PDF can hold; a WebP or AVIF upload is drawn onto a canvas and saved as PNG. */
async function pdfImage(url: string): Promise<PdfImage> {
  const blob = await (await fetch(url)).blob()
  if (blob.type === 'image/png' || blob.type === 'image/jpeg') return { bytes: new Uint8Array(await blob.arrayBuffer()), png: blob.type === 'image/png' }
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
  const png = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'))
  if (!png) throw new Error('The picture could not be converted')
  return { bytes: new Uint8Array(await png.arrayBuffer()), png: true }
}

/** The filled 5e character sheet PDF. pdf-lib is loaded only now, so the app does not carry it until someone exports. */
async function exportPdf(sheet: Sheet, file: string, pictures?: Pictures) {
  const [{ characterPdf }, template] = await Promise.all([import('../lib/pdfSheet'), api.sheetPdf()])
  // the pictures are a nice extra: one that cannot be read leaves its frame empty rather than stopping the export
  const image = (url?: string) => (url ? pdfImage(url).catch(() => null) : null)
  const [portrait, symbol] = await Promise.all([image(pictures?.portrait), image(pictures?.symbol)])
  const bytes = await characterPdf(sheet, template, { portrait, symbol })
  saveFile(new Blob([bytes], { type: 'application/pdf' }), `${file}.pdf`)
}

const next = (p: Proficiency | undefined): Proficiency | null => (p === undefined ? 'p' : p === 'p' ? 'e' : null)

export type RollFn = (expr: string, label: string) => void

/** The pictures of a character: the wide banner behind the sheet, the portrait (the page thumbnail), the token picture and the symbol of the faction. */
export type PictureKey = 'banner' | 'portrait' | 'token' | 'symbol'
export interface Pictures {
  banner?: string; portrait?: string; token?: string; symbol?: string
  /** missing for people who may only look */
  set?: (key: PictureKey, url: string | null) => void
  pick?: () => Promise<string | null>
}
const PICTURE_LABEL: Record<PictureKey, string> = { banner: 'Banner', portrait: 'Portrait', token: 'Token', symbol: 'Faction symbol' }

function PictureSlots({ pictures }: { pictures: Pictures }) {
  const choose = async (k: PictureKey) => { const url = await pictures.pick?.(); if (url) pictures.set?.(k, url) }
  return (
    <div className="cs-pics" role="group" aria-label="Pictures">
      {(['banner', 'portrait', 'token'] as const).map((k) => (
        <span key={k} className={`cs-pic${k === 'banner' ? ' wide' : ''}`}>
          <button className="cs-pic-main" title={pictures[k] ? `Change the ${PICTURE_LABEL[k].toLowerCase()}` : `Add a ${PICTURE_LABEL[k].toLowerCase()}`} onClick={() => void choose(k)}>
            {pictures[k] ? <img src={pictures[k]} alt="" /> : <span className="cs-pic-empty"><ImageIcon size={13} /></span>}{PICTURE_LABEL[k]}
          </button>
          {pictures[k] && <button className="icon-btn" aria-label={`Remove the ${PICTURE_LABEL[k].toLowerCase()}`} title="Remove" onClick={() => pictures.set?.(k, null)}><X size={11} /></button>}
        </span>
      ))}
    </div>
  )
}

export function CharacterSheet({ sheet, set, roll, pictures }: { sheet: Sheet; set?: (patch: SheetPatch) => void; roll?: RollFn; pictures?: Pictures }) {
  const rules = useRules()
  const index = useLibrary((s) => s.index)
  const an = rules.abilities
  // people who may change the sheet see it as a sheet to play from; the form opens with Edit sheet (a new, empty sheet opens as a form)
  const canSet = !!set
  const [editing, setEditing] = useState(() => !(sheet.classes ?? []).some((c) => c.name.trim()))
  const edit = canSet && editing
  const pb = proficiency(sheet)
  const level = characterLevel(sheet)
  const classes = sheet.classes ?? []
  const profs = sheet.profs ?? { saves: [], skills: {} }
  const slots = sheet.spellcasting?.slots ?? []
  const items = sheet.inventory ?? []
  const cur = sheet.hp.current ?? sheet.hp.max
  const ratio = sheet.hp.max ? Math.max(0, Math.min(1, cur / sheet.hp.max)) : 0
  const [adding, setAdding] = useState('')
  const [levelling, setLevelling] = useState(false)
  const [pdfBusy, setPdfBusy] = useState(false)
  // the blank sheet is uploaded by the server owner; until then only the owner sees the button, which says where to add it
  const pdfReady = useSheetPdf()
  const owner = useStore((s) => s.user?.role === 'owner')
  const toPdf = async () => {
    if (!pdfReady) {
      if (await confirmDialog('Export as PDF fills in the printable 5e character sheet. Add the blank, fillable sheet once in Settings, and everyone on this server can use it.', { title: 'No blank character sheet yet', okLabel: 'Open Settings' })) useStore.getState().navigate({ type: 'settings', section: 'sheetpdf' })
      return
    }
    setPdfBusy(true)
    await exportPdf(sheet, file, pictures).catch((e) => alertDialog(`The PDF could not be made: ${e.message}`))
    setPdfBusy(false)
  }
  const file = (sheet.name || 'character').replace(/[^\w\- ]+/g, '').trim() || 'character'
  // every change brings what follows from it: the attack texts worked out again from the new numbers (derived.ts)
  const act = (patch: SheetPatch) => set?.({ ...patch, ...characterDerived(sheet, patchSheetLocal(sheet, patch)) })
  /** A counter of a feature's uses: circles for a few, a number for a pool (Lay on Hands). */
  const uses = (g: 'traits' | 'actions', f: Feature, i: number) => {
    const n = usesOf(f)
    if (n == null) return null
    const setUsed = (used: number) => act({ [`features.${g}`]: sheet.features[g].map((x, j) => (j === i ? { ...x, used: Math.max(0, Math.min(n, used)) } : x)) })
    const when = f.usage?.type === 'rest' ? 'short or long rest' : 'long rest'
    return (
      <span className="cs-uses" title={`Back after a ${when}`}>
        {n <= 10
          ? <Bubbles label={`${f.name} uses spent`} total={n} used={f.used ?? 0} onChange={(u) => canSet && setUsed(u)} />
          : canSet ? <><Num label={`${f.name} left`} value={usesLeft(f) ?? n} min={0} max={n} width={52} onChange={(left) => setUsed(n - left)} /><small className="muted">of {n}</small></> : <small>{usesLeft(f)} of {n}</small>}
      </span>
    )
  }
  const bonus = (n: number) => `${n >= 0 ? '+' : '-'}${Math.abs(n)}`
  const check = (n: number, label: string) => roll?.(`1d20${bonus(n)}`, label)
  const setItems = (list: InventoryItem[]) => act({ inventory: list })
  const features = (g: 'traits' | 'actions'): Feature[] => sheet.features[g]
  // a new species or background made right here, from the sheet
  const canMake = useStore((s) => s.user?.role !== 'viewer')
  const [making, setMaking] = useState<{ kind: 'species' | 'background'; name: string } | null>(null)
  /** A species or background chosen from the suggestions fills in what it gives (speed, senses, skills, traits); a page of the world gives its rules or the entry it was imported from. */
  const pickOrigin = async (kind: 'species' | 'background', p: Picked) => {
    let e = p.entry
    if (!e && p.pageId) {
      const page = await api.getPage(p.pageId).catch(() => null)
      const rules = page?.props?.rules
      if (rules) { act(kind === 'species' ? homebrewSpeciesPatch(sheet, p.name, rules) : homebrewBackgroundPatch(sheet, p.name, rules)); return }
      const key = page?.props?.library
      if (typeof key === 'string') e = await fetchLibraryEntry(key).catch(() => undefined)
    }
    if (!e) act({ [kind]: p.name })
    else if (e.homebrew && e.data?.rules) act(kind === 'species' ? homebrewSpeciesPatch(sheet, p.name, e.data.rules) : homebrewBackgroundPatch(sheet, p.name, e.data.rules))
    else act(kind === 'species' ? speciesPatch(sheet, e.data, p.name) : backgroundPatch(sheet, e.data, p.name))
  }
  const isSubclass = (r: LibraryRow) => r[4].startsWith('Subclass of')
  const subclassOf = (cls: string) => (r: LibraryRow) => isSubclass(r) && fitsRules(r, sheet.ruleset) && (!cls.trim() || r[4].toLowerCase() === `subclass of ${cls.trim().toLowerCase()}`)
  const addItem = (p: Picked) => {
    const w = Number(p.entry?.data?.weight)
    setItems([...items, { name: p.name, qty: 1, equipped: false, note: p.entry?.data?.requires_attunement ? 'requires attunement' : '', ...(w > 0 ? { weight: w } : {}) }])
  }

  // in the text of a feature, the names of spells, conditions and other entries link to them
  const autoLinks = useAutoLinks()
  const featureText = (text: string) => { const lk = makeLinker(autoLinks); return lk ? lk(text, false) : text }
  const origins: Origin[] = [
    ...classes.map((c) => ({ name: c.name, category: 'class' as const })),
    ...classes.map((c) => ({ name: c.subclass ?? '', category: 'class' as const })),
    { name: sheet.species ?? '', category: 'species' as const },
    { name: sheet.background ?? '', category: 'background' as const },
  ].filter((o) => o.name.trim())

  // the sections a system pack leaves out stay out; the paper layout itself is fixed
  const shown = (id: SheetSection) => !rules.sheetLayout.hidden.has(id)
  const [tab, setTab] = useState<Tab>('character')
  const tabs = TABS.filter((t) => t.id !== 'spells' || shown('spells'))
  const details = sheet.details ?? {}
  const setDetail = (k: keyof CharacterDetails, v: string) => act({ [`details.${k}`]: v || null })
  /** A box of free text: what the player wrote, or a text area while the sheet is edited. */
  const text = (k: keyof CharacterDetails, label: string, placeholder: string, rows = 3) => edit
    ? <textarea className="sv-area" aria-label={label} rows={rows} placeholder={placeholder} value={details[k] ?? ''} onChange={(e) => setDetail(k, e.target.value)} />
    : details[k]?.trim() ? <p className="cs-notes">{details[k]}</p> : null
  const line = (k: keyof CharacterDetails, label: string, placeholder: string) => edit
    ? <Txt value={details[k] ?? ''} label={label} placeholder={placeholder} onChange={(v) => setDetail(k, v)} />
    : <span className="pp-value">{details[k]}</span>
  const attacks = features('actions').filter((f) => f.attack)
  const castingClasses = [...new Set((sheet.spellList ?? []).map((x) => x.class?.trim()).filter((x): x is string => !!x))]
  const featureRows = (g: 'traits' | 'actions', list: Feature[], categories: LibraryCategory[]) => list.map((f) => {
    const i = sheet.features[g].indexOf(f)
    return <p key={i}><b><i><FeatureLink name={f.name} categories={categories} />.</i></b> {uses(g, f, i)}{featureText(f.text)}</p>
  })
  const setSlots = (i: number, slot: { total: number; used: number }) => act({ 'spellcasting.slots': Array.from({ length: Math.max(slots.length, i + 1) }, (_, j) => (j === i ? slot : slots[j] ?? { total: 0, used: 0 })) })
  const pact = sheet.spellcasting?.pact

  const attackBox = (
    <Box label="Attacks & spellcasting" className="pp-attacks" hidden={!shown('features')}>
      {edit ? <FeatureEditor group="actions" categories={['item', 'magicitem', 'spell']} list={features('actions')} set={(list) => act({ 'features.actions': list })} /> : (
        <>
          {attacks.length > 0 && (
            <table className="pp-atk">
              <thead><tr><th>Name</th><th>Atk bonus</th><th>Damage/type</th></tr></thead>
              <tbody>
                {attacks.map((f, i) => {
                  const hit = attackNumbers(sheet, f.attack!).hit
                  const dmg = attackDamage(sheet, f.attack!)
                  return (
                    <tr key={i} title={f.text}>
                      <td><FeatureLink name={f.name} categories={['item', 'magicitem', 'spell']} /></td>
                      <td><button className="pp-cell cs-roll" disabled={!roll} aria-label={`Roll ${f.name} attack ${signed(hit)}`} onClick={() => check(hit, `${f.name} attack`)}>{signed(hit)}</button></td>
                      <td><button className="pp-cell cs-roll" disabled={!roll} aria-label={`Roll ${f.name} damage ${dmg.roll}`} onClick={() => roll?.(dmg.roll, `${f.name} damage`)}>{dmg.text}</button></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
          {attacks.length > 0 && attacksPerAction(sheet) > 1 && <p className="muted pp-small">The Attack action makes {attacksPerAction(sheet)} attacks.</p>}
          {featureRows('actions', features('actions').filter((f) => !f.attack), ['spell', 'item', 'magicitem'])}
          {spellDC(sheet) != null && <p className="pp-small">Spells: save DC {spellDC(sheet)}, attack <button className="pp-cell cs-roll" disabled={!roll} onClick={() => check(spellAttack(sheet)!, 'Spell attack')}>{signed(spellAttack(sheet)!)}</button></p>}
        </>
      )}
    </Box>
  )
  const coins = (
    <div className="pp-coins" aria-label="Coins">
      {(['cp', 'sp', 'ep', 'gp', 'pp'] as const).map((c) => (
        <label key={c} className="pp-coin"><span>{c.toUpperCase()}</span>{edit
          ? <Num label={`${c.toUpperCase()} coins`} value={sheet.currency?.[c] ?? 0} width={64} onChange={(n) => act({ [`currency.${c}`]: n })} />
          : <b>{sheet.currency?.[c] ?? 0}</b>}</label>
      ))}
    </div>
  )
  const gearBox = (
    <Box label="Equipment" className={`pp-gear${edit ? ' editing' : ''}`} hidden={!shown('gear')}>
      {coins}
      <div className="pp-gear-list">
        <ul className="cs-items">
          {items.map((it, i) => (
            <li key={i}>
              {edit ? (
                <>
                  <input type="checkbox" aria-label={`${it.name || 'Item'} equipped`} title="Equipped" checked={it.equipped} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, equipped: e.target.checked } : x)))} />
                  <Num label={`Quantity of ${it.name || 'item'}`} value={it.qty} width={52} onChange={(n) => setItems(items.map((x, j) => (j === i ? { ...x, qty: n } : x)))} />
                  <LibraryInput value={it.name} label={`Item ${i + 1}`} placeholder="Item" categories={['item', 'magicitem']} onChange={(v) => setItems(items.map((x, j) => (j === i ? { ...x, name: v } : x)))}
                    onPick={(p) => { const w = Number(p.entry?.data?.weight); setItems(items.map((x, j) => (j === i ? { ...x, name: p.name, ...(x.weight == null && w > 0 ? { weight: w } : {}), ...(!x.note && p.entry?.data?.requires_attunement ? { note: 'requires attunement' } : {}) } : x))) }} />
                  <Txt value={it.note} label={`Note on ${it.name || 'item'}`} placeholder="Note" onChange={(v) => setItems(items.map((x, j) => (j === i ? { ...x, note: v } : x)))} />
                  <input type="number" className="sv-num" min={0} step="any" aria-label={`Weight of ${it.name || 'item'} in pounds`} title="Pounds, each" placeholder="lb" style={{ width: 56 }} value={it.weight ?? ''} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, weight: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) } : x)))} />
                  <label className="sv-mini" title="Charges: spent, and in all"><Num label={`Charges of ${it.name || 'item'}`} value={it.charges?.max ?? 0} width={44} onChange={(n) => setItems(items.map((x, j) => (j === i ? { ...x, charges: n > 0 ? { used: Math.min(x.charges?.used ?? 0, n), max: n } : undefined } : x)))} />charges</label>
                  {it.charges && it.charges.max > 0 && <Bubbles label={`${it.name || 'Item'} charge`} total={it.charges.max} used={it.charges.used} onChange={(n) => setItems(items.map((x, j) => (j === i ? { ...x, charges: { max: x.charges!.max, used: n } } : x)))} />}
                  <label className="sv-mini" title="Armor class this item adds while equipped"><Num label={`Armor class bonus of ${it.name || 'item'}`} value={it.acBonus ?? 0} min={-5} max={10} width={44} onChange={(n) => setItems(items.map((x, j) => (j === i ? { ...x, acBonus: n || undefined } : x)))} />AC</label>
                  <Txt value={it.in ?? ''} label={`Kept in, for ${it.name || 'item'}`} placeholder="In (bag)" onChange={(v) => setItems(items.map((x, j) => (j === i ? { ...x, in: v || undefined } : x)))} />
                  <label className="sv-mini" title="What is kept in it weighs nothing, as in a bag of holding"><input type="checkbox" aria-label={`${it.name || 'Item'} holds weightlessly`} checked={!!it.weightless} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, weightless: e.target.checked || undefined } : x)))} />Holds</label>
                  <label className="sv-mini" title="Added to every saving throw while equipped"><Num label={`Saving throw bonus of ${it.name || 'item'}`} value={it.saveBonus ?? 0} min={-5} max={10} width={44} onChange={(n) => setItems(items.map((x, j) => (j === i ? { ...x, saveBonus: n || undefined } : x)))} />Saves</label>
                  <label className="sv-mini" title="Added to the spell attack and the spell save DC while equipped"><Num label={`Spell bonus of ${it.name || 'item'}`} value={it.spellBonus ?? 0} min={-5} max={10} width={44} onChange={(n) => setItems(items.map((x, j) => (j === i ? { ...x, spellBonus: n || undefined } : x)))} />Spells</label>
                  <label className="sv-mini" title="Attuned"><input type="checkbox" aria-label={`${it.name || 'Item'} attuned`} checked={!!it.attuned} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, attuned: e.target.checked } : x)))} />Attuned</label>
                  <button className="icon-btn" aria-label={`Remove ${it.name || 'item'}`} onClick={() => setItems(items.filter((_, j) => j !== i))}><Trash2 size={12} /></button>
                </>
              ) : <span>{it.qty > 1 ? `${it.qty} × ` : ''}<EntryLink name={it.name} categories={['magicitem', 'item']} />{it.in ? ` (in ${it.in})` : ''}{it.equipped ? ' (equipped)' : ''}{it.attuned ? ' (attuned)' : ''}{it.charges ? <small className="muted"> {it.charges.max - it.charges.used}/{it.charges.max} charges</small> : null}{it.weight ? <small className="muted"> {it.weight} lb</small> : null}{it.note ? <small className="muted"> {it.note}</small> : null}</span>}
            </li>
          ))}
        </ul>
        {items.length > 0 && (() => {
          const w = carriedWeight(items), load = loadOf(w, sheet.abilities.str), n = attunedCount(items)
          return (
            <>
              {items.some((i) => i.equipped && i.acBonus) && <p className="cs-load" aria-label="Armor class from items">Equipped items add {items.filter((i) => i.equipped).reduce((n, i) => n + (i.acBonus ?? 0), 0)} to armor class, for {sheet.ac.value + items.filter((i) => i.equipped).reduce((n, i) => n + (i.acBonus ?? 0), 0)} in all.</p>}
              <p className={`cs-load${load === 'light' && n <= MAX_ATTUNED ? '' : ' warn'}`} aria-label="Load">
                Carrying {w} of {capacityOf(sheet.abilities.str)} lb ({load}). Attuned to {n} of {MAX_ATTUNED}{n > MAX_ATTUNED ? ', more than a character can be' : ''}.
              </p>
            </>
          )
        })()}
        {edit && (
          <div className="cs-line">
            <LibraryInput value={adding} onChange={setAdding} label="New item" placeholder="Add an item: Longsword, Rope" categories={['item', 'magicitem']} onAdd={addItem} />
            <button className="btn sm" onClick={() => { if (adding.trim()) { addItem({ name: adding.trim() }); setAdding('') } }}><Plus size={12} /> Add</button>
          </div>
        )}
      </div>
    </Box>
  )
  const featuresBox = (
    <Box label="Features & traits" className="pp-feats" hidden={!shown('features')}>
      {edit ? <FeatureEditor group="traits" categories={['feat', 'rule', 'condition', 'spell']} list={features('traits')} set={(list) => act({ 'features.traits': list })} />
        : featureRows('traits', features('traits'), ['feat', 'rule', 'condition', 'spell'])}
    </Box>
  )

  return (
    <SheetLinksHost ruleset={sheet.ruleset} origins={origins}>
    <div className={`cs pp${pictures?.banner ? ' has-banner' : ''}`} aria-label="Character sheet">
      {pictures?.banner && <div className="cs-banner" aria-hidden style={{ backgroundImage: `url("${pictures.banner}")` }} />}
      <header className="cs-head">
        <div className="pp-top">
          <div className="pp-namebox">
            {pictures?.portrait && <img className="cs-portrait" src={pictures.portrait} alt={`Portrait of ${sheet.name || 'the character'}`} />}
            <div className="pp-name">
              {edit ? <input className="cs-name" aria-label="Character name" placeholder="Character name" value={sheet.name} onChange={(e) => act({ name: e.target.value })} /> : <h2 className="cs-name">{sheet.name || 'Unnamed'}</h2>}
              <span className="pp-label">Character name</span>
            </div>
          </div>
          <div className="pp-facts">
            <Fact label="Class & level" className="pp-classes">
              {classes.map((c, i) => (
                <span key={i} className="cs-class">
                  {edit ? (
                    <>
                      <LibraryInput value={c.name} label={`Class ${i + 1}`} placeholder="Class" categories={['class']} filter={(r) => !isSubclass(r) && fitsRules(r, sheet.ruleset)} onChange={(v) => act({ classes: classes.map((x, j) => (j === i ? { ...x, name: v } : x)) })} />
                      <Num value={c.level} label={`Level of ${c.name || `class ${i + 1}`}`} min={0} max={20} width={48} onChange={(n) => act({ classes: classes.map((x, j) => (j === i ? { ...x, level: Math.min(20, n) } : x)) })} />
                      <LibraryInput value={c.subclass ?? ''} label={`Subclass ${i + 1}`} placeholder="Subclass" categories={['class']} filter={subclassOf(c.name)} onChange={(v) => act({ classes: classes.map((x, j) => (j === i ? { ...x, subclass: v } : x)) })} />
                      {classes.length > 1 && <button className="icon-btn" aria-label={`Remove class ${i + 1}`} onClick={() => act({ classes: classes.filter((_, j) => j !== i) })}><Trash2 size={12} /></button>}
                    </>
                  ) : <span>{i > 0 && ' / '}<EntryLink name={c.name} categories={['class']} /> {c.level}{c.subclass ? <> (<EntryLink name={c.subclass} categories={['class']} />)</> : ''}</span>}
                </span>
              ))}
              {edit && classes.length < 6 && <button className="btn sm" onClick={() => act({ classes: [...classes, { name: '', level: 1 }] })}><Plus size={12} /> Class</button>}
            </Fact>
            <Fact label="Background">
              {edit ? <LibraryInput value={sheet.background ?? ''} label="Background" placeholder="Background" categories={['background']} filter={editionFilter(index, sheet.ruleset)} onChange={(v) => act({ background: v })}
                onPick={(p) => void pickOrigin('background', p)} onMake={canMake ? (n) => setMaking({ kind: 'background', name: n }) : undefined} />
                : sheet.background ? <EntryLink name={sheet.background} categories={['background']} /> : null}
            </Fact>
            <Fact label="Player name">{edit ? <PersonInput value={sheet.player ?? ''} label="Player" placeholder="Player" onChange={(v) => act({ player: v })} /> : sheet.player}</Fact>
            <Fact label={sheet.ruleset === '5e-2024' ? 'Species' : 'Race'}>
              {edit ? <LibraryInput value={sheet.species ?? ''} label="Species" placeholder="Species" categories={['species']} filter={editionFilter(index, sheet.ruleset)} onChange={(v) => act({ species: v })}
                onPick={(p) => void pickOrigin('species', p)} onMake={canMake ? (n) => setMaking({ kind: 'species', name: n }) : undefined} />
                : sheet.species ? <EntryLink name={sheet.species} categories={['species']} /> : null}
            </Fact>
            <Fact label="Alignment">{edit ? <LibraryInput value={sheet.alignment} label="Alignment" placeholder="Alignment" categories={['alignment']} onChange={(v) => act({ alignment: v })} /> : sheet.alignment ? <EntryLink name={sheet.alignment} categories={['alignment']} /> : null}</Fact>
            <Fact label="Experience points">
              <span title={level < 20 ? `Level ${level + 1} at ${XP_LEVELS[level].toLocaleString('en')} XP` : undefined}>
                {canSet ? <Num label="Experience points" value={sheet.xp} width={80} onChange={(n) => act({ xp: n })} /> : sheet.xp ?? 0}
                {level < 20 && <small className="muted"> of {XP_LEVELS[level].toLocaleString('en')}</small>}
              </span>
              {!!sheet.xp && levelForXp(sheet.xp) > level && <span className="cs-pill cs-xp-ready" role="status">Enough XP for level {levelForXp(sheet.xp)}</span>}
            </Fact>
          </div>
        </div>
        {making && <HomebrewDialog category={making.kind} initialName={making.name} ruleset={sheet.ruleset === '5e-2024' ? '5e-2024' : '5e'} onClose={() => setMaking(null)} onDone={(m) => {
          setMaking(null)
          if (m.rules) act(making.kind === 'species' ? homebrewSpeciesPatch(sheet, m.name, m.rules) : homebrewBackgroundPatch(sheet, m.name, m.rules))
          else act({ [making.kind]: m.name })
        }} />}
        <div className="cs-tools">
          {canSet && <button className={`btn sm${editing ? ' primary' : ''}`} aria-pressed={editing} onClick={() => setEditing(!editing)}>{editing ? 'Done editing' : 'Edit sheet'}</button>}
          {canSet && <button className="btn sm" onClick={() => setLevelling((v) => !v)}>Level up</button>}
          {canSet && <button className="btn sm" title={`Full hit points, every spell slot and use back, ${sheet.ruleset === '5e-2024' ? 'all' : 'half'} the hit dice back`} onClick={() => act(longRestPatch(sheet))}><Moon size={12} /> Long rest</button>}
          <span className="grow" />
          {edit && pictures?.set && <PictureSlots pictures={pictures} />}
          <button className="btn ghost sm" title="Save this character as a file to share or keep" onClick={() => saveFile(new Blob([JSON.stringify(exportCharacter(sheet), null, 2)], { type: 'application/json' }), `${file}.chronicle-character.json`)}>Export this character</button>
          {(pdfReady || owner) && <button className="btn ghost sm" disabled={pdfBusy} title="Fill in the printable 5e character sheet (PDF) with this character" onClick={() => void toPdf()}><FileDown size={12} /> {pdfBusy ? 'Making the PDF' : 'Export as PDF'}</button>}
        </div>
        <div className="pp-tabs" role="tablist" aria-label="Pages of the sheet">
          {tabs.map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>{t.label}</button>)}
        </div>
      </header>

      {canSet && levelling && <LevelUpPanel sheet={sheet} set={act} onClose={() => setLevelling(false)} />}

      {tab === 'character' && (
        <div className="pp-page pp-main" role="tabpanel" aria-label="Character">
          <div className="pp-col">
            <div className="pp-stats">
              {shown('abilities') && (
                <div className="pp-abilities" role="group" aria-label="Abilities">
                  {ABILITIES.map((a) => (
                    <div key={a} className="pp-ability">
                      <b>{an[a].name}</b>
                      <button className="pp-mod cs-roll" disabled={!roll} title={`Roll ${an[a].name} check${checkBonus(sheet, a) !== abilityMod(sheet.abilities[a]) ? ` (${signed(checkBonus(sheet, a))} with Jack of All Trades or Remarkable Athlete)` : ''}`} onClick={() => check(checkBonus(sheet, a), `${an[a].short} check`)}>{signed(abilityMod(sheet.abilities[a]))}</button>
                      {edit ? <Num label={an[a].name} value={sheet.abilities[a]} max={30} width={46} onChange={(n) => act({ [`abilities.${a}`]: n })} /> : <span className="pp-score" aria-label={`${an[a].name} score`}>{sheet.abilities[a]}</span>}
                    </div>
                  ))}
                </div>
              )}
              <div className="pp-statside">
                <label className="pp-pill"><span className="pp-pill-val"><input type="checkbox" disabled={!canSet} checked={!!sheet.inspiration} onChange={(e) => act({ inspiration: e.target.checked })} /></span><span className="pp-pill-label">{sheet.ruleset === '5e-2024' ? 'Heroic inspiration' : 'Inspiration'}</span></label>
                <div className="pp-pill"><span className="pp-pill-val round">{signed(pb)}</span><span className="pp-pill-label">Proficiency bonus</span></div>
                <Box label="Saving throws" className="pp-list" hidden={!shown('abilities')}>
                  {ABILITIES.map((a) => (
                    <button key={a} className="pp-row" disabled={!edit && !roll} aria-pressed={profs.saves.includes(a)} aria-label={`${an[a].name} saving throw ${signed(saveBonus(sheet, a))}${profs.saves.includes(a) ? ', proficient' : ''}`}
                      title={edit ? 'Click to toggle proficiency; Shift-click rolls' : 'Roll the saving throw'}
                      onClick={(e) => { if (edit && !e.shiftKey) act({ profs: { ...profs, saves: profs.saves.includes(a) ? profs.saves.filter((x) => x !== a) : [...profs.saves, a] } }); else check(saveBonus(sheet, a), `${an[a].short} save`) }}>
                      <span className={`pp-dot${profs.saves.includes(a) ? ' on' : ''}`} /><span className="pp-num">{signed(saveBonus(sheet, a))}</span><span className="grow">{an[a].name}</span>
                    </button>
                  ))}
                </Box>
                <Box label="Skills" className="pp-list" hidden={!shown('skills')}>
                  {/* the button lies under the whole row, so the name can be a link of its own */}
                  {Object.keys(SKILLS).map((k) => (
                    <div key={k} className="pp-row cs-skill">
                      <button className="cs-skill-hit" aria-label={`${title(k)} ${signed(skillBonus(sheet, k))}${profs.skills[k] === 'e' ? ', expertise' : profs.skills[k] === 'p' ? ', proficient' : ''}`}
                        title={edit ? 'Click to cycle none, proficient, expertise; Shift-click rolls' : 'Roll the check'}
                        onClick={(e) => { if (edit && !e.shiftKey) { const n = next(profs.skills[k]); const skills = { ...profs.skills }; if (n) skills[k] = n; else delete skills[k]; act({ profs: { ...profs, skills } }) } else roll?.(skillRoll(sheet, k), `${title(k)} check`) }} />
                      <span className={`pp-dot${profs.skills[k] === 'e' ? ' on e' : profs.skills[k] ? ' on' : ''}`} /><span className="pp-num">{signed(skillBonus(sheet, k))}</span>
                      <span className="grow"><EntryLink name={title(k)} categories={['skill']} /> <small className="muted">({an[SKILLS[k]].short})</small></span>
                    </div>
                  ))}
                </Box>
              </div>
            </div>
            {shown('skills') && <div className="pp-pill pp-wide"><span className="pp-pill-val round">{passivePerception(sheet)}</span><span className="pp-pill-label">Passive Wisdom (Perception)</span></div>}
            <Box label="Other proficiencies & languages" className="pp-profs" hidden={!shown('skills')}>
              {edit ? (
                <>
                  <label className="sv-block"><b>Armor</b><Txt value={profs.armor ?? ''} label="Armor training" placeholder="Light armor, medium armor, shields" onChange={(v) => act({ profs: { ...profs, armor: v } })} /></label>
                  <label className="sv-block"><b>Weapons</b><Txt value={profs.weapons ?? ''} label="Weapon proficiencies" placeholder="Simple weapons, martial weapons" onChange={(v) => act({ profs: { ...profs, weapons: v } })} /></label>
                  <label className="sv-block"><b>Tools and other</b><Txt value={profs.tools ?? ''} label="Other proficiencies" placeholder="Thieves' tools, dice set" onChange={(v) => act({ profs: { ...profs, tools: v } })} /></label>
                  <label className="sv-block"><b>Languages</b><Txt value={sheet.languages} label="Languages" placeholder="Common, Elvish" onChange={(v) => act({ languages: v })} /></label>
                </>
              ) : (
                <>
                  {profs.armor ? <p><b>Armor.</b> {profs.armor}</p> : null}
                  {profs.weapons ? <p><b>Weapons.</b> <ListLinks text={profs.weapons} categories={['item', 'weaponproperty']} /></p> : null}
                  {profs.tools ? <p><b>Other.</b> <ListLinks text={profs.tools} categories={['language', 'item', 'skill', 'weaponproperty']} /></p> : null}
                  {sheet.languages.trim() ? <p><b>Languages.</b> <ListLinks text={sheet.languages} categories={['language']} /></p> : null}
                </>
              )}
            </Box>
          </div>

          <div className="pp-col">
            {shown('combat') && (
              <>
                <div className="pp-trio">
                  <div className="pp-stat pp-shield" title={[sheet.ac.note, armorClass(sheet) !== sheet.ac.value ? `${sheet.ac.value} and ${armorClass(sheet) - sheet.ac.value} from equipped items` : ''].filter(Boolean).join('; ') || undefined}>
                    <svg viewBox="0 0 80 92" aria-hidden><path d="M40 3 L76 14 V44 C76 68 59 81 40 89 C21 81 4 68 4 44 V14 Z" /></svg>
                    {edit && !sheet.ac.auto ? <Num label="Armor class" value={sheet.ac.value} max={99} width={50} onChange={(n) => act({ 'ac.value': n })} /> : <span className="pp-big">{armorClass(sheet)}</span>}
                    <span className="pp-label">Armor class</span>
                  </div>
                  <button className="pp-stat cs-roll" disabled={!roll} title={initiativeAdvantage(sheet) ? 'Roll initiative, with advantage (Feral Instinct)' : 'Roll initiative'} onClick={() => roll?.(`1d20${bonus(initiativeBonus(sheet))}${initiativeAdvantage(sheet) ? ' adv' : ''}`, 'Initiative')}>
                    <span className="pp-big">{signed(initiativeBonus(sheet))}</span><span className="pp-label">Initiative</span>
                  </button>
                  <div className="pp-stat" title={speedBonus(sheet).why.join(', ') || undefined}>
                    {edit ? <Num label="Walking speed" value={sheet.speed.walk} width={50} onChange={(n) => act({ 'speed.walk': n })} /> : <span className="pp-big">{walkSpeed(sheet)}<small> ft.</small></span>}
                    <span className="pp-label">Speed</span>
                  </div>
                </div>
                {edit && (
                  <div className="pp-under">
                    <label className="tt-check" title="Work the armor class out from the armor and shield equipped, Dexterity and the class"><input type="checkbox" checked={!!sheet.ac.auto} onChange={(e) => act({ ac: e.target.checked ? { ...sheet.ac, ...acFromGear(sheet), auto: true } : { value: sheet.ac.value, note: sheet.ac.note } })} />Armor class from armor</label>
                    {(['fly', 'swim', 'climb', 'burrow'] as const).map((m) => <label key={m} className="sv-mini">{m}<Num label={`${m[0].toUpperCase()}${m.slice(1)} speed`} value={sheet.speed[m] ?? 0} width={48} onChange={(n) => act({ [`speed.${m}`]: n || null })} /></label>)}
                  </div>
                )}
                {!edit && (sheet.ac.auto && sheet.ac.note || characterSpeedText(sheet) !== `${walkSpeed(sheet)} ft.`) && <p className="pp-under muted">{[sheet.ac.auto && sheet.ac.note, characterSpeedText(sheet) !== `${walkSpeed(sheet)} ft.` && characterSpeedText(sheet)].filter(Boolean).join(' · ')}</p>}
                <Box label="Current hit points" className="pp-hp">
                  <div className="pp-hpmax"><span>Hit point maximum</span>{edit ? <Num label="Maximum hit points" value={sheet.hp.max} width={56} onChange={(n) => act({ 'hp.max': n })} /> : <b>{sheet.hp.max}</b>}</div>
                  <HpBar ratio={ratio} />
                  {canSet ? <Num label="Current hit points" value={cur} min={-999} width={90} onChange={(n) => act({ 'hp.current': Math.min(n, sheet.hp.max) })} /> : <span className="pp-big">{cur}</span>}
                </Box>
                <Box label="Temporary hit points" className="pp-temp">
                  {canSet ? <Num label="Temporary hit points" value={sheet.hp.temp ?? 0} width={90} onChange={(n) => act({ 'hp.temp': n })} /> : <span className="pp-big">{sheet.hp.temp || ''}</span>}
                </Box>
                <div className="pp-duo">
                  <Box label="Hit dice" className="pp-hd">
                    <div className="pp-hpmax"><span>Total</span><b>{(sheet.hitDice ?? []).map((d) => `${d.total}d${d.sides}`).join(' + ')}</b></div>
                    {(sheet.hitDice ?? []).map((d, i) => (
                      <span key={i} className="cs-hd">d{d.sides}
                        <Bubbles label={`d${d.sides} hit dice used`} total={d.total} used={d.used} onChange={(n) => canSet && act({ hitDice: (sheet.hitDice ?? []).map((x, j) => (j === i ? { ...x, used: n } : x)) })} />
                        {edit && <><Num label={`d${d.sides} hit dice total`} value={d.total} max={40} width={44} onChange={(n) => act({ hitDice: (sheet.hitDice ?? []).map((x, j) => (j === i ? { ...x, total: n, used: Math.min(x.used, n) } : x)) })} />
                          <button className="icon-btn" aria-label={`Remove d${d.sides} hit dice`} onClick={() => act({ hitDice: (sheet.hitDice ?? []).filter((_, j) => j !== i) })}><Trash2 size={11} /></button></>}
                      </span>
                    ))}
                    {edit && <span className="cs-add">{[6, 8, 10, 12].map((s) => <button key={s} className="btn sm" onClick={() => act({ hitDice: [...(sheet.hitDice ?? []), { sides: s, total: Math.max(1, level), used: 0 }] })}>+d{s}</button>)}</span>}
                  </Box>
                  <Box label="Death saves" className="pp-ds">
                    <span className="cs-ds"><small>Successes</small><Bubbles label="Death save successes" total={3} used={sheet.deathSaves?.ok ?? 0} onChange={(n) => canSet && act({ deathSaves: { ok: n, fail: sheet.deathSaves?.fail ?? 0 } })} /></span>
                    <span className="cs-ds"><small>Failures</small><Bubbles label="Death save failures" total={3} used={sheet.deathSaves?.fail ?? 0} onChange={(n) => canSet && act({ deathSaves: { ok: sheet.deathSaves?.ok ?? 0, fail: n } })} /></span>
                  </Box>
                </div>
              </>
            )}
            {!edit && attackBox}
            {!edit && gearBox}
          </div>

          <div className="pp-col">
            <Box label="Personality traits" className="pp-persona">{text('traits', 'Personality traits', 'I quote old sayings for every occasion.')}</Box>
            <Box label="Ideals" className="pp-persona">{text('ideals', 'Ideals', 'Knowledge. The path to power is through learning.')}</Box>
            <Box label="Bonds" className="pp-persona">{text('bonds', 'Bonds', 'I owe my life to the priest who took me in.')}</Box>
            <Box label="Flaws" className="pp-persona">{text('flaws', 'Flaws', 'I cannot keep a secret to save my life.')}</Box>
            {!edit && featuresBox}
          </div>

          {edit && <div className="pp-full">{attackBox}{featuresBox}{gearBox}</div>}
        </div>
      )}

      {tab === 'details' && (
        <div className="pp-page pp-details" role="tabpanel" aria-label="Details">
          <div className="pp-facts pp-looks">
            <Fact label="Age">{line('age', 'Age', '27')}</Fact>
            <Fact label="Height">{line('height', 'Height', `5'9"`)}</Fact>
            <Fact label="Weight">{line('weight', 'Weight', '160 lb')}</Fact>
            <Fact label="Eyes">{line('eyes', 'Eyes', 'Grey')}</Fact>
            <Fact label="Skin">{line('skin', 'Skin', 'Tanned')}</Fact>
            <Fact label="Hair">{line('hair', 'Hair', 'Black, braided')}</Fact>
          </div>
          <div className="pp-detailgrid">
            <div className="pp-col">
              <Box label="Character appearance" className="pp-appear">
                {pictures?.portrait ? <img className="pp-picture" src={pictures.portrait} alt={`Portrait of ${sheet.name || 'the character'}`} />
                  : edit && pictures?.set && <button className="btn sm" onClick={() => void pictures.pick?.().then((url) => url && pictures.set?.('portrait', url))}><ImageIcon size={12} /> Add a portrait</button>}
                {text('appearance', 'Character appearance', 'A scar across the left cheek, always in a travel-worn green cloak.', 3)}
              </Box>
              <Box label="Character backstory" className="pp-tall">{text('backstory', 'Character backstory', 'Raised in the temple library of Candlekeep…', 12)}</Box>
            </div>
            <div className="pp-col">
              <Box label="Allies & organizations" className="pp-allies">
                <div className="pp-faction">
                  <div className="pp-name">{line('faction', 'Faction name', 'The Harpers')}<span className="pp-label">Name</span></div>
                  {pictures?.symbol ? (
                    <span className="pp-symbol"><img src={pictures.symbol} alt="Faction symbol" />{edit && pictures.set && <button className="icon-btn" aria-label="Remove the symbol" title="Remove" onClick={() => pictures.set?.('symbol', null)}><X size={11} /></button>}</span>
                  ) : edit && pictures?.set && <button className="btn sm" onClick={() => void pictures.pick?.().then((url) => url && pictures.set?.('symbol', url))}><ImageIcon size={12} /> Symbol</button>}
                </div>
                {text('allies', 'Allies and organizations', 'Sister Garaele of the Harpers, who sent me to Phandalin.', 5)}
              </Box>
              <Box label="Additional features & traits" className="pp-more">
                {sheet.features.bonus.length > 0 && <><h5>Bonus actions</h5>{sheet.features.bonus.map((f, i) => <p key={i}><b><i><FeatureLink name={f.name} categories={['feat', 'rule', 'spell']} />.</i></b> {featureText(f.text)}</p>)}</>}
                {sheet.features.reactions.length > 0 && <><h5>Reactions</h5>{sheet.features.reactions.map((f, i) => <p key={i}><b><i><FeatureLink name={f.name} categories={['feat', 'rule', 'spell']} />.</i></b> {featureText(f.text)}</p>)}</>}
                {text('features', 'Additional features and traits', 'Anything the other boxes do not hold.', 5)}
              </Box>
              <Box label="Treasure" className="pp-treasure">{text('treasure', 'Treasure', 'A silver locket with a portrait of a stranger.', 4)}</Box>
            </div>
          </div>
          {rules.sheetFields.length > 0 && (
            <Box label={rules.name} className="cs-extra" hidden={!shown('extra')}>
              <div className="cs-line">
                {rules.sheetFields.map((f) => {
                  const v = sheet.custom?.[f.id]
                  return (
                    <label key={f.id} className="sv-mini">{f.label}
                      {f.kind === 'check' ? <input type="checkbox" aria-label={f.label} disabled={!edit} checked={v === true} onChange={(e) => act({ [`custom.${f.id}`]: e.target.checked })} />
                        : f.kind === 'number' ? (edit ? <Num label={f.label} value={typeof v === 'number' ? v : 0} min={-9999} max={99999} width={64} onChange={(n) => act({ [`custom.${f.id}`]: n })} /> : <b>{typeof v === 'number' ? v : 0}</b>)
                        : (edit ? <Txt value={typeof v === 'string' ? v : ''} label={f.label} placeholder={f.label} onChange={(t) => act({ [`custom.${f.id}`]: t })} /> : <b>{typeof v === 'string' ? v : ''}</b>)}
                    </label>
                  )
                })}
              </div>
            </Box>
          )}
        </div>
      )}

      {tab === 'spells' && shown('spells') && (
        <div className="pp-page pp-spells" role="tabpanel" aria-label="Spells">
          <div className="pp-top">
            <div className="pp-namebox">
              <div className="pp-name">
                <span className="cs-name">{(castingClasses.length ? castingClasses : classes.map((c) => c.name.trim()).filter(Boolean)).join(' / ') || ' '}</span>
                <span className="pp-label">Spellcasting class</span>
              </div>
            </div>
            <div className="pp-trio">
              <div className="pp-stat">
                {edit ? (
                  <Select className="input" style={{ width: 'auto' }} aria-label="Spellcasting ability" value={sheet.spellcasting?.ability ?? ''} onChange={(v) => act({ spellcasting: { ...sheet.spellcasting, ability: v as Ability | '', slots } })}>
                    <option value="">None</option>{ABILITIES.map((a) => <option key={a} value={a}>{an[a].name}</option>)}
                  </Select>
                ) : <span className="pp-big pp-word">{sheet.spellcasting?.ability ? an[sheet.spellcasting.ability].name : 'None'}</span>}
                <span className="pp-label">Spellcasting ability</span>
              </div>
              <div className="pp-stat"><span className="pp-big">{spellDC(sheet) ?? ''}</span><span className="pp-label">Spell save DC</span></div>
              <button className="pp-stat cs-roll" disabled={!roll || spellAttack(sheet) == null} onClick={() => check(spellAttack(sheet)!, 'Spell attack')}>
                <span className="pp-big">{spellAttack(sheet) != null ? signed(spellAttack(sheet)!) : ''}</span><span className="pp-label">Spell attack bonus</span>
              </button>
            </div>
          </div>
          <SpellBook sheet={sheet} edit={edit} canSet={canSet} act={act} roll={roll} slotHead={(l) => {
            const sl = slots[l - 1] ?? { total: 0, used: 0 }
            return (
              <span className="pp-slots">
                <span className="pp-slot"><small>Slots total</small>{edit ? <Num label={`Level ${l} slots`} value={sl.total} max={20} width={44} onChange={(n) => setSlots(l - 1, { total: n, used: Math.min(sl.used, n) })} /> : <b>{sl.total || ''}</b>}</span>
                <span className="pp-slot"><small>Slots expended</small><Bubbles label={`Level ${l} slots used`} total={sl.total} used={sl.used} onChange={(n) => canSet && setSlots(l - 1, { ...sl, used: n })} /></span>
                {pact && pact.level === l && (
                  <span className="pp-slot" title="Pact Magic: these slots come back after a short rest"><small>Pact slots</small>
                    <Bubbles label="Pact Magic slots used" total={pact.total} used={pact.used} onChange={(n) => canSet && act({ 'spellcasting.pact': { ...pact, used: n } })} /></span>
                )}
              </span>
            )
          }} />
        </div>
      )}
    </div>
    </SheetLinksHost>
  )
}

type Tab = 'character' | 'details' | 'spells'
const TABS: { id: Tab; label: string }[] = [{ id: 'character', label: 'Character' }, { id: 'details', label: 'Details' }, { id: 'spells', label: 'Spells' }]

/** A framed box of the paper sheet, with its label underneath. */
function Box({ label, className = '', hidden, children }: { label: string; className?: string; hidden?: boolean; children?: ReactNode }) {
  if (hidden) return null
  return (
    <section className={`pp-box ${className}`} aria-label={label}>
      <div className="pp-body">{children}</div>
      <div className="pp-label">{label}</div>
    </section>
  )
}

/** One entry of the paper sheet's header: the value on a line, its label below. */
function Fact({ label, className = '', children }: { label: string; className?: string; children?: ReactNode }) {
  return (
    <div className={`pp-fact ${className}`}>
      <div className="pp-value">{children}</div>
      <span className="pp-label">{label}</span>
    </div>
  )
}
