// The encounter generator: a fight of the difficulty asked for, of the kind of foe and shape asked for, from the creatures there are.
// Run: npx esbuild scripts/test-encountergen.ts --bundle --platform=node --format=esm --outfile=<temp>/test-encountergen.mjs && node <temp>/test-encountergen.mjs
import { rate, xpOfCr } from '../web/src/tabletop/encounter'
import { band, dedupe, fits, generateEncounter, PRESETS, readSub, whyNothing, type Candidate, type GenOptions } from '../web/src/tabletop/encounterGen'

let failed = 0
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }

// a slice of the SRD: name, CR, type
const SRD: [string, number, string][] = [
  ['Goblin', 0.25, 'humanoid'], ['Hobgoblin', 0.5, 'humanoid'], ['Bugbear', 1, 'humanoid'], ['Goblin Boss', 1, 'humanoid'], ['Orc', 0.5, 'humanoid'], ['Orog', 2, 'humanoid'], ['Orc War Chief', 4, 'humanoid'],
  ['Kobold', 0.125, 'humanoid'], ['Gnoll', 0.5, 'humanoid'], ['Worg', 0.5, 'monstrosity'], ['Ogre', 2, 'giant'], ['Hill Giant', 5, 'giant'], ['Troll', 5, 'giant'], ['Stone Giant', 7, 'giant'],
  ['Bandit', 0.125, 'humanoid'], ['Thug', 0.5, 'humanoid'], ['Scout', 0.5, 'humanoid'], ['Bandit Captain', 2, 'humanoid'], ['Veteran', 3, 'humanoid'], ['Spy', 1, 'humanoid'], ['Assassin', 8, 'humanoid'],
  ['Guard', 0.125, 'humanoid'], ['Knight', 3, 'humanoid'], ['Mage', 6, 'humanoid'], ['Priest', 2, 'humanoid'], ['Acolyte', 0.25, 'humanoid'], ['Cultist', 0.125, 'humanoid'], ['Cult Fanatic', 2, 'humanoid'],
  ['Skeleton', 0.25, 'undead'], ['Zombie', 0.25, 'undead'], ['Ghoul', 1, 'undead'], ['Ghast', 2, 'undead'], ['Wight', 3, 'undead'], ['Wraith', 5, 'undead'], ['Mummy', 3, 'undead'], ['Specter', 1, 'undead'], ['Ghost', 4, 'undead'], ['Vampire Spawn', 5, 'undead'], ['Mummy Lord', 15, 'undead'],
  ['Imp', 1, 'fiend'], ['Quasit', 1, 'fiend'], ['Hell Hound', 3, 'fiend'], ['Barbed Devil', 5, 'fiend'],
  ['Wolf', 0.25, 'beast'], ['Dire Wolf', 1, 'beast'], ['Brown Bear', 1, 'beast'], ['Boar', 0.25, 'beast'], ['Giant Spider', 1, 'beast'], ['Giant Rat', 0.125, 'beast'], ['Swarm of Rats', 0.25, 'beast'], ['Swarm of Bats', 0.25, 'beast'], ['Tiger', 1, 'beast'], ['Owlbear', 3, 'monstrosity'],
  ['Gray Ooze', 0.5, 'ooze'], ['Ochre Jelly', 2, 'ooze'], ['Black Pudding', 4, 'ooze'], ['Gelatinous Cube', 2, 'ooze'], ['Troglodyte', 0.25, 'humanoid'], ['Grimlock', 0.25, 'humanoid'], ['Darkmantle', 0.5, 'monstrosity'], ['Roper', 5, 'monstrosity'],
  ['Young Red Dragon', 10, 'dragon'], ['Red Dragon Wyrmling', 4, 'dragon'], ['Adult Black Dragon', 14, 'dragon'], ['Wyvern', 6, 'dragon'],
  ['Flesh Golem', 5, 'construct'], ['Animated Armor', 1, 'construct'], ['Flying Sword', 0.25, 'construct'], ['Homunculus', 0, 'construct'], ['Stone Golem', 10, 'construct'], ['Gargoyle', 2, 'elemental'],
  ['Fire Elemental', 5, 'elemental'], ['Magma Mephit', 0.5, 'elemental'], ['Dust Mephit', 0.5, 'elemental'], ['Sprite', 0.25, 'fey'], ['Dryad', 1, 'fey'], ['Green Hag', 3, 'fey'], ['Satyr', 0.5, 'fey'],
  ['Lizardfolk', 0.5, 'humanoid'], ['Crocodile', 0.5, 'beast'], ['Sahuagin', 0.5, 'humanoid'], ['Merfolk', 0.125, 'humanoid'], ['Hunter Shark', 2, 'beast'], ['Gibbering Mouther', 2, 'aberration'], ['Beholder', 13, 'aberration'], ['Otyugh', 5, 'aberration'],
]
const cands: Candidate[] = SRD.map(([name, cr, type], i) => ({ id: `lib:creature:srd_${i}`, name, cr, xp: xpOfCr(cr), type, source: 'srd-2014' }))
const opts = (o: Partial<GenOptions>): GenOptions => ({ levels: [3, 3, 3, 3], difficulty: 'medium', system: '5e', preset: 'any', shape: 'any', max: 12, seed: 1, ...o })
const run = (o: Partial<GenOptions>) => generateEncounter(cands, opts(o))
const show = (r: ReturnType<typeof run>) => r ? r.monsters.map((m) => `${m.count} ${m.c.name}`).join(', ') + ` (${r.rated.difficulty}, ${r.shape})` : 'none'

