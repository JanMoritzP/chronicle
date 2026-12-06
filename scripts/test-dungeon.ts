// The dungeon generator and the asset vocabulary it dresses rooms with.
// Run: npx esbuild scripts/test-dungeon.ts --bundle --platform=node --format=esm --outfile=<temp>/test-dungeon.mjs && node <temp>/test-dungeon.mjs
import { BUILT_IN_LIBRARY, classify, coverage, picturesLibrary, sizeIn, type AssetLibrary } from '../web/src/tabletop/assets'
import { defaultOptions, rng, DUNGEON_KINDS, fitSize, generateDungeon, kindDefaults, labelsOverlap, resolveCounts, ROOM_TYPES, searchRooms, type DungeonKind, type DungeonOptions, type DungeonRoom, type RoleId } from '../web/src/tabletop/dungeon'
import { cleanDoc, floorWalls, objectBlocks, objectLight, openingLine, type MapDoc } from '../web/src/tabletop/mapdoc'
import { Furnisher, type Dir, type RoomShape } from '../web/src/tabletop/dress'

let failed = 0
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }
const opts = (seed: number, more: Partial<DungeonOptions> = {}): DungeonOptions => ({ ...defaultOptions(seed), ...more })
const SEEDS = Array.from({ length: 40 }, (_, i) => i * 7919 + 13)
const floorOf = (d: MapDoc) => d.floor.map((r) => r.replace(/[^0]/g, '1')).join('/')

// ---- what an asset is for, read from its name ----
check('names say what a thing is for', classify('Barrel').includes('storage') && classify('Wooden_Chair_02').includes('seat') && classify('FA_Bookshelf_Large').includes('bookcase') && classify('candelabra').join() === 'light-stand,candles')
check('a phrase wins over its words: a torture rack is not a shelf, a weapon rack is not torture', classify('torture rack').join() === 'torture' && classify('Weapon Rack 2x1').join() === 'weapons')
check('camel case and plurals are read', classify('StoneSarcophagus').includes('tomb') && classify('pile of bones').includes('remains') && classify('Stairs_Down').includes('exit'))
check('tags count as much as the name', classify('IMG_2041.png', ['altar', 'temple']).includes('altar'))
check('nothing is made up for a name that says nothing', classify('IMG_2041.png').length === 0 && classify('final map v2').length === 0)
check('a size can be written in a name', JSON.stringify(sizeIn('table 2x1')) === '[2,1]' && JSON.stringify(sizeIn('rug_3 x 2.5')) === '[3,2.5]' && sizeIn('table') === null && sizeIn('0x0') === null)
const pics = picturesLibrary([
  { url: '/api/uploads/a1', filename: 'Barrel_oak.png', tags: [] },
  { url: '/api/uploads/a2', filename: 'big altar 2x1.webp', tags: [] },
  { url: '/api/uploads/a3', filename: 'IMG_0001.jpg', tags: [] },
  { url: '/api/uploads/a4', filename: 'thing.png', tags: ['torch'] },
])
check("the world's pictures that say what they are become a library", pics.assets.length === 3 && pics.assets.every((a) => a.kind === 'image' && a.image?.startsWith('/api/uploads/')))
const altar = pics.assets.find((a) => a.image === '/api/uploads/a2')!, torch = pics.assets.find((a) => a.image === '/api/uploads/a4')!
check('a picture takes the size in its name, else a usual one, and lights give light', altar.w === 2 && altar.h === 1 && torch.glow === true && torch.w < 1)
const cov = coverage(BUILT_IN_LIBRARY)
check('the built-in drawings cover what rooms ask for', ['table', 'seat', 'bed', 'bookcase', 'chest', 'altar', 'tomb', 'throne', 'light-wall', 'remains', 'storage', 'exit', 'column'].every((f) => (cov.get(f as never) ?? 0) > 0))

// ---- rooms: as many as asked ----
let exact = 0, total = 0
for (const s of SEEDS) for (const n of [3, 8, 14]) { total++; if (generateDungeon(40, 28, opts(s, { rooms: n })).rooms.length === n) exact++ }
check('the number of rooms is the number asked for', exact === total, `${exact}/${total}`)
const crowded = generateDungeon(12, 12, opts(1, { rooms: 20 }))
check('when they cannot fit it says so', crowded.rooms.length < 20 && crowded.notes.some((n) => n.includes('fit')))
let big = 0
for (const s of SEEDS.slice(0, 10)) if (generateDungeon(80, 60, opts(s, { rooms: 30 })).rooms.length === 30) big++
check('thirty rooms on a big map', big === 10, `${big}/10`)

