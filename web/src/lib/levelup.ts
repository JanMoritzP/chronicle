import { abilityMod, ABILITIES, type Ability, type Feature, type Proficiency, type Sheet, type Usage } from './sheet'
import { classFeaturesGained, refreshFeatureTexts, withSpeciesUses, withSubclassSpells } from './classFeatures'

// Levelling a 5e character up, the weight a character carries and the features a class page lists for a level.
// Pure functions: they return the changes as a sheet patch (field path to value), never touch the sheet.
// The 2014 and 2024 rules differ in when subclasses come (2024: always level 3), when paladins and rangers start casting
// (2024: level 1) and how half casters add up when multiclassing (2024: rounded up), and 2024 gives an Epic Boon at 19.
// Classes the rules do not know (homebrew, Open5e) bring what is needed as `ClassInfo`.

export type Ruleset5e = '5e' | '5e-2024'
export type Caster = 'full' | 'half' | 'third' | 'pact' | null
/** What a class the tables here do not know brings along: its hit die, how it gets spell slots, the level of its subclass. */
export interface ClassInfo { die?: number; caster?: Caster; subclassLevel?: number }
/** Class infos by lower case class name. */
export type ClassInfos = Record<string, ClassInfo>
const key = (name: string) => name.trim().toLowerCase()
const rulesetOf = (r: string | undefined): Ruleset5e => (r === '5e-2024' ? '5e-2024' : '5e')

/** Hit die of the classes in the basic rules. A class that is not here asks for its die. */
export const HIT_DIE: Record<string, number> = {
  barbarian: 12, fighter: 10, paladin: 10, ranger: 10, bard: 8, cleric: 8, druid: 8, monk: 8, rogue: 8, warlock: 8, sorcerer: 6, wizard: 6, artificer: 8,
}
export const hitDieOf = (name: string, info?: ClassInfo): number | null => HIT_DIE[key(name)] ?? info?.die ?? null

const CASTER: Record<string, Caster> = {
  bard: 'full', cleric: 'full', druid: 'full', sorcerer: 'full', wizard: 'full', paladin: 'half', ranger: 'half', artificer: 'half', warlock: 'pact',
}
export const casterOf = (name: string, subclass = '', info?: ClassInfo): Caster => {
  const n = key(name), s = subclass.trim().toLowerCase()
  if (n === 'fighter' && s.includes('eldritch knight')) return 'third'
  if (n === 'rogue' && s.includes('arcane trickster')) return 'third'
  return CASTER[n] ?? info?.caster ?? null
}

/** Spell slots of a full caster by caster level (1 to 20): slots of level 1 to 9. */
const FULL: number[][] = [
  [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1],
]

type ClassLevel = { name: string; level: number; subclass?: string }

/**
 * The slots a set of classes gives. One casting class uses its own table, several add up as the multiclass rules say. Null when
 * nothing casts with slots. A half caster starts at level 2 in 2014 and at level 1 in 2024; a third caster at level 3.
 */
export function slotsFor(classes: ClassLevel[], ruleset: string = '5e', infos: ClassInfos = {}): number[] | null {
  const modern = rulesetOf(ruleset) === '5e-2024'
  const casting = classes.map((c) => ({ ...c, kind: casterOf(c.name, c.subclass, infos[key(c.name)]) })).filter((c) => c.kind && c.kind !== 'pact' && c.level > 0)
  if (!casting.length) return null
  let level = 0
  if (casting.length === 1) {
    const c = casting[0]
    // each counts as a caster of half or a third of its level, rounded up
    level = c.kind === 'full' ? c.level : c.kind === 'half' ? (c.level >= 2 || modern ? Math.ceil(c.level / 2) : 0) : c.level >= 3 ? Math.ceil(c.level / 3) : 0
  } else {
    // multiclassing: half casters round down in 2014 and up in 2024, third casters always round down
    for (const c of casting) level += c.kind === 'full' ? c.level : c.kind === 'half' ? (modern ? Math.ceil(c.level / 2) : Math.floor(c.level / 2)) : Math.floor(c.level / 3)
  }
  return level > 0 ? FULL[Math.min(20, level) - 1] : null
}

/** Warlock Pact Magic: how many slots and of what level, by warlock level. */
export function pactSlots(level: number): { count: number; slotLevel: number } | null {
  if (level < 1) return null
  const count = level >= 17 ? 4 : level >= 11 ? 3 : level >= 2 ? 2 : 1
  const slotLevel = level >= 9 ? 5 : level >= 7 ? 4 : level >= 5 ? 3 : level >= 3 ? 2 : 1
  return { count, slotLevel }
}

const pactLevel = (classes: ClassLevel[], infos: ClassInfos) => classes.filter((c) => casterOf(c.name, c.subclass, infos[key(c.name)]) === 'pact').reduce((n, c) => n + c.level, 0)

/** The slots of a character: the spellcasting classes' slots and, for a warlock, the Pact Magic slots added to the level they are. */
export function allSlots(classes: ClassLevel[], ruleset: string = '5e', infos: ClassInfos = {}): number[] | null {
  const base = slotsFor(classes, ruleset, infos)
  const pact = pactSlots(pactLevel(classes, infos))
  if (!pact) return base
  const out = [...(base ?? [])]
  while (out.length < pact.slotLevel) out.push(0)
  out[pact.slotLevel - 1] += pact.count
  return out
}

export const totalLevel = (classes: { level: number }[] | undefined) => (classes ?? []).reduce((n, c) => n + c.level, 0)
export const ASI_LEVELS = [4, 8, 12, 16, 19]

/** The class level at which a class chooses its subclass in the 2014 rules. In 2024 every class chooses at level 3. */
export const SUBCLASS_LEVEL: Record<string, number> = {
  barbarian: 3, bard: 3, cleric: 1, druid: 2, fighter: 3, monk: 3, paladin: 3, ranger: 3, rogue: 3, sorcerer: 1, warlock: 1, wizard: 2, artificer: 3,
}
/** Subclasses of the basic rules (SRD 5.1 and 5.2), offered as suggestions; any name can be typed. */
export const SUBCLASSES: Record<Ruleset5e, Record<string, string[]>> = {
  '5e': {
    barbarian: ['Path of the Berserker'], bard: ['College of Lore'], cleric: ['Life Domain'], druid: ['Circle of the Land'], fighter: ['Champion'],
    monk: ['Way of the Open Hand'], paladin: ['Oath of Devotion'], ranger: ['Hunter'], rogue: ['Thief'], sorcerer: ['Draconic Bloodline'], warlock: ['The Fiend'], wizard: ['School of Evocation'],
  },
  '5e-2024': {
    barbarian: ['Path of the Berserker'], bard: ['College of Lore'], cleric: ['Life Domain'], druid: ['Circle of the Land'], fighter: ['Champion'],
    monk: ['Warrior of the Open Hand'], paladin: ['Oath of Devotion'], ranger: ['Hunter'], rogue: ['Thief'], sorcerer: ['Draconic Sorcery'], warlock: ['Fiend Patron'], wizard: ['Evoker'],
  },
}
/** The class level at which a class chooses its subclass: 3 in 2024, the 2014 table, or what the class brings (3 when unknown). */
export function subclassLevel(className: string, ruleset: string = '5e', info?: ClassInfo): number {
  const n = key(className)
  if (n in SUBCLASS_LEVEL) return rulesetOf(ruleset) === '5e-2024' ? 3 : SUBCLASS_LEVEL[n]
  return info?.subclassLevel ?? 3
}
/**
 * True when levelling this class to `level` reaches or passes the level where its subclass is chosen and the character has none yet,
 * so a subclass skipped earlier is asked for again.
 */
