import { abilityMod, acFromGear, FEATURE_GROUPS, isCharacter, proficiency, signed, spellAbilityMod, type AttackData, type Feature, type Sheet } from './sheet'
import { allSlots, pactSlots, slotsFor } from './levelup'

// What a 5e character's sheet works out from its own numbers after every change, so nothing written on it goes stale as the
// character levels up or its scores change: the text of its weapon attacks, its armor class when it follows the armor it wears,
// and (once) Pact Magic slots split from the other slots.

const DAMAGE_TYPES = new Set(['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'])

/** The ability modifier an attack uses. */
export function attackAbilityMod(s: Sheet, a: AttackData): number {
  const m = (k: 'str' | 'dex') => abilityMod(s.abilities[k])
  if (a.ability === 'finesse') return Math.max(m('str'), m('dex'))
  if (a.ability === 'spell') return spellAbilityMod(s) ?? 0
  return m(a.ability)
}

/** The attack bonus and the damage bonus of an attack, from the sheet as it is now. */
export function attackNumbers(s: Sheet, a: AttackData): { hit: number; damage: number } {
  const m = attackAbilityMod(s, a)
  return { hit: m + (a.prof === false ? 0 : proficiency(s)) + (a.magic ?? 0) + (a.toHit ?? 0), damage: m + (a.magic ?? 0) + (a.toDamage ?? 0) }
}

/**
 * The text of an attack in stat block wording, which the table reads its rolls from:
 * "Weapon attack: +5 to hit. Hit: 7 (1d8 + 3) slashing damage. Versatile (1d10)."
 */
export function attackText(s: Sheet, a: AttackData): string {
  const { hit, damage } = attackNumbers(s, a)
  const parts = (a.note ?? '').split(',').map((x) => x.trim()).filter(Boolean)
  const type = parts[0] && DAMAGE_TYPES.has(parts[0].toLowerCase()) ? parts.shift()!.toLowerCase() : ''
  const dice = /^(\d+)d(\d+)$/i.exec(a.damage.trim())
  const average = Math.max(1, (dice ? Math.floor((Number(dice[1]) * (Number(dice[2]) + 1)) / 2) : Number(a.damage) || 0) + damage)
  const expr = dice ? `${a.damage.trim()}${damage ? ` ${damage > 0 ? '+' : '−'} ${Math.abs(damage)}` : ''}` : ''
  const props = parts.length ? ` ${parts.join(', ').replace(/^./, (c) => c.toUpperCase())}.` : ''
  const mastery = a.mastery ? ` Mastery: ${a.mastery}${/^topple$/i.test(a.mastery) ? ` (DC ${8 + attackAbilityMod(s, a) + proficiency(s)} Constitution save or prone)` : ''}.` : ''
  return `Weapon attack: ${signed(hit)} to hit. Hit: ${average}${expr ? ` (${expr})` : ''}${type ? ` ${type}` : ''} damage.${props}${mastery}`
}

/** What the 2024 weapon mastery properties do, one line each. */
export const MASTERY_TEXT: Record<string, string> = {
  Cleave: 'Hit a creature with a melee attack: make one more attack against another creature within 5 feet of it, once a turn, without the ability modifier on its damage.',
  Graze: 'Miss with an attack: the target still takes damage equal to the ability modifier.',
  Nick: 'The extra attack of a light weapon is part of the Attack action, once a turn.',
  Push: 'Hit: push a Large or smaller creature up to 10 feet away.',
  Sap: 'Hit: the target has disadvantage on its next attack roll before your next turn.',
  Slow: 'Hit and deal damage: the target loses 10 feet of speed until the start of your next turn.',
  Topple: 'Hit: the target makes a Constitution save (DC 8 + the ability modifier + proficiency bonus) or falls prone.',
  Vex: 'Hit and deal damage: advantage on your next attack roll against the target before the end of your next turn.',
}

/** The weapon mastery properties of the 2024 weapons, by weapon name. */
export const WEAPON_MASTERY: Record<string, string> = {
  battleaxe: 'Topple', club: 'Slow', dagger: 'Nick', greatclub: 'Push', handaxe: 'Vex', javelin: 'Slow', 'light hammer': 'Nick', mace: 'Sap',
  quarterstaff: 'Topple', sickle: 'Nick', spear: 'Sap', dart: 'Vex', 'light crossbow': 'Slow', shortbow: 'Vex', sling: 'Slow', flail: 'Sap',
  glaive: 'Graze', greataxe: 'Cleave', greatsword: 'Graze', halberd: 'Cleave', lance: 'Topple', longsword: 'Sap', maul: 'Topple', morningstar: 'Sap',
  pike: 'Push', rapier: 'Vex', scimitar: 'Nick', shortsword: 'Vex', trident: 'Topple', warhammer: 'Push', 'war pick': 'Sap', whip: 'Slow',
  blowgun: 'Vex', 'hand crossbow': 'Vex', 'heavy crossbow': 'Push', longbow: 'Slow', musket: 'Slow', pistol: 'Vex',
}

export { acFromGear } from './sheet'