// ---- the layout makes sense ----
const problems: string[] = []
for (const kind of Object.keys(DUNGEON_KINDS) as DungeonKind[]) for (const s of SEEDS.slice(0, 15)) {
  const { doc, rooms } = generateDungeon(44, 32, opts(s, { kind, rooms: 9 }))
  const fl = (x: number, y: number) => x >= 0 && y >= 0 && x < doc.cols && y < doc.rows && doc.floor[y][x] !== '0'
  const roomOf = new Map(rooms.flatMap((r, i) => r.cells.map((c) => [c, i] as const)))
  const inRoom = (x: number, y: number) => (x < 0 || y < 0 || x >= doc.cols || y >= doc.rows ? -1 : roomOf.get(y * doc.cols + x) ?? -1)
  // everything can be walked to from the entrance
  const start = rooms[0]
  let sx = -1, sy = -1
  for (let y = start.y; y < start.y + start.h && sx < 0; y++) for (let x = start.x; x < start.x + start.w; x++) if (fl(x, y)) { sx = x; sy = y; break }
  const seen = new Set([`${sx},${sy}`]), q = [[sx, sy]]
  while (q.length) { const [x, y] = q.pop()!; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = `${x + dx},${y + dy}`; if (fl(x + dx, y + dy) && !seen.has(k)) { seen.add(k); q.push([x + dx, y + dy]) } } }
  const floorCells = doc.floor.join('').replace(/0/g, '').length
  if (seen.size !== floorCells) problems.push(`${kind}/${s}: ${floorCells - seen.size} cells cannot be reached`)
  // a corridor touches a room only where it goes in
  let touches = 0
  for (let y = 0; y < doc.rows; y++) for (let x = 0; x < doc.cols; x++) {
    const r = inRoom(x, y)
    if (r < 0) continue
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const o = inRoom(x + dx, y + dy); if (fl(x + dx, y + dy) && o !== r) touches++ }
  }
  const mouths = rooms.reduce((s2, r) => s2 + r.doors.length, 0)
  if (touches !== mouths) problems.push(`${kind}/${s}: ${touches} places where a room meets a corridor, ${mouths} doorways`)
  // every door is on an edge with floor both sides, and no two on the same edge
  const keys = new Set<string>()
  for (const o of doc.openings) {
    const k = `${o.x},${o.y},${o.side}`
    const ok = o.side === 'n' ? fl(o.x, o.y) && fl(o.x, o.y - 1) : fl(o.x, o.y) && fl(o.x - 1, o.y)
    if (!ok || keys.has(k)) problems.push(`${kind}/${s}: door at ${k} ${ok ? 'twice' : 'not between floor'}`)
    keys.add(k)
  }
  if (kind === 'cave' && doc.openings.length) problems.push('a cave has doors')
  // numbers 1..n, 1 the entrance
  if (rooms.map((r) => r.n).join() !== rooms.map((_, i) => i + 1).join()) problems.push(`${kind}/${s}: rooms numbered ${rooms.map((r) => r.n).join()}`)
  if (rooms[0].role !== DUNGEON_KINDS[kind].entrance) problems.push(`${kind}/${s}: room 1 is ${rooms[0].role}`)
  if (!rooms.some((r) => r.role === DUNGEON_KINDS[kind].boss)) problems.push(`${kind}/${s}: no ${DUNGEON_KINDS[kind].boss}`)
  const bossName = (DUNGEON_KINDS[kind] as { bossName?: string }).bossName
  if (bossName && rooms.filter((r) => r.name === bossName).length !== 1) problems.push(`${kind}/${s}: no single room 1 is the boss's, ${rooms.filter((r) => r.name === bossName).length}`)
}
check('every room and corridor can be reached from the entrance', !problems.some((p) => p.includes('reached')), problems.filter((p) => p.includes('reached')).slice(0, 3).join('; '))
check('a corridor meets a room only at its doorways', !problems.some((p) => p.includes('doorways')), problems.filter((p) => p.includes('doorways')).slice(0, 3).join('; '))
check('doors are between floor, one per doorway, none in caves', !problems.some((p) => p.includes('door at') || p.includes('cave has')), problems.filter((p) => p.includes('door')).slice(0, 3).join('; '))
check('rooms are numbered 1 to n from the entrance, and there is a boss room', !problems.some((p) => p.includes('numbered') || p.includes('room 1') || p.includes('no ')), problems.filter((p) => p.includes('numbered') || p.includes('room 1') || p.includes('no ')).slice(0, 3).join('; '))
let loops = 0
for (const s of SEEDS) { const r = generateDungeon(44, 32, opts(s, { rooms: 10, loops: 1 })).rooms; if (r.reduce((a, b) => a + b.doors.length, 0) / 2 > r.length - 1) loops++ }
check('loops add corridors beyond the tree', loops > SEEDS.length / 2, `${loops}/${SEEDS.length}`)
const tree = SEEDS.every((s) => { const r = generateDungeon(44, 32, opts(s, { rooms: 10, loops: 0 })).rooms; return r.reduce((a, b) => a + b.doors.length, 0) / 2 <= r.length - 1 + 2 })
check('without loops it is (nearly) a tree', tree)

