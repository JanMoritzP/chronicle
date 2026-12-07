// Battle reports: the fights in a replay log, their key moments and their summary. Run: npx tsx scripts/test-battle.ts
import { andList, fightsOf, momentsOf, summaryOf, summaryText, type FightEvent, type ReplayChat } from '../web/src/tabletop/battle'

let failed = 0
const check = (name: string, ok: boolean, extra?: unknown) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || extra === undefined ? '' : ' ' + JSON.stringify(extra)}`)
  if (!ok) failed++
}

const S = 'crypt'
let ts = 1_000_000
const ev = (e: Omit<FightEvent, 'ts' | 'scene'> & { scene?: string | null }): FightEvent => ({ ts: (ts += 10_000), scene: S, ...e })
const events: FightEvent[] = [
  ev({ kind: 'add', id: 'm', name: 'Mira', x: 10, y: 10 }),
  ev({ kind: 'hp', id: 'm', name: 'Mira', value: 20, max: 20 }),
  ev({ kind: 'add', id: 'g', name: 'Goblin', x: 50, y: 10 }),
  ev({ kind: 'fight', state: 'start', round: 1, names: ['Mira', 'Goblin', 'Ogre'] }),
  ev({ kind: 'turn', name: 'Mira', round: 1 }),
  ev({ kind: 'hp', id: 'g', name: 'Goblin', value: 7, max: 7 }),
  ev({ kind: 'move', id: 'm', name: 'Mira', x: 40, y: 10 }),
  ev({ kind: 'turn', name: 'Goblin', round: 1 }),
  ev({ kind: 'hp', id: 'm', name: 'Mira', value: 15, max: 20 }),
  ev({ kind: 'turn', name: 'Mira', round: 2 }),
  ev({ kind: 'hp', id: 'g', name: 'Goblin', value: 0, max: 7 }),
  ev({ kind: 'turn', name: 'Ogre', round: 2 }),
  ev({ kind: 'hp', id: 'm', name: 'Mira', value: 0, max: 20 }),
  ev({ kind: 'turn', name: 'Mira', round: 3 }),
  ev({ kind: 'hp', id: 'm', name: 'Mira', value: 4, max: 20 }),
  ev({ kind: 'fight', state: 'end', round: 3 }),
  ev({ kind: 'move', id: 'm', name: 'Mira', x: 60, y: 10 }),
  ev({ kind: 'fight', state: 'start', round: 1, names: ['Mira', 'Rat'] }),
  ev({ kind: 'turn', name: 'Rat', round: 1 }),
]

const fights = fightsOf(events)
check('two fights are found', fights.length === 2, fights.map((f) => [f.from, f.to, f.rounds]))
check('the first runs from its start to its end', fights[0].from === 3 && fights[0].to === 16 && fights[0].rounds === 3 && fights[0].scene === S)
check('the second, still going when the log stops, ends with it', fights[1].from === 17 && fights[1].to === events.length && fights[1].rounds === 1)
check('no fights in a log without any', fightsOf(events.filter((e) => e.kind !== 'fight')).length === 0)

const crit = (dt: number, name: string, kind: string, c: 'hit' | 'miss', label = 'Longsword'): ReplayChat => ({ ts: events[dt].ts + 1, name, kind, text: '', crit: c, label })
const chat: ReplayChat[] = [crit(4, 'Mira', 'roll', 'hit'), crit(11, 'Ogre', 'gmroll', 'hit', 'Club'), crit(10, 'Goblin', 'roll', 'miss', 'Scimitar'), crit(17, 'Mira', 'roll', 'hit')]
const ms = momentsOf(events, chat, fights[0])
const texts = ms.map((m) => `${m.round}:${m.text}`)
check('the first hit on someone first seen in the fight has no amount', !texts.some((t) => t.includes('Goblin takes')) || texts.includes('2:Goblin takes 7 damage'), texts)
check('a hit carries the damage and its round', texts.includes('1:Mira takes 5 damage'), texts)
check('who goes down is told', texts.includes('2:Goblin goes down') && texts.includes('2:Mira goes down'), texts)
check('healing and getting up again are told', texts.includes('3:Mira gets 4 hit points back') && texts.includes('3:Mira is back on their feet'), texts)
check('natural 20s and 1s rolled in the open are moments, in their round', texts.includes('1:Mira rolls a natural 20 on Longsword') && texts.includes('2:Goblin rolls a natural 1 on Scimitar'), texts)
check('a roll the GM kept hidden is not', !texts.some((t) => t.includes('Ogre rolls')), texts)
check('a roll after the fight is not part of it', texts.filter((t) => t.includes('Mira rolls')).length === 1, texts)
check('the moments are in order', ms.every((m, i) => !i || ms[i - 1].ts <= m.ts))

const sum = summaryOf(events, fights[0], ms)
check('the summary counts rounds and damage taken', sum.rounds === 3 && sum.taken[0].name === 'Mira' && sum.taken[0].damage === 20, sum)
check('someone who got up again did not fall', sum.fell.join() === 'Goblin', sum.fell)
check('the rest are still standing', sum.standing.join() === 'Mira,Ogre', sum.standing)
const words = summaryText(sum, 'the Crypt')
check('the opening words read well', words.startsWith('The fight at the Crypt lasted 3 rounds') && words.includes('Mira took the most, 20 damage.') && words.includes('Goblin fell.') && words.includes('Still standing: Mira and Ogre.'), words)
check('lists in words', andList(['a']) === 'a' && andList(['a', 'b']) === 'a and b' && andList(['a', 'b', 'c']) === 'a, b and c')

if (failed) { console.log(`${failed} failed`); process.exit(1) }
console.log('all passed')
