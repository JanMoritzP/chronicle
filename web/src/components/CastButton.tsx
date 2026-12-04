import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { castChoices, casterLevel, castPatch, spellDamage, type CastChoice, type SpellDamage } from '../lib/casting'
import { spellAttack, type Sheet, type SpellEntry } from '../lib/sheet'
import type { SheetPatch } from './SheetView'

// Casting a spell from a sheet: Cast spends a slot (asking which when it can be cast at more than one level) and rolls the spell's
// attack and damage at that level when the library knows them; a cantrip rolls its damage, which grows with the character's level.

type Roll = (expr: string, label: string) => void

/** The library entry of a spell, fetched once per page view. */
const entries = new Map<string, Promise<Record<string, any> | undefined>>()
const entryOf = (key: string) => {
  if (!entries.has(key)) entries.set(key, api.libraryEntry(key).then((e) => e?.data as Record<string, any>).catch(() => undefined))
  return entries.get(key)!
}

export function CastButton({ sheet, spell, set, roll }: { sheet: Sheet; spell: SpellEntry; set?: (p: SheetPatch) => void; roll?: Roll }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [cantrip, setCantrip] = useState<SpellDamage | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const level = casterLevel(sheet)
  useEffect(() => {
    if (spell.level !== 0 || !spell.key || !roll) return
    let live = true
    entryOf(spell.key).then((d) => live && setCantrip(spellDamage(d, 0, level)))
    return () => { live = false }
  }, [spell.key, spell.level, level, !!roll])

  /** The attack (when the spell makes one) and the damage of the spell at a level. */
  const rollAt = async (at: number) => {
    if (!roll || !spell.key) return
    const d = await entryOf(spell.key)
    const hit = spellAttack(sheet)
    if (d?.attack_roll && hit != null) roll(`1d20${hit >= 0 ? '+' : '-'}${Math.abs(hit)}`, `${spell.name}, spell attack`)
    const dmg = spellDamage(d, at, level)
    if (dmg) roll(dmg.dice, `${spell.name}${spell.level ? ` at level ${at}` : ''}${dmg.type ? `, ${dmg.type} damage` : ', damage'}`)
  }

  if (spell.level === 0) {
    if (!cantrip) return null
    return <button className="btn sm" aria-label={`Roll ${spell.name}`} title={`${cantrip.dice}${cantrip.type ? ` ${cantrip.type}` : ''} damage at level ${level}`} onClick={() => rollAt(0)}>{cantrip.dice}</button>
  }
  if (!set) return null
  const choices = castChoices(sheet, spell.level)
  if (!choices.length) return null
  const ready = choices.filter((c) => c.left > 0)
  const cast = (c: CastChoice) => {
    setMenu(null)
    const p = castPatch(sheet, c)
    if (!p) return
    set(p)
    void rollAt(c.level)
  }
  const label = (c: CastChoice) => `${c.slot === 'pact' ? `Pact slot, level ${c.level}` : `Level ${c.level} slot`} (${c.left} left)`
  return (
    <>
      <button ref={btn} className="btn sm" disabled={!ready.length} aria-label={`Cast ${spell.name}`} aria-haspopup={ready.length > 1 ? 'menu' : undefined}
        title={ready.length ? (ready.length > 1 ? 'Choose the slot to cast it with' : label(ready[0])) : 'No slot left'}
        onClick={() => {
          if (ready.length === 1) return cast(ready[0])
          const r = btn.current!.getBoundingClientRect()
          setMenu({ x: Math.min(r.left, window.innerWidth - 200), y: r.bottom + 4 })
        }}>Cast</button>
      {menu && (
        <div className="overlay" style={{ background: 'transparent', padding: 0 }} onMouseDown={() => setMenu(null)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setMenu(null) } }}>
          <div className="menu" role="menu" aria-label={`Cast ${spell.name} with`} style={{ left: menu.x, top: menu.y }} onMouseDown={(e) => e.stopPropagation()}>
            {ready.map((c) => <button key={String(c.slot)} role="menuitem" autoFocus={c === ready[0]} onClick={() => cast(c)}>{label(c)}{c.level > spell.level ? <small className="muted">upcast</small> : null}</button>)}
          </div>
        </div>
      )}
    </>
  )
}