export const needsSubclass = (className: string, level: number, current?: string, ruleset: string = '5e', info?: ClassInfo) =>
  !current?.trim() && level >= subclassLevel(className, ruleset, info)
/** True when this class level gives an ability score improvement or a feat (fighters and rogues get more). */
export function givesAsi(className: string, level: number): boolean {
  const n = key(className)
  if (ASI_LEVELS.includes(level)) return true
  if (n === 'fighter') return level === 6 || level === 14
  if (n === 'rogue') return level === 10
  return false
}
/** 2024: level 19 gives an Epic Boon (a feat of that kind, or another feat such as Ability Score Improvement). */
export const givesEpicBoon = (level: number, ruleset: string = '5e') => rulesetOf(ruleset) === '5e-2024' && level === 19

export interface Choices {
  /** the subclass chosen at this level */
  subclass?: string
  /** ability score points to spend, at most 2 in all and 2 on one score */
  asi?: Partial<Record<Ability, number>>
  /** or a feat instead */
  feat?: { name: string; text?: string }
  /** skills the character is proficient in that get expertise at this level (see expertiseAt) */
  expertise?: string[]
  /** the skill a second class gives (bard: any, ranger and rogue: from their list) */
  skills?: string[]
}

/**
 * How many skills get expertise at a class level: a rogue 2 at 1 and 6, a bard 2 at 3 and 10 (2024: 2 and 9), a 2024 ranger 1 at 2
 * (Deft Explorer) and 2 at 9, a 2024 wizard 1 at 2 (Scholar, from Arcana, History, Investigation, Medicine, Nature or Religion).
 */
export function expertiseAt(className: string, level: number, ruleset: string = '5e'): number {
  const n = key(className), modern = rulesetOf(ruleset) === '5e-2024'
  if (n === 'rogue') return level === 1 || level === 6 ? 2 : 0
  if (n === 'bard') return (modern ? [2, 9] : [3, 10]).includes(level) ? 2 : 0
  if (modern && n === 'ranger') return level === 2 ? 1 : level === 9 ? 2 : 0
  if (modern && n === 'wizard') return level === 2 ? 1 : 0
  return 0
}
/** A skill a class gives at a level of its own: a 2024 barbarian's Primal Knowledge at 3, from the barbarian list. */
export function classSkillsAt(className: string, level: number, ruleset: string = '5e'): number {
  return rulesetOf(ruleset) === '5e-2024' && key(className) === 'barbarian' && level === 3 ? 1 : 0
}
/** How many kinds of weapons a 2024 class uses the mastery of, by class level. */
export const MASTERY_COUNT: Record<string, (level: number) => number> = {
  barbarian: (l) => (l >= 10 ? 4 : l >= 4 ? 3 : 2),
  fighter: (l) => (l >= 16 ? 6 : l >= 10 ? 5 : l >= 4 ? 4 : 3),
  paladin: () => 2, ranger: () => 2, rogue: () => 2,
}
/** The skills a 2024 wizard's Scholar may choose from. */
export const SCHOLAR_SKILLS = ['arcana', 'history', 'investigation', 'medicine', 'nature', 'religion']
/** How many skills taking the class as a second one gives. */
export const MULTICLASS_SKILLS: Record<string, number> = { bard: 1, ranger: 1, rogue: 1 }

// ---------- the class tables ----------

/** A column of a class table: its value at a class level, null where the class does not have it yet. */
export interface Column { name: string; at: (level: number) => string | null }
const by = (values: (string | number)[]) => (l: number) => { const v = values[l - 1]; return v == null || v === 0 || v === '' ? null : String(v) }
const steps = (s: [number, string][]) => (l: number) => { let v: string | null = null; for (const [from, x] of s) if (l >= from) v = x; return v }
const cantrips = (a: number) => steps([[1, String(a)], [4, String(a + 1)], [10, String(a + 2)]])
const fromLevel = (first: number) => (l: number) => (l >= first ? String(l) : null)
const THIRD_KNOWN = by([0, 0, 3, 4, 4, 4, 5, 6, 6, 7, 8, 8, 9, 10, 10, 11, 11, 11, 12, 13])

/** The columns of the 2014 Player's Handbook class tables that are not spell slots or features. */
const TABLE_2014: Record<string, Column[]> = {
  barbarian: [
    { name: 'Rages', at: by([2, 2, 3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 6, 6, 6, 'unlimited']) },
    { name: 'Rage damage', at: steps([[1, '+2'], [9, '+3'], [16, '+4']]) },
  ],
  bard: [
    { name: 'Cantrips known', at: cantrips(2) },
    { name: 'Spells known', at: by([4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 15, 16, 18, 19, 19, 20, 22, 22, 22]) },
    { name: 'Bardic Inspiration die', at: steps([[1, 'd6'], [5, 'd8'], [10, 'd10'], [15, 'd12']]) },
    { name: 'Song of Rest die', at: steps([[2, 'd6'], [9, 'd8'], [13, 'd10'], [17, 'd12']]) },
  ],
  cleric: [
    { name: 'Cantrips known', at: cantrips(3) },
    { name: 'Channel Divinity uses per rest', at: steps([[2, '1'], [6, '2'], [18, '3']]) },
    { name: 'Destroy Undead', at: steps([[5, 'CR 1/2'], [8, 'CR 1'], [11, 'CR 2'], [14, 'CR 3'], [17, 'CR 4']]) },
  ],
  druid: [
    { name: 'Cantrips known', at: cantrips(2) },
    { name: 'Wild Shape', at: steps([[2, 'CR 1/4, no flying or swimming speed'], [4, 'CR 1/2, no flying speed'], [8, 'CR 1']]) },
  ],
  monk: [
    { name: 'Martial Arts die', at: steps([[1, 'd4'], [5, 'd6'], [11, 'd8'], [17, 'd10']]) },
    { name: 'Ki points', at: fromLevel(2) },
    { name: 'Unarmored Movement', at: steps([[2, '+10 ft.'], [6, '+15 ft.'], [10, '+20 ft.'], [14, '+25 ft.'], [18, '+30 ft.']]) },
  ],
  ranger: [{ name: 'Spells known', at: by([0, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11]) }],
  rogue: [{ name: 'Sneak Attack', at: (l) => `${Math.ceil(l / 2)}d6` }],
  sorcerer: [
    { name: 'Cantrips known', at: cantrips(4) },
    { name: 'Spells known', at: by([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13, 13, 14, 14, 15, 15, 15, 15]) },
    { name: 'Sorcery points', at: fromLevel(2) },
  ],
  warlock: [
    { name: 'Cantrips known', at: cantrips(2) },
    { name: 'Spells known', at: by([2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15]) },
    { name: 'Eldritch Invocations known', at: by([0, 2, 2, 2, 3, 3, 4, 4, 5, 5, 5, 6, 6, 6, 7, 7, 7, 8, 8, 8]) },
  ],
  wizard: [{ name: 'Cantrips known', at: cantrips(3) }],
}
/** The spellcasting columns of the two third casters of the 2014 rules. */
const THIRD_2014: Record<string, Column[]> = {
  'eldritch knight': [{ name: 'Cantrips known', at: steps([[3, '2'], [10, '3']]) }, { name: 'Spells known', at: THIRD_KNOWN }],
  'arcane trickster': [{ name: 'Cantrips known', at: steps([[3, '3'], [10, '4']]) }, { name: 'Spells known', at: THIRD_KNOWN }],
}
const PREP_FULL_2024 = [4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22]
const PREP_HALF_2024 = [2, 3, 4, 5, 6, 6, 7, 7, 9, 9, 10, 10, 11, 11, 12, 12, 14, 14, 15, 15]
/**
 * The columns of the 2024 class tables (System Reference Document 5.2) that are not spell slots or features. Every 2024 caster
 * prepares its spells, so the spell column is "Prepared spells". Written from the tables of the book; check them against yours.
 */