// ---- the same seed, the same dungeon ----
const one = generateDungeon(40, 28, opts(99)), two = generateDungeon(40, 28, opts(99))
check('the same seed makes the same dungeon', JSON.stringify(one.doc.floor) === JSON.stringify(two.doc.floor) && one.doc.objects.length === two.doc.objects.length && one.doc.openings.length === two.doc.openings.length)
check('other dressing keeps the same rooms', floorOf(generateDungeon(40, 28, opts(99, { intensity: 'lavish', content: { ...defaultOptions().content, floors: false } })).doc) === floorOf(one.doc))
check('the result is a valid map', cleanDoc(JSON.parse(JSON.stringify(one.doc)))?.objects.length === one.doc.objects.length && floorWalls(one.doc).length > 10)

// ---- dressing ----
const objs = (i: DungeonOptions['intensity']) => SEEDS.slice(0, 12).reduce((s, seed) => s + generateDungeon(40, 28, opts(seed, { intensity: i })).doc.objects.length, 0)
const bare = objs('bare'), sparse = objs('sparse'), normal = objs('normal'), lavish = objs('lavish')
check('more intensity, more things', bare === 0 && sparse < normal && normal < lavish, `${bare} < ${sparse} < ${normal} < ${lavish}`)
const bareDoc = generateDungeon(40, 28, opts(5, { intensity: 'bare' })).doc
check('bare is rooms, doors and numbers only', bareDoc.objects.length === 0 && bareDoc.lights.length === 0 && bareDoc.labels.length === 8 && bareDoc.openings.length > 0)
const KINDS_OF = (g: string) => BUILT_IN_LIBRARY.assets.filter((a) => a.fns.some((f) => ({ remains: 'grim', gore: 'grim', cage: 'grim', restraint: 'grim', torture: 'grim', chest: 'treasure', hoard: 'treasure' } as Record<string, string>)[f] === g)).map((a) => a.kind)
const without = (content: Partial<DungeonOptions['content']>) => SEEDS.slice(0, 10).flatMap((s) => (Object.keys(DUNGEON_KINDS) as DungeonKind[]).map((kind) => generateDungeon(40, 28, opts(s, { kind, content: { ...defaultOptions().content, ...content } })).doc))
const noGrim = without({ grim: false }), noTreasure = without({ treasure: false }), noLights = without({ lights: false }), noTraps = without({ traps: false })
check('no remains, blood or torture when that is off', noGrim.every((d) => !d.objects.some((o) => KINDS_OF('grim').includes(o.kind)) && !d.terrain.join('').includes('s')))
check('no treasure when that is off', noTreasure.every((d) => !d.objects.some((o) => KINDS_OF('treasure').includes(o.kind))))
check('no light when that is off', noLights.every((d) => d.lights.length === 0 && !d.objects.some((o) => objectLight(o))))
check('traps are GM notes only, and none when off', without({}).some((d) => d.labels.some((l) => l.text.startsWith('Trap') && l.gm)) && noTraps.every((d) => !d.labels.some((l) => l.text.startsWith('Trap'))) && without({}).every((d) => !d.objects.some((o) => o.kind === 'pressure-plate' || o.kind === 'spikes')))
const gm = generateDungeon(40, 28, opts(3)), pic = generateDungeon(40, 28, opts(3, { numbers: 'picture' })), none = generateDungeon(40, 28, opts(3, { numbers: 'none', content: { ...defaultOptions().content, traps: false } }))
check('room numbers for the GM name the room; in the picture they are numbers', gm.doc.labels.filter((l) => /^\d+ /.test(l.text)).every((l) => l.gm) && gm.doc.labels.some((l) => l.text === `1 ${gm.rooms[0].name}`) && pic.doc.labels.filter((l) => !l.gm).map((l) => l.text).sort((a, b) => +a - +b).join() === pic.rooms.map((r) => r.n).join() && none.doc.labels.length === 0)

// things stand on the floor of their room, out of each other's way and out of the doorways
let off = 0, onDoor = 0, clash = 0, count = 0
for (const s of SEEDS.slice(0, 20)) for (const kind of ['classic', 'temple', 'bandit', 'fortress'] as DungeonKind[]) {
  const { doc } = generateDungeon(44, 32, opts(s, { kind, intensity: 'lavish' }))
  const fl = (x: number, y: number) => x >= 0 && y >= 0 && x < doc.cols && y < doc.rows && doc.floor[y][x] !== '0'
  const door = new Set(doc.openings.flatMap((o) => (o.side === 'n' ? [`${o.x},${o.y}`, `${o.x},${o.y - 1}`] : [`${o.x},${o.y}`, `${o.x - 1},${o.y}`])))
  const solid = doc.objects.filter((o) => (o.layer ?? 'object') === 'object' && !['rug', 'round-rug', 'runner', 'coins', 'bones', 'blood', 'puddle', 'grate', 'magic-circle', 'trapdoor', 'mushrooms', 'web', 'chandelier', 'flowers'].includes(o.kind))
  for (const o of doc.objects) { count++; if (!fl(Math.floor(o.x), Math.floor(o.y))) off++ }
  for (const o of solid) if (objectBlocks(o) && door.has(`${Math.floor(o.x)},${Math.floor(o.y)}`)) onDoor++
  for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
    const a = solid[i], b = solid[j]
    if (Math.abs(a.x - b.x) < 0.2 && Math.abs(a.y - b.y) < 0.2) clash++
  }
}
check('every thing stands on floor', off === 0, `${off} of ${count}`)
check('nothing that blocks stands in a doorway', onDoor === 0, `${onDoor}`)
check('things do not stand on top of each other', clash === 0, `${clash}`)

