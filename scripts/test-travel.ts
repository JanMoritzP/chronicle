// Travel on the world map: how long a leg takes, and on which days a region crossed rolls its table. Run: npx tsx scripts/test-travel.ts
import { hoursText, inside, namedEncounter, regionChecks, travelHours, type Pt } from '../server/src/travel'

let failed = 0
const check = (name: string, ok: boolean, extra?: unknown) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || extra === undefined ? '' : ' ' + JSON.stringify(extra)}`)
  if (!ok) failed++
}

// time on the road
check('39 km on foot is one day', travelHours(39_000, 'foot').hours === 24, travelHours(39_000, 'foot'))
check('half a day on foot is 4 hours on the road', travelHours(19_500, 'foot').hours === 4, travelHours(19_500, 'foot'))
check('a day and a half on foot is 28 hours', travelHours(58_500, 'foot').hours === 28, travelHours(58_500, 'foot'))
check('a ship sails all day: 57.5 km is 12 hours', travelHours(57_500, 'ship').hours === 12, travelHours(57_500, 'ship'))
check('a short walk takes at least an hour', travelHours(50, 'foot').hours === 1)
check('standing still takes no time', travelHours(0, 'foot').hours === 0)
check('an unknown pace is on foot', travelHours(39_000, 'skates').hours === 24)

// regions
const square: Pt[] = [[100, -50], [200, -50], [200, 50], [100, 50]]
check('inside a square', inside([150, 0], square) && !inside([50, 0], square))
check('a leg that misses the region rolls nothing', regionChecks([0, 100], [300, 100], square, 3).length === 0)
check('a leg ending before the region rolls nothing', regionChecks([0, 0], [90, 0], square, 3).length === 0)
// a third of a three-day leg in the square: one roll, on day 2
const mid = regionChecks([0, 0], [300, 0], square, 3)
check('a third of three days inside is one roll, on day 2', mid.length === 1 && mid[0] === 2, mid)
// all of a five-day leg inside: five rolls, days 1 to 5
const big: Pt[] = [[-10, -10], [400, -10], [400, 10], [-10, 10]]
const all = regionChecks([0, 0], [300, 0], big, 5)
check('five days inside is five rolls, one a day', all.join(',') === '1,2,3,4,5', all)
check('a few hours inside is still one roll', regionChecks([0, 0], [300, 0], big, 0.2).join(',') === '1')
check('no time, no rolls', regionChecks([0, 0], [300, 0], big, 0).length === 0)
check('a line is not a region', regionChecks([0, 0], [300, 0], [[0, 0], [10, 10]], 3).length === 0)

// the saved encounter a result names
const encs = [{ id: 'a', name: 'Goblin ambush' }, { id: 'b', name: 'Goblin' }, { id: 'c', name: 'Ox' }]
check('the longest name wins', namedEncounter('A goblin ambush at the ford', encs)?.id === 'a')
check('a short name is found', namedEncounter('Two goblins on the road', encs)?.id === 'b')
check('names under three letters are ignored', namedEncounter('An ox cart', encs) === null)
check('nothing named, nothing found', namedEncounter('Rain all day', encs) === null)

check('hours in words', hoursText(5) === '5 hours' && hoursText(24) === '1 day' && hoursText(49) === '2 days and 1 hour', [hoursText(5), hoursText(24), hoursText(49)])

if (failed) { console.log(`${failed} failed`); process.exit(1) }
console.log('all passed')