// the text the character builder wrote before attacks kept their numbers: "Weapon attack: +4 to hit. Hit: 1d8+2 damage (slashing, versatile (1d10))."
const OLD_TEXT = /^Weapon attack: ([+\-−]\d+) to hit\. Hit: (\d+d\d+|\d+)([+\-−]\d+)? damage(?: \((.*)\))?\.$/

/**
 * The numbers of an attack the builder wrote as plain text, worked out from the sheet the text was written for: the ability that
 * fits its bonus (at the sheet's proficiency bonus, or at +2 when it was never updated after level 1), and an Archery or Dueling
 * bonus on top. Null when the text was written by hand.
 */
export function attackFromText(f: Feature, s: Sheet): AttackData | null {
  const t = OLD_TEXT.exec(f.text.trim())
  if (!t) return null
  const hit = Number(t[1].replace('−', '-')), dmg = t[3] ? Number(t[3].replace('−', '-')) : 0, note = t[4] ?? ''
  const ability: AttackData['ability'] = /finesse/i.test(note) ? 'finesse' : /\brange\b/i.test(note) && !/thrown/i.test(note) ? 'dex' : 'str'
  const base: AttackData = { ability, damage: t[2], ...(note ? { note } : {}) }
  const m = attackAbilityMod(s, base)
  for (const pb of [proficiency(s), 2]) {
    const toHit = hit - pb - m, toDamage = dmg - m
    if ((toHit === 0 || toHit === 2) && (toDamage === 0 || toDamage === 2)) return { ...base, ...(toHit ? { toHit } : {}), ...(toDamage ? { toDamage } : {}) }
  }
  return null
}

/**
 * What a change to a character sheet brings along: the attack texts worked out again from the sheet after the change. An attack
 * whose text was changed by hand (it is no longer what the numbers before the change gave) keeps the words and loses its numbers,
 * so the player's text wins. A warlock whose Pact Magic slots were still counted among the other slots gets them apart.
 * Returns the extra fields for the patch, or an empty object.
 */
/** A monk's Martial Arts die at their monk level (2014: 1d4 to 1d10, 2024: 1d6 to 1d12), or null for a character who is no monk. */
export function martialArtsDie(s: Sheet): string | null {
  const l = (s.classes ?? []).filter((c) => c.name.trim().toLowerCase() === 'monk').reduce((n, c) => n + c.level, 0)
  if (l < 1) return null
  const dice = s.ruleset === '5e-2024' ? MA_2024 : MA_2014
  return dice[[5, 11, 17].filter((x) => l >= x).length]
}
const MA_2014 = ['1d4', '1d6', '1d8', '1d10'], MA_2024 = ['1d6', '1d8', '1d10', '1d12']

export function characterDerived(before: Sheet, after: Sheet): Record<string, unknown> {
  if (!isCharacter(after) || after.ruleset === 'pf2e') return {}
  const out: Record<string, unknown> = {}
  // armor class that follows the gear: worked out again whenever the armor, a shield, a score or the class changes
  if (after.ac.auto) {
    const ac = acFromGear(after)
    if (ac.value !== after.ac.value || ac.note !== after.ac.note) out.ac = { ...after.ac, ...ac }
  }
  for (const g of FEATURE_GROUPS) {
    const list = after.features[g] ?? []
    let changed = false
    const next = list.map((f) => {
      if (f.attack && f.text !== attackText(before, f.attack) && f.text !== attackText(after, f.attack)) {
        changed = true
        const { attack: _gone, ...rest } = f
        return rest
      }
      let a = f.attack ?? attackFromText(f, before)
      if (!a) return f
      // a monk's unarmed strike grows with Martial Arts (a die typed by hand that is not a Martial Arts die stays)
      const die = /^unarmed strike\b/i.test(f.name) ? martialArtsDie(after) : null
      if (die && a.damage !== die && [...MA_2014, ...MA_2024].includes(a.damage)) a = { ...a, damage: die }
      const text = attackText(after, a)
      if (f.attack === a && f.text === text) return f
      changed = true
      return { ...f, attack: a, text }
    })
    if (changed) out[`features.${g}`] = next
  }
  // Pact Magic slots used to be added to the other slots: split them once, when the slots are exactly what that gave
  const sc = after.spellcasting
  const classes = after.classes ?? []
  const warlock = classes.filter((c) => c.name.trim().toLowerCase() === 'warlock').reduce((n, c) => n + c.level, 0)
  if (sc && !sc.pact && warlock > 0) {
    const merged = allSlots(classes, after.ruleset) ?? []
    if (merged.length && JSON.stringify(merged) === JSON.stringify(sc.slots.map((x) => x.total))) {
      const pact = pactSlots(warlock)!
      const own = slotsFor(classes, after.ruleset) ?? []
      out['spellcasting.slots'] = own.map((total, i) => ({ total, used: Math.min(total, sc.slots[i]?.used ?? 0) }))
      out['spellcasting.pact'] = { level: pact.slotLevel, total: pact.count, used: 0 }
    }
  }
  return out
}