// ---- libraries ----
const nothing = generateDungeon(40, 28, opts(4, { libraries: [], required: [{ role: 'guard', count: 1 }] }))
check('with no library there is nothing to place, and it says what was missing', nothing.doc.objects.length === 0 && nothing.missing.includes('table'))
const fake: AssetLibrary = {
  id: 'pack', name: 'A pack', assets: ['Barrel 1x1', 'Crate', 'Table 2x1', 'Chair', 'Wall Torch', 'Weapon Rack 2x1', 'Bed 1x2', 'Bookshelf 2x1', 'Altar 2x1', 'Throne', 'Stairs 2x2', 'Bones', 'Chest']
    .map((n, i) => picturesLibrary([{ url: `/api/asset-packs/pack/${i}.webp`, filename: n, tags: [] }]).assets[0]),
}
const packOnly = generateDungeon(40, 28, opts(8, { libraries: [fake] }))
check('a pack alone dresses the rooms with its pictures only', packOnly.doc.objects.length > 10 && packOnly.doc.objects.every((o) => o.kind === 'image' && o.image?.startsWith('/api/asset-packs/pack/')) && cleanDoc(JSON.parse(JSON.stringify(packOnly.doc)))?.objects.length === packOnly.doc.objects.length)
check('what the pack has not got is named', packOnly.missing.length > 0 && !packOnly.missing.includes('table'))
const both = generateDungeon(40, 28, opts(8, { libraries: [BUILT_IN_LIBRARY, fake] }))
check("with a pack and the drawings, the pack's pictures come first and the drawings fill the gaps", both.doc.objects.filter((o) => o.kind === 'image').length > both.doc.objects.length / 3 && both.doc.objects.some((o) => o.kind !== 'image') && both.missing.length < packOnly.missing.length)

// ---- rooms it must have ----
check('kinds of room are found by name, other words and what is in them', searchRooms('books').some((r) => r.id === 'library') && ['pool', 'cistern', 'well'].every((id) => searchRooms('water').some((r) => r.id === id)) && searchRooms('jail').some((r) => r.id === 'prison') && searchRooms('cages').some((r) => r.id === 'menagerie') && searchRooms('zzz').length === 0)
check('every kind of room has words to find it by', ROOM_TYPES.every((r) => r.words.length > 3 && r.hint.length > 3))
const req = (role: RoleId, count: number) => ({ role, count })
const countOf = (rooms: { role: string }[], role: string) => rooms.filter((r) => r.role === role).length
let exactly = true, kept = true
for (const s2 of SEEDS) {
  const r = generateDungeon(44, 32, opts(s2, { rooms: 8, required: [req('library', 2), req('forge', 1)] }))
  if (countOf(r.rooms, 'library') !== 2 || countOf(r.rooms, 'forge') !== 1) exactly = false
  if (r.rooms.length !== 8 || r.notes.length) kept = false
}
check('rooms it must have are there exactly that many times', exactly)
check('they take the place of rooms by chance: still the rooms asked for', kept)
check('any room in any kind of dungeon: a library in a cave', SEEDS.slice(0, 10).every((s2) => countOf(generateDungeon(44, 32, opts(s2, { kind: 'cave', required: [req('library', 1)] })).rooms, 'library') === 1))
const more = generateDungeon(60, 44, opts(3, { rooms: 4, required: [req('guard', 3), req('library', 2)] }))
check('when more are asked for than there are rooms, there are more rooms and it says so', more.rooms.length === 8 && countOf(more.rooms, 'guard') === 3 && countOf(more.rooms, 'library') === 2 && more.notes.some((n) => n.startsWith('8 rooms instead of 4')))
check('0 is never', SEEDS.every((s2) => { const r = generateDungeon(44, 32, opts(s2, { rooms: 12, required: [req('torture', 0), req('prison', 0), req('treasury', 0)] })).rooms; return !r.some((x) => ['torture', 'prison', 'treasury'].includes(x.role)) }))
check("the boss's room counts towards a throne room asked for", SEEDS.slice(0, 10).every((s2) => { const r = generateDungeon(44, 32, opts(s2, { required: [req('throne', 1)] })); return countOf(r.rooms, 'throne') === 1 && r.rooms.length === 8 && !r.notes.length }))
const crowd = generateDungeon(16, 12, opts(2, { rooms: 3, required: [req('library', 6)] }))
check('when they cannot all fit it says which are missing', crowd.notes.some((n) => n.includes('No room was left for: Library')))
check('every kind of room is furnished from the built-in drawings', ROOM_TYPES.every((t) => generateDungeon(50, 40, opts(5, { rooms: 4, required: [req(t.id, 1)] })).missing.length === 0))

