import type { Rng } from './dice.js'
import type { Sheet } from './sheet.js'

// The 5th edition rules the table can apply for the GM (each one is switched on separately, see `automation` in the table settings):
// damage types with resistance, concentration, death saves and rests. Pure functions over a sheet, tested without a server.

/** Pathfinder 2e's damage types, for a Pathfinder world without a pack of its own. */
export const DAMAGE_TYPES_PF2E = ['acid', 'bludgeoning', 'cold', 'electricity', 'fire', 'force', 'mental', 'piercing', 'poison', 'slashing', 'sonic', 'spirit', 'vitality', 'void'] as const
export const DAMAGE_TYPES = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'] as const

/**
 * The damage types an unconditional entry of a list names ("fire, cold; poison"). An entry with a condition ("slashing from nonmagical
 * attacks") is left out: the table cannot tell whether a weapon is magical, so the GM adjusts those by hand.
 */
export function typesIn(list: string | undefined, types: readonly string[] = DAMAGE_TYPES): Set<string> {
  const out = new Set<string>()
  for (const part of (list ?? '').toLowerCase().split(/[;,]/)) {
    if (/\b(from|nonmagical|non-magical|that aren|except|unless|while)\b/.test(part)) continue
    for (const t of types) if (new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(part)) out.add(t)
  }
  return out
}

export type Effect = 'immune' | 'resistant' | 'vulnerable' | null

/** Damage after resistance (halved, rounded down), vulnerability (doubled) or immunity. Resistance and vulnerability to the same type cancel out. */
export function adjustDamage(amount: number, type: string | undefined, s: Pick<Sheet, 'resistances' | 'vulnerabilities' | 'immunities'> | undefined, types: readonly string[] = DAMAGE_TYPES): { amount: number; effect: Effect } {
  const t = (type ?? '').trim().toLowerCase()
  if (!s || !t || amount <= 0) return { amount, effect: null }
  if (typesIn(s.immunities, types).has(t)) return { amount: 0, effect: 'immune' }
  const res = typesIn(s.resistances, types).has(t), vul = typesIn(s.vulnerabilities, types).has(t)
  if (res && !vul) return { amount: Math.floor(amount / 2), effect: 'resistant' }
  if (vul && !res) return { amount: amount * 2, effect: 'vulnerable' }
  return { amount, effect: null }
}

/** The difficulty of the Constitution save that keeps a spell going after damage: half the damage, at least 10. */
export const concentrationDc = (damage: number) => Math.max(10, Math.floor(damage / 2))

export const modOf = (score: number) => Math.floor((score - 10) / 2)

export type DeathOutcome = 'success' | 'failure' | 'critical failure' | 'revived' | 'stable' | 'dead'

/** One death saving throw from the d20 that was rolled. A natural 20 brings the character back with 1 hit point, a natural 1 counts as two failures. */
export function deathSave(d20: number, saves: { ok: number; fail: number } = { ok: 0, fail: 0 }): { saves: { ok: number; fail: number }; outcome: DeathOutcome } {
  if (d20 === 20) return { saves: { ok: 0, fail: 0 }, outcome: 'revived' }
  let { ok, fail } = saves
  let outcome: DeathOutcome
  if (d20 === 1) { fail += 2; outcome = 'critical failure' } else if (d20 >= 10) { ok += 1; outcome = 'success' } else { fail += 1; outcome = 'failure' }
  ok = Math.min(3, ok); fail = Math.min(3, fail)
  if (fail >= 3) outcome = 'dead'
  else if (ok >= 3) outcome = 'stable'
  return { saves: { ok, fail }, outcome }
}

/** Spends hit dice on a short rest: largest dice first, each heals its roll plus the Constitution modifier (at least 0). */
export function shortRest(sheet: Sheet, spend: number, rng: Rng): { sheet: Sheet; healed: number; spent: number; lines: string[] } {
  const next = structuredClone(sheet)
  const dice = [...(next.hitDice ?? [])].sort((a, b) => b.sides - a.sides)
  const con = modOf(next.abilities.con)
  let healed = 0, spent = 0
  for (let i = 0; i < spend; i++) {
    const d = dice.find((x) => x.used < x.total)
    if (!d) break
    d.used += 1
    spent += 1
    healed += Math.max(0, rng(d.sides) + con)
  }
  if (spent) {
    const cur = next.hp.current ?? next.hp.max
    next.hp.current = next.hp.max > 0 ? Math.min(next.hp.max, cur + healed) : cur + healed
    healed = next.hp.current - cur
  }
  let features = 0
  for (const group of Object.values(next.features)) for (const f of group) if (f.usage?.type === 'rest' && (f.used ?? 0) > 0) { f.used = 0; features++ }
  // a warlock's Pact Magic slots come back on a short rest
  const pact = next.spellcasting?.pact
  const pactBack = pact?.used ?? 0
  if (pact) pact.used = 0
  const lines = [`takes a short rest`]
  if (spent) lines.push(`spends ${spent} hit ${spent === 1 ? 'die' : 'dice'} and heals ${healed}`)
  if (pactBack) lines.push(`${pactBack} Pact Magic ${pactBack === 1 ? 'slot is' : 'slots are'} back`)
  if (features) lines.push(`${features} ${features === 1 ? 'feature is' : 'features are'} ready again`)
  return { sheet: next, healed, spent, lines }
}