const TABLE_2024: Record<string, Column[]> = {
  barbarian: [
    { name: 'Rages', at: by([2, 2, 3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 6, 6, 6, 6]) },
    { name: 'Rage damage', at: steps([[1, '+2'], [9, '+3'], [16, '+4']]) },
    { name: 'Weapon Mastery', at: steps([[1, '2'], [4, '3'], [10, '4']]) },
  ],
  bard: [
    { name: 'Bardic die', at: steps([[1, 'd6'], [5, 'd8'], [10, 'd10'], [15, 'd12']]) },
    { name: 'Cantrips', at: cantrips(2) },
    { name: 'Prepared spells', at: by(PREP_FULL_2024) },
  ],
  cleric: [
    { name: 'Channel Divinity', at: steps([[2, '2'], [6, '3'], [18, '4']]) },
    { name: 'Cantrips', at: cantrips(3) },
    { name: 'Prepared spells', at: by(PREP_FULL_2024) },
  ],
  druid: [
    { name: 'Wild Shape', at: steps([[2, '2'], [6, '3'], [17, '4']]) },
    { name: 'Cantrips', at: cantrips(2) },
    { name: 'Prepared spells', at: by(PREP_FULL_2024) },
  ],
  fighter: [
    { name: 'Second Wind', at: steps([[1, '2'], [4, '3'], [10, '4']]) },
    { name: 'Weapon Mastery', at: steps([[1, '3'], [4, '4'], [10, '5'], [16, '6']]) },
  ],
  monk: [
    { name: 'Martial Arts', at: steps([[1, '1d6'], [5, '1d8'], [11, '1d10'], [17, '1d12']]) },
    { name: 'Focus points', at: fromLevel(2) },
    { name: 'Unarmored Movement', at: steps([[2, '+10 ft.'], [6, '+15 ft.'], [10, '+20 ft.'], [14, '+25 ft.'], [18, '+30 ft.']]) },
  ],
  paladin: [
    { name: 'Channel Divinity', at: steps([[3, '2'], [11, '3']]) },
    { name: 'Prepared spells', at: by(PREP_HALF_2024) },
  ],
  ranger: [
    { name: 'Favored Enemy', at: steps([[1, '2'], [5, '3'], [9, '4'], [13, '5'], [17, '6']]) },
    { name: 'Weapon Mastery', at: steps([[1, '2']]) },
    { name: 'Prepared spells', at: by(PREP_HALF_2024) },
  ],
  rogue: [
    { name: 'Sneak Attack', at: (l) => `${Math.ceil(l / 2)}d6` },
    { name: 'Weapon Mastery', at: steps([[1, '2']]) },
  ],
  sorcerer: [
    { name: 'Sorcery points', at: fromLevel(2) },
    { name: 'Cantrips', at: cantrips(4) },
    { name: 'Prepared spells', at: by([2, 4, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22]) },
  ],
  warlock: [
    { name: 'Eldritch Invocations', at: by([1, 3, 3, 3, 5, 5, 6, 6, 7, 7, 7, 8, 8, 8, 9, 9, 9, 10, 10, 10]) },
    { name: 'Cantrips', at: cantrips(2) },
    { name: 'Prepared spells', at: by([2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15]) },
  ],
  wizard: [
    { name: 'Cantrips', at: cantrips(3) },
    { name: 'Prepared spells', at: by([4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 18, 19, 21, 22, 23, 24, 25]) },
  ],
}

/** Classes that prepare their spells each day in the 2014 rules: the ability and whether half the class level counts. */
export const PREPARES_2014: Record<string, { ability: Ability; half?: boolean }> = { cleric: { ability: 'wis' }, druid: { ability: 'wis' }, paladin: { ability: 'cha', half: true }, wizard: { ability: 'int' } }

/** The class table columns the level up shows: the 2014 or 2024 tables for the classes of the rules, else what the class brings (Open5e). */
export function columnsOf(className: string, subclass = '', ruleset: string = '5e', brought: Column[] = []): Column[] {
  const n = key(className), s = subclass.trim().toLowerCase()
  if (rulesetOf(ruleset) !== '5e') {
    // a 2024 Eldritch Knight or Arcane Trickster casts by what the library brings; the rest of the class table is ours
    const own = TABLE_2024[n]
    if (!own) return brought
    return (n === 'fighter' || n === 'rogue') && /eldritch knight|arcane trickster/.test(s) ? [...own, ...brought.filter((c) => /cantrip|spell/i.test(c.name))] : own
  }
  if (n === 'fighter' || n === 'rogue') {
    const third = Object.entries(THIRD_2014).find(([name]) => s.includes(name))
    return [...(TABLE_2014[n] ?? []), ...(third?.[1] ?? [])]
  }
  return TABLE_2014[n] ?? brought
}

/** Columns from an Open5e class (its "CLASS_TABLE_DATA" features), leaving out spell slots, which the level up works out itself. */
export function open5eColumns(d: any): Column[] {
  const out: Column[] = []
  for (const f of Array.isArray(d?.features) ? d.features : []) {
    if (f?.feature_type !== 'CLASS_TABLE_DATA' || /slot/i.test(String(f.name ?? ''))) continue
    const values = new Map<number, string>(), bad = new Set<number>()
    for (const x of Array.isArray(f.data_for_class_table) ? f.data_for_class_table : []) {
      const l = Number(x?.level), v = String(x?.column_value ?? '').trim()
      if (!Number.isInteger(l) || !v || v === '-' || v === '—') continue
      // a level listed twice with different values is a slip in the data; nothing is said for it
      if (values.has(l) && values.get(l) !== v) bad.add(l)
      values.set(l, v)
    }
    if (values.size) out.push({ name: String(f.name).trim(), at: (l) => (bad.has(l) ? null : values.get(l) ?? null) })
  }
  return out
}