// ---- ranges: how many rooms and how many of each, chosen by the seed ----
{
  const sizes = new Set<number>(), libs = new Set<number>()
  let inRange = true, same = true
  for (const s2 of SEEDS) {
    const o = opts(s2, { rooms: [5, 9], required: [{ role: 'library', min: 1, max: 3 }] })
    const c = resolveCounts(o)
    if (c.rooms < 5 || c.rooms > 9 || c.required[0].count < 1 || c.required[0].count > 3) inRange = false
    if (JSON.stringify(resolveCounts(o)) !== JSON.stringify(c)) same = false
    const r = generateDungeon(48, 36, o)
    sizes.add(r.rooms.length); libs.add(countOf(r.rooms, 'library'))
    if (r.rooms.length !== c.rooms || countOf(r.rooms, 'library') !== c.required[0].count) inRange = false
  }
  check('rooms from and to: always within, the dungeon as chosen', inRange, [...sizes].join() + ' / ' + [...libs].join())
  check('the same seed chooses the same numbers', same)
  check('the numbers vary with the seed', sizes.size >= 4 && libs.size === 3)
  check('an exact count is still exactly that', SEEDS.slice(0, 10).every((s2) => resolveCounts(opts(s2, { rooms: 7, required: [{ role: 'forge', count: 2 }] })).required[0].count === 2))
  const kindsFit = (Object.keys(DUNGEON_KINDS) as DungeonKind[]).filter((k) => {
    const d = kindDefaults(k)
    return d.rooms[0] > d.rooms[1] || d.rooms[0] < 3 || 3 + d.required.reduce((n, r) => n + r.max, 0) > d.rooms[1] || d.required.some((r) => r.min > r.max)
  })
  check("every kind's own rooms fit within its number of rooms", kindsFit.length === 0, kindsFit.join())
  check('there are many kinds of dungeon and of room', Object.keys(DUNGEON_KINDS).length >= 20 && ROOM_TYPES.length >= 60, `${Object.keys(DUNGEON_KINDS).length} kinds, ${ROOM_TYPES.length} rooms`)
}

// ---- layouts: each kind laid out its own way ----
{
  const cx = (r: { x: number; w: number }) => r.x + r.w / 2, cy = (r: { y: number; h: number }) => r.y + r.h / 2
  const layoutOf = (k: DungeonKind) => ('layout' in DUNGEON_KINDS[k] ? (DUNGEON_KINDS[k] as { layout: string }).layout : 'scatter')
  const of = (layout: string) => (Object.keys(DUNGEON_KINDS) as DungeonKind[]).filter((k) => layoutOf(k) === layout)
  check('every way of laying out is used', ['scatter', 'hub', 'chain', 'grid', 'mirror'].every((l) => of(l).length > 0))
  let hubOk = 0, hubAll = 0, chainOk = 0, chainAll = 0, gridOk = 0, gridAll = 0, mirrorOk = 0, mirrorAll = 0
  const bad: string[] = []
  for (const s2 of SEEDS.slice(0, 12)) {
    // a hub: the great room is the biggest and nearest the middle
    for (const k of of('hub')) {
      const r = generateDungeon(52, 40, opts(s2, { kind: k, rooms: 9 })), hubRole = (DUNGEON_KINDS[k] as { hub: RoleId }).hub
      const hub = r.rooms.find((x) => x.role === hubRole)
      hubAll++
      const d = (x: DungeonRoom) => Math.hypot(cx(x) - 26, cy(x) - 20)
      if (hub && r.rooms.every((x) => x === hub || (x.cells.length <= hub.cells.length && d(x) >= d(hub)))) hubOk++; else bad.push(`hub ${k} ${s2}`)
    }
    // a chain: the way in at one end, the boss at the far end (rooms are numbered from the way in)
    for (const k of of('chain')) {
      const r = generateDungeon(52, 40, opts(s2, { kind: k, rooms: 9, loops: kindDefaults(k).loops }))
      const entry = r.rooms[0], boss = r.rooms.filter((x) => x.role === DUNGEON_KINDS[k].boss).at(-1)!
      chainAll++
      if (entry.role === DUNGEON_KINDS[k].entrance && boss.n >= r.rooms.length - 2) chainOk++; else bad.push(`chain ${k} ${s2}: boss ${boss.n}`)
    }
    // a grid: every room in a row and a column with others
    for (const k of of('grid')) {
      const r = generateDungeon(52, 40, opts(s2, { kind: k, rooms: 9 }))
      gridAll++
      const lined = r.rooms.filter((x) => r.rooms.some((o) => o !== x && (Math.abs(cx(o) - cx(x)) <= 1.5 || Math.abs(cy(o) - cy(x)) <= 1.5))).length
      if (lined === r.rooms.length) gridOk++; else bad.push(`grid ${k} ${s2}`)
    }
    // a mirror: every room either on the middle line or the twin of one on the other side
    for (const k of of('mirror')) {
      const r = generateDungeon(52, 40, opts(s2, { kind: k, rooms: 9 }))
      mirrorAll++
      const ok = r.rooms.every((x) => Math.abs(cx(x) - 26) <= 0.5 || r.rooms.some((o) => o !== x && Math.abs(cx(o) - (52 - cx(x))) <= 0.5 && o.y === x.y && o.w === x.w && o.h === x.h))
      if (ok) mirrorOk++; else bad.push(`mirror ${k} ${s2}`)
    }
  }
  check('a hub: the great room is the biggest and in the middle', hubOk >= hubAll * 0.9, `${hubOk} of ${hubAll}`)
  check('a chain: the way in at one end, the boss at the far end', chainOk >= chainAll * 0.9, `${chainOk} of ${chainAll}`)
  check('a grid: rooms in rows and columns', gridOk >= gridAll * 0.9, `${gridOk} of ${gridAll}`)
  check('a mirror: the same either side of the middle line', mirrorOk >= mirrorAll * 0.9, `${mirrorOk} of ${mirrorAll}`)
  if (bad.length) console.log('  not as laid out:', bad.slice(0, 12).join(', '))
}