/** A long rest: full hit points, all spell slots and uses back, half the hit dice (at least one; all of them by the 2024 rules), death saves cleared. */
export function longRest(sheet: Sheet): { sheet: Sheet; lines: string[] } {
  const next = structuredClone(sheet)
  next.hp.current = next.hp.max
  next.hp.temp = 0
  if (next.deathSaves) next.deathSaves = { ok: 0, fail: 0 }
  let slots = 0
  if (next.spellcasting) for (const s of next.spellcasting.slots) { slots += s.used; s.used = 0 }
  if (next.spellcasting?.pact) { slots += next.spellcasting.pact.used; next.spellcasting.pact.used = 0 }
  const dice = next.hitDice ?? []
  const all = dice.reduce((n, d) => n + d.total, 0)
  let back = next.ruleset === '5e-2024' ? all : Math.max(1, Math.floor(all / 2))
  const regained = dice.length ? back : 0
  for (const d of [...dice].sort((a, b) => b.sides - a.sides)) { const give = Math.min(back, d.used); d.used -= give; back -= give }
  let features = 0
  for (const group of Object.values(next.features)) for (const f of group) if ((f.usage?.type === 'rest' || f.usage?.type === 'perDay') && (f.used ?? 0) > 0) { f.used = 0; features++ }
  const lines = ['takes a long rest and is at full hit points']
  if (slots) lines.push(`${slots} spell ${slots === 1 ? 'slot is' : 'slots are'} back`)
  if (features) lines.push(`${features} ${features === 1 ? 'feature is' : 'features are'} ready again`)
  if (regained) lines.push('hit dice recovered')
  return { sheet: next, lines }
}

/** Proficiency bonus from the total level of a character (1 to 4: +2, 5 to 8: +3, and so on). */
export const proficiencyOf = (sheet: Pick<Sheet, 'classes'>) => 2 + Math.floor((Math.max(1, (sheet.classes ?? []).reduce((n, c) => n + c.level, 0)) - 1) / 4)

/** A saving throw bonus: the sheet's own number when it has one, else the ability modifier plus proficiency for a character. No sheet means +0. */
export function saveBonusOf(sheet: Sheet | undefined, ability: 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha'): number {
  if (!sheet) return 0
  const own = sheet.saves[ability]
  if (own != null) return own
  if (sheet.kind !== 'character') return modOf(sheet.abilities[ability])
  // what equipped items add to every save (a cloak of protection), as on the sheet, and a paladin's Aura of Protection from level 6
  const items = (sheet.inventory ?? []).filter((i) => i.equipped).reduce((n, i) => n + (i.saveBonus ?? 0), 0)
  const paladin = (sheet.classes ?? []).filter((c) => c.name.trim().toLowerCase() === 'paladin').reduce((n, c) => n + c.level, 0)
  const aura = paladin >= 6 ? Math.max(1, modOf(sheet.abilities.cha)) : 0
  return modOf(sheet.abilities[ability]) + (sheet.profs?.saves.includes(ability) ? proficiencyOf(sheet) : 0) + items + aura
}

// ---------- exhaustion ----------

/** The level of exhaustion in a token's conditions ("Exhaustion 3"; "Exhaustion" alone is level 1), 0 without. */
export function exhaustionOf(conditions: unknown): number {
  if (!Array.isArray(conditions)) return 0
  for (const c of conditions) { const m = /^Exhaustion(?:\s+(\d+))?$/.exec(String(c)); if (m) return Math.min(6, Math.max(1, Number(m[1] ?? 1))) }
  return 0
}

/**
 * What exhaustion does to the d20 rolls the table makes: by the 2024 rules 2 less for every level; by the 2014 rules
 * disadvantage on attack rolls and saving throws from level 3 (checks have it from level 1, but the table rolls no checks).
 */
