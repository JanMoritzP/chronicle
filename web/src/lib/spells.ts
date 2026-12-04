import { abilityMod, type Sheet, type SpellEntry } from './sheet'
import { columnsOf, PREPARES_2014, spellLevelOf, type ClassInfos, type Column } from './levelup'

// The spells of a 5e character: what each casting class may have at its level, how many it has, and turning the old free
// text ("Level 1: Shield, Magic Missile") into a list. Pure functions; counts never block, the sheet only shows them.
// The 2014 rules: bards, rangers, sorcerers and warlocks know a number of spells from their class table; clerics, druids,
// paladins and wizards prepare ability modifier + level (paladins half their level). The 2024 rules: every class prepares
// the number in its class table, which comes from the library ("Prepared Spells").

export type SpellMode = 'prepared' | 'known'

export interface ClassSpellRules {
  name: string
  level: number
  /** the highest spell level the class can cast by its own slots, 0 for cantrips only */
  maxLevel: number
  mode: SpellMode
  /** cantrips it knows, null when the rules here do not say */
  cantrips: number | null
  /** spells it knows or may prepare, null when the rules here do not say */
  spells: number | null
  /** a wizard keeps every spell it learns in its spellbook and prepares some of them */
  book: boolean
}

const key = (s: string) => s.trim().toLowerCase()
const whole = (v: string | null) => { const n = Number.parseInt(v ?? '', 10); return Number.isFinite(n) ? n : null }

/**
 * The casting classes of a character and what their rules allow at their level. `brought` holds the class table columns of
 * classes the tables here do not know (the 2024 classes, homebrew), by lower case class name.
 */
export function spellRules(sheet: Sheet, infos: ClassInfos = {}, brought: Record<string, Column[]> = {}): ClassSpellRules[] {
  const ruleset = sheet.ruleset === '5e-2024' ? '5e-2024' : '5e'
  const out: ClassSpellRules[] = []
  for (const c of sheet.classes ?? []) {
    if (!c.name.trim() || c.level < 1) continue
    const maxLevel = spellLevelOf(c, ruleset, infos)
    const columns = columnsOf(c.name, c.subclass ?? '', ruleset, brought[key(c.name)] ?? [])
    const column = (re: RegExp) => { const col = columns.find((x) => re.test(x.name)); return col ? whole(col.at(c.level)) : null }
    const cantrips = column(/cantrip/i)
    if (maxLevel === 0 && cantrips == null) continue
    const prep2014 = ruleset === '5e' ? PREPARES_2014[key(c.name)] : undefined
    const prepared = prep2014
      ? Math.max(1, abilityMod(sheet.abilities[prep2014.ability]) + (prep2014.half ? Math.floor(c.level / 2) : c.level))
      : column(/prepared/i)
    const mode: SpellMode = prepared != null ? 'prepared' : 'known'
    out.push({ name: c.name.trim(), level: c.level, maxLevel, mode, cantrips, spells: mode === 'prepared' ? prepared : column(/spells known/i), book: key(c.name) === 'wizard' })
  }
  return out
}

/** The spells on the sheet that belong to a class: its own, and those without a class when it is the only casting class. */
export function spellsOf(list: SpellEntry[] | undefined, cls: string, rules: ClassSpellRules[]): SpellEntry[] {
  const only = rules.length === 1
  return (list ?? []).filter((s) => (s.class ? key(s.class) === key(cls) : only))
}

/** How many cantrips and spells a class has, the way its rules count them: known spells, or the prepared ones (always prepared do not count). */
export function spellCounts(list: SpellEntry[] | undefined, r: ClassSpellRules): { cantrips: number; spells: number } {
  const mine = list ?? []
  return {
    // a cantrip of the species or a feat is always known and not counted
    cantrips: mine.filter((s) => s.level === 0 && !s.always).length,
    spells: mine.filter((s) => s.level > 0 && !s.always && (r.mode === 'known' || s.prepared)).length,
  }
}

/** A new spell for a class: a preparing class (but not a wizard's spellbook) has it ready at once. */
export function newSpell(s: { name: string; level: number; key?: string }, r: ClassSpellRules | undefined, several: boolean): SpellEntry {
  return {
    name: s.name, level: s.level, ...(s.key ? { key: s.key } : {}),
    ...(r && several ? { class: r.name } : {}),
    ...(r?.mode === 'prepared' && !r.book && s.level > 0 ? { prepared: true } : {}),
  }
}

/** The level of a spell from a library line under its name ("Cantrip · Evocation", "Level 3 · Evocation"), or null. */
export function levelFromSub(sub: string): number | null {
  if (/^cantrip/i.test(sub)) return 0
  const m = /^level\s+(\d)/i.exec(sub)
  return m ? Number(m[1]) : null
}

/**
 * Spells from the old free text: lines like "Cantrips (2): Fire Bolt, Light", "Level 1: Shield", "Prepared: Bless" or a plain list.
 * The level comes from the line or, failing that, from `lookup` (the library). Names whose level is unknown stay in the text.
 */
export function spellsFromText(text: string, lookup: (name: string) => { level: number; key?: string } | null): { list: SpellEntry[]; rest: string } {
  const list: SpellEntry[] = []
  const rest: string[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    const m = /^\s*([^:]{1,40}):\s*(.*)$/.exec(line)
    const label = m ? m[1].toLowerCase() : ''
    const names = (m ? m[2] : line).split(/[,;]/).map((x) => x.replace(/\(.*?\)/g, '').trim()).filter(Boolean)
    const lineLevel = /cantrip/.test(label) ? 0 : /level\s*(\d)/.exec(label) ? Number(/level\s*(\d)/.exec(label)![1]) : null
    const prepared = /prepared/.test(label)
    const left: string[] = []
    for (const name of names) {
      const found = lookup(name)
      const level = lineLevel ?? found?.level ?? null
      if (level == null) { left.push(name); continue }
      if (list.some((s) => key(s.name) === key(name))) continue
      list.push({ name, level, ...(found?.key ? { key: found.key } : {}), ...(prepared && level > 0 ? { prepared: true } : {}) })
    }
    if (left.length) rest.push(m ? `${m[1]}: ${left.join(', ')}` : left.join(', '))
  }
  return { list: list.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)), rest: rest.join('\n') }
}