// ---- a map as big as the rooms need, and each kind as it comes says nothing ----
{
  const quiet: string[] = [], small: string[] = [], short: string[] = []
  for (const k of Object.keys(DUNGEON_KINDS) as DungeonKind[]) for (const s2 of SEEDS.slice(0, 6)) {
    const d = kindDefaults(k)
    const r = generateDungeon(30, 20, opts(s2, { kind: k, rooms: d.rooms, loops: d.loops, required: d.required, fit: true }))
    if (r.notes.length) quiet.push(`${k}/${s2}: ${r.notes.join(' ')}`)
    if (r.rooms.length < resolveCounts({ seed: s2, rooms: d.rooms }).rooms) short.push(`${k}/${s2}`)
    const sizes = r.rooms.map((x) => x.cells.length).sort((a, b) => a - b)
    if (sizes[Math.floor(sizes.length / 2)] < (k === 'warren' ? 12 : 20)) small.push(`${k}/${s2}: ${sizes.join(',')}`)
  }
  check("a kind's own settings need no explaining (no notes)", quiet.length === 0, quiet.slice(0, 3).join('; '))
  check('a map made to fit has all the rooms', short.length === 0, short.slice(0, 5).join(', '))
  check('a map made to fit has rooms big enough to furnish and fight in', small.length === 0, small.slice(0, 3).join('; '))
  const f8 = fitSize('classic', 8), f20 = fitSize('classic', 20)
  check('more rooms, a bigger map, within the limits', f20.cols > f8.cols && f20.rows > f8.rows && f8.cols >= 16 && fitSize('dragon', 40).cols <= 150)
}

// ---- how it looks ----
{
  const asym: string[] = [], stubs: string[] = [], overlap: string[] = [], offLabel: string[] = []
  for (const k of Object.keys(DUNGEON_KINDS) as DungeonKind[]) for (const s2 of SEEDS.slice(0, 8)) {
    const { doc, rooms } = generateDungeon(51 + (s2 % 2), 38, opts(s2, { kind: k, rooms: 9 }))
    const fl = (x: number, y: number) => x >= 0 && y >= 0 && x < doc.cols && y < doc.rows && doc.floor[y][x] !== '0'
    // a mirrored kind is the same either side, floor and doors
    if ((DUNGEON_KINDS[k] as { layout?: string }).layout === 'mirror' && rooms.length === 9) {
      const flat = doc.floor.map((row) => row.replace(/[^0]/g, '1'))
      const doors = (o: { x: number; y: number; side: string; len: number; kind: string }) => o.side === 'n' ? `n${o.x},${o.y},${o.len},${o.kind}` : `w${o.x},${o.y},${o.len},${o.kind}`
      const mirrorDoor = (o: { x: number; y: number; side: string; len: number; kind: string }) => o.side === 'n' ? `n${doc.cols - o.x - o.len},${o.y},${o.len},${o.kind}` : `w${doc.cols - o.x},${o.y},${o.len},${o.kind}`
      const set = new Set(doc.openings.map(doors))
      if (!flat.every((row) => row === [...row].reverse().join('')) || !doc.openings.every((o) => set.has(mirrorDoor(o)))) asym.push(`${k}/${s2}`)
    }
    // passages have no stubs: every cell of a corridor (not a cave tunnel) has floor on two sides or more
    const inRoom = new Set(rooms.flatMap((r) => r.cells))
    if (!(DUNGEON_KINDS[k] as { shape?: string }).shape) for (let y = 0; y < doc.rows; y++) for (let x = 0; x < doc.cols; x++) {
      if (!fl(x, y) || inRoom.has(y * doc.cols + x)) continue
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => fl(x + dx, y + dy)).length < 2) { stubs.push(`${k}/${s2} at ${x},${y}`); break }
    }
    // traps never cover another label, and a room's name is on its own floor
    const traps = doc.labels.filter((l) => l.text.startsWith('Trap'))
    for (const t of traps) if (doc.labels.some((o) => o !== t && labelsOverlap(o, t))) overlap.push(`${k}/${s2}: ${t.text}`)
    for (const r of rooms) {
      const l = doc.labels.find((x) => x.text === `${r.n} ${r.name}`)
      if (!l || !r.cells.includes(Math.floor(l.y) * doc.cols + Math.floor(l.x))) offLabel.push(`${k}/${s2}: ${r.n}`)
    }
  }
  check('a mirrored dungeon is mirrored cell for cell, corridors and doors too', asym.length === 0, asym.slice(0, 4).join(', '))
  check('corridors and wide passages have no stubs', stubs.length === 0, stubs.slice(0, 4).join('; '))
  check('trap notes never cover another label', overlap.length === 0, overlap.slice(0, 3).join('; '))
  check("a room's name stands on its own floor", offLabel.length === 0, offLabel.slice(0, 4).join('; '))
  const cavern = generateDungeon(50, 40, opts(5, { kind: 'cave', rooms: 6 })).rooms
  const lopsided = (r: DungeonRoom) => r.cells.some((c) => { const x = c % 50, y = Math.floor(c / 50); return !r.cells.includes(y * 50 + (2 * r.x + r.w - 1 - x)) })
  check('caverns are uneven: not boxes, and not the same either side', cavern.every((r) => r.cells.length < r.w * r.h * 0.95) && cavern.filter(lopsided).length >= cavern.length / 2)
  const things = (r: ReturnType<typeof generateDungeon>) => r.rooms.reduce((s2, x) => s2 + x.objects, 0) / r.rooms.length
  check('a big room holds more than a small one of the same kind', things(generateDungeon(80, 60, opts(7, { rooms: 5 }))) > things(generateDungeon(36, 26, opts(7, { rooms: 5 }))) * 1.8)
}