export function exhaustionRoll(level: number, system: string): { minus: number; disadvantage: boolean } {
  if (level <= 0 || system === 'pf2e') return { minus: 0, disadvantage: false }
  return system === '5e-2024' ? { minus: 2 * level, disadvantage: false } : { minus: 0, disadvantage: level >= 3 }
}

/** The condition after a long rest: one level less, gone after level 1. */
/** Armor by name and its kind, as the sheet reads it from equipped items (web/src/lib/sheet.ts `ARMOR`). */
const HEAVY = ['chain mail', 'ring mail', 'splint', 'plate']
const ANY_ARMOR = [...HEAVY, 'studded leather', 'half plate', 'chain shirt', 'scale mail', 'breastplate', 'padded', 'leather', 'hide']
type SpeedSheet = { kind?: string; ruleset?: string; speed?: { walk?: number }; classes?: { name: string; level: number }[]; inventory?: { name: string; equipped?: boolean }[] }
/**
 * A character's walking speed with what its class adds, as on the sheet (`speedBonus` in web/src/lib/sheet.ts): a monk's
 * Unarmored Movement without armor or shield, a barbarian's Fast Movement (5) and a 2024 ranger's Roving (6) out of heavy armor.
 */
export function walkSpeedOf(sheet: SpeedSheet | undefined): number {
  const walk = Number(sheet?.speed?.walk) || 0
  if (!sheet || sheet.kind !== 'character' || sheet.ruleset === 'pf2e') return walk
  const on = (sheet.inventory ?? []).filter((i) => i.equipped).map((i) => i.name.toLowerCase()).filter((n) => !/\b(pouch|bag|case|gloves|boots|cap|hat|tools?|kit)\b/.test(n))
  const wears = (list: string[]) => on.some((n) => list.some((a) => new RegExp(`\\b${a}\\b`).test(n)))
  const armor = wears(ANY_ARMOR), heavy = wears(HEAVY), shield = on.some((n) => /\bshield\b/.test(n))
  const lvl = (name: string) => (sheet.classes ?? []).filter((c) => c.name.trim().toLowerCase() === name).reduce((n, c) => n + c.level, 0)
  let add = 0
  const monk = lvl('monk')
  if (monk >= 2 && !armor && !shield) add += [2, 6, 10, 14, 18].filter((l) => monk >= l).length * 5 + 5
  if (lvl('barbarian') >= 5 && !heavy) add += 10
  if (sheet.ruleset === '5e-2024' && lvl('ranger') >= 6 && !heavy) add += 10
  return walk + add
}
export const exhaustionAfterRest = (level: number) => (level <= 1 ? null : `Exhaustion ${level - 1}`)

// ---------- opportunity attacks ----------

export interface Placed { id: string; x: number; y: number; /** height, in pixels like x and y */ z?: number }

/** The ones among `others` that stood next to a creature before it moved and no longer do after (next to: within a cell, corners count). */
export function leftReach(before: Placed, after: Placed, others: Placed[], gridSize: number): string[] {
  // height is one more direction: a creature flying two cells up is out of reach of one on the ground
  const near = (a: Placed, b: Placed) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs((a.z ?? 0) - (b.z ?? 0))) / gridSize <= 1.05
  return others.filter((o) => o.id !== before.id && near(before, o) && !near(after, o)).map((o) => o.id)
}

export interface ParsedAttack { label: string; bonus: number; damage: { expr: string; type?: string }[] }

/** The first melee attack written in a creature's actions ("+5 to hit ... 8 (1d8 + 4) slashing damage"), or the first attack of any kind. */
export function firstAttack(sheet: Pick<Sheet, 'features'>): ParsedAttack | null {
  const tries = sheet.features.actions.map((f) => ({ f, hit: /([+\-−]\d+)\s+to hit/i.exec(f.text) })).filter((x) => x.hit)
  const pick = tries.find((x) => /melee/i.test(x.f.text)) ?? tries[0]
  if (!pick) return null
  const damage = [...pick.f.text.matchAll(/\((\d+d\d+(?:\s*[+\-−]\s*\d+)?)\)\s*([a-z]+)?\s*damage/gi)].map((m) => ({ expr: m[1].replace(/\s+/g, '').replace('−', '-'), ...(m[2] ? { type: m[2].toLowerCase() } : {}) }))
  return { label: pick.f.name, bonus: Number(pick.hit![1].replace('−', '-')), damage }
}
