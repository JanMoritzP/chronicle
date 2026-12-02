import { rollLocal } from '../web/src/lib/dice'

let failed = 0
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }
const fixed = (...v: number[]) => { let i = 0; return () => v[i++ % v.length] }

check('a check adds its bonus', rollLocal('1d20+5', 'Stealth', fixed(12))?.total === 17)
check('damage with two kinds of dice', rollLocal('2d6+1d4-1', '', fixed(3, 5, 2))?.total === 9)
check('a minus sign from the sheet is read', rollLocal('1d20−2', '', fixed(10))?.total === 8)
const adv = rollLocal('1d20+3 adv', '', fixed(4, 15))
check('advantage keeps the higher d20', adv?.total === 18 && adv.dropped === 4)
check('disadvantage keeps the lower', rollLocal('1d20+3 dis', '', fixed(4, 15))?.total === 7)
check('a natural 20 is a critical hit', rollLocal('1d20+1', '', fixed(20))?.crit === 'hit')
check('a natural 1 is a miss', rollLocal('1d20+1', '', fixed(1))?.crit === 'miss')
check('damage dice are not crits', rollLocal('2d20', '', fixed(20))?.crit === null)
check('a plain number is a roll too', rollLocal('7')?.total === 7)
check('words are not a roll', rollLocal('fireball') === null && rollLocal('1d20; drop') === null)
check('real dice stay in range', Array.from({ length: 200 }, () => rollLocal('1d6')!.total).every((n) => n >= 1 && n <= 6))

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
