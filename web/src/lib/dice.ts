// Dice in the browser, for rolls made away from the table (a character page on a phone). The table rolls on the server,
// with its own parser (server/src/dice.ts); this one reads the same plain sums: "1d20+5", "2d6+3", "1d20+2+1d4", with "adv" or "dis" after.

export interface LocalRoll { expr: string; label: string; total: number; dice: number[]; dropped?: number; crit: 'hit' | 'miss' | null }

const rand = (sides: number) => {
  const a = new Uint32Array(1)
  crypto.getRandomValues(a)
  return 1 + (a[0] % sides)
}

/** Rolls a sum of dice and numbers. Null when the text is not one. */
export function rollLocal(input: string, label = '', rng: (sides: number) => number = rand): LocalRoll | null {
  const m = /^\s*(.+?)\s*(?:\b(adv|dis))?\s*$/i.exec(input.replace(/−/g, '-'))
  if (!m) return null
  const mode = m[2]?.toLowerCase() as 'adv' | 'dis' | undefined
  const body = m[1].replace(/\s+/g, '')
  if (!/^[+-]?(\d*d\d+(?:min\d+)?|\d+)([+-](\d*d\d+(?:min\d+)?|\d+))*$/i.test(body)) return null
  let total = 0
  const dice: number[] = []
  let dropped: number | undefined
  let crit: LocalRoll['crit'] = null
  for (const t of body.match(/[+-]?[^+-]+/g) ?? []) {
    const sign = t.startsWith('-') ? -1 : 1
    const term = t.replace(/^[+-]/, '')
    const d = /^(\d*)d(\d+)(?:min(\d+))?$/i.exec(term)
    if (!d) { total += sign * Number(term); continue }
    const count = Math.min(100, Number(d[1] || 1)), sides = Math.min(1000, Number(d[2]))
    if (!sides) return null
    for (let i = 0; i < count; i++) {
      let v = rng(sides)
      // advantage and disadvantage apply to the first d20 of the roll
      if (mode && sides === 20 && count === 1 && dropped === undefined) {
        const w = rng(20)
        const keep = mode === 'adv' ? Math.max(v, w) : Math.min(v, w)
        dropped = keep === v ? w : v
        v = keep
      }
      if (sides === 20 && count === 1 && crit === null) crit = v === 20 ? 'hit' : v === 1 ? 'miss' : null
      // a minimum (Reliable Talent: a d20 below 10 counts as 10)
      if (d[3] && v < Number(d[3])) v = Number(d[3])
      dice.push(v)
      total += sign * v
    }
  }
  return { expr: input.trim(), label, total, dice, ...(dropped !== undefined ? { dropped } : {}), crit }
}