/** What changes in the class table from one class level to the next, as lines ("Sneak Attack: 2d6 to 3d6"). */
export function columnLines(columns: Column[], from: number, to: number): string[] {
  const out: string[] = []
  for (const c of columns) {
    const was = from > 0 ? c.at(from) : null, now = c.at(to)
    if (now == null || was === now) continue
    const more = Number(now) - Number(was ?? 0)
    const learn = /known/i.test(c.name) && Number.isFinite(more) && more > 0 ? ` (learn ${more} more)` : ''
    out.push(was == null ? `${c.name}: ${now}${learn}` : `${c.name}: ${was} to ${now}${learn}`)
  }
  return out
}

/** The ability scores a class needs, for multiclassing into it or out of it: every group must be met, one score of a group is enough. */
const MULTICLASS_NEEDS: Record<string, Ability[][]> = {
  barbarian: [['str']], bard: [['cha']], cleric: [['wis']], druid: [['wis']], fighter: [['str', 'dex']], monk: [['dex'], ['wis']], paladin: [['str'], ['cha']],
  ranger: [['dex'], ['wis']], rogue: [['dex']], sorcerer: [['cha']], warlock: [['cha']], wizard: [['int']], artificer: [['int']],
}
const NAMES: Record<Ability, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' }
/** What a class that is not met needs, e.g. "Strength 13 and Charisma 13", or null when the scores are enough (or the class is not known). */
export function multiclassNeed(className: string, abilities: Record<Ability, number>): string | null {
  const need = MULTICLASS_NEEDS[key(className)]
  if (!need || need.every((g) => g.some((a) => abilities[a] >= 13))) return null
  return need.map((g) => g.map((a) => `${NAMES[a]} 13`).join(' or ')).join(' and ')
}
export interface Training { armor?: string; weapons?: string; /** what is chosen and written by hand: skills, tools, an instrument */ other?: string }
const LMS = 'light armor, medium armor, shields', ALL = 'light armor, medium armor, heavy armor, shields', SM = 'simple weapons, martial weapons'
const WIZ_2014 = 'daggers, darts, slings, quarterstaffs, light crossbows', ROGUE_2014 = 'simple weapons, hand crossbows, longswords, rapiers, shortswords'
/** The armor and weapon training a class gives as a character's first class. */
export const CLASS_TRAINING: Record<Ruleset5e, Record<string, Training>> = {
  '5e': {
    barbarian: { armor: LMS, weapons: SM }, bard: { armor: 'light armor', weapons: ROGUE_2014 }, cleric: { armor: LMS, weapons: 'simple weapons' },
    druid: { armor: `${LMS} (not of metal)`, weapons: 'clubs, daggers, darts, javelins, maces, quarterstaffs, scimitars, sickles, slings, spears' },
    fighter: { armor: ALL, weapons: SM }, monk: { weapons: 'simple weapons, shortswords' }, paladin: { armor: ALL, weapons: SM }, ranger: { armor: LMS, weapons: SM },
    rogue: { armor: 'light armor', weapons: ROGUE_2014 }, sorcerer: { weapons: WIZ_2014 }, warlock: { armor: 'light armor', weapons: 'simple weapons' }, wizard: { weapons: WIZ_2014 },
  },
  '5e-2024': {
    barbarian: { armor: LMS, weapons: SM }, bard: { armor: 'light armor', weapons: 'simple weapons' }, cleric: { armor: LMS, weapons: 'simple weapons' },
    druid: { armor: 'light armor, shields', weapons: 'simple weapons' }, fighter: { armor: ALL, weapons: SM },
    monk: { weapons: 'simple weapons, martial weapons with the light property' }, paladin: { armor: ALL, weapons: SM }, ranger: { armor: LMS, weapons: SM },
    rogue: { armor: 'light armor', weapons: 'simple weapons, martial weapons with the finesse or light property' }, sorcerer: { weapons: 'simple weapons' },
    warlock: { armor: 'light armor', weapons: 'simple weapons' }, wizard: { weapons: 'simple weapons' },
  },
}
/** What taking a class as a second (or later) class gives, instead of its first level training. */
export const MULTICLASS_TRAINING: Record<Ruleset5e, Record<string, Training>> = {
  '5e': {
    barbarian: { armor: 'shields', weapons: SM }, bard: { armor: 'light armor', other: 'one skill, one musical instrument' }, cleric: { armor: LMS },
    druid: { armor: `${LMS} (not of metal)` }, fighter: { armor: LMS, weapons: SM }, monk: { weapons: 'simple weapons, shortswords' },
    paladin: { armor: LMS, weapons: SM }, ranger: { armor: LMS, weapons: SM, other: 'one skill from the ranger list' },
    rogue: { armor: 'light armor', other: "one skill from the rogue list, thieves' tools" }, sorcerer: {}, warlock: { armor: 'light armor', weapons: 'simple weapons' }, wizard: {},
  },
  '5e-2024': {
    barbarian: { armor: 'shields', weapons: 'martial weapons' }, bard: { armor: 'light armor', other: 'one skill, one musical instrument' }, cleric: { armor: LMS },
    druid: { armor: 'light armor, shields' }, fighter: { armor: LMS, weapons: 'martial weapons' }, monk: {},
    paladin: { armor: LMS, weapons: 'martial weapons' }, ranger: { armor: LMS, weapons: 'martial weapons', other: 'one skill from the ranger list' },
    rogue: { armor: 'light armor', other: "one skill from the rogue list, thieves' tools" }, sorcerer: {}, warlock: { armor: 'light armor' }, wizard: {},
  },
}
/** Two lists of training as one, each entry once ("light armor, shields" and "shields, medium armor"). */
export function joinTraining(a: string | undefined, b: string | undefined): string {
  const out: string[] = []
  for (const part of `${a ?? ''},${b ?? ''}`.split(',').map((x) => x.trim()).filter(Boolean)) if (!out.some((x) => x.toLowerCase() === part.toLowerCase())) out.push(part)
  return out.join(', ')
}
/** The saving throws a class adds at a level: every one for a monk at 14, Wisdom (and Charisma in 2024) for a rogue at 15. */
function savesAt(name: string, level: number, ruleset: Ruleset5e): Ability[] {
  if (key(name) === 'monk' && level === 14) return [...ABILITIES]
  if (key(name) === 'rogue' && level === 15) return ruleset === '5e-2024' ? ['wis', 'cha'] : ['wis']
  return []
}

export interface LevelUp { patch: Record<string, unknown>; lines: string[]; newLevel: number; /** what the rules would not allow or ask to check, shown but not refused */ warnings: string[] }

