// Enemies placed in generated dungeons: which rooms have a fight, and where each creature stands so the fight makes sense.
// Run: npx esbuild scripts/test-dungeonfoes.ts --bundle --platform=node --format=esm --outfile=<temp>/test-dungeonfoes.mjs && node <temp>/test-dungeonfoes.mjs
import { defaultOptions, DUNGEON_KINDS, generateDungeon, type DungeonKind, type DungeonRoom } from '../web/src/tabletop/dungeon'
import { dungeonFoes, isRanged, occupiedCells, placeInRoom, roomFronts } from '../web/src/tabletop/dungeonFoes'
import { xpOfCr } from '../web/src/tabletop/encounter'
import { fits, PRESET_FOR_DUNGEON, PRESETS, type Candidate } from '../web/src/tabletop/encounterGen'
import { cleanDoc, emptyDoc, type DocFoe, type MapDoc } from '../web/src/tabletop/mapdoc'

let failed = 0
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }

// a slice of the SRD: name, CR, type, size
const SRD: [string, number, string, string][] = [
  ['Goblin', 0.25, 'humanoid', 'small'], ['Hobgoblin', 0.5, 'humanoid', 'medium'], ['Bugbear', 1, 'humanoid', 'medium'], ['Goblin Boss', 1, 'humanoid', 'small'], ['Orc', 0.5, 'humanoid', 'medium'], ['Orc War Chief', 4, 'humanoid', 'medium'],
  ['Kobold', 0.125, 'humanoid', 'small'], ['Ogre', 2, 'giant', 'large'], ['Troll', 5, 'giant', 'large'], ['Hill Giant', 5, 'giant', 'huge'],
  ['Bandit', 0.125, 'humanoid', 'medium'], ['Thug', 0.5, 'humanoid', 'medium'], ['Scout', 0.5, 'humanoid', 'medium'], ['Bandit Captain', 2, 'humanoid', 'medium'], ['Veteran', 3, 'humanoid', 'medium'],
  ['Guard', 0.125, 'humanoid', 'medium'], ['Knight', 3, 'humanoid', 'medium'], ['Mage', 6, 'humanoid', 'medium'], ['Priest', 2, 'humanoid', 'medium'], ['Acolyte', 0.25, 'humanoid', 'medium'], ['Cultist', 0.125, 'humanoid', 'medium'], ['Cult Fanatic', 2, 'humanoid', 'medium'],
  ['Skeleton', 0.25, 'undead', 'medium'], ['Zombie', 0.25, 'undead', 'medium'], ['Ghoul', 1, 'undead', 'medium'], ['Ghast', 2, 'undead', 'medium'], ['Wight', 3, 'undead', 'medium'], ['Wraith', 5, 'undead', 'medium'], ['Mummy', 3, 'undead', 'medium'], ['Specter', 1, 'undead', 'medium'],
  ['Wolf', 0.25, 'beast', 'medium'], ['Dire Wolf', 1, 'beast', 'large'], ['Brown Bear', 1, 'beast', 'large'], ['Giant Spider', 1, 'beast', 'large'], ['Giant Rat', 0.125, 'beast', 'small'], ['Swarm of Rats', 0.25, 'beast', 'medium'], ['Swarm of Bats', 0.25, 'beast', 'medium'], ['Owlbear', 3, 'monstrosity', 'large'],
  ['Gray Ooze', 0.5, 'ooze', 'medium'], ['Ochre Jelly', 2, 'ooze', 'large'], ['Gelatinous Cube', 2, 'ooze', 'large'], ['Troglodyte', 0.25, 'humanoid', 'medium'], ['Grimlock', 0.25, 'humanoid', 'medium'], ['Darkmantle', 0.5, 'monstrosity', 'small'],
  ['Flesh Golem', 5, 'construct', 'medium'], ['Animated Armor', 1, 'construct', 'medium'], ['Flying Sword', 0.25, 'construct', 'small'], ['Homunculus', 0, 'construct', 'tiny'], ['Gargoyle', 2, 'elemental', 'medium'], ['Stone Golem', 10, 'construct', 'large'],
  ['Crocodile', 0.5, 'beast', 'large'], ['Otyugh', 5, 'aberration', 'large'], ['Gibbering Mouther', 2, 'aberration', 'medium'],
]
const cands: Candidate[] = SRD.map(([name, cr, type, size], i) => ({ id: `lib:creature:srd_${i}`, name, cr, xp: xpOfCr(cr), type, size, source: 'srd-2014' }))
const byId = new Map(cands.map((c) => [c.id, c]))

