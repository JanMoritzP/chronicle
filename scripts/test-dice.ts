import { describe, parseRoll, type Rng } from '../server/src/dice'

let failed = 0
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }

/** A die that returns the given values in order, then repeats the last. */
const fixed = (...values: number[]): Rng => { let i = 0; return () => values[Math.min(i++, values.length - 1)] }

let r = parseRoll('1d20+5', fixed(14))!
check('a plain roll', r.total === 19 && r.expr === '1d20+5' && r.label === '')
r = parseRoll('d20', fixed(7))!
check('the count defaults to one', r.total === 7)
r = parseRoll('2d6 + 1d4 - 2', fixed(3, 4, 2))!
check('several terms and a minus', r.total === 7 && r.terms.length === 3)
r = parseRoll('3', fixed(1))!
check('a bare number', r.total === 3)
r = parseRoll('1d20+4 stealth check', fixed(10))!
check('the rest is the label', r.total === 14 && r.label === 'stealth check' && r.expr === '1d20+4')
check('not a roll', parseRoll('hello there') === null && parseRoll('') === null && parseRoll('+') === null)
r = parseRoll('4d6dl1', fixed(6, 5, 1, 4))!
check('drop lowest', r.total === 15 && r.terms[0].kind === 'dice' && r.terms[0].dice.filter((d) => d.dropped).length === 1)
r = parseRoll('4d6kh3', fixed(6, 5, 1, 4))!
check('keep highest', r.total === 15)
r = parseRoll('2d20kl1', fixed(12, 3))!
check('keep lowest', r.total === 3)
r = parseRoll('3d6dh1', fixed(6, 2, 4))!
check('drop highest', r.total === 6)
r = parseRoll('1d6!', fixed(6, 6, 2))!
check('exploding dice roll again on the highest face', r.total === 14 && r.terms[0].kind === 'dice' && r.terms[0].dice.length === 3 && r.terms[0].dice[1].extra === true)
r = parseRoll('d%', fixed(42))!
check('percentile', r.total === 42 && r.terms[0].kind === 'dice' && r.terms[0].sides === 100)
r = parseRoll('1d20+3 adv', fixed(4, 17))!
check('advantage keeps the best of two', r.total === 20 && r.expr === '1d20+3 adv')
r = parseRoll('1d20+3 dis fire', fixed(4, 17))!
check('disadvantage keeps the worst, label follows', r.total === 7 && r.label === 'fire')
r = parseRoll('1d20', fixed(20))!
check('a natural 20 is a hit', r.crit === 'hit')
r = parseRoll('1d20+9', fixed(1))!
check('a natural 1 is a miss', r.crit === 'miss')
r = parseRoll('2d20kh1', fixed(1, 20))!
check('crit looks at the kept die', r.crit === 'hit')
r = parseRoll('2d6', fixed(6, 6))!
check('other dice are never crits', r.crit === null)
check('too many dice are refused', parseRoll('101d6') === null && parseRoll('1d1001') === null && parseRoll('1d1') === null && parseRoll('100d6+100d6+100d6+100d6+100d6+100d6') === null)
r = parseRoll('2d20kh1+5', fixed(17, 4))!
check('describe shows dropped dice', describe(r) === '2d20kh1+5 = [17, ~4~] + 5 = 22', describe(r))

// the real random source stays inside the faces
let ok = true
for (let i = 0; i < 500; i++) { const x = parseRoll('1d20')!; if (x.total < 1 || x.total > 20) ok = false }
check('real dice stay between 1 and 20', ok)
const seen = new Set<number>()
for (let i = 0; i < 400; i++) seen.add(parseRoll('1d6')!.total)
check('real dice show every face', seen.size === 6)


{
  const r = parseRoll('1d20min10+5 stealth', fixed(3))!
  check('a minimum raises a low die (Reliable Talent)', r.total === 15 && r.label === 'stealth' && describe(r) === '1d20min10+5 = [3→10] + 5 = 15', describe(r))
  check('a high die stays', parseRoll('1d20min10+5', fixed(14))!.total === 19)
  const a = parseRoll('1d20min10+5 adv', fixed(2, 4))!
  check('with advantage both dice keep the minimum', a.total === 15 && a.expr.endsWith('adv'), describe(a))
}


// rerolls, success counting, compounding, arithmetic
{
  let x = parseRoll('2d6r1', fixed(1, 1, 4, 5))!
  check('r1 rerolls ones until they are not', x.total === 9 && x.terms[0].kind === 'dice' && x.terms[0].dice.filter((d) => d.rerolled).length === 2, describe(x))
  x = parseRoll('1d20ro<3', fixed(2, 1))!
  check('ro<3 rerolls once and keeps the second', x.total === 1, describe(x))
  x = parseRoll('2d6r<3', fixed(2, 6, 4))!
  check('r<3 rerolls everything under 3', x.total === 10, describe(x))
  x = parseRoll('1d6r<=6', fixed(3))!
  check('a reroll every face meets is ignored, not endless', x.total === 3)
  x = parseRoll('1d6!!', fixed(6, 6, 2))!
  check('compounding explosions add into one die', x.total === 14 && x.terms[0].kind === 'dice' && x.terms[0].dice.length === 1, describe(x))
  x = parseRoll('5d10>=7 strength', fixed(7, 3, 10, 1, 8))!
  check('>=7 counts successes', x.total === 3 && x.label === 'strength' && x.crit === null, describe(x))
  x = parseRoll('5d10>=7f1', fixed(7, 3, 10, 1, 8))!
  check('f1 takes a failure off', x.total === 2, describe(x))
  x = parseRoll('4d6>4', fixed(5, 4, 6, 1))!
  check('>4 is strictly more', x.total === 2)
  x = parseRoll('1d8max6', fixed(8))!
  check('a maximum lowers a high die', x.total === 6)
  x = parseRoll('2d6*2 fire', fixed(3, 4))!
  check('multiplication, label after', x.total === 14 && x.label === 'fire' && x.expr === '2d6*2', describe(x))
  x = parseRoll('(1d6+2)*3', fixed(4))!
  check('brackets come first', x.total === 18, describe(x))
  x = parseRoll('9/2', fixed(1))!
  check('a total that is not whole is rounded down', x.total === 4)
  x = parseRoll('ceil(9/2)', fixed(1))!
  check('ceil rounds up', x.total === 5)
  x = parseRoll('round(7/2)+1', fixed(1))!
  check('round rounds to the nearest', x.total === 5)
  x = parseRoll('1d20+(stealth)', fixed(11))!
  check('a bracket that is not a roll starts the label', x.total === 11 && x.label === '+(stealth)')
  x = parseRoll('1d20 - two', fixed(11))!
  check('a minus before words starts the label', x.total === 11 && x.label === '- two')
  x = parseRoll('2d6+3*2', fixed(2, 2))!
  check('times before plus', x.total === 10)
  x = parseRoll('-1d4+5', fixed(3))!
  check('a minus at the start', x.total === 2)
  check('brackets too deep are refused', parseRoll('((((((((((1))))))))))') === null)
  x = parseRoll('(1d20+3)*1 adv', fixed(4, 17))!
  check('advantage works inside brackets too', x.total === 20, describe(x))
  check('describe shows the operators', describe(parseRoll('(1d4+1)*2', fixed(3))!) === '(1d4+1)*2 = ( [3] + 1 ) × 2 = 8', describe(parseRoll('(1d4+1)*2', fixed(3))!))
}

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
