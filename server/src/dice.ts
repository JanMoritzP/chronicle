import { randomInt } from 'node:crypto'

// Dice notation: 2d20kh1+5, 4d6dl1, 1d8!, 1d20min10 (a die below 10 counts as 10), d%, 3, plus "adv" or "dis" after the expression.
// Also: rerolls (2d6r1 rerolls ones until they are not, 1d20ro<3 rerolls once), compounding explosions (1d6!!), a maximum (1d8max6),
// counting successes (8d10>=7, with f1 or f<=1 taking a failure off for each), and arithmetic with * / and brackets,
// floor() ceil() round(). A total that is not whole is rounded down unless round() or ceil() says otherwise.
// A roll is described term by term so the chat can show how the total came about. The random source is injectable for tests.

export interface Die {
  v: number
  /** kept out of the total (dropped by kh/kl/dh/dl, or rerolled) */
  dropped?: boolean
  /** came from an explosion */
  extra?: boolean
  /** what it came up as before a minimum or a maximum changed it */
  raw?: number
  /** rolled again because of a reroll rule; the next die is its replacement */
  rerolled?: boolean
  /** counted as a success, or as a failure that takes one off */
  hit?: boolean
  miss?: boolean
}
export type Term =
  | { kind: 'num'; sign: 1 | -1; value: number }
  | { kind: 'dice'; sign: 1 | -1; count: number; sides: number; dice: Die[]; subtotal: number; text: string; /** the total counts successes, not pips */ successes?: boolean }
  /** an operator or a bracket between the other terms: × ÷ ( ) floor( and so on */
  | { kind: 'op'; text: string }
export type Degree = 'critical success' | 'success' | 'failure' | 'critical failure'
export interface Roll {
  expr: string; label: string; total: number; terms: Term[]
  /** a single d20 that came up 20 or 1 (after keep/drop) */
  crit: 'hit' | 'miss' | null
  /** a difficulty class given as "dc 25" in the label, and how the roll did against it */
  dc?: number
  degree?: Degree
}

export type Rng = (sides: number) => number
export const cryptoRng: Rng = (sides) => randomInt(1, sides + 1)

