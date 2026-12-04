import { characterLevel, type Sheet } from './sheet'

// Casting a spell from a character sheet: which slots it can be cast with (its own level or higher, or a Pact Magic slot),
// what spending one changes, and how much damage it does at that level: cantrips grow at character levels 5, 11 and 17,
// and many spells add dice for every slot level above their own. Pure functions.

export interface CastChoice {
  /** the slot level spent, or 'pact' for a warlock's Pact Magic slot */
  slot: number | 'pact'
  /** the level the spell is cast at */
  level: number
  left: number
}

/** The slots a spell of this level can be cast with, lowest first: every slot level at or above it that the sheet has, and Pact Magic. */
export function castChoices(s: Sheet, spellLevel: number): CastChoice[] {
  if (spellLevel <= 0) return []
  const out: CastChoice[] = []
  ;(s.spellcasting?.slots ?? []).forEach((x, i) => { if (i + 1 >= spellLevel && x.total > 0) out.push({ slot: i + 1, level: i + 1, left: Math.max(0, x.total - x.used) }) })
  const p = s.spellcasting?.pact
  if (p && p.total > 0 && p.level >= spellLevel) out.push({ slot: 'pact', level: p.level, left: Math.max(0, p.total - p.used) })
  return out
}

/** The patch that spends the slot. Null when none of that kind is left. */
export function castPatch(s: Sheet, c: Pick<CastChoice, 'slot'>): Record<string, unknown> | null {
  const sc = s.spellcasting
  if (!sc) return null
  if (c.slot === 'pact') {
    if (!sc.pact || sc.pact.used >= sc.pact.total) return null
    return { 'spellcasting.pact': { ...sc.pact, used: sc.pact.used + 1 } }
  }
  const i = c.slot - 1
  const x = sc.slots[i]
  if (!x || x.used >= x.total) return null
  return { 'spellcasting.slots': sc.slots.map((y, j) => (j === i ? { ...y, used: y.used + 1 } : y)) }
}

/** How many times a cantrip's dice are rolled at a character level: once, twice from 5, three times from 11, four from 17. */
export const cantripDice = (level: number) => 1 + [5, 11, 17].filter((l) => level >= l).length

export interface SpellDamage { dice: string; type: string }

/**
 * The damage of a spell cast at a level, from its library entry: the dice the entry gives for that level when it lists them
 * (`casting_options`), else the dice of its text with what "increases by 1d6 for each slot level above 1st" adds, and a cantrip's
 * dice times `cantripDice`. Null when the spell does no damage the text says in dice.
 */
export function spellDamage(data: Record<string, any> | undefined, castLevel: number, charLevel: number): SpellDamage | null {
  if (!data) return null
  const level = Number(data.level ?? 0)
  const type = String((Array.isArray(data.damage_types) ? data.damage_types[0] : '') ?? '').toLowerCase()
  // the entry's own table of dice by slot level or character level
  const options: any[] = Array.isArray(data.casting_options) ? data.casting_options : []
  const want = level === 0 ? [17, 11, 5].find((l) => charLevel >= l) : castLevel > level ? castLevel : null
  if (want != null) {
    const o = options.find((x) => x?.type === (level === 0 ? `player_level_${want}` : `slot_level_${want}`))
    if (o?.damage_roll) return { dice: String(o.damage_roll), type: type || typeIn(String(data.desc ?? '')) }
  }
  const desc = String(data.desc ?? '')
  const base = String(data.damage_roll ?? '') || /(\d+d\d+(?:\s*\+\s*\d+)?)\s+(?:[a-z]+\s+)?damage/i.exec(desc)?.[1] || ''
  const m = /^(\d+)d(\d+)(.*)$/.exec(base.replace(/\s+/g, ''))
  if (!m) return null
  let count = Number(m[1])
  const sides = Number(m[2])
  if (level === 0) count *= cantripDice(charLevel)
  else if (castLevel > level) {
    const up = /increases by (\d+)d(\d+) for each (?:spell )?slot level above/i.exec(String(data.higher_level ?? '') + ' ' + desc)
    if (up && Number(up[2]) === sides) count += Number(up[1]) * (castLevel - level)
  }
  return { dice: `${count}d${sides}${m[3] ?? ''}`, type: type || typeIn(desc) }
}

const TYPES = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder']
const typeIn = (text: string) => TYPES.find((t) => new RegExp(`\\d+d\\d+(?:\\s*\\+\\s*\\d+)?\\s+${t}\\s+damage`, 'i').test(text)) ?? ''

/** The character level a cantrip counts with. */
export const casterLevel = (s: Sheet) => Math.max(1, characterLevel(s))