check('a subtitle is read', JSON.stringify(readSub('CR 1/2 · Medium humanoid')) === JSON.stringify({ cr: 0.5, size: 'medium', type: 'humanoid' }) && readSub('CR 10 · Huge dragon').cr === 10 && readSub('Homebrew').cr === null)
check('a creature belongs to a preset by type or name', fits(PRESETS.find((p) => p.id === 'undead')!, cands.find((c) => c.name === 'Wight')!) && fits(PRESETS.find((p) => p.id === 'bandits')!, cands.find((c) => c.name === 'Bandit Captain')!) && !fits(PRESETS.find((p) => p.id === 'bandits')!, cands.find((c) => c.name === 'Goblin')!))
check('a giant rat is no giant', !fits(PRESETS.find((p) => p.id === 'giants')!, cands.find((c) => c.name === 'Giant Rat')!) && fits(PRESETS.find((p) => p.id === 'giants')!, cands.find((c) => c.name === 'Troll')!))

// every difficulty, preset and shape, over many seeds: when a fight comes back it is what was asked for
let made = 0, asked = 0, wrong: string[] = []
const levelsets = [[1, 1, 1, 1], [3, 3, 3, 3], [5, 5, 5, 5], [8, 8, 8], [2, 3, 4, 3, 2]]
for (const levels of levelsets) for (const difficulty of ['easy', 'medium', 'hard', 'deadly'] as const) for (const p of PRESETS) for (const seed of [1, 2]) {
  asked++
  const r = run({ levels, difficulty, preset: p.id, seed })
  if (!r) continue
  made++
  const total = r.monsters.reduce((n, m) => n + m.count, 0)
  if (r.rated.difficulty !== difficulty || total > 12 || !r.monsters.every((m) => fits(p, m.c))) wrong.push(`${p.id} ${difficulty} ${levels}: ${show(r)}`)
}
check('every fight made is of the difficulty and kind asked for, and not too many', wrong.length === 0, wrong.slice(0, 3).join(' | '))
check('most requests can be met from a slice of the SRD', made / asked > 0.6, `${made} of ${asked}`)
for (const p of ['any', 'bandits', 'goblinoids', 'undead', 'beasts']) check(`${p}: a medium fight for four level 3s`, !!run({ preset: p }), show(run({ preset: p })))