/**
 * One more level in a class (a new class when the character has none of that name yet). Hit points go up by the average of the hit die
 * (or the rolled number) plus the Constitution modifier, at least 1; a hit die is added, spell slots are recalculated and kept spent counts stay.
 * `infos` describes classes the tables here do not know (homebrew, Open5e), by lower case name.
 */
export function levelUp(sheet: Sheet, className: string, opts: { hit?: number; die?: number; infos?: ClassInfos; /** the class table columns of a class the rules here do not know */ columns?: Column[] } & Choices = {}): LevelUp | { error: string } {
  const name = className.trim()
  if (!name) return { error: 'Choose a class first.' }
  const infos = opts.infos ?? {}
  const ruleset = rulesetOf(sheet.ruleset)
  const classes = (sheet.classes ?? []).filter((c) => c.name.trim() && c.level > 0).map((c) => ({ ...c }))
  if (totalLevel(classes) >= 20) return { error: 'A character cannot go past level 20.' }
  const at = classes.findIndex((c) => key(c.name) === key(name))
  const info = infos[key(name)]
  const die = opts.die ?? hitDieOf(name, info)
  if (!die) return { error: `The hit die of ${name} is not known. Enter it.` }
  const first = !classes.length
  const others = classes.map((c) => c.name)
  if (at >= 0) classes[at].level += 1; else classes.push({ name, level: 1 })
  const newLevel = totalLevel(classes)
  const con = abilityMod(sheet.abilities.con)
  // the very first level of a character gives the whole hit die; every later one the average or a roll
  const roll = first ? die : opts.hit ?? Math.floor(die / 2) + 1
  // and what the character gets for every level on top (a dwarf, the Tough feat), and a draconic sorcerer for every sorcerer level
  const perLevel = sheet.hp.perLevel ?? perLevelOf(sheet)
  const draconic = key(name) === 'sorcerer' && /draconic/i.test(classes[at >= 0 ? at : classes.length - 1].subclass ?? '') ? 1 : 0
  const gain = Math.max(1, roll + con) + perLevel + draconic
  const patch: Record<string, unknown> = {
    classes,
    'hp.max': first ? gain : sheet.hp.max + gain,
    'hp.current': first ? gain : (sheet.hp.current ?? sheet.hp.max) + gain,
  }
  const dice = (sheet.hitDice ?? []).map((d) => ({ ...d }))
  const d = dice.find((x) => x.sides === die)
  if (d) d.total += 1; else dice.push({ sides: die, total: 1, used: 0 })
  patch.hitDice = dice
  if (sheet.hp.perLevel == null && perLevel) patch['hp.perLevel'] = perLevel
  const how = first ? `the whole d${die}` : opts.hit != null ? `rolled ${opts.hit}` : `average ${roll}`
  const extra = [perLevel ? `+${perLevel} for every level` : '', draconic ? '+1 Draconic Resilience' : ''].filter(Boolean).join(', ')
  const lines = [`Level ${newLevel}: ${name} ${at >= 0 ? classes[at].level : 1}`, `${gain} ${first ? '' : 'more '}hit points (${how}${con ? `, ${con > 0 ? '+' : ''}${con} Constitution` : ''}${extra ? `, ${extra}` : ''})`, `One more d${die} hit die`]
  const addHp = (n: number, why: string) => { patch['hp.max'] = (patch['hp.max'] as number) + n; patch['hp.current'] = (patch['hp.current'] as number) + n; lines.push(`+${n} hit points from ${why}`) }
  const warnings: string[] = []
  const prof = (l: number) => 2 + Math.floor((l - 1) / 4)
  if (prof(newLevel) !== prof(newLevel - 1)) lines.push(`Proficiency bonus is now +${prof(newLevel)}`)
  const here = classes[at >= 0 ? at : classes.length - 1]
  if (at < 0 && others.length) {
    // multiclassing asks for 13 in the main abilities of the new class and of every class the character already has
    for (const c of [name, ...others]) {
      const need = multiclassNeed(c, sheet.abilities)
      if (need) warnings.push(`Multiclassing ${c === name ? 'into' : 'out of'} ${c} needs ${need}.`)
    }
    const t = MULTICLASS_TRAINING[ruleset][key(name)]
    if (t) {
      const what = [t.armor, t.weapons, t.other].filter(Boolean).join(', ')
      lines.push(what ? `Training from ${name} as a second class: ${what}` : `${name} as a second class brings no armor, weapon or skill training`)
      if (t.armor) patch['profs.armor'] = joinTraining(sheet.profs?.armor, t.armor)
      if (t.weapons) patch['profs.weapons'] = joinTraining(sheet.profs?.weapons, t.weapons)
    }
  } else if (first) {
    const t = CLASS_TRAINING[ruleset][key(name)]
    if (t?.armor) patch['profs.armor'] = joinTraining(sheet.profs?.armor, t.armor)
    if (t?.weapons) patch['profs.weapons'] = joinTraining(sheet.profs?.weapons, t.weapons)
  }
  // skills: the one a second class gives, and expertise at the levels that bring it
  const skills: Record<string, Proficiency> = { ...(sheet.profs?.skills ?? {}) }
  let skillsChanged = false
  const mcSkills = at < 0 && others.length ? MULTICLASS_SKILLS[key(name)] ?? 0 : 0
  const primal = classSkillsAt(name, here.level, ruleset)
  const newSkills = (opts.skills ?? []).map(key).filter(Boolean)
  if (newSkills.length > mcSkills + primal) return { error: primal ? `${name} ${here.level} gives ${primal} skill.` : mcSkills ? `${name} as a second class gives ${mcSkills} skill.` : `${name} as a second class gives no skill.` }
  for (const s of newSkills) {
    if (skills[s]) return { error: `The character is already proficient in ${s}.` }
    skills[s] = 'p'; skillsChanged = true
  }
  if (newSkills.length) lines.push(`Proficient in ${newSkills.join(' and ')}`)
  else if (mcSkills) warnings.push(`Choose the skill ${name} gives as a second class.`)
  else if (primal) warnings.push(`Choose the skill Primal Knowledge gives, from the ${name.toLowerCase()} list.`)
  const exCount = expertiseAt(here.name, here.level, ruleset)
  const exChosen = [...new Set((opts.expertise ?? []).map(key).filter(Boolean))]
  if (exChosen.length > exCount) return { error: exCount ? `Expertise in at most ${exCount} skills at this level.` : 'This level gives no expertise.' }
  for (const s of exChosen) {
    if (skills[s] !== 'p') return { error: skills[s] === 'e' ? `There is expertise in ${s} already.` : `Expertise needs proficiency in ${s}.` }
    skills[s] = 'e'; skillsChanged = true
  }
  if (exChosen.length) lines.push(`Expertise in ${exChosen.join(' and ')}`)
  if (exCount && exChosen.length < exCount) (exChosen.length ? warnings : lines).push(`Expertise: ${exCount - exChosen.length} ${exChosen.length ? 'more ' : ''}${exCount - exChosen.length === 1 ? 'skill' : 'skills'} you are proficient in get double the proficiency bonus`)
  if (skillsChanged) patch['profs.skills'] = skills
  // Diamond Soul (2014) or Disciplined Survivor (2024) at monk 14, Slippery Mind at rogue 15: more saving throws
  const moreSaves = savesAt(name, at >= 0 ? classes[at].level : 1, ruleset).filter((a) => !(sheet.profs?.saves ?? []).includes(a))
  if (moreSaves.length) {
    patch['profs.saves'] = [...(sheet.profs?.saves ?? []), ...moreSaves]
    lines.push(`Proficient in ${(patch['profs.saves'] as Ability[]).length === 6 ? 'every saving throw' : moreSaves.map((a) => `${NAMES[a]} saving throws`).join(' and ')}`)
  }
  if (opts.subclass?.trim()) {
    if (here.subclass?.trim()) return { error: `${here.name} already has a subclass, ${here.subclass}.` }
    if (!needsSubclass(here.name, here.level, here.subclass, ruleset, info)) return { error: `${here.name} chooses a subclass at level ${subclassLevel(here.name, ruleset, info)}.` }
    here.subclass = opts.subclass.trim().slice(0, 60)
    lines.push(`Subclass: ${here.subclass}`)
    // Draconic Resilience: one more hit point for every sorcerer level, the earlier ones too
    if (key(here.name) === 'sorcerer' && /draconic/i.test(here.subclass)) addHp(here.level, 'Draconic Resilience')
  } else if (needsSubclass(here.name, here.level, here.subclass, ruleset, info) && here.level > subclassLevel(here.name, ruleset, info)) {
    // at the level itself the panel's subclass box asks; a level later it was missed
    warnings.push(`${here.name} should have a subclass since level ${subclassLevel(here.name, ruleset, info)}. Choose it now.`)
  }
  lines.push(...columnLines(columnsOf(here.name, here.subclass, ruleset, opts.columns), here.level - 1, here.level))
  if (givesAsi(here.name, here.level)) {
    const boon = givesEpicBoon(here.level, ruleset)
    const points = Object.entries(opts.asi ?? {}).filter(([, n]) => n)
    if (opts.feat?.name.trim() && points.length) return { error: 'Take either the ability score points or a feat, not both.' }
    if (opts.feat?.name.trim()) {
      patch['features.traits'] = [...sheet.features.traits, { name: opts.feat.name.trim().slice(0, 200), text: (opts.feat.text ?? '').slice(0, 1800) }]
      lines.push(`${boon ? 'Epic Boon' : 'Feat'}: ${opts.feat.name.trim()}`)
      // Tough: two hit points for every level, those before too, and two more on each level from now on
      if (/^tough\b/i.test(opts.feat.name.trim()) && !/^tough\b/i.test(sheet.features.traits.map((f) => f.name).join('\n'))) {
        addHp(2 * newLevel, 'the Tough feat')
        patch['hp.perLevel'] = perLevel + 2
      }
    } else if (points.length) {
      if (points.some(([k, n]) => !ABILITIES.includes(k as Ability) || !Number.isInteger(n) || (n as number) < 1 || (n as number) > 2) || points.reduce((t, [, n]) => t + (n as number), 0) > 2) return { error: 'Spend at most 2 points, and at most 2 on one ability.' }
      let hpMore = 0
      for (const [k, n] of points) {
        const old = sheet.abilities[k as Ability], now = Math.min(20, old + (n as number))
        patch[`abilities.${k}`] = now
        lines.push(`${k.toUpperCase()} ${old} to ${now}`)
        if (k === 'con') hpMore = (abilityMod(now) - abilityMod(old)) * newLevel
      }
      if (hpMore) addHp(hpMore, 'Constitution')
    } else lines.push(boon ? 'An Epic Boon, or another feat such as Ability Score Improvement' : 'An ability score improvement or a feat')
  }
  // what a preparing class may prepare follows the score after this level's improvement
  const scores = { ...sheet.abilities, ...Object.fromEntries(ABILITIES.filter((a) => patch[`abilities.${a}`] != null).map((a) => [a, patch[`abilities.${a}`] as number])) }
  lines.push(...spellLines(scores, here, ruleset, infos))
  // spell slots, and a warlock's Pact Magic slots apart from them (they come back on a short rest)
  const slots = slotsFor(classes, ruleset, infos)
  const pact = pactSlots(pactLevel(classes, infos))
  const pactBefore = pactSlots(pactLevel(sheet.classes ?? [], infos))
  // a sheet from before pact slots were kept apart has them among its slots: those are not slots of the other classes
  const merged = !sheet.spellcasting?.pact && !!pactBefore
  const old = merged ? [] : sheet.spellcasting?.slots ?? []
  if (slots || merged) {
    patch['spellcasting.slots'] = (slots ?? []).map((total, i) => ({ total, used: Math.min(old[i]?.used ?? 0, total) }))
    if (slots && JSON.stringify(slots) !== JSON.stringify(old.map((s) => s.total))) lines.push(`Spell slots: ${slots.join(' / ')}`)
  }
  if (pact) {
    patch['spellcasting.pact'] = { level: pact.slotLevel, total: pact.count, used: Math.min(sheet.spellcasting?.pact?.used ?? 0, pact.count) }
    if (JSON.stringify(pact) !== JSON.stringify(pactBefore)) lines.push(`Pact Magic: ${pact.count} ${pact.count === 1 ? 'slot' : 'slots'} of level ${pact.slotLevel}, which come back on a short rest`)
  }
  // the class's own features of this level (with or without the library, whose text the panel may put in their place)
  const traits = (patch['features.traits'] as Feature[] | undefined) ?? sheet.features.traits
  const gained = classFeaturesGained(here.name, here.level, ruleset, here.subclass).filter((f) => !traits.some((t) => sameFeature(t.name, f.name)))
  if (gained.length) lines.push(`New: ${gained.map((f) => f.name).join(', ')}`)
  let withNew = gained.length ? [...traits, ...gained] : traits
  // 2024 Weapon Mastery: more kinds of weapons at some levels
  const mastery = ruleset === '5e-2024' ? MASTERY_COUNT[key(here.name)] : undefined
  if (mastery && mastery(here.level) > mastery(here.level - 1)) {
    const now = mastery(here.level)
    lines.push(`Weapon Mastery: ${now} kinds of weapons`)
    withNew = withNew.map((t) => (sameFeature(t.name, 'Weapon Mastery') ? { ...t, text: `Mastery of ${now} kinds of weapons. ${t.text.replace(/^Mastery of \d+ kinds of weapons\. /, '')}` } : t))
  }
  // the counted uses of the class's features (rages, ki, Channel Divinity) follow the new level and scores, and the texts that
  // follow the level (Sneak Attack's dice) are written for it
  const counted = withSpeciesUses(refreshFeatureTexts(withResources(withNew, classes, scores, ruleset), classes, ruleset), newLevel, ruleset)
  // the spells a subclass always has prepared (domain and oath spells)
  const list = sheet.spellList ?? []
  const granted = withSubclassSpells(list, classes, ruleset)
  if (granted !== list) {
    patch.spellList = granted
    const added = granted.filter((g) => g.always && !list.some((x) => x.name === g.name && x.always)).map((g) => g.name)
    if (added.length) lines.push(`Always prepared: ${added.join(', ')}`)
  }
  // Mystic Arcanum: a warlock spell of level 6 to 9, once per long rest
  const arcanum = key(here.name) === 'warlock' ? ({ 11: 6, 13: 7, 15: 8, 17: 9 } as Record<number, number>)[here.level] : undefined
  if (arcanum) {
    counted.push({ name: `Mystic Arcanum (level ${arcanum})`, text: `Choose one warlock spell of level ${arcanum}. Cast it once without a spell slot; it comes back after a long rest.`, usage: { type: 'perDay', times: 1 } })
    lines.push(`Mystic Arcanum: one warlock spell of level ${arcanum}, once per long rest`)
  }
  if (counted !== (patch['features.traits'] ?? sheet.features.traits)) patch['features.traits'] = counted
  return { patch, lines, newLevel, warnings }
}