const MAX_COUNT = 100, MAX_SIDES = 1000, MAX_DICE = 500, MAX_EXPLODE = 100, MAX_REROLL = 100, MAX_DEPTH = 8
const CMP = '(?:<=|>=|<|>|=)'
const MODS = `(?:kh\\d*|kl\\d*|dh\\d*|dl\\d*|min\\d{1,4}|max\\d{1,4}|!!|!|ro?${CMP}?\\d{1,4}|f${CMP}?\\d{1,4}|${CMP}\\d{1,4})*`
const DICE = new RegExp(`^(\\d{1,3})?d(\\d{1,4}|%)(${MODS})`, 'i')
const NUM = /^\d{1,6}(?:\.\d{1,3})?/
const FN = /^(floor|ceil|round)\(/i

type Leaf = Extract<Term, { kind: 'num' | 'dice' }>
type Node =
  | { t: 'leaf'; leaf: Leaf; roll?: { count: number; sides: number; mods: string } }
  | { t: 'bin'; op: '+' | '-' | '*' | '/'; a: Node; b: Node }
  | { t: 'neg'; a: Node }
  | { t: 'fn'; fn: 'floor' | 'ceil' | 'round'; a: Node }

/** Reads an expression from the start of the text, without rolling. Stops where the label begins. */
class Reader {
  pos = 0
  terms: Term[] = []
  dice = 0
  /** too many dice, too many sides or brackets too deep: the whole roll is refused, not cut short */
  refused = false
  constructor(readonly src: string) {}
  private back(at: number, pos: number, dice: number) { this.terms.length = at; this.pos = pos; this.dice = dice }
  private ws() { while (this.src[this.pos] === ' ' || this.src[this.pos] === '\t') this.pos++ }
  private peek() { this.ws(); return this.src[this.pos] ?? '' }
  /** Whether a factor can begin here (so "1d20 - stealth" stops before the minus). */
  private factorAhead(from: number) {
    let i = from
    while (this.src[i] === ' ') i++
    const rest = this.src.slice(i)
    return /^[+-]?\s*(\(|\d|d\d|d%|floor\(|ceil\(|round\()/i.test(rest)
  }
  sum(depth: number): Node | null {
    let a = this.prod(depth)
    if (!a) return null
    for (;;) {
      const c = this.peek()
      if ((c !== '+' && c !== '-') || !this.factorAhead(this.pos + 1)) return a
      const at = this.terms.length, from = this.pos, dice = this.dice
      this.pos++
      const b = this.prod(depth)
      // what follows the sign is not a roll after all ("1d20+(" ): the label starts at the sign
      if (!b) { this.back(at, from, dice); return a }
      // a single number or dice after the sign carries the sign itself, as plain sums always showed it
      const added = this.terms.slice(at)
      if (added.length === 1 && added[0].kind !== 'op' && b.t === 'leaf') { if (c === '-') b.leaf.sign = -1 }
      else this.terms.splice(at, 0, { kind: 'op', text: c === '-' ? '−' : '+' })
      a = { t: 'bin', op: c, a, b }
    }
  }
  prod(depth: number): Node | null {
    let a = this.unary(depth)
    if (!a) return null
    for (;;) {
      const c = this.peek()
      if ((c !== '*' && c !== '/' && c !== '×' && c !== '÷') || !this.factorAhead(this.pos + 1)) return a
      const at = this.terms.length, from = this.pos, dice = this.dice
      this.pos++
      const op = c === '*' || c === '×' ? '*' : '/'
      this.terms.push({ kind: 'op', text: op === '*' ? '×' : '÷' })
      const b = this.unary(depth)
      if (!b) { this.back(at, from, dice); return a }
      a = { t: 'bin', op, a, b }
    }
  }
  unary(depth: number): Node | null {
    const c = this.peek()
    if (c === '+' || c === '-') {
      this.pos++
      const at = this.terms.length
      const a = this.atom(depth)
      if (!a) return null
      if (c === '+') return a
      if (a.t === 'leaf' && this.terms.length === at + 1) { a.leaf.sign = -1; return { t: 'neg', a } }
      this.terms.splice(at, 0, { kind: 'op', text: '−' })
      return { t: 'neg', a }
    }
    return this.atom(depth)
  }
  atom(depth: number): Node | null {
    this.ws()
    const rest = this.src.slice(this.pos)
    const fn = FN.exec(rest)
    if (fn || rest[0] === '(') {
      if (depth >= MAX_DEPTH) { this.refused = true; return null }
      this.pos += fn ? fn[0].length : 1
      this.terms.push({ kind: 'op', text: fn ? `${fn[1].toLowerCase()}(` : '(' })
      const a = this.sum(depth + 1)
      if (!a || this.peek() !== ')') return null
      this.pos++
      this.terms.push({ kind: 'op', text: ')' })
      return fn ? { t: 'fn', fn: fn[1].toLowerCase() as 'floor' | 'ceil' | 'round', a } : a
    }
    const d = DICE.exec(rest)
    if (d) {
      const count = d[1] ? Number(d[1]) : 1
      const sides = d[2] === '%' ? 100 : Number(d[2])
      if (count < 1 || count > MAX_COUNT || sides < 2 || sides > MAX_SIDES) { this.refused = true; return null }
      this.dice += count
      if (this.dice > MAX_DICE) { this.refused = true; return null }
      this.pos += d[0].length
      const leaf: Leaf = { kind: 'dice', sign: 1, count, sides, dice: [], subtotal: 0, text: `${count}d${sides}${d[3]}` }
      this.terms.push(leaf)
      return { t: 'leaf', leaf, roll: { count, sides, mods: d[3].toLowerCase() } }
    }
    const n = NUM.exec(rest)
    if (n) {
      this.pos += n[0].length
      const leaf: Leaf = { kind: 'num', sign: 1, value: Number(n[0]) }
      this.terms.push(leaf)
      return { t: 'leaf', leaf }
    }
    return null
  }
}

function leaves(n: Node, out: Extract<Node, { t: 'leaf' }>[] = []) {
  if (n.t === 'leaf') out.push(n)
  else if (n.t === 'bin') { leaves(n.a, out); leaves(n.b, out) }
  else leaves(n.a, out)
  return out
}

function evaluate(n: Node): number {
  switch (n.t) {
    case 'leaf': return n.leaf.kind === 'num' ? n.leaf.value : n.leaf.subtotal
    case 'neg': return -evaluate(n.a)
    case 'fn': return Math[n.fn](evaluate(n.a))
    case 'bin': {
      const a = evaluate(n.a), b = evaluate(n.b)
      return n.op === '+' ? a + b : n.op === '-' ? a - b : n.op === '*' ? a * b : b === 0 ? 0 : a / b
    }
  }
}

/** Reads the leading roll from some text. Anything after it is the label ("1d20+5 stealth" has the label "stealth"). Null when the text does not start with a roll. */
export function parseRoll(input: string, rng: Rng = cryptoRng): Roll | null {
  const text = input.trim()
  const r = new Reader(text)
  const tree = r.sum(0)
  if (!tree || r.refused) return null
  const rest = text.slice(r.pos)
  for (const l of leaves(tree)) if (l.roll) Object.assign(l.leaf, rollDice(l.roll.count, l.roll.sides, l.roll.mods, l.leaf.sign, rng))
  // "adv" and "dis" turn the first d20 into two dice, keeping the best or the worst
  const flag = /^\s*(adv|dis)\b/i.exec(rest)
  let label = rest
  if (flag) {
    label = rest.slice(flag[0].length)
    const t = r.terms.find((x): x is Extract<Term, { kind: 'dice' }> => x.kind === 'dice' && x.sides === 20 && x.count === 1 && !x.successes)
    if (t) {
      // the die already rolled stays; one more joins it (with the same minimum, Reliable Talent)
      const min = /min\d+/.exec(t.text)?.[0] ?? ''
      const extra = rollDice(1, 20, min, t.sign, rng)
      t.dice = [t.dice.find((d) => !d.dropped) ?? t.dice[0], extra.dice[0]].map((d) => ({ ...d, dropped: false }))
      t.count = 2
      t.text = `2d20${flag[1].toLowerCase() === 'adv' ? 'kh1' : 'kl1'}${min}`
      const live = t.dice.slice().sort((a, b) => a.v - b.v)
      ;(flag[1].toLowerCase() === 'adv' ? live[0] : live[1]).dropped = true
      t.subtotal = t.dice.filter((d) => !d.dropped).reduce((n, d) => n + d.v, 0)
    }
  }
  const raw = evaluate(tree)
  const total = Number.isInteger(raw) ? raw : Math.floor(raw + 1e-9)
  const kept = r.terms.filter((t): t is Extract<Term, { kind: 'dice' }> => t.kind === 'dice' && t.sides === 20 && !t.successes && t.dice.filter((d) => !d.dropped).length === 1)
  const one = kept.length === 1 ? kept[0].dice.find((d) => !d.dropped)! : null
  const expr = text.slice(0, r.pos).trim() + (flag ? ` ${flag[1].toLowerCase()}` : '')
  return { expr, label: label.trim(), total, terms: r.terms, crit: one ? (one.v === 20 ? 'hit' : one.v === 1 ? 'miss' : null) : null }
}

const compare = (v: number, rule: string) => {
  const m = /^(<=|>=|<|>|=)?(\d+)$/.exec(rule)
  if (!m) return false
  const n = Number(m[2])
  switch (m[1]) {
    case '<=': return v <= n
    case '>=': return v >= n
    case '<': return v < n
    case '>': return v > n
    default: return v === n
  }
}

function rollDice(count: number, sides: number, mods: string, sign: 1 | -1, rng: Rng): Extract<Term, { kind: 'dice' }> {
  const dice: Die[] = []
  const compound = mods.includes('!!')
  const explode = !compound && mods.includes('!')
  const reroll = /(?:^|[^o])r((?:<=|>=|<|>|=)?\d+)/.exec(mods.replace(/ro/g, 'o'))?.[1] ?? null
  const once = /ro((?:<=|>=|<|>|=)?\d+)/.exec(mods)?.[1] ?? null
  // a rule that every face meets would reroll for ever: it is ignored
  const everyFace = (rule: string | null) => !!rule && Array.from({ length: sides }, (_, i) => i + 1).every((v) => compare(v, rule))
  const rr = everyFace(reroll) ? null : reroll, ro = everyFace(once) ? null : once
  for (let i = 0; i < count; i++) {
    let v = rng(sides)
    if (rr) { let n = 0; while (compare(v, rr) && n++ < MAX_REROLL) { dice.push({ v, dropped: true, rerolled: true }); v = rng(sides) } }
    else if (ro && compare(v, ro)) { dice.push({ v, dropped: true, rerolled: true }); v = rng(sides) }
    if (compound) {
      let sum = v, n = 0
      while (v === sides && n++ < MAX_EXPLODE) { v = rng(sides); sum += v }
      dice.push(sum !== v || n ? { v: sum, extra: n > 0 } : { v })
      continue
    }
    dice.push({ v })
    let n = 0
    while (explode && v === sides && n++ < MAX_EXPLODE) { v = rng(sides); dice.push({ v, extra: true }) }
  }
  // a minimum: a die below it counts as it (a rogue's Reliable Talent treats a d20 of 9 or lower as 10); a maximum the other way
  const min = /min(\d+)/.exec(mods), max = /max(\d+)/.exec(mods)
  for (const d of dice) {
    if (d.dropped) continue
    if (min && d.v < Number(min[1])) { d.raw = d.raw ?? d.v; d.v = Number(min[1]) }
    if (max && d.v > Number(max[1])) { d.raw = d.raw ?? d.v; d.v = Number(max[1]) }
  }
  // keep and drop act on the dice that were rolled, lowest or highest first
  for (const [, kind, num] of mods.matchAll(/(kh|kl|dh|dl)(\d*)/g)) {
    const n = num ? Number(num) : 1
    const live = dice.filter((d) => !d.dropped).sort((a, b) => a.v - b.v)
    const drop = kind === 'kh' ? live.slice(0, Math.max(0, live.length - n)) : kind === 'kl' ? live.slice(n) : kind === 'dh' ? live.slice(Math.max(0, live.length - n)) : live.slice(0, n)
    for (const d of drop) d.dropped = true
  }
  // counting successes: the total is how many dice meet the target, less one for each failure
  const target = /(?:^|[^a-z<>=])((?:<=|>=|<|>|=)\d+)/.exec(mods.replace(/(ro?|f)(?:<=|>=|<|>|=)?\d+/g, ''))?.[1] ?? null
  const fail = /f((?:<=|>=|<|>|=)?\d+)/.exec(mods)?.[1] ?? null
  if (target || fail) {
    let s = 0
    for (const d of dice) {
      if (d.dropped) continue
      if (target && compare(d.v, target)) { d.hit = true; s++ }
      else if (fail && compare(d.v, fail)) { d.miss = true; s-- }
    }
    return { kind: 'dice', sign, count, sides, dice, subtotal: s, text: `${count}d${sides}${mods}`, successes: true }
  }
  const subtotal = dice.filter((d) => !d.dropped).reduce((s, d) => s + d.v, 0)
  return { kind: 'dice', sign, count, sides, dice, subtotal, text: `${count}d${sides}${mods}` }
}

/** The whole roll as one line for people and logs: "2d20kh1+5 = [17, ~4~] + 5 = 22". */
export function describe(r: Roll): string {
  const parts: string[] = []
  r.terms.forEach((t, i) => {
    const prev = r.terms[i - 1]
    const afterOp = prev?.kind === 'op' && prev.text !== ')'
    const s = t.kind === 'op' ? '' : t.sign === -1 ? '- ' : i && !afterOp ? '+ ' : ''
    if (t.kind === 'op') parts.push(t.text)
    else if (t.kind === 'num') parts.push(`${s}${t.value}`)
    else parts.push(`${s}[${t.dice.map((d) => (d.dropped ? `~${d.v}~` : d.raw != null ? `${d.raw}→${d.v}` : d.hit ? `${d.v}*` : String(d.v))).join(', ')}]${t.successes ? ` (${t.subtotal} ${Math.abs(t.subtotal) === 1 ? 'success' : 'successes'})` : ''}`)
  })
  return `${r.expr} = ${parts.join(' ')} = ${r.total}`
}