// shapes
const solo = run({ preset: 'any', shape: 'solo', difficulty: 'hard' })
check('one big foe is one creature', !!solo && solo.monsters.length === 1 && solo.monsters[0].count === 1, show(solo))
const leader = run({ preset: 'goblinoids', shape: 'leader', levels: [4, 4, 4, 4], difficulty: 'hard' })
check('a leader is stronger than each follower', !!leader && leader.monsters[0].count === 1 && leader.monsters.slice(1).every((m) => m.c.xp * 2.5 <= leader.monsters[0].c.xp) && leader.monsters.length >= 2, show(leader))
const horde = run({ preset: 'undead', shape: 'horde', levels: [5, 5, 5, 5] })
check('a horde is many creatures', !!horde && horde.monsters.reduce((n, m) => n + m.count, 0) >= 6, show(horde))
const group = run({ preset: 'bandits', shape: 'group' })
check('a mixed group has two or three kinds', !!group && group.monsters.length >= 2 && group.monsters.length <= 3, show(group))
check('the same seed makes the same fight, another seed another', show(run({ seed: 7 })) === show(run({ seed: 7 })) && new Set([1, 2, 3, 4, 5, 6].map((s) => show(run({ seed: s })))).size >= 3)
check('fewer creatures when told so', [1, 2, 3, 4, 5].every((seed) => { const r = run({ max: 3, seed, difficulty: 'hard' }); return !r || r.monsters.reduce((n, m) => n + m.count, 0) <= 3 }))

const lone = generateEncounter(cands.filter((c) => c.name === 'Goblin'), opts({ preset: 'goblinoids', difficulty: 'easy' }))
check('with one kind of creature only, a pack of it', !!lone && lone.monsters.length === 1 && lone.rated.difficulty === 'easy', show(lone))

// 2024 rules and Pathfinder
const r24 = generateEncounter(cands, opts({ system: '5e-2024', difficulty: 'moderate', preset: 'undead' }))
check('2024 rules: a moderate fight', !!r24 && r24.rated.difficulty === 'moderate', show(r24))
const pf: Candidate[] = [['Goblin Warrior', -1], ['Goblin Commando', 1], ['Goblin War Chanter', 1], ['Hobgoblin Soldier', 1], ['Bugbear Thug', 2], ['Orc Warrior', 1], ['Ogre Warrior', 3]].map(([name, level], i) => ({ id: `p${i}`, name: name as string, cr: null, xp: 0, level: level as number, type: 'humanoid', source: 'world' }))
const rpf = generateEncounter(pf, opts({ system: 'pf2e', difficulty: 'moderate', preset: 'goblinoids', levels: [1, 1, 1, 1] }))
check('Pathfinder: a moderate fight by creature levels', !!rpf && rpf.rated.difficulty === 'moderate', show(rpf))

// what is chosen from
const dup = dedupe([{ ...cands[0], source: 'srd-2014' }, { ...cands[0], id: 'lib:x', source: 'srd-2024' }, { ...cands[0], id: 'page1', source: 'world' }], '5e')
check('the world\'s own page wins over the library', dup.length === 1 && dup[0].id === 'page1')
check('the edition of the rules wins', dedupe([{ ...cands[0], id: 'a', source: 'srd-2014' }, { ...cands[0], id: 'b', source: 'srd-2024' }], '5e-2024')[0].id === 'b' && dedupe([{ ...cands[0], id: 'b', source: 'srd-2024' }, { ...cands[0], id: 'a', source: 'srd-2014' }], '5e')[0].id === 'a')
check('nothing fits: it says why', /party/.test(whyNothing(cands, opts({ levels: [] }))) && /library/.test(whyNothing([], opts({}))) && /None of the creatures/.test(whyNothing(cands.filter((c) => c.type === 'beast'), opts({ preset: 'undead' }))))
check('the bands follow the thresholds', band([3, 3, 3, 3], 'medium', '5e').lo === 600 && band([3, 3, 3, 3], 'medium', '5e').hi === 899)
void rate

if (failed) { console.log(`\n${failed} failed`); process.exit(1) }
console.log('\nall passed')
