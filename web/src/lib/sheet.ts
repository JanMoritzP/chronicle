import type { LibraryEntry } from '../types'

// The structured sheet of a creature or character. Numbers stay numbers so a token can read hit points,
// armor class and speed, and the page, the hover card and the table all draw the same data.
// It is stored on the page as `props.sheet` and converted from the older string-based stat block data.

export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const
export type Ability = (typeof ABILITIES)[number]
export const SPEED_MODES = ['walk', 'burrow', 'climb', 'crawl', 'fly', 'swim'] as const
export type SpeedMode = (typeof SPEED_MODES)[number]
export const SENSES = ['blindsight', 'darkvision', 'tremorsense', 'truesight'] as const
export type Sense = (typeof SENSES)[number]
export const FEATURE_GROUPS = ['traits', 'actions', 'bonus', 'reactions', 'legendary'] as const
export type FeatureGroup = (typeof FEATURE_GROUPS)[number]

export type Usage =
  | { type: 'recharge'; min: number }
  | { type: 'perDay'; times: number }
  /** back after a short or a long rest; `times` when it can be used more than once (ki, Action Surge) */
  | { type: 'rest'; times?: number }

/** How many times a feature can be used between rests, or null when it is not counted. */
export const usesOf = (f: { usage?: Usage }) => (f.usage?.type === 'perDay' ? f.usage.times : f.usage?.type === 'rest' && f.usage.times ? f.usage.times : null)
/** How many of a feature's uses are left (a per-day or after-a-rest feature). The spent ones are kept on the feature itself. */
export const usesLeft = (f: { usage?: Usage; used?: number }) => { const n = usesOf(f); return n == null ? null : Math.max(0, n - (f.used ?? 0)) }

export type ActionCost = 'one' | 'two' | 'three' | 'reaction' | 'free'
/** What only a Pathfinder 2e creature has. Ability scores do not exist there: `mods` holds the modifiers themselves. */
/** Proficiency rank: 0 untrained, 1 trained, 2 expert, 3 master, 4 legendary. */
export type Rank = 0 | 1 | 2 | 3 | 4
export interface Pf2eStrike { name: string; ability: 'str' | 'dex'; rank: Rank; item: number; damage: string; agile: boolean; note: string }
/** What only a Pathfinder 2e player character has. Its numbers are worked out from level, ranks and modifiers by `pfDerived`. */
export interface Pf2eChar {
  ancestry: string; heritage: string; background: string; className: string
  keyAbility: Ability | ''
  ranks: { perception: Rank; fort: Rank; ref: Rank; will: Rank; classDc: Rank; spell: Rank; armor: Rank; skills: Record<string, Rank> }
  lores: { name: string; rank: Rank }[]
  armor: { name: string; bonus: number; dexCap: number | null }
  acExtra: number
  strikes: Pf2eStrike[]
  heroPoints: number
  dying: number
  wounded: number
  focus: { max: number; current: number }
  tradition: string
  spellAbility: Ability | ''
}
export interface Pf2ePart {
  level: number
  char?: Pf2eChar
  perception: number
  fort: number
  ref: number
  will: number
  mods: Record<Ability, number>
  traits: string[]
  rarity: string
}

export interface Feature {
  name: string
  text: string
  /** uses spent since the last rest */
  used?: number
  /** Pathfinder 2e: what it costs to use, its attack bonus and damage, and whether a strike is agile (a smaller penalty for later attacks) */
  actions?: ActionCost
  bonus?: number
  damage?: string
  agile?: boolean
  usage?: Usage
  /** legendary actions: how many of the creature's actions this one spends */
  cost?: number
  /** a character's weapon attack: its text is worked out again from these whenever the sheet changes (derived.ts) */
  attack?: AttackData
}

/** A weapon attack of a character, kept as numbers so its text follows the proficiency bonus, the scores and the weapon's bonus. */
export interface AttackData {
  /** what it attacks with: Strength, Dexterity, the better of the two (finesse), or the spellcasting ability */
  ability: 'str' | 'dex' | 'finesse' | 'spell'
  /** the damage dice ("1d8"), or a flat number for an unarmed strike */
  damage: string
  /** the damage type first, then the properties: "slashing, versatile (1d10)" */
  note?: string
  /** a magic weapon's bonus, to hit and to damage */
  magic?: number
  /** more to hit (the Archery style) and more damage (Dueling) */
  toHit?: number
  toDamage?: number
  /** false when the character is not proficient with the weapon */
  prof?: boolean
  /** the 2024 weapon mastery property the character uses with it ("Vex") */
  mastery?: string
}

export interface ClassLevel { name: string; level: number; subclass?: string }
export interface HitDice { sides: number; total: number; used: number }
export interface InventoryItem { name: string; qty: number; equipped: boolean; note: string; /** pounds, each */ weight?: number; attuned?: boolean; /** uses of a wand or a staff spent, and how many it has */ charges?: { used: number; max: number }; /** added to armor class while the item is equipped */ acBonus?: number; /** the name of the bag or chest it is kept in */ in?: string; /** a container whose contents weigh nothing (a bag of holding) */ weightless?: boolean; /** added to every saving throw while equipped (a cloak of protection) */ saveBonus?: number; /** added to the spell attack and the spell save DC while equipped (a rod, a wand) */ spellBonus?: number }
export interface Currency { cp: number; sp: number; ep: number; gp: number; pp: number }
export type Proficiency = 'p' | 'e'

/** A spell on a character sheet. */
export interface SpellEntry {
  name: string
  /** 0 for a cantrip */
  level: number
  /** the library entry, for its text and a link */
  key?: string
  /** the class it is a spell of, when the character has several casting classes */
  class?: string
  /** prepared for today (classes that prepare their spells) */
  prepared?: boolean
  /** always prepared and not counted (a domain or oath spell) */
  always?: boolean
}