// ---- edges that are not blocks ----
{
  const open: string[] = [], doorsCut: string[] = []
  let cut = 0, smooth = 0
  for (const k of Object.keys(DUNGEON_KINDS) as DungeonKind[]) for (const s2 of SEEDS.slice(0, 3)) {
    const { doc } = generateDungeon(48, 36, opts(s2, { kind: k, rooms: 8 }))
    if (doc.edges === ((DUNGEON_KINDS[k] as { shape?: string }).shape === 'cave' ? 'smooth' : 'cut')) (doc.edges === 'smooth' ? smooth++ : cut++)
    const walls = floorWalls(doc), ends = new Map<string, number>()
    for (const w of walls) for (const p of [`${w.x1},${w.y1}`, `${w.x2},${w.y2}`]) ends.set(p, (ends.get(p) ?? 0) + 1)
    if ([...ends.values()].some((n) => n % 2)) open.push(`${k}/${s2}`)
    // a door stands in its doorway as before: both its ends are on a wall
    const onWall = (x: number, y: number) => walls.some((w) => Math.abs((w.x2 - w.x1) * (y - w.y1) - (w.y2 - w.y1) * (x - w.x1)) < 1e-6 && x >= Math.min(w.x1, w.x2) - 1e-6 && x <= Math.max(w.x1, w.x2) + 1e-6 && y >= Math.min(w.y1, w.y2) - 1e-6 && y <= Math.max(w.y1, w.y2) + 1e-6)
    for (const o of doc.openings) { const l = openingLine(o); if (!onWall(l.x1, l.y1) || !onWall(l.x2, l.y2)) { doorsCut.push(`${k}/${s2}`); break } }
  }
  const kinds = Object.keys(DUNGEON_KINDS).length * 3
  check('built dungeons have their steps and bends cut, caves smooth edges', cut + smooth === kinds && smooth > 0 && cut > 0, `${cut} + ${smooth} of ${kinds}`)
  check('their walls close all round', open.length === 0, open.slice(0, 4).join(', '))
  check('doors stay in their doorways', doorsCut.length === 0, doorsCut.slice(0, 4).join(', '))
}