/** The highest level of spell one class can cast by its own slots at a class level (0 for none). */
export function spellLevelOf(c: ClassLevel, ruleset: Ruleset5e, infos: ClassInfos): number {
  if (c.level < 1) return 0
  const kind = casterOf(c.name, c.subclass, infos[key(c.name)])
  if (kind === 'pact') return pactSlots(c.level)?.slotLevel ?? 0
  return slotsFor([c], ruleset, infos)?.length ?? 0
}

/** What a level means for the spells of a class: a new spell level, the spells a wizard copies, what a preparing class may prepare. */
function spellLines(abilities: Record<Ability, number>, c: ClassLevel, ruleset: Ruleset5e, infos: ClassInfos): string[] {
  const out: string[] = []
  const n = key(c.name)
  const was = spellLevelOf({ ...c, level: c.level - 1 }, ruleset, infos), now = spellLevelOf(c, ruleset, infos)
  if (now > was) out.push(`${c.name} spells of level ${now} can now be learned and cast`)
  if (ruleset !== '5e') {
    if (n === 'wizard' && c.level > 1) out.push(`Copy two wizard spells of up to level ${now} into the spellbook`)
    return out
  }
  if (n === 'wizard') out.push(c.level === 1 ? 'Spellbook: six wizard spells of level 1' : `Copy two wizard spells of up to level ${now} into the spellbook`)
  const prep = PREPARES_2014[n]
  if (prep && now > 0) {
    const lvl = prep.half ? Math.floor(c.level / 2) : c.level
    const count = Math.max(1, abilityMod(abilities[prep.ability]) + lvl)
    out.push(`Prepare up to ${count} ${c.name.toLowerCase()} spells each day (${NAMES[prep.ability]} modifier + ${prep.half ? 'half the ' : ''}${c.name.toLowerCase()} level)`)
  }
  const swaps = ['bard', 'sorcerer', 'warlock', 'ranger'].includes(n) || (['fighter', 'rogue'].includes(n) && /eldritch knight|arcane trickster/i.test(c.subclass ?? ''))
  if (swaps && was > 0) out.push('You may also swap one spell you know for another of this class')
  return out
}