// ---- one room by hand: 8 by 5 cells, the door in the middle of the west wall -------------------------------------------------------------
{
  const d: MapDoc = emptyDoc(12, 9)
  const cells: number[] = []
  for (let y = 2; y < 7; y++) for (let x = 2; x < 10; x++) { cells.push(y * 12 + x); d.floor[y] = d.floor[y].slice(0, x) + '1' + d.floor[y].slice(x + 1) }
  const room: DungeonRoom = { n: 3, role: 'guard', name: 'Guard room', x: 2, y: 2, w: 8, h: 5, cells, doors: [{ x: 2, y: 4, dir: 3 }], objects: 0 }
  const c = (name: string) => cands.find((x) => x.name === name)!
  const monsters = [{ c: c('Bandit Captain'), count: 1 }, { c: c('Scout'), count: 2 }, { c: c('Bandit'), count: 3 }]
  const r = placeInRoom(d, room, 4 * 12 + 2, monsters, { boss: false, shape: 'leader', seed: 7 })
  const of = (role: string) => r.foes.filter((f) => f.role === role)
  const lead = of('leader')[0], archers = of('ranged'), melee = of('melee')
  check('a leader, those who shoot and the rest', !!lead && archers.length === 2 && melee.length === 3 && r.left === 0, r.foes.map((f) => `${f.name}:${f.role}@${f.x},${f.y}`).join(' '))
  check('the leader stands at the back of the room', lead.x >= 8, `${lead.x}`)
  check('the leader stands near the middle, not in a corner', Math.abs(lead.y - 4.5) <= 1.5, `${lead.y}`)
  check('those who shoot stand back', archers.every((a) => a.x >= 6.5), archers.map((a) => a.x).join())
  check('those who shoot are spread out', Math.hypot(archers[0].x - archers[1].x, archers[0].y - archers[1].y) >= 2)
  check('the rest stand between the door and the leader', melee.every((m) => m.x > 3 && m.x < lead.x), melee.map((m) => m.x).join())
  check('nobody stands in the doorway', r.foes.every((f) => !(Math.floor(f.x) === 2 && Math.floor(f.y) === 4)))
  // sentries keep the door: just inside, beside it
  const s = placeInRoom(d, room, 4 * 12 + 2, [{ c: c('Guard'), count: 4 }], { boss: false, shape: 'group', sentries: true, seed: 3 })
  const sentries = s.foes.filter((f) => f.role === 'sentry')
  check('two sentries in a guard room', sentries.length === 2)
  check('sentries stand just inside the door', sentries.every((f) => f.x <= 5.5), sentries.map((f) => `${f.x},${f.y}`).join(' '))
  check('sentries stand beside the way in, not in it', sentries.every((f) => Math.abs(f.y - 4.5) >= 1))
  // a big creature fits its whole size; one too big for what is left is said
  const big = placeInRoom(d, room, 4 * 12 + 2, [{ c: c('Hill Giant'), count: 1 }], { boss: true, shape: 'solo', seed: 1 })
  check('a huge boss takes 3 by 3 cells at the back', big.foes.length === 1 && big.foes[0].size === 3 && big.foes[0].role === 'boss' && big.foes[0].x >= 7.5, JSON.stringify(big.foes[0]))
  const crowd = placeInRoom(d, room, 4 * 12 + 2, [{ c: c('Ogre'), count: 12 }], { boss: false, shape: 'group', seed: 1 })
  check('what does not fit is counted', crowd.left > 0 && crowd.foes.length + crowd.left === 12, `${crowd.foes.length} placed, ${crowd.left} left`)
  // a horde crowds together
  const h = placeInRoom(d, room, 4 * 12 + 2, [{ c: c('Zombie'), count: 6 }], { boss: false, shape: 'horde', seed: 2 })
  const hx = h.foes.reduce((n, f) => n + f.x, 0) / 6, hy = h.foes.reduce((n, f) => n + f.y, 0) / 6
  check('a horde crowds round one spot', h.foes.every((f) => f.role === 'swarm' && Math.hypot(f.x - hx, f.y - hy) <= 2.3), h.foes.map((f) => `${f.x},${f.y}`).join(' '))
  // lurkers wait at the sides
  const l = placeInRoom(d, room, 4 * 12 + 2, [{ c: c('Giant Spider'), count: 2 }], { boss: false, shape: 'group', lurk: true, seed: 2 })
  check('lurkers wait along the walls at the sides', l.foes.every((f) => f.role === 'lurker' && Math.abs(f.y - 4.5) >= 1.4), l.foes.map((f) => `${f.x},${f.y}`).join(' '))
  // nothing stands on furniture that blocks
  const withTable: MapDoc = { ...d, objects: [{ id: 't1', kind: 'table', x: 9, y: 4.5, w: 2, h: 3, rot: 0, blocks: true }] }
  const t = placeInRoom(withTable, room, 4 * 12 + 2, monsters, { boss: false, shape: 'leader', seed: 7 })
  const occ = occupiedCells(withTable)
  check('nothing stands on a table', occ.size > 0 && t.foes.every((f) => !occ.has(Math.floor(f.y) * 12 + Math.floor(f.x))))
  check('the leader takes cover by the table', (() => { const f = t.foes.find((x) => x.role === 'leader')!; return Math.abs(f.x - 9) <= 2 })())
  check('a creature that casts or shoots is known by its name', isRanged(c('Mage')) && isRanged(c('Scout')) && !isRanged(c('Bandit')) && isRanged({ ...c('Bandit'), ranged: true }))
}