/** What only a player character has. Everything is optional so a creature's sheet is unchanged. */
export interface CharacterPart {
  /** values of the extra fields a system pack adds to the sheet, by field id */
  custom?: Record<string, string | number | boolean>
  player?: string
  species?: string
  background?: string
  classes?: ClassLevel[]
  inspiration?: boolean
  profs?: {
    saves: Ability[]; skills: Record<string, Proficiency>; tools?: string
    /** armor and weapon training ("Light and medium armor, shields"; "Simple and martial weapons") */
    armor?: string; weapons?: string
  }
  hitDice?: HitDice[]
  deathSaves?: { ok: number; fail: number }
  spellcasting?: {
    ability: Ability | ''
    /** index 0 is level 1 */
    slots: { total: number; used: number }[]
    /** a warlock's Pact Magic slots, all of one level, back after a short rest; kept apart from the other slots */
    pact?: { level: number; total: number; used: number }
  }
  spells?: string
  /** the spells the character knows or has prepared; `spells` stays for notes and spells not in the list */
  spellList?: SpellEntry[]
  inventory?: InventoryItem[]
  currency?: Currency
  details?: CharacterDetails
}

/** What the paper sheet asks besides the numbers, all free text: its second page and the four boxes of personality on the first. */
export interface CharacterDetails {
  traits?: string; ideals?: string; bonds?: string; flaws?: string
  age?: string; height?: string; weight?: string; eyes?: string; skin?: string; hair?: string
  appearance?: string; allies?: string; faction?: string; backstory?: string
  /** additional features and traits, written in by hand */
  features?: string
  treasure?: string
}

export interface Sheet extends CharacterPart {
  v: 1
  pf2e?: Pf2ePart
  /** a creature unless it says otherwise */
  kind?: 'creature' | 'character'
  ruleset: '5e' | '5e-2024' | 'pf2e'
  name: string
  size: string
  /** creature type, lower case ("humanoid") */
  type: string
  alignment: string
  abilities: Record<Ability, number>
  ac: {
    value: number; note: string
    /** a character's armor class is worked out from the armor and shield it has equipped (`acFromGear`) */
    auto?: boolean
  }
  hp: {
    max: number; formula: string
    /** characters keep their current and temporary hit points on the sheet */
    current?: number; temp?: number
    /** a character's extra hit points for every level (a dwarf's 1, the Tough feat's 2), added again on each level up */
    perLevel?: number
  }
  speed: Partial<Record<SpeedMode, number>> & { hover?: boolean }
  /** total bonuses, as printed; a missing entry means "just the ability modifier" */
  saves: Partial<Record<Ability, number>>
  skills: Record<string, number>
  initiative?: number
  senses: Partial<Record<Sense, number>>
  passivePerception?: number
  vulnerabilities: string
  resistances: string
  immunities: string
  conditionImmunities: string
  languages: string
  cr?: number
  /** legendary actions a round, 3 when not set */
  legendaryUses?: number
  /** where it lives ("Hills, Mountain"), as the library says */
  habitat?: string
  xp?: number
  features: Record<FeatureGroup, Feature[]>
}

export const emptySheet = (ruleset: Sheet['ruleset'] = '5e'): Sheet => ({
  v: 1,
  ruleset,
  name: '',
  size: '',
  type: '',
  alignment: '',
  abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  ac: { value: 10, note: '' },
  hp: { max: 1, formula: '' },
  speed: { walk: 30 },
  saves: {},
  skills: {},
  senses: {},
  vulnerabilities: '',
  resistances: '',
  immunities: '',
  conditionImmunities: '',
  languages: '',
  features: { traits: [], actions: [], bonus: [], reactions: [], legendary: [] },
})

/**
 * The sheet of a page: the stored one, else one read from the page's old stat block (`props.data.main`), else null.
 * The converted sheet is only stored when someone edits it (`wholeSheetPatch`), so reading never writes.
 */
export function sheetOf(props: Record<string, any> | null | undefined): Sheet | null {
  if (props?.sheet && props.sheet.v === 1) return props.sheet as Sheet
  const main = props?.data?.main
  if (main && typeof main === 'object' && main.data && typeof main.data === 'object') return sheetFromLegacy(main.data, main.template)
  return null
}

/** Every top-level field as a path patch, for `propsPatch.sheet` when a sheet is stored for the first time. */
export const wholeSheetPatch = (s: Sheet): Record<string, unknown> => ({ ...s })

// ---------- derived values ----------