// ---------- hit points for every level ----------

/** What a sheet from before `hp.perLevel` gets for every level: 1 for a dwarf (not a 2014 mountain dwarf), 2 for the Tough feat. */
export function perLevelOf(s: Pick<Sheet, 'species' | 'features' | 'ruleset'>): number {
  const dwarf = /dwarf/i.test(s.species ?? '') && !/mountain/i.test(s.species ?? '') ? 1 : 0
  const tough = (s.features?.traits ?? []).some((f) => /^tough\b/i.test(f.name)) ? 2 : 0
  return dwarf + tough
}

// ---------- counted uses of class features ----------

/** A class feature used a number of times between rests: how many at a class level, and which rest brings them back. */
interface Resource { name: string; text: string; count: (level: number, mods: Record<Ability, number>) => number | null; rest: (level: number) => 'short' | 'long' }
const at = (table: [number, number][]) => (l: number) => { let v = 0; for (const [from, n] of table) if (l >= from) v = n; return v || null }
const long = () => 'long' as const, short = () => 'short' as const
const RES: Record<Ruleset5e, Record<string, Resource[]>> = {
  '5e': {
    barbarian: [{ name: 'Rage', text: 'Bonus action: advantage on Strength checks and saves, extra damage with Strength attacks, resistance to bludgeoning, piercing and slashing damage.', count: (l) => (l >= 20 ? null : [2, 2, 3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 6, 6, 6][l - 1]), rest: long }],
    bard: [{ name: 'Bardic Inspiration', text: 'Bonus action: a creature within 60 feet gains a Bardic Inspiration die to add to one roll.', count: (_l, m) => Math.max(1, m.cha), rest: (l) => (l >= 5 ? 'short' : 'long') }],
    cleric: [{ name: 'Channel Divinity', text: 'Turn Undead or the power of your domain.', count: at([[2, 1], [6, 2], [18, 3]]), rest: short }],
    druid: [{ name: 'Wild Shape', text: 'Turn into a beast you have seen.', count: (l) => (l >= 2 && l < 20 ? 2 : null), rest: short }],
    fighter: [
      { name: 'Second Wind', text: 'Bonus action: regain 1d10 + fighter level hit points.', count: () => 1, rest: short },
      { name: 'Action Surge', text: 'One more action on your turn.', count: at([[2, 1], [17, 2]]), rest: short },
      { name: 'Indomitable', text: 'Reroll a failed saving throw.', count: at([[9, 1], [13, 2], [17, 3]]), rest: long },
    ],
    monk: [{ name: 'Ki', text: 'Ki points for Flurry of Blows, Patient Defense, Step of the Wind and more.', count: (l) => (l >= 2 ? l : null), rest: short }],
    paladin: [
      { name: 'Divine Sense', text: 'Know where celestials, fiends and undead are within 60 feet.', count: (_l, m) => Math.max(1, 1 + m.cha), rest: long },
      { name: 'Lay on Hands', text: 'A pool of hit points to heal with a touch.', count: (l) => 5 * l, rest: long },
      { name: 'Channel Divinity', text: 'The power of your oath.', count: at([[3, 1]]), rest: short },
    ],
    sorcerer: [{ name: 'Sorcery Points', text: 'Points for Metamagic, and to make spell slots or turn them into points.', count: (l) => (l >= 2 ? l : null), rest: long }],
    wizard: [{ name: 'Arcane Recovery', text: 'After a short rest, regain spell slots of a combined level up to half your wizard level (rounded up).', count: () => 1, rest: long }],
  },
  '5e-2024': {
    barbarian: [{ name: 'Rage', text: 'Bonus action: resistance to bludgeoning, piercing and slashing damage, Rage damage with Strength attacks, advantage on Strength checks and saves. One use back on a short rest.', count: (l) => [2, 2, 3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 6, 6, 6, 6][l - 1], rest: long }],
    bard: [{ name: 'Bardic Inspiration', text: 'Bonus action: a creature within 60 feet gains a Bardic Inspiration die to add to a failed d20 test.', count: (_l, m) => Math.max(1, m.cha), rest: (l) => (l >= 5 ? 'short' : 'long') }],
    cleric: [{ name: 'Channel Divinity', text: 'Divine Spark, Turn Undead or the power of your domain. One use back on a short rest.', count: at([[2, 2], [6, 3], [18, 4]]), rest: short }],
    druid: [{ name: 'Wild Shape', text: 'Bonus action: take the shape of a beast you have learned. One use back on a short rest.', count: at([[2, 2], [6, 3], [17, 4]]), rest: short }],
    fighter: [
      { name: 'Second Wind', text: 'Bonus action: regain 1d10 + fighter level hit points. One use back on a short rest.', count: at([[1, 2], [4, 3], [10, 4]]), rest: short },
      { name: 'Action Surge', text: 'One more action on your turn.', count: at([[2, 1], [17, 2]]), rest: short },
      { name: 'Indomitable', text: 'Reroll a failed saving throw with a bonus of your fighter level.', count: at([[9, 1], [13, 2], [17, 3]]), rest: long },
    ],
    monk: [{ name: "Monk's Focus", text: 'Focus points for Flurry of Blows, Patient Defense and Step of the Wind.', count: (l) => (l >= 2 ? l : null), rest: short }],
    paladin: [
      { name: 'Lay on Hands', text: 'Bonus action: heal from a pool of hit points with a touch.', count: (l) => 5 * l, rest: long },
      { name: 'Channel Divinity', text: 'Divine Sense or the power of your oath. One use back on a short rest.', count: at([[3, 2], [11, 3]]), rest: short },
    ],
    ranger: [{ name: 'Favored Enemy', text: 'Cast Hunter\'s Mark without a spell slot.', count: at([[1, 2], [5, 3], [9, 4], [13, 5], [17, 6]]), rest: long }],
    sorcerer: [
      { name: 'Innate Sorcery', text: 'Bonus action: for a minute, your spell save DC rises by 1 and your sorcerer spell attacks have advantage.', count: () => 2, rest: long },
      { name: 'Sorcery Points', text: 'Points for Metamagic, and to make spell slots or turn them into points.', count: (l) => (l >= 2 ? l : null), rest: long },
    ],
    wizard: [{ name: 'Arcane Recovery', text: 'After a short rest, regain spell slots of a combined level up to half your wizard level (rounded up).', count: () => 1, rest: long }],
  },
}