// ---- rooms planned as a whole ----
{
  const lib = (id: string) => BUILT_IN_LIBRARY.assets.find((a) => a.kind === id)!
  // a hall ten wide and twelve deep, the way in at the bottom, off to one side
  const hall = (doorX: number): RoomShape => ({ cols: 30, has: (x, y) => x >= 2 && x < 12 && y >= 2 && y < 14, x: 2, y: 2, w: 10, h: 12, doors: [{ x: doorX, y: 13, dir: 0 as Dir }] })
  const furnish = (room: RoomShape, formal: boolean) => {
    const f = new Furnisher(room, rng(5), formal)
    f.place({ fn: 'altar', place: 'focus', n: [1, 1] }, lib('altar'), 1)
    f.place({ fn: 'candles', place: 'flank', n: [2, 2] }, lib('candles') ?? lib('brazier'), 2)
    f.place({ fn: 'pews', place: 'rows', n: [4, 4] }, lib('pews'), 4)
    f.place({ fn: 'runner', place: 'walkway', n: [1, 1] }, lib('runner'), 1)
    f.place({ fn: 'banner', place: 'wall', n: [2, 2] }, lib('banner'), 2)
    return f.placed
  }
  const formal = furnish(hall(4), true), mid = 7
  const of = (fn: string) => formal.filter((p) => p.fn === fn)
  const mirrored = (fn: string) => of(fn).every((p) => of(fn).some((q) => Math.abs(q.o.x - (2 * mid - p.o.x)) < 0.05 && Math.abs(q.o.y - p.o.y) < 0.05))
  check('a formal room faces the wall opposite the way in, the altar on its middle line', of('altar').length === 1 && Math.abs(of('altar')[0].o.x - mid) < 0.05 && of('altar')[0].o.y < 4)
  check('even when the door is off to one side', Math.abs(furnish(hall(9), true).find((p) => p.fn === 'altar')!.o.x - mid) < 0.05)
  check('the carpet runs up the middle to the altar', of('runner').length === 1 && Math.abs(of('runner')[0].o.x - mid) < 0.05 && of('runner')[0].box.y0 >= of('altar')[0].box.y1)
  check('pews stand in pairs either side of it, facing the altar', of('pews').length >= 4 && of('pews').length % 2 === 0 && mirrored('pews') && of('pews').every((p) => p.o.rot === 180))
  check('what hangs on the walls hangs in pairs', of('banner').length >= 2 && mirrored('banner'))
  check('nothing stands in the aisle', formal.filter((p) => p.layer === 'object').every((p) => p.box.x1 <= mid - 0.4 || p.box.x0 >= mid + 0.4 || p.fn === 'altar'))
  // a bed with its chest at its foot, a desk with its chair in front
  const bedroom: RoomShape = { cols: 30, has: (x, y) => x >= 2 && x < 8 && y >= 2 && y < 7, x: 2, y: 2, w: 6, h: 5, doors: [{ x: 4, y: 6, dir: 0 as Dir }] }
  const f = new Furnisher(bedroom, rng(3))
  f.place({ fn: 'bed', place: 'wall', n: [1, 1] }, lib('bed'), 1)
  f.place({ fn: 'chest', place: 'foot', of: 'bed', n: [1, 1] }, lib('chest'), 1)
  f.place({ fn: 'desk', place: 'wall', n: [1, 1] }, lib('desk'), 1)
  f.place({ fn: 'seat', place: 'around', n: [1, 1] }, lib('chair'), 1)
  const bed = f.placed.find((p) => p.fn === 'bed')!, chest = f.placed.find((p) => p.fn === 'chest'), desk = f.placed.find((p) => p.fn === 'desk')!, seat = f.placed.find((p) => p.fn === 'seat')
  const front = (p: typeof bed) => { const r = (p.o.rot * Math.PI) / 180; return { x: -Math.sin(r), y: Math.cos(r) } }
  const ahead = (a: typeof bed, b: typeof bed) => { const v = front(a); return (b.o.x - a.o.x) * v.x + (b.o.y - a.o.y) * v.y }
  check('a chest stands at the foot of the bed', !!chest && ahead(bed, chest) > bed.o.h / 2 && Math.abs((chest.o.x - bed.o.x) * front(bed).y - (chest.o.y - bed.o.y) * front(bed).x) < 0.05)
  check("a desk's chair is in front of it, facing it", !!seat && ahead(desk, seat) > desk.o.h / 2 && (seat.o.rot - desk.o.rot + 360) % 360 === 180)
  // a picture too big for the room is passed over for one that fits
  const tables: AssetLibrary = { id: 'pack', name: 'Tables', assets: ['Table 12x10', 'Table 2x1', 'Chair'].map((n, i) => picturesLibrary([{ url: `/api/asset-packs/pack/t${i}.webp`, filename: n, tags: [] }]).assets[0]) }
  const guarded = SEEDS.slice(0, 6).map((s2) => generateDungeon(40, 28, opts(s2, { libraries: [tables], required: [{ role: 'guard', count: 2 }] })).doc)
  check('a table too big for the room is passed over for one that fits', guarded.every((d) => d.objects.some((o) => o.image === '/api/asset-packs/pack/t1.webp') && !d.objects.some((o) => o.image === '/api/asset-packs/pack/t0.webp')))
}

// ---- every kind, and fast enough ----
const kindsOk = (Object.keys(DUNGEON_KINDS) as DungeonKind[]).every((kind) => { const r = generateDungeon(40, 28, opts(11, { kind })); return r.rooms.length === 8 && r.missing.length === 0 })
check('every kind of dungeon is made in full from the built-in drawings', kindsOk)
const t0 = performance.now()
generateDungeon(150, 150, opts(1, { rooms: 40, intensity: 'lavish' }))
const ms = performance.now() - t0
check('the biggest map takes under two seconds', ms < 2000, `${Math.round(ms)} ms`)

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
