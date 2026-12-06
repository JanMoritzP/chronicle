import { coverOf, feetIn, rangeIn, rangeVerdict } from '../web/src/tabletop/cover'
import type { Wall } from '../web/src/tabletop/fog'

let failed = 0
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }

// range from the text of an attack
check('a melee reach is read', rangeIn('Melee Weapon Attack: +5 to hit, reach 10 ft., one target.')?.reach === 10)
const bow = rangeIn('Ranged Weapon Attack: +4 to hit, range 80/320 ft., one target.')
check('a range with a long range is read', bow?.normal === 80 && bow.long === 320)
check('the 2024 wording and spells in feet too', rangeIn('Ranged Attack Roll: +6, range 150/600 ft.')?.long === 600 && rangeIn('a ray of fire, range 120 feet')?.normal === 120)
const dagger = rangeIn('Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 20/60 ft.')
check('melee or thrown has both', dagger?.reach === 5 && dagger.normal === 20 && dagger.long === 60)
check('a property in brackets', rangeIn('piercing, ammunition (range 80/320), two-handed')?.long === 320)
check('text without either gives nothing', rangeIn('The dragon exhales fire in a 60-foot cone.') === null)

// the verdict at a distance
check('in reach', rangeVerdict(10, { reach: 10 }, 'ft') === 'near' && rangeVerdict(15, { reach: 10 }, 'ft') === 'out')
check('normal, long and out of range', rangeVerdict(80, bow, 'ft') === 'near' && rangeVerdict(81, bow, 'ft') === 'long' && rangeVerdict(325, bow, 'ft') === 'out')
check('a range without a long one is out beyond it', rangeVerdict(130, { normal: 120 }, 'ft') === 'out')
check('metres: 5 ft is 1.5 m', feetIn(5, 'm') === 1.5 && rangeVerdict(1.5, { reach: 5 }, 'm') === 'near' && rangeVerdict(3, { reach: 5 }, 'm') === 'out')
check('a unit that cannot be compared tells nothing', rangeVerdict(3, { reach: 5 }, 'squares') === null && rangeVerdict(3, null, 'ft') === null)

// cover, on a grid of 100 px cells
const cell = 100
const wall = (x1: number, y1: number, x2: number, y2: number, more: Partial<Wall> = {}): Wall => ({ id: `${x1}${y1}${x2}${y2}`, x1, y1, x2, y2, kind: 'wall', open: false, ...more })
const archer = { id: 'a', x: 50, y: 250, size: 1 }
const goblin = { id: 'g', x: 650, y: 250, size: 1 }
check('open ground gives no cover', coverOf(archer, goblin, [], [], cell) === 'none')
check('a wall across part of the target is half cover', coverOf(archer, goblin, [wall(500, 200, 500, 250)], [], cell) === 'half')
check('a wall with only a slit is three-quarters cover', coverOf(archer, goblin, [wall(500, 0, 500, 240), wall(500, 260, 500, 600)], [], cell) === 'three')
check('a whole wall is full cover', coverOf(archer, goblin, [wall(500, 0, 500, 600)], [], cell) === 'full')
check('an open door is no cover', coverOf(archer, goblin, [wall(500, 0, 500, 600, { kind: 'door', open: true })], [], cell) === 'none')
check('a shut door is', coverOf(archer, goblin, [wall(500, 0, 500, 600, { kind: 'door' })], [], cell) === 'full')
check('a low wall below both is none, below one of them it still counts', coverOf({ ...archer, height: 10 }, { ...goblin, height: 10 }, [wall(500, 0, 500, 600, { top: 5 })], [], cell) === 'none' && coverOf({ ...archer, height: 10 }, goblin, [wall(500, 0, 500, 600, { top: 5 })], [], cell) === 'full')
check('a creature in between is half cover', coverOf(archer, goblin, [], [{ id: 'o', x: 350, y: 250, size: 1 }], cell) === 'half')
check('one beside the line is not', coverOf(archer, goblin, [], [{ id: 'o', x: 350, y: 450, size: 1 }], cell) === 'none')
check('the best corner of the attacker counts', coverOf(archer, goblin, [wall(300, 290, 300, 600)], [], cell) === 'none')

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