// ---- whole dungeons ------------------------------------------------------------------------------------------------------------------------
const footprint = (f: DocFoe) => { const out: [number, number][] = []; for (let dy = 0; dy < f.size; dy++) for (let dx = 0; dx < f.size; dx++) out.push([Math.floor(f.x - f.size / 2) + dx, Math.floor(f.y - f.size / 2) + dy]); return out }
let dungeons = 0, withBoss = 0, badCell = 0, overlap = 0, outside = 0, wrongKind = 0, bossBehind = 0, bossCases = 0, rangedBehind = 0, rangedCases = 0, total = 0
const counts: Record<string, number> = { few: 0, some: 0, many: 0 }
for (const kind of Object.keys(DUNGEON_KINDS) as DungeonKind[]) for (const seed of [1, 2, 3, 4, 5]) {
  const g = generateDungeon(48, 36, { ...defaultOptions(seed), kind, rooms: 9 })
  for (const fights of ['few', 'some', 'many'] as const) {
    const r = dungeonFoes(g.doc, g.rooms, kind, cands, { levels: [3, 3, 3, 3], system: '5e', preset: '', fights, seed })
    counts[fights] += r.fights.length
    if (fights !== 'some') continue
    dungeons++
    const bossRoom = [...g.rooms].filter((x) => x.role === DUNGEON_KINDS[kind].boss).sort((a, b) => b.n - a.n)[0]
    if (r.fights.some((f) => f.room === bossRoom?.n)) withBoss++
    const occ = occupiedCells(g.doc)
    const doors = new Set(g.rooms.flatMap((x) => x.doors.map((q) => q.y * g.doc.cols + q.x)))
    const preset = PRESETS.find((p) => p.id === PRESET_FOR_DUNGEON[kind])!
    const seen = new Set<number>()
    const fronts = roomFronts(g.doc, g.rooms, kind)
    for (const f of r.fights) {
      const room = g.rooms.find((x) => x.n === f.room)!
      const cells = new Set(room.cells)
      // the boss has a fight of any creatures when none of the dungeon's kind fit
      if (f.room !== bossRoom?.n) for (const m of f.monsters) if (!fits(preset, m.c) && !f.monsters.every((x) => !fits(preset, x.c))) wrongKind++
      for (const foe of f.foes) {
        total++
        for (const [x, y] of footprint(foe)) {
          const c = y * g.doc.cols + x
          if (g.doc.floor[y]?.[x] === '0' || occ.has(c) || doors.has(c)) badCell++
          if (!cells.has(c)) outside++
          if (seen.has(c)) overlap++
          seen.add(c)
        }
      }
      const boss = f.foes.find((x) => x.role === 'boss' || x.role === 'leader'), rest = f.foes.filter((x) => x.role === 'melee' || x.role === 'sentry')
      // how far from where the party comes in
      const fc = fronts.get(room.n)!, near = (x: number, y: number) => Math.hypot((fc % g.doc.cols) + 0.5 - x, Math.floor(fc / g.doc.cols) + 0.5 - y)
      if (boss && rest.length) {
        bossCases++
        const restDist = rest.reduce((n, x) => n + near(x.x, x.y), 0) / rest.length
        if (near(boss.x, boss.y) >= restDist - 0.5) bossBehind++
      }
      const ranged = f.foes.filter((x) => x.role === 'ranged'), melee = f.foes.filter((x) => x.role === 'melee')
      if (ranged.length && melee.length) {
        rangedCases++
        if (ranged.reduce((n, x) => n + near(x.x, x.y), 0) / ranged.length >= melee.reduce((n, x) => n + near(x.x, x.y), 0) / melee.length - 0.5) rangedBehind++
      }
    }
    // the same dungeon and seed place the same enemies
    if (seed === 1) {
      const again = dungeonFoes(g.doc, g.rooms, kind, cands, { levels: [3, 3, 3, 3], system: '5e', preset: '', fights, seed })
      check(`${DUNGEON_KINDS[kind].name}: the same seed places the same enemies`, JSON.stringify(again.fights.map((f) => f.foes.map((x) => [x.name, x.x, x.y]))) === JSON.stringify(r.fights.map((f) => f.foes.map((x) => [x.name, x.x, x.y]))))
    }
  }
}
{
  // a dwarf hold with no Underdark folk among the creatures: any creatures, and it says so
  const g = generateDungeon(48, 36, { ...defaultOptions(3), kind: 'dwarven', rooms: 9 })
  const r = dungeonFoes(g.doc, g.rooms, 'dwarven', cands, { levels: [3, 3, 3, 3], system: '5e', preset: '', fights: 'some', seed: 3 })
  check("no creatures of the dungeon's kind: any creatures, and a note says so", r.fights.length > 0 && r.notes.some((n) => n.includes('any creatures')), r.notes.join(' | '))
  // one the GM picked is kept even then
  const picked = dungeonFoes(g.doc, g.rooms, 'classic', cands, { levels: [3, 3, 3, 3], system: '5e', preset: 'underdark', fights: 'some', seed: 3 })
  check('a kind of foe the GM picked is kept', picked.fights.length === 0)
}
check('every dungeon has its boss', withBoss === dungeons, `${withBoss} of ${dungeons}`)
check('nobody stands off the floor, on furniture or in a doorway', badCell === 0, `${badCell} of ${total}`)
check('everybody stands in the room of their fight', outside === 0, `${outside}`)
check('no two creatures share a cell', overlap === 0, `${overlap}`)
check('the creatures are the kind that fits the dungeon', wrongKind === 0, `${wrongKind}`)
check('the boss stands further in than its people (nearly always)', bossBehind >= bossCases * 0.85, `${bossBehind} of ${bossCases}`)
check('those who shoot stand further in than those who fight close (mostly)', rangedBehind >= rangedCases * 0.75, `${rangedBehind} of ${rangedCases}`)
check('more fights asked for, more fights made', counts.few < counts.some && counts.some < counts.many, JSON.stringify(counts))
check('a crypt gets undead', (() => { const g = generateDungeon(48, 36, { ...defaultOptions(9), kind: 'crypt', rooms: 8 }); const r = dungeonFoes(g.doc, g.rooms, 'crypt', cands, { levels: [4, 4, 4, 4], system: '5e', preset: '', fights: 'many', seed: 9 }); return r.fights.length > 0 && r.fights.every((f) => f.monsters.every((m) => byId.get(m.c.id)!.type === 'undead')) })())
check('another kind of foe can be asked for', (() => { const g = generateDungeon(48, 36, { ...defaultOptions(4), kind: 'crypt', rooms: 8 }); const r = dungeonFoes(g.doc, g.rooms, 'crypt', cands, { levels: [3, 3, 3, 3], system: '5e', preset: 'bandits', fights: 'some', seed: 4 }); return r.fights.length > 0 && r.fights.every((f) => f.monsters.some((m) => /Bandit|Thug|Scout|Veteran/.test(m.c.name))) })())
{
  const g = generateDungeon(48, 36, { ...defaultOptions(2), kind: 'classic', rooms: 8 })
  check('no enemies when none are asked for', dungeonFoes(g.doc, g.rooms, 'classic', cands, { levels: [3], system: '5e', preset: '', fights: 'none', seed: 1 }).fights.length === 0)
  const noParty = dungeonFoes(g.doc, g.rooms, 'classic', cands, { levels: [], system: '5e', preset: '', fights: 'some', seed: 1 })
  check('without a party it says so', !noParty.fights.length && /party/.test(noParty.notes.join()))
  const r24 = dungeonFoes(g.doc, g.rooms, 'classic', cands, { levels: [3, 3, 3, 3], system: '5e-2024', preset: '', fights: 'some', seed: 1 })
  check('2024 rules give 2024 difficulties, the boss high', r24.fights.length > 0 && r24.fights.every((f) => ['low', 'moderate', 'high'].includes(f.difficulty)) && r24.fights.some((f) => f.difficulty === 'high'))
  // the creatures are kept with the map, and come back from storage as they were
  const r = dungeonFoes(g.doc, g.rooms, 'classic', cands, { levels: [3, 3, 3, 3], system: '5e', preset: '', fights: 'some', seed: 1 })
  const foes = r.fights.flatMap((f) => f.foes)
  const back = cleanDoc(JSON.parse(JSON.stringify({ ...g.doc, foes })))!
  check('creatures are kept with the map', back.foes.length === foes.length && back.foes.every((f, i) => f.ref === foes[i].ref && f.x === foes[i].x && f.role === foes[i].role && f.room === foes[i].room))
  check('a creature with a bad reference is dropped', cleanDoc({ ...g.doc, foes: [{ ...foes[0], ref: '../x' }] })!.foes.length === 0)
  check('an old map has no creatures', cleanDoc({ ...g.doc, foes: undefined })!.foes.length === 0)
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1) }
console.log('\nall passed')