export const abilityMod = (score: number) => Math.floor((score - 10) / 2)
export const signed = (n: number) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`)

/** Proficiency bonus from challenge rating (a challenge rating below 1 counts as 1). */
export const profBonus = (cr: number) => 2 + Math.floor((Math.max(cr, 1) - 1) / 4)

export const isCharacter = (s: Sheet) => s.kind === 'character'
export const characterLevel = (s: Sheet) => (s.classes ?? []).reduce((n, c) => n + Math.max(0, c.level), 0)

/** The proficiency bonus: by level for a character, by challenge rating for a creature. */
export const proficiency = (s: Sheet) => isCharacter(s) ? 2 + Math.floor((Math.max(1, characterLevel(s)) - 1) / 4) : s.cr != null ? profBonus(s.cr) : 2

export const SKILLS: Record<string, Ability> = {
  acrobatics: 'dex', 'animal handling': 'wis', arcana: 'int', athletics: 'str', deception: 'cha', history: 'int', insight: 'wis', intimidation: 'cha', investigation: 'int',
  medicine: 'wis', nature: 'int', perception: 'wis', performance: 'cha', persuasion: 'cha', religion: 'int', 'sleight of hand': 'dex', stealth: 'dex', survival: 'wis',
}

/** The levels a character has in a class. */
export const classLevel = (s: Sheet, name: string) => (s.classes ?? []).filter((c) => c.name.trim().toLowerCase() === name).reduce((n, c) => n + c.level, 0)
const subclassOf = (s: Sheet, name: string) => (s.classes ?? []).find((c) => c.name.trim().toLowerCase() === name)?.subclass ?? ''
/** Has the character a trait whose name fits? */
export const hasTrait = (s: Sheet, re: RegExp) => (s.features?.traits ?? []).some((f) => re.test(f.name))

/**
 * What a character adds to an ability check it is not proficient in: half the proficiency bonus, rounded down, from a bard's
 * Jack of All Trades (level 2), or rounded up for Strength, Dexterity and Constitution from a 2014 champion's Remarkable Athlete (level 7).
 */
export function untrainedBonus(s: Sheet, a: Ability): number {
  if (!isCharacter(s)) return 0
  const pb = proficiency(s)
  const jack = classLevel(s, 'bard') >= 2 || hasTrait(s, /^Jack of All Trades\b/i) ? Math.floor(pb / 2) : 0
  const athlete = s.ruleset === '5e' && ['str', 'dex', 'con'].includes(a) && classLevel(s, 'fighter') >= 7 && /champion/i.test(subclassOf(s, 'fighter')) ? Math.ceil(pb / 2) : 0
  return Math.max(jack, athlete)
}
/** What a trait adds to some skills: a 2024 Thaumaturge cleric's or Magician druid's Wisdom (at least 1) to two Intelligence skills. */
function skillExtra(s: Sheet, skill: string): number {
  const wis = Math.max(1, abilityMod(s.abilities.wis))
  if (['arcana', 'religion'].includes(skill) && hasTrait(s, /Divine Order: Thaumaturge/i)) return wis
  if (['arcana', 'nature'].includes(skill) && hasTrait(s, /Primal Order: Magician/i)) return wis
  return 0
}

export function skillBonus(s: Sheet, skill: string): number {
  const ability = SKILLS[skill] ?? 'int'
  if (!isCharacter(s)) return s.skills[skill] ?? abilityMod(s.abilities[ability])
  const p = s.profs?.skills[skill]
  return abilityMod(s.abilities[ability]) + (p === 'e' ? 2 * proficiency(s) : p === 'p' ? proficiency(s) : untrainedBonus(s, ability)) + skillExtra(s, skill)
}
/** A plain ability check: the modifier, and Jack of All Trades or Remarkable Athlete. */
export const checkBonus = (s: Sheet, a: Ability) => abilityMod(s.abilities[a]) + untrainedBonus(s, a)
/** A rogue's Reliable Talent (level 11): a d20 below 10 counts as 10 on a check with a skill the character is proficient in. */
export const reliableTalent = (s: Sheet, skill: string) => isCharacter(s) && !!s.profs?.skills[skill] && (classLevel(s, 'rogue') >= 11 || hasTrait(s, /^Reliable Talent\b/i))
/** The dice of a skill check: "1d20+7", or "1d20min10+7" with Reliable Talent. */
export const skillRoll = (s: Sheet, skill: string) => { const n = skillBonus(s, skill); return `1d20${reliableTalent(s, skill) ? 'min10' : ''}${n >= 0 ? '+' : '-'}${Math.abs(n)}` }

/** What the equipped items add, for one of their bonuses. */
export const itemBonus = (s: Sheet, key: 'saveBonus' | 'spellBonus') => (s.inventory ?? []).filter((i) => i.equipped).reduce((n, i) => n + (i[key] ?? 0), 0)
/** A paladin's Aura of Protection (level 6): the Charisma modifier, at least 1, on every saving throw. */
export const auraBonus = (s: Sheet) => (isCharacter(s) && classLevel(s, 'paladin') >= 6 ? Math.max(1, abilityMod(s.abilities.cha)) : 0)
export const saveBonus = (s: Sheet, a: Ability) => isCharacter(s) ? abilityMod(s.abilities[a]) + (s.profs?.saves.includes(a) ? proficiency(s) : 0) + itemBonus(s, 'saveBonus') + auraBonus(s) : s.saves[a] ?? abilityMod(s.abilities[a])

/** Armor class with what equipped items add (a +1 shield, a ring of protection), from the armor worn when it follows the gear; a creature's is as written. */
export const armorClass = (s: Sheet) => (s.ac.auto && isCharacter(s) ? acFromGear(s).value : s.ac.value) + (isCharacter(s) ? (s.inventory ?? []).filter((i) => i.equipped).reduce((n, i) => n + (i.acBonus ?? 0), 0) : 0)

export const spellAbilityMod = (s: Sheet) => s.spellcasting?.ability ? abilityMod(s.abilities[s.spellcasting.ability]) : null
export const spellDC = (s: Sheet) => { const m = spellAbilityMod(s); return m == null ? null : 8 + proficiency(s) + m + itemBonus(s, 'spellBonus') }
export const spellAttack = (s: Sheet) => { const m = spellAbilityMod(s); return m == null ? null : proficiency(s) + m + itemBonus(s, 'spellBonus') }

/**
 * The fields a long rest changes: full hit points, no temporary ones, every slot back, the uses of features back, death saves cleared,
 * and hit dice: half of them (at least one) by the 2014 rules, all of them by the 2024 rules.
 */
export function longRestPatch(s: Sheet): Record<string, unknown> {
  const patch: Record<string, unknown> = { 'hp.current': s.hp.max, 'hp.temp': 0, deathSaves: { ok: 0, fail: 0 } }
  if (s.spellcasting) patch['spellcasting.slots'] = s.spellcasting.slots.map((x) => ({ ...x, used: 0 }))
  if (s.spellcasting?.pact) patch['spellcasting.pact'] = { ...s.spellcasting.pact, used: 0 }
  for (const g of FEATURE_GROUPS) if (s.features[g]?.some((f) => f.used)) patch[`features.${g}`] = s.features[g].map((f) => (f.used ? { ...f, used: 0 } : f))
  if (s.hitDice?.length) {
    const all = s.hitDice.reduce((n, d) => n + d.total, 0)
    let back = s.ruleset === '5e-2024' ? all : Math.max(1, Math.floor(all / 2))
    patch.hitDice = s.hitDice.map((d) => { const give = Math.min(d.used, back); back -= give; return { ...d, used: d.used - give } })
  }
  return patch
}

export const emptyCharacter = (ruleset: Sheet['ruleset'] = '5e'): Sheet => ({
  ...emptySheet(ruleset), kind: 'character', hp: { max: 10, formula: '', current: 10, temp: 0 }, classes: [{ name: '', level: 1 }],
  profs: { saves: [], skills: {} }, hitDice: [], deathSaves: { ok: 0, fail: 0 }, spellcasting: { ability: '', slots: [] }, spells: '', inventory: [],
  currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, inspiration: false,
})

/**
 * Pathfinder 2e rolls initiative with Perception unless the sheet says otherwise. A 5e character's is a Dexterity check (with
 * Jack of All Trades or Remarkable Athlete) and the Alert feat: +5 by the 2014 rules, the proficiency bonus by 2024's.
 */
export const initiativeBonus = (s: Sheet) => s.initiative ?? (s.ruleset === 'pf2e' && s.pf2e ? s.pf2e.perception
  : isCharacter(s) ? checkBonus(s, 'dex') + (hasTrait(s, /^Alert\b/i) ? (s.ruleset === '5e-2024' ? proficiency(s) : 5) : 0)
    : abilityMod(s.abilities.dex))

/** A barbarian's Feral Instinct: initiative is rolled with advantage. */
export const initiativeAdvantage = (s: Sheet) => isCharacter(s) && hasTrait(s, /^Feral Instinct\b/i)

/** The experience points each level starts at (the same in 2014 and 2024): index 0 is level 1. */
export const XP_LEVELS = [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000]
/** The level a number of experience points reaches. */
export const levelForXp = (xp: number) => Math.max(1, XP_LEVELS.filter((n) => xp >= n).length)

// ---------- armor and speed ----------

/** The armor of the rules by name, longest names first so "studded leather" is not read as leather. */
export const ARMOR: { name: string; base: number; kind: 'light' | 'medium' | 'heavy' }[] = [
  { name: 'studded leather', base: 12, kind: 'light' }, { name: 'half plate', base: 15, kind: 'medium' }, { name: 'chain shirt', base: 13, kind: 'medium' },
  { name: 'chain mail', base: 16, kind: 'heavy' }, { name: 'scale mail', base: 14, kind: 'medium' }, { name: 'ring mail', base: 14, kind: 'heavy' },
  { name: 'breastplate', base: 14, kind: 'medium' }, { name: 'padded', base: 11, kind: 'light' }, { name: 'leather', base: 11, kind: 'light' },
  { name: 'hide', base: 12, kind: 'medium' }, { name: 'splint', base: 17, kind: 'heavy' }, { name: 'plate', base: 18, kind: 'heavy' },
]
/** The armor and shield a character has equipped, read from the names of the items. */
export function wornArmor(s: Sheet): { armor: (typeof ARMOR)[number] | null; shield: boolean } {
  const on = (s.inventory ?? []).filter((i) => i.equipped)
  let armor: (typeof ARMOR)[number] | null = null
  for (const i of on) {
    const n = i.name.toLowerCase()
    const a = ARMOR.find((x) => new RegExp(`\\b${x.name}\\b`).test(n) && !/\b(pouch|bag|case|gloves|boots|cap|hat|tools?|kit)\b/.test(n))
    if (a && (!armor || a.base > armor.base)) armor = a
  }
  return { armor, shield: on.some((i) => /\bshield\b/i.test(i.name)) }
}

/**
 * What a character's class adds to its walking speed: a monk's Unarmored Movement without armor or shield, a barbarian's
 * Fast Movement (level 5) and a 2024 ranger's Roving (level 6) out of heavy armor. With why, for a title.
 */
export function speedBonus(s: Sheet): { walk: number; why: string[]; climbSwim: boolean } {
  if (!isCharacter(s) || s.ruleset === 'pf2e') return { walk: 0, why: [], climbSwim: false }
  const { armor, shield } = wornArmor(s)
  const why: string[] = []
  let walk = 0
  const monk = classLevel(s, 'monk')
  if (monk >= 2 && !armor && !shield) { const n = [2, 6, 10, 14, 18].filter((l) => monk >= l).length * 5 + 5; walk += n; why.push(`+${n} Unarmored Movement`) }
  if (classLevel(s, 'barbarian') >= 5 && armor?.kind !== 'heavy') { walk += 10; why.push('+10 Fast Movement') }
  const roving = s.ruleset === '5e-2024' && classLevel(s, 'ranger') >= 6 && armor?.kind !== 'heavy'
  if (roving) { walk += 10; why.push('+10 Roving') }
  return { walk, why, climbSwim: roving }
}
/**
 * The armor class a character's equipped gear gives: the armor (light armor adds Dexterity, medium up to 2, heavy none), else the
 * best unarmored one (a barbarian's or a monk's Unarmored Defense, a draconic sorcerer's 13 + Dexterity, or 10 + Dexterity), a shield's 2,
 * and the Defense fighting style's 1 in armor. What magic items add (`acBonus`) is counted on top by `armorClass`.
 */
export function acFromGear(s: Sheet): { value: number; note: string } {
  const m = (a: 'dex' | 'con' | 'wis') => abilityMod(s.abilities[a])
  const { armor, shield } = wornArmor(s)
  let value: number, note: string
  if (armor) {
    value = armor.base + (armor.kind === 'light' ? m('dex') : armor.kind === 'medium' ? Math.min(2, m('dex')) : 0)
    note = `${armor.name}${/mail|plate|breastplate|splint|shirt/.test(armor.name) ? '' : ' armor'}`
  } else {
    const options: { value: number; note: string }[] = [{ value: 10 + m('dex'), note: 'no armor' }]
    if (classLevel(s, 'barbarian') > 0) options.push({ value: 10 + m('dex') + m('con'), note: 'Unarmored Defense' })
    if (classLevel(s, 'monk') > 0 && !shield) options.push({ value: 10 + m('dex') + m('wis'), note: 'Unarmored Defense' })
    if (classLevel(s, 'sorcerer') > 0 && /draconic/i.test((s.classes ?? []).find((c) => /^sorcerer$/i.test(c.name.trim()))?.subclass ?? '')) options.push({ value: 13 + m('dex'), note: 'Draconic Resilience' })
    ;({ value, note } = options.reduce((a, b) => (b.value > a.value ? b : a)))
  }
  if (shield) { value += 2; note += ' and shield' }
  if (armor && hasTrait(s, /Fighting Style: Defense/i)) { value += 1; note += ', Defense' }
  return { value, note }
}

/** The walking speed with what the class adds. */
export const walkSpeed = (s: Sheet) => (s.speed.walk ?? 0) + speedBonus(s).walk
/** Every speed of a character as text, with what the class adds ("40 ft., climb 40 ft., swim 40 ft."). */
export function characterSpeedText(s: Sheet): string {
  const b = speedBonus(s)
  if (!b.walk) return speedText(s)
  const walk = walkSpeed(s)
  return speedText({ ...s, speed: { ...s.speed, walk, ...(b.climbSwim ? { climb: Math.max(s.speed.climb ?? 0, walk), swim: Math.max(s.speed.swim ?? 0, walk) } : {}) } })
}

/** The attack bonuses of a strike for the first, second and third attack in a turn. */
export const multipleAttack = (bonus: number, agile = false) => [bonus, bonus - (agile ? 4 : 5), bonus - (agile ? 8 : 10)]

export const pf2eMod = (s: Sheet, a: Ability) => s.pf2e?.mods[a] ?? 0

// ---------- Pathfinder 2e characters ----------

export const RANK_NAMES = ['Untrained', 'Trained', 'Expert', 'Master', 'Legendary'] as const
export const PF_SKILLS: Record<string, Ability> = {
  acrobatics: 'dex', arcana: 'int', athletics: 'str', crafting: 'int', deception: 'cha', diplomacy: 'cha', intimidation: 'cha', medicine: 'wis',
  nature: 'wis', occultism: 'int', performance: 'cha', religion: 'wis', society: 'int', stealth: 'dex', survival: 'wis', thievery: 'dex',
}

/** Level plus two per rank, nothing at all when untrained. */
export const rankBonus = (level: number, rank: number) => (rank > 0 ? level + 2 * rank : 0)

const pfc = (s: Sheet) => s.pf2e?.char
const lvl = (s: Sheet) => s.pf2e?.level ?? 1
export const pfPerception = (s: Sheet) => pf2eMod(s, 'wis') + rankBonus(lvl(s), pfc(s)?.ranks.perception ?? 0)
export const pfSave = (s: Sheet, k: 'fort' | 'ref' | 'will') => pf2eMod(s, k === 'fort' ? 'con' : k === 'ref' ? 'dex' : 'wis') + rankBonus(lvl(s), pfc(s)?.ranks[k] ?? 0)
export const pfSkill = (s: Sheet, skill: string) => pf2eMod(s, PF_SKILLS[skill] ?? 'int') + rankBonus(lvl(s), pfc(s)?.ranks.skills[skill] ?? 0)
export const pfLore = (s: Sheet, rank: number) => pf2eMod(s, 'int') + rankBonus(lvl(s), rank)
/** 10, plus Dexterity up to what the armor allows, plus the armor's bonus, plus armor proficiency, plus anything else that applies. */
export function pfAc(s: Sheet) {
  const c = pfc(s)
  if (!c) return s.ac.value
  const dex = c.armor.dexCap == null ? pf2eMod(s, 'dex') : Math.min(pf2eMod(s, 'dex'), c.armor.dexCap)
  return 10 + dex + c.armor.bonus + rankBonus(lvl(s), c.ranks.armor) + c.acExtra
}
export const pfStrike = (s: Sheet, st: Pf2eStrike) => pf2eMod(s, st.ability) + rankBonus(lvl(s), st.rank) + st.item
export const pfClassDc = (s: Sheet) => { const c = pfc(s); return c && c.keyAbility ? 10 + pf2eMod(s, c.keyAbility) + rankBonus(lvl(s), c.ranks.classDc) : null }
export const pfSpellAttack = (s: Sheet) => { const c = pfc(s); return c && c.spellAbility ? pf2eMod(s, c.spellAbility) + rankBonus(lvl(s), c.ranks.spell) : null }
export const pfSpellDc = (s: Sheet) => { const a = pfSpellAttack(s); return a == null ? null : 10 + a }

/**
 * The numbers other parts of the app read from a character (initiative, armor class on a token, the roll card) written back to the sheet,
 * so they never disagree with the ranks. Added to every edit of a Pathfinder character.
 */
export function pfDerived(s: Sheet): Record<string, unknown> {
  return { 'pf2e.perception': pfPerception(s), 'pf2e.fort': pfSave(s, 'fort'), 'pf2e.ref': pfSave(s, 'ref'), 'pf2e.will': pfSave(s, 'will'), 'ac.value': pfAc(s) }
}

/** Eight hours of rest: Constitution modifier times level hit points (at least the level), spells back, focus points back to the number of sources. */
export function pfRestPatch(s: Sheet): Record<string, unknown> {
  const heal = Math.max(1, pf2eMod(s, 'con')) * lvl(s)
  const patch: Record<string, unknown> = { 'hp.current': Math.min(s.hp.max, (s.hp.current ?? s.hp.max) + heal) }
  if (s.spellcasting) patch['spellcasting.slots'] = s.spellcasting.slots.map((x) => ({ ...x, used: 0 }))
  return patch
}

export const emptyPf2eCharacter = (): Sheet => ({
  ...emptyPf2eCreature(), kind: 'character', hp: { max: 10, formula: '', current: 10, temp: 0 }, speed: { walk: 25 },
  inventory: [], currency: { cp: 0, sp: 0, ep: 0, gp: 15, pp: 0 }, xp: 0, spells: '', spellcasting: { ability: '', slots: [] },
  pf2e: {
    level: 1, perception: 0, fort: 0, ref: 0, will: 0, mods: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }, traits: [], rarity: 'common',
    char: {
      ancestry: '', heritage: '', background: '', className: '', keyAbility: '',
      ranks: { perception: 1, fort: 1, ref: 1, will: 1, classDc: 1, spell: 0, armor: 0, skills: {} }, lores: [],
      armor: { name: '', bonus: 0, dexCap: null }, acExtra: 0, strikes: [], heroPoints: 1, dying: 0, wounded: 0, focus: { max: 0, current: 0 }, tradition: '', spellAbility: '',
    },
  },
})

export const emptyPf2eCreature = (): Sheet => ({
  ...emptySheet('pf2e'),
  ac: { value: 15, note: '' },
  hp: { max: 20, formula: '' },
  speed: { walk: 25 },
  pf2e: { level: 1, perception: 5, fort: 5, ref: 5, will: 5, mods: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }, traits: [], rarity: 'common' },
})

export const passivePerception = (s: Sheet) => s.passivePerception ?? 10 + skillBonus(s, 'perception')

export function crText(cr: number | undefined): string {
  if (cr == null || !Number.isFinite(cr)) return ''
  return cr === 0.125 ? '1/8' : cr === 0.25 ? '1/4' : cr === 0.5 ? '1/2' : String(cr)
}

export function crFromText(text: string): number | undefined {
  const m = /^\s*(\d+)\s*\/\s*(\d+)/.exec(text)
  if (m) return Number(m[2]) ? Number(m[1]) / Number(m[2]) : undefined
  const n = parseFloat(text)
  return Number.isFinite(n) ? n : undefined
}

export const speedText = (s: Sheet) => {
  const parts: string[] = []
  if (s.speed.walk) parts.push(`${s.speed.walk} ft.`)
  for (const m of SPEED_MODES) if (m !== 'walk' && s.speed[m]) parts.push(`${m} ${s.speed[m]} ft.${m === 'fly' && s.speed.hover ? ' (hover)' : ''}`)
  return parts.join(', ') || '0 ft.'
}

// ---------- from the library ----------

const clean = (s: unknown) => String(s ?? '').replace(/\s*\r?\n\s*/g, ' ').trim()
/**
 * The text of a trait or an action. Lines wrapped in the source are joined, but paragraphs and list items keep their line
 * (a spell list: "- **At Will:** Command, Detect Magic"), so the sheet can show them as a list.
 */
export function featureText(s: unknown): string {
  const out: string[] = []
  let blank = false
  for (const raw of String(s ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/\s+/g, ' ').trim()
    if (!line) { blank = true; continue }
    const item = /^[-*•]\s/.test(line)
    if (out.length && !item && !blank) out[out.length - 1] += ` ${line}`
    else out.push(item ? `- ${line.replace(/^[-*•]\s+/, '')}` : line)
    blank = false
  }
  return out.join('\n')
}
/** The 2024 attacks of the library leave out "Hit:" before the damage ("reach 10 ft. 13 (1d10 + 8) Slashing damage"); it is put back. */
export const hitFix = (text: string) => text.replace(/^((?:Melee|Ranged|Melee or Ranged) Attack Roll: [+\-−]?\d+, [^.]*?(?:ft|feet)\.)\s+(?=\d+ \()/, '$1 Hit: ')
const named = (list: any[]) => (list ?? []).map((x) => String(x.name ?? x).toLowerCase()).join(', ')
const resist = (r: any, key: string) => r?.[`${key}_display`] || named(r?.[key])

function usageOf(a: any): Usage | undefined {
  const u = a?.usage_limits
  if (!u) return undefined
  if (u.type === 'RECHARGE_ON_ROLL') return { type: 'recharge', min: Number(u.param) || 6 }
  if (u.type === 'PER_DAY') return { type: 'perDay', times: Number(u.param) || 1 }
  if (u.type === 'RECHARGE_AFTER_REST') return { type: 'rest' }
  return undefined
}

function featuresOf(list: any[], type: string): Feature[] {
  return (list ?? [])
    .filter((a) => a.action_type === type)
    .sort((a, b) => (a.order_in_statblock ?? 0) - (b.order_in_statblock ?? 0))
    .map((a) => {
      const text = featureText(a.desc)
      const f: Feature = { name: clean(a.name), text: Array.isArray(a.attacks) && a.attacks.length ? hitFix(text) : text }
      const usage = usageOf(a)
      if (usage) f.usage = usage
      if (type === 'LEGENDARY_ACTION' && a.legendary_action_cost > 1) f.cost = Number(a.legendary_action_cost)
      return f
    })
}

/** An Open5e creature as a sheet. Action text comes from `desc`, as in the library mapping (the structured attack data has mistakes). */
export function sheetFromCreature(e: LibraryEntry): Sheet {
  const d = e.data ?? {}
  const s = emptySheet(d.ruleset === '5e-2024' ? '5e-2024' : '5e')
  s.name = e.name
  s.size = String(d.size?.name ?? '')
  s.type = String(d.type?.name ?? '').toLowerCase()
  s.alignment = String(d.alignment ?? '')
  for (const [short, long] of [['str', 'strength'], ['dex', 'dexterity'], ['con', 'constitution'], ['int', 'intelligence'], ['wis', 'wisdom'], ['cha', 'charisma']] as const) {
    const v = Number(d.ability_scores?.[long])
    if (Number.isFinite(v)) s.abilities[short] = v
  }
  s.ac = { value: Number(d.armor_class) || 10, note: String(d.armor_detail ?? '') }
  s.hp = { max: Number(d.hit_points) || 1, formula: String(d.hit_dice ?? '') }
  // speed_all pads every mode with a derived value; speed holds only what is printed
  s.speed = {}
  for (const m of SPEED_MODES) { const v = Number(d.speed?.[m]) || 0; if (v) s.speed[m] = v }
  if (!Object.keys(s.speed).length) s.speed.walk = 0
  if (d.speed_all?.hover && s.speed.fly) s.speed.hover = true
  for (const [short, long] of [['str', 'strength'], ['dex', 'dexterity'], ['con', 'constitution'], ['int', 'intelligence'], ['wis', 'wisdom'], ['cha', 'charisma']] as const) {
    if (d.saving_throws?.[long] != null) s.saves[short] = Number(d.saving_throws[long])
  }
  for (const [k, v] of Object.entries(d.skill_bonuses ?? {})) s.skills[k.replace(/_/g, ' ')] = Number(v)
  if (d.initiative_bonus != null) s.initiative = Number(d.initiative_bonus)
  for (const k of SENSES) { const v = Number(d[`${k}_range`]); if (v) s.senses[k] = v }
  if (d.passive_perception != null) s.passivePerception = Number(d.passive_perception)
  const r = d.resistances_and_immunities
  s.vulnerabilities = resist(r, 'damage_vulnerabilities')
  s.resistances = resist(r, 'damage_resistances')
  s.immunities = resist(r, 'damage_immunities')
  s.conditionImmunities = resist(r, 'condition_immunities')
  s.languages = String(d.languages?.as_string ?? '')
  const cr = Number(d.challenge_rating)
  if (Number.isFinite(cr)) s.cr = cr
  if (d.experience_points != null) s.xp = Number(d.experience_points)
  s.features.traits = (d.traits ?? []).map((t: any) => ({ name: clean(t.name), text: featureText(t.desc) }))
  const habitat = (Array.isArray(d.environments) ? d.environments : []).map((x: any) => clean(x?.name ?? x)).filter(Boolean)
  if (habitat.length) s.habitat = habitat.join(', ')
  const acts = d.actions ?? []
  s.features.actions = featuresOf(acts, 'ACTION')
  s.features.bonus = featuresOf(acts, 'BONUS_ACTION')
  s.features.reactions = featuresOf(acts, 'REACTION')
  s.features.legendary = featuresOf(acts, 'LEGENDARY_ACTION')
  return s
}

// ---------- from the old string-based stat block data ----------

const num = (text: string | undefined) => {
  const m = /-?\d+/.exec(String(text ?? '').replace('−', '-'))
  return m ? Number(m[0]) : undefined
}
const bonus = (text: string) => num(text.replace(/^[^+\-−\d]*/, ''))

function parseSpeed(text: string): Sheet['speed'] {
  const out: Sheet['speed'] = {}
  for (const part of text.split(/[,;]/)) {
    const m = /^\s*(?:(burrow|climb|crawl|fly|swim|walk)\s+)?(\d+)/i.exec(part)
    if (m) out[(m[1]?.toLowerCase() as SpeedMode) ?? 'walk'] = Number(m[2])
    if (/hover/i.test(part)) out.hover = true
  }
  return out
}

function parseFeatures(text: string | undefined): Feature[] {
  const out: Feature[] = []
  for (const line of String(text ?? '').split('\n')) {
    const t = line.trim()
    if (!t) continue
    // a list item (a spell list) belongs to the entry above it
    if (t.startsWith('- ') && out.length) { out[out.length - 1].text += `\n${t}`; continue }
    const m = /^\*\*\*(.+?)\*\*\*\s*(.*)$/.exec(t)
    if (!m) { out.push({ name: t.replace(/\*/g, ''), text: '' }); continue }
    let name = m[1].trim().replace(/\.$/, '')
    const f: Feature = { name, text: m[2].trim() }
    const recharge = /\(Recharge (\d)/i.exec(name)
    const perDay = /\((\d+)\s*\/\s*Day/i.exec(name)
    const cost = /\(Costs (\d+) Actions?\)/i.exec(name)
    if (recharge) f.usage = { type: 'recharge', min: Number(recharge[1]) }
    else if (perDay) f.usage = { type: 'perDay', times: Number(perDay[1]) }
    else if (/\(Recharges after/i.test(name)) f.usage = { type: 'rest' }
    if (cost) f.cost = Number(cost[1])
    name = name.replace(/\s*\((Recharge[^)]*|\d+\s*\/\s*Day[^)]*|Recharges after[^)]*|Costs \d+ Actions?)\)/i, '').trim()
    f.name = name
    out.push(f)
  }
  return out
}

/** Reads the string fields of a monster stat block into a sheet. Anything unreadable falls back to the sheet's default. */
export function sheetFromLegacy(data: Record<string, string>, templateId = '5e-monster'): Sheet {
  const s = emptySheet(templateId === '5e-monster-2024' ? '5e-2024' : '5e')
  s.name = data.name ?? ''
  const [head, ...rest] = String(data.type ?? '').split(',')
  const words = head.trim().split(/\s+/)
  const sizes = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan']
  if (sizes.includes(words[0]?.toLowerCase())) { s.size = words[0]; s.type = words.slice(1).join(' ').toLowerCase() } else s.type = head.trim().toLowerCase()
  s.alignment = rest.join(',').trim()
  for (const a of ABILITIES) { const v = num(data[a]); if (v != null) s.abilities[a] = v }
  const ac = /^\s*(\d+)\s*(?:\((.*)\))?/.exec(data.ac ?? '')
  if (ac) s.ac = { value: Number(ac[1]), note: ac[2] ?? '' }
  const hp = /^\s*(\d+)\s*(?:\((.*)\))?/.exec(data.hp ?? '')
  if (hp) s.hp = { max: Number(hp[1]), formula: hp[2] ?? '' }
  if (data.speed) s.speed = parseSpeed(data.speed)
  for (const part of String(data.saves ?? '').split(',')) {
    const m = /^\s*(str|dex|con|int|wis|cha)\w*\s+([+\-−]?\d+)/i.exec(part)
    if (m) s.saves[m[1].toLowerCase() as Ability] = bonus(m[2])!
  }
  for (const a of ABILITIES) { const v = data[`${a}_save`]; if (v) { const n = bonus(v); if (n != null) s.saves[a] = n } }
  for (const part of String(data.skills ?? '').split(',')) {
    const m = /^\s*([A-Za-z' ]+?)\s+([+\-−]\d+)/.exec(part)
    if (m) s.skills[m[1].toLowerCase()] = bonus(m[2])!
  }
  const init = bonus(String(data.init ?? '').split('(')[0])
  if (init != null && data.init) s.initiative = init
  for (const part of String(data.senses ?? '').split(',')) {
    const m = /^\s*(blindsight|darkvision|tremorsense|truesight)\s+(\d+)/i.exec(part)
    if (m) s.senses[m[1].toLowerCase() as Sense] = Number(m[2])
    const p = /passive Perception\s+(\d+)/i.exec(part)
    if (p) s.passivePerception = Number(p[1])
  }
  s.vulnerabilities = data.vuln ?? ''
  s.resistances = data.resist ?? ''
  s.immunities = data.immune ?? ''
  s.conditionImmunities = data.condImmune ?? ''
  s.languages = data.languages ?? ''
  const cr = crFromText(data.cr ?? '')
  if (cr != null) s.cr = cr
  const xp = /([\d,]+)\s*XP|XP\s*([\d,]+)/i.exec(data.cr ?? '')
  if (xp) s.xp = Number((xp[1] ?? xp[2]).replace(/,/g, ''))
  s.features = { traits: parseFeatures(data.traits), actions: parseFeatures(data.actions), bonus: parseFeatures(data.bonus), reactions: parseFeatures(data.reactions), legendary: parseFeatures(data.legendary) }
  return s
}

// ---------- rolls found in feature text ----------

export interface FeatureRolls {
  attack: number | null; damage: { expr: string; type: string }[]; save: { ability: string; dc: number } | null
  /** damage some hits add, rolled on their own: "Sneak Attack: 3d6", and the damage with "Raging: +2" added */
  extra: { name: string; expr: string; type: string }[]
}

/** The attack bonus, damage dice and saving throw written into a feature's text ("+4 to hit", "7 (2d4 + 2) piercing damage", "DC 13 Dexterity saving throw"). */
export function rollsIn(text: string): FeatureRolls {
  const hit = /([+\-−]\d+)\s+to hit/i.exec(text)
  const damage = [...text.matchAll(/\((\d+d\d+(?:\s*[+\-−]\s*\d+)?)\)\s*([a-z]+)?\s*damage/gi)].map((m) => ({ expr: m[1].replace(/\s+/g, '').replace('−', '-'), type: m[2] ?? '' }))
  const save = /DC\s*(\d+)\s*(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s*saving throw/i.exec(text)
  const extra: FeatureRolls['extra'] = []
  const rage = /Raging: \+(\d+) damage/.exec(text)
  if (rage && damage[0]) {
    const m = /^(\d+d\d+)([+-]\d+)?$/.exec(damage[0].expr)
    if (m) { const n = Number(m[2] ?? 0) + Number(rage[1]); extra.push({ name: 'Raging', expr: `${m[1]}${n ? (n > 0 ? `+${n}` : n) : ''}`, type: damage[0].type }) }
  }
  const sneak = /Sneak Attack: (\d+d6)/.exec(text)
  if (sneak) extra.push({ name: 'Sneak Attack', expr: sneak[1], type: damage[0]?.type ?? '' })
  return { attack: hit ? Number(hit[1].replace('−', '-')) : null, damage, save: save ? { ability: save[2], dc: Number(save[1]) } : null, extra }
}

/** The same path patch the server applies (`hp.max`, `abilities.str`; null removes), so the screen can follow an edit before it is saved. */
export function patchSheetLocal(sheet: Sheet, patch: Record<string, unknown>): Sheet {
  const next: any = structuredClone(sheet)
  for (const [path, value] of Object.entries(patch)) {
    const keys = path.split('.')
    let at = next
    for (const k of keys.slice(0, -1)) { if (!at[k] || typeof at[k] !== 'object') at[k] = {}; at = at[k] }
    const last = keys[keys.length - 1]
    if (value === null) delete at[last]; else at[last] = value
  }
  return next
}