const sameFeature = (have: string, want: string) => { const h = key(have), w = key(want); return h === w || h.startsWith(`${w} (`) || h.startsWith(`${w}:`) }

/**
 * The traits with the counted uses of the classes' features set for their levels and scores: Rage, Bardic Inspiration, Channel
 * Divinity, ki and the rest. A feature the sheet has (by name, "Rage" or "Rage (level 1)") gets its count; one it lacks is added.
 * Uses back after a long rest count per day, after a short rest per rest. Returns the same array when nothing changes.
 */
export function withResources(traits: Feature[], classes: ClassLevel[], abilities: Record<Ability, number>, ruleset: string = '5e'): Feature[] {
  const mods = Object.fromEntries(ABILITIES.map((a) => [a, abilityMod(abilities[a])])) as Record<Ability, number>
  let out = traits
  for (const c of classes) {
    for (const r of RES[rulesetOf(ruleset)][key(c.name)] ?? []) {
      if (c.level < 1) continue
      const n = r.count(c.level, mods)
      const i = out.findIndex((f) => sameFeature(f.name, r.name))
      if (n == null || n < 1) {
        // unlimited now (a level 20 barbarian's rages): no count any more
        if (i >= 0 && out[i].usage && (c.level >= 20)) { out = out.map((f, j) => (j === i ? { ...f, usage: undefined, used: undefined } : f)) }
        continue
      }
      const usage: Usage = r.rest(c.level) === 'short' ? { type: 'rest', times: n } : { type: 'perDay', times: n }
      if (i < 0) { out = [...out, { name: r.name, text: r.text, usage }]; continue }
      const f = out[i]
      if (JSON.stringify(f.usage) === JSON.stringify(usage)) continue
      out = out.map((x, j) => (j === i ? { ...x, usage, ...(x.used ? { used: Math.min(x.used, n) } : {}) } : x))
    }
  }
  return out
}

// ---------- carrying ----------

export interface Carried { name: string; qty: number; equipped: boolean; weight?: number; attuned?: boolean; /** the name of the bag or chest this is kept in */ in?: string; /** a container whose contents weigh nothing (a bag of holding) */ weightless?: boolean }

/** Pounds carried: each item's weight times how many. */
export const carriedWeight = (items: Carried[] | undefined) => {
  const list = items ?? []
  const held = new Set(list.filter((i) => i.weightless).map((i) => i.name.trim().toLowerCase()))
  // what is kept in a container that holds weightlessly (a bag of holding) is not carried weight
  return Math.round(list.filter((i) => !(i.in && held.has(i.in.trim().toLowerCase()))).reduce((n, i) => n + (i.weight ?? 0) * i.qty, 0) * 100) / 100
}
/** What a character can carry: 15 pounds for each point of Strength. */
export const capacityOf = (str: number) => str * 15
export const attunedCount = (items: Carried[] | undefined) => (items ?? []).filter((i) => i.attuned).length
export const MAX_ATTUNED = 3

/** How loaded the character is by the variant rules: light, encumbered (over 5 x Strength), heavily (over 10 x Strength) or beyond what they can carry. */
export function loadOf(weight: number, str: number): 'light' | 'encumbered' | 'heavily encumbered' | 'over capacity' {
  if (weight > capacityOf(str)) return 'over capacity'
  if (weight > str * 10) return 'heavily encumbered'
  if (weight > str * 5) return 'encumbered'
  return 'light'
}

// ---------- class pages ----------

const textOf = (n: any): string => (typeof n?.text === 'string' ? n.text : Array.isArray(n?.content) ? n.content.map(textOf).join('') : '')

/**
 * The features a class page lists for a level. An imported class has one heading per feature, "Second Wind (level 1)" or "Extra Attack (level 5, 11)",
 * followed by its text. Returns the feature names with their text.
 */
export function classFeaturesAt(doc: any, level: number): { name: string; text: string }[] {
  const out: { name: string; text: string }[] = []
  let cur: { name: string; text: string; levels: number[] } | null = null
  const flush = () => { if (cur && cur.levels.includes(level)) out.push({ name: cur.name, text: cur.text.trim() }); cur = null }
  for (const n of doc?.content ?? []) {
    if (n.type === 'heading') {
      flush()
      const m = /^(.*?)\s*\(levels?\s+([\d,\s]+)\)\s*$/i.exec(textOf(n).trim())
      if (m) cur = { name: m[1].trim(), text: '', levels: m[2].split(',').map((x: string) => Number(x.trim())).filter(Boolean) }
    } else if (cur) cur.text += `${textOf(n)}\n`
  }
  flush()
  return out
}
