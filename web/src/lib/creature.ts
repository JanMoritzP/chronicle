import type { LibraryEntry } from '../types'
import { abilityMod, profBonus, sheetFromCreature, sheetOf, signed, type Sheet } from './sheet'

// Building a creature from the library: a whole creature as a sheet, and an action written from a weapon of the library
// with the creature's own numbers. Pure functions.

/** A creature of the library as a sheet: Open5e creatures are converted, homebrew ones bring their sheet. Null for anything else. */
export function creatureSheet(e: LibraryEntry): Sheet | null {
  if (e.category !== 'creature') return null
  if (e.homebrew) {
    const s = sheetOf({ sheet: e.data?.sheet })
    return s && s.kind !== 'character' ? { ...s, name: s.name || e.name } : null
  }
  return sheetFromCreature(e)
}

const avg = (dice: string, mod: number) => {
  const m = /^(\d+)d(\d+)$/.exec(dice.replace(/\s/g, ''))
  return m ? Math.max(1, Math.floor(Number(m[1]) * (Number(m[2]) + 1) / 2) + mod) : null
}
const withMod = (dice: string, mod: number) => (mod ? `${dice} ${mod > 0 ? '+' : '−'} ${Math.abs(mod)}` : dice)

/**
 * The action of a weapon from the library, in the stat block wording of the creature's rules: to hit and damage from its Strength,
 * or Dexterity for a ranged or finesse weapon, and its proficiency bonus. Null when the entry is not a weapon.
 */
export function weaponAction(sheet: Sheet, item: any): { name: string; text: string } | null {
  const w = item?.weapon
  const dice = String(w?.damage_dice ?? '').trim()
  if (!w || !/^\d+d\d+$/.test(dice.replace(/\s/g, ''))) return null
  const props = (Array.isArray(w.properties) ? w.properties : []).map((p: any) => ({ name: String(p?.property?.name ?? '').toLowerCase(), detail: String(p?.detail ?? '') }))
  const has = (n: string) => props.find((p: { name: string }) => p.name === n)
  const range = /(\d+)\s*\/\s*(\d+)/.exec((has('ammunition') ?? has('thrown'))?.detail ?? '')
  const ranged = !!has('ammunition')
  const thrown = !!has('thrown') && !ranged
  const str = abilityMod(sheet.abilities.str), dex = abilityMod(sheet.abilities.dex)
  const mod = ranged ? dex : has('finesse') ? Math.max(str, dex) : str
  const pb = profBonus(sheet.cr ?? 0)
  const type = String(w.damage_type?.name ?? '').trim()
  const modern = sheet.ruleset === '5e-2024'
  const kind = modern ? (ranged ? 'Ranged Attack Roll' : thrown ? 'Melee or Ranged Attack Roll' : 'Melee Attack Roll') : (ranged ? 'Ranged Weapon Attack' : thrown ? 'Melee or Ranged Weapon Attack' : 'Melee Weapon Attack')
  const reach = `reach ${has('reach') ? 10 : 5} ft.`
  const where = ranged ? (range ? `range ${range[1]}/${range[2]} ft.` : 'range 80/320 ft.') : thrown && range ? `${reach} or range ${range[1]}/${range[2]} ft.` : reach
  const damageText = (d: string) => `${avg(d, mod)} (${withMod(d, mod)}) ${modern ? type : type.toLowerCase()} damage`
  const versatile = /^\d+d\d+$/.test((has('versatile')?.detail ?? '').replace(/\s/g, '')) ? has('versatile')!.detail.replace(/\s/g, '') : ''
  const two = versatile ? `, or ${damageText(versatile)} if used with two hands` : ''
  const text = modern
    ? `${kind}: ${signed(pb + mod)}, ${where} Hit: ${damageText(dice)}${two}.`
    : `${kind}: ${signed(pb + mod)} to hit, ${where}, one target. Hit: ${damageText(dice)}${two}.`
  return { name: String(item.name ?? w.name ?? 'Weapon').trim(), text }
}

/** The usual opening of legendary actions, which the stat block prints and the library data leaves out. */
export function legendaryIntro(sheet: Sheet): string {
  const name = sheet.name.trim() ? `the ${sheet.name.trim().toLowerCase()}` : 'the creature'
  const uses = sheet.legendaryUses ?? 3
  return sheet.ruleset === '5e-2024'
    ? `Legendary Action Uses: ${uses}. Immediately after another creature's turn, ${name} can expend a use to take one of the following actions. ${upper(name)} regains all expended uses at the start of each of its turns.`
    : `${upper(name)} can take ${uses} legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. ${upper(name)} regains spent legendary actions at the start of its turn.`
}
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
