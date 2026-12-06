import { catalogItem } from './mapObjects'
import { DUNGEON_KINDS, type DungeonKind, type DungeonRoom, type RoleId } from './dungeon'
import type { Difficulty, RuleSystem } from './encounter'
import { difficulties, fits, generateEncounter, PRESET_FOR_DUNGEON, PRESETS, type Candidate, type GenResult, type Shape } from './encounterGen'
import { inObject, LIMITS, newId, objectBlocks, type DocFoe, type FoeRole, type MapDoc } from './mapdoc'

// Enemies for a generated dungeon: which rooms have a fight, what fight (the encounter generator makes it, of the kind of foe that fits the
// dungeon and of a difficulty that fits the room), and where each creature stands so the fight makes sense:
// - the party comes in by the door nearest the entrance, so "in front" and "at the back" of a room are measured by walking from that door;
// - a boss or leader stands at the back, in the middle, near something to hide behind; its people stand between it and the door;
// - archers and casters stand at the back and to the sides, next to cover, spread out to shoot across the room;
// - sentries stand just inside the door, beside it rather than in its way;
// - a horde crowds round one spot; things that lurk (in caves and dens) wait along the walls at the sides, to come at the party from the flanks;
// - nothing stands on furniture that blocks, in a doorway, or where a big creature does not fit.
// Everything is pure and seeded: the same dungeon, creatures and seed place the same enemies.

/** What each part in a fight is called. */
export const ROLE_NAMES: Record<FoeRole, { name: string }> = {
  boss: { name: 'Boss, at the back' },
  leader: { name: 'Leader, at the back' },
  ranged: { name: 'Shoots or casts from cover' },
  melee: { name: 'Fights close, between the door and the leader' },
  sentry: { name: 'Sentry, beside the door' },
  swarm: { name: 'One of a horde' },
  lurker: { name: 'Lurks at the side, to come from the flank' },
}

export type Fights = 'none' | 'few' | 'some' | 'many'
export const FIGHTS: { id: Fights; name: string }[] = [
  { id: 'none', name: 'No enemies' }, { id: 'few', name: 'A few fights' }, { id: 'some', name: 'Some fights' }, { id: 'many', name: 'Many fights' },
]

export interface FoeOptions {
  levels: number[]
  system: RuleSystem
  /** the kind of foe (an encounter generator preset); '' is the one that fits the kind of dungeon */
  preset: string
  fights: Fights
  seed: number
}

export interface RoomFight {
  room: number; name: string; difficulty: Difficulty
  monsters: { c: Candidate; count: number }[]
  foes: DocFoe[]
}
export interface FoesResult { fights: RoomFight[]; notes: string[] }

/** How likely a room of a kind is to hold a fight (with "some fights"), how hard (0 the easiest the rules have, 2 the hard one), and how the creatures come. */
interface Profile { chance: number; tier: 0 | 1 | 2; shapes: Shape[]; sentries?: boolean; lurk?: boolean }
const PROFILES: Partial<Record<RoleId, Profile>> = {
  entrance: { chance: 0.5, tier: 0, shapes: ['group'], sentries: true },
  guard: { chance: 0.9, tier: 1, shapes: ['group', 'leader'], sentries: true },
  barracks: { chance: 0.8, tier: 1, shapes: ['horde', 'group'] },
  armory: { chance: 0.4, tier: 0, shapes: ['group'] },
  storeroom: { chance: 0.3, tier: 0, shapes: ['group', 'solo'], lurk: true },
  kitchen: { chance: 0.4, tier: 0, shapes: ['group'] },
  hall: { chance: 0.7, tier: 1, shapes: ['group', 'horde', 'leader'] },
  shrine: { chance: 0.5, tier: 1, shapes: ['leader', 'group'] },
  temple: { chance: 0.6, tier: 1, shapes: ['leader', 'group'] },
  tomb: { chance: 0.6, tier: 1, shapes: ['group', 'horde'] },
  ossuary: { chance: 0.6, tier: 1, shapes: ['horde', 'group'] },
  library: { chance: 0.4, tier: 0, shapes: ['solo', 'leader'] },
  laboratory: { chance: 0.5, tier: 0, shapes: ['solo', 'leader'] },
  summoning: { chance: 0.7, tier: 1, shapes: ['leader'] },
  prison: { chance: 0.5, tier: 0, shapes: ['group'], sentries: true },
  torture: { chance: 0.5, tier: 0, shapes: ['leader', 'group'] },
  treasury: { chance: 0.5, tier: 1, shapes: ['solo'] },
  throne: { chance: 0.6, tier: 1, shapes: ['leader'] },
  forge: { chance: 0.4, tier: 0, shapes: ['group'] },
  quarters: { chance: 0.4, tier: 0, shapes: ['solo', 'leader'] },
  den: { chance: 0.8, tier: 1, shapes: ['solo', 'group'], lurk: true },
  cavern: { chance: 0.6, tier: 1, shapes: ['group', 'horde'], lurk: true },
  grove: { chance: 0.5, tier: 0, shapes: ['group', 'horde'], lurk: true },
  pool: { chance: 0.5, tier: 0, shapes: ['solo', 'group'], lurk: true },
  cistern: { chance: 0.5, tier: 0, shapes: ['group', 'solo'], lurk: true },
  collapsed: { chance: 0.3, tier: 0, shapes: ['group'], lurk: true },
  common: { chance: 0.8, tier: 1, shapes: ['group', 'horde'] },
  sleeping: { chance: 0.6, tier: 0, shapes: ['group', 'horde'] },
  loot: { chance: 0.4, tier: 0, shapes: ['solo', 'group'] },
  smuggler: { chance: 0.7, tier: 1, shapes: ['group', 'leader'] },
  well: { chance: 0.3, tier: 0, shapes: ['group'] },
  study: { chance: 0.3, tier: 0, shapes: ['solo'] },
  workshop: { chance: 0.4, tier: 0, shapes: ['group'] },
  menagerie: { chance: 0.7, tier: 1, shapes: ['group', 'horde'], lurk: true },
  empty: { chance: 0.2, tier: 0, shapes: ['group', 'solo'], lurk: true },
  gatehouse: { chance: 0.8, tier: 1, shapes: ['group', 'leader'], sentries: true },
  foyer: { chance: 0.4, tier: 0, shapes: ['group'], sentries: true },
  gallery: { chance: 0.4, tier: 0, shapes: ['group', 'solo'] },
  ballroom: { chance: 0.5, tier: 1, shapes: ['group', 'leader'] },
  dining: { chance: 0.5, tier: 1, shapes: ['group', 'leader'] },
  bedroom: { chance: 0.3, tier: 0, shapes: ['solo', 'leader'] },
  servants: { chance: 0.3, tier: 0, shapes: ['group'] },
  brewery: { chance: 0.4, tier: 0, shapes: ['group'] },
  mine: { chance: 0.6, tier: 1, shapes: ['group', 'horde'], lurk: true },
  depot: { chance: 0.4, tier: 0, shapes: ['group'] },
  shaft: { chance: 0.4, tier: 0, shapes: ['group'], sentries: true },
  yard: { chance: 0.5, tier: 0, shapes: ['group', 'horde'] },
  warden: { chance: 0.6, tier: 1, shapes: ['leader'] },
  mess: { chance: 0.6, tier: 1, shapes: ['group', 'horde'] },
  antechamber: { chance: 0.6, tier: 0, shapes: ['group', 'solo'], sentries: true },
  burial: { chance: 0.8, tier: 1, shapes: ['leader', 'solo'] },
  offerings: { chance: 0.5, tier: 1, shapes: ['solo', 'group'] },
  traphall: { chance: 0.4, tier: 0, shapes: ['group'], lurk: true },
  observatory: { chance: 0.6, tier: 1, shapes: ['leader', 'solo'] },
  scriptorium: { chance: 0.4, tier: 0, shapes: ['group', 'leader'] },
  dock: { chance: 0.7, tier: 1, shapes: ['group', 'leader'], sentries: true },
  hoardroom: { chance: 0.9, tier: 2, shapes: ['solo', 'leader'] },
  bonefield: { chance: 0.6, tier: 1, shapes: ['group', 'horde'], lurk: true },
  lavacave: { chance: 0.5, tier: 1, shapes: ['group', 'solo'], lurk: true },
  webhall: { chance: 0.8, tier: 1, shapes: ['group', 'horde'], lurk: true },
  slavepens: { chance: 0.5, tier: 0, shapes: ['group'], sentries: true },
  midden: { chance: 0.4, tier: 0, shapes: ['horde', 'group'], lurk: true },
  court: { chance: 0.5, tier: 1, shapes: ['group', 'horde'], lurk: true },
  greathall: { chance: 0.8, tier: 1, shapes: ['group', 'leader', 'horde'] },
  kennel: { chance: 0.7, tier: 1, shapes: ['horde', 'group'] },
  frozenhall: { chance: 0.5, tier: 1, shapes: ['group', 'solo'], lurk: true },
  flooded: { chance: 0.5, tier: 1, shapes: ['group', 'solo'], lurk: true },
  broodpool: { chance: 0.9, tier: 1, shapes: ['leader', 'solo'] },
  elemforge: { chance: 0.7, tier: 1, shapes: ['group', 'leader'] },
  stable: { chance: 0.3, tier: 0, shapes: ['group'] },
  trophy: { chance: 0.4, tier: 0, shapes: ['group', 'solo'] },
  baths: { chance: 0.3, tier: 0, shapes: ['group', 'solo'], lurk: true },
  garden: { chance: 0.3, tier: 0, shapes: ['group', 'solo'], lurk: true },
  warroom: { chance: 0.6, tier: 1, shapes: ['leader', 'group'] },
}
const DEFAULT_PROFILE: Profile = { chance: 0.4, tier: 0, shapes: ['group'] }
const BOSS_PROFILE: Profile = { chance: 1, tier: 2, shapes: ['leader', 'solo'] }
const SCALE: Record<Fights, number> = { none: 0, few: 0.5, some: 1, many: 1.6 }

/** Creatures that fight from afar, by what they are called (a world page can say so from its sheet too: Candidate.ranged). */
const RANGED = /\b(archers?|bowman|scout|sniper|crossbow\w*|mage|wizard|sorcerer|warlock|priest|acolyte|fanatic|shaman|adept|apprentice|necromancer|druid|spellcaster|caster|evoker|illusionist|conjurer|diviner|enchanter|abjurer|transmuter|hunter|sharpshooter|marksman|slinger|spitter|beholder|spectator|will-o'?-wisp|hag|lich|cleric|oracle|seer|witch)\b/i
export const isRanged = (c: Candidate) => !!c.ranged || RANGED.test(c.name)
const SIZE_CELLS: Record<string, number> = { tiny: 1, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 4 }
export const cellsOf = (c: Candidate) => SIZE_CELLS[(c.size ?? '').toLowerCase()] ?? 1

function rng(seed: number) {
  let a = (Math.floor(seed) >>> 0) || 1
  return () => { a ^= a << 13; a >>>= 0; a ^= a >> 17; a ^= a << 5; a >>>= 0; return a / 4294967296 }
}

/** The cells things stand on that a creature should not: furniture and the like (what blocks, and anything on the object layer a cell or bigger). */
export function occupiedCells(d: MapDoc): Set<number> {
  const out = new Set<number>()
  for (let y = 0; y < d.rows; y++) for (let x = 0; x < d.cols; x++) if ('lpW'.includes(d.terrain[y]?.[x] ?? '.')) out.add(y * d.cols + x)
  for (const o of d.objects) {
    const layer = o.layer ?? catalogItem(o.kind)?.layer ?? 'object'
    if (layer !== 'object') continue
    if (!objectBlocks(o) && o.w * o.h < 0.8) continue
    const r = Math.ceil(Math.max(o.w, o.h) / 2) + 1
    for (let y = Math.floor(o.y) - r; y <= Math.floor(o.y) + r; y++) for (let x = Math.floor(o.x) - r; x <= Math.floor(o.x) + r; x++) {
      if (x < 0 || y < 0 || x >= d.cols || y >= d.rows) continue
      if (inObject(o, x + 0.5, y + 0.5)) out.add(y * d.cols + x)
    }
  }
  return out
}

/** Steps from a start over the floor (four ways), for every floor cell it reaches; `allowed` keeps the walk inside a set. */
function walk(d: MapDoc, starts: number[], allowed?: Set<number>): Map<number, number> {
  const dist = new Map<number, number>()
  const q: number[] = []
  for (const s of starts) { dist.set(s, 0); q.push(s) }
  for (let i = 0; i < q.length; i++) {
    const c = q[i], x = c % d.cols, y = Math.floor(c / d.cols)
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= d.cols || ny >= d.rows) continue
      const n = ny * d.cols + nx
      if (dist.has(n) || d.floor[ny][nx] === '0' || (allowed && !allowed.has(n))) continue
      dist.set(n, dist.get(c)! + 1); q.push(n)
    }
  }
  return dist
}

interface Spot { cell: number; x: number; y: number; depth: number; side: number; cover: boolean; wall: boolean }

/** The cells under labels (room numbers and names, GM notes): a creature there hides them in the editor. */
function labelCells(d: MapDoc): Set<number> {
  const out = new Set<number>()
  for (const l of d.labels) {
    const half = (l.text.length * l.size * 0.55) / 2
    for (let x = Math.floor(l.x - half); x <= Math.floor(l.x + half); x++) for (let y = Math.floor(l.y - l.size / 2); y <= Math.floor(l.y + l.size / 2); y++) if (x >= 0 && y >= 0 && x < d.cols && y < d.rows) out.add(y * d.cols + x)
  }
  return out
}

/** Where each creature of a fight stands in a room. */
export function placeInRoom(d: MapDoc, room: DungeonRoom, front: number, monsters: { c: Candidate; count: number }[], o: { boss: boolean; shape: Shape; sentries?: boolean; lurk?: boolean; seed: number; taken?: Set<number> }): { foes: DocFoe[]; left: number } {
  const rand = rng(o.seed)
  const cols = d.cols
  const inRoom = new Set(room.cells)
  const occupied = occupiedCells(d)
  const labelled = labelCells(d)
  const doorCells = new Set(room.doors.map((q) => q.y * cols + q.x))
  const walkable = new Set(room.cells.filter((c) => !occupied.has(c)))
  walkable.add(front)
  const depthOf = walk(d, [front], walkable)
  const maxDepth = Math.max(1, ...depthOf.values())
  // the room's axis: from the door the party comes in by to the middle of the cells furthest from it
  const far = [...depthOf].filter(([, v]) => v >= maxDepth * 0.75).map(([c]) => c)
  const fx = front % cols + 0.5, fy = Math.floor(front / cols) + 0.5
  const bx = far.reduce((n, c) => n + (c % cols) + 0.5, 0) / Math.max(1, far.length), by = far.reduce((n, c) => n + Math.floor(c / cols) + 0.5, 0) / Math.max(1, far.length)
  const ax = bx - fx, ay = by - fy, alen = Math.hypot(ax, ay) || 1
  const spots: Spot[] = []
  for (const [c, dep] of depthOf) {
    if (c === front || doorCells.has(c) || occupied.has(c) || o.taken?.has(c)) continue
    const x = c % cols, y = Math.floor(c / cols)
    const near = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].map(([nx, ny]) => ny * cols + nx)
    const side = Math.abs(((x + 0.5 - fx) * ay - (y + 0.5 - fy) * ax) / alen)
    spots.push({ cell: c, x, y, depth: dep / maxDepth, side, cover: near.some((n) => occupied.has(n)), wall: near.some((n) => !inRoom.has(n)) })
  }
  const used = new Set<number>(o.taken ?? [])
  const placed: { x: number; y: number; role: FoeRole }[] = []
  // a creature `n` cells across stands on n×n cells from a top left one; all must be free floor of the room
  const footprint = (s: Spot, n: number): number[] | null => {
    const out: number[] = []
    for (let dy = 0; dy < n; dy++) for (let dx = 0; dx < n; dx++) {
      const x = s.x + dx, y = s.y + dy, c = y * cols + x
      if (x >= cols || y >= d.rows || !inRoom.has(c) || used.has(c) || occupied.has(c) || doorCells.has(c) || c === front) return null
      out.push(c)
    }
    return out
  }
  const score = (role: FoeRole, s: Spot, centre: { x: number; y: number }): number => {
    const spread = placed.length ? Math.min(...placed.map((p) => Math.hypot(p.x - centre.x, p.y - centre.y))) : 9
    const crowd = spread < 1.5 ? -1.5 : spread < 2 ? -0.3 : 0
    const jitter = rand() * 0.35
    switch (role) {
      case 'boss': case 'leader': return s.depth * 4 - s.side * 0.35 + (s.cover ? 0.5 : 0) + crowd + jitter
      case 'ranged': return -Math.abs(s.depth - 0.85) * 4 + (s.cover ? 1 : 0) + Math.min(s.side, 3) * 0.25 + (spread < 2.5 ? -1.2 : 0) + jitter
      case 'sentry': return -Math.abs(s.depth * maxDepth - 2) * 0.9 + Math.min(s.side, 2) * 0.6 + (s.wall ? 0.5 : 0) + crowd + jitter
      case 'lurker': return -Math.abs(s.depth - 0.5) * 2 + Math.min(s.side, 4) * 0.5 + (s.wall ? 0.8 : 0) + (s.cover ? 0.5 : 0) + (spread < 2 ? -1 : 0) + jitter
      case 'swarm': {
        const lead = placed.find((p) => p.role === 'swarm')
        return lead ? -Math.hypot(lead.x - centre.x, lead.y - centre.y) + (spread < 1 ? -3 : 0) + jitter * 0.5 : -Math.abs(s.depth - 0.5) * 3 - s.side * 0.3 + jitter
      }
      default: {
        // between the door and whoever leads them, across the way in
        const lead = placed.find((p) => p.role === 'boss' || p.role === 'leader')
        const target = lead ? 0.55 : 0.45
        return -Math.abs(s.depth - target) * 3.5 - Math.max(0, s.side - 2.5) * 0.5 + crowd + jitter
      }
    }
  }
  // who does what: the strongest leads (the boss in the boss's room), those who shoot stand back, sentries keep the door
  const roles: { c: Candidate; role: FoeRole }[] = []
  const sorted = [...monsters].sort((a, b) => b.c.xp - a.c.xp || (b.c.level ?? 0) - (a.c.level ?? 0))
  let sentries = o.sentries ? (o.shape === 'horde' ? 0 : 2) : 0
  sorted.forEach((m, mi) => {
    for (let i = 0; i < m.count; i++) {
      let role: FoeRole
      if (mi === 0 && i === 0 && m.count === 1 && (o.shape === 'leader' || o.shape === 'solo' || o.boss)) role = o.boss ? 'boss' : 'leader'
      else if (isRanged(m.c)) role = 'ranged'
      else if (o.shape === 'horde') role = 'swarm'
      else if (sentries > 0 && m.count > 1) { role = 'sentry'; sentries-- }
      else role = o.lurk ? 'lurker' : 'melee'
      roles.push({ c: m.c, role })
    }
  })
  // leaders first (the others place themselves by them), then those who shoot, then the rest
  const order: FoeRole[] = ['boss', 'leader', 'ranged', 'sentry', 'melee', 'lurker', 'swarm']
  roles.sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role))
  const foes: DocFoe[] = []
  let left = 0
  for (const r of roles) {
    const n = cellsOf(r.c)
    let best: { s: Spot; cells: number[]; v: number } | null = null
    for (const s of spots) {
      const cells = footprint(s, n)
      if (!cells) continue
      const v = score(r.role, s, { x: s.x + n / 2, y: s.y + n / 2 }) - (cells.some((c) => labelled.has(c)) ? 1.2 : 0)
      if (!best || v > best.v) best = { s, cells, v }
    }
    if (!best) { left++; continue }
    for (const c of best.cells) used.add(c)
    o.taken?.add(best.s.cell)
    const x = best.s.x + n / 2, y = best.s.y + n / 2
    placed.push({ x, y, role: r.role })
    foes.push({ id: newId(), x, y, ref: r.c.id, name: r.c.name, size: n, role: r.role, room: room.n })
  }
  return { foes, left }
}

/** Where the party comes into each room (a cell, by room number): by the doorway nearest the way in; the entrance room from its stairs, the
 * cell furthest from its doors. */
export function roomFronts(d: MapDoc, rooms: DungeonRoom[], kind: DungeonKind): Map<number, number> {
  const cols = d.cols
  const entrance = rooms.find((r) => r.role === DUNGEON_KINDS[kind].entrance) ?? rooms[0]
  const out = new Map<number, number>()
  if (!entrance) return out
  const fromDoors = walk(d, entrance.doors.map((q) => q.y * cols + q.x), new Set(entrance.cells))
  const start = entrance.doors.length ? [...fromDoors].sort((a, b) => b[1] - a[1])[0]?.[0] ?? entrance.cells[0] : entrance.cells[Math.floor(entrance.cells.length / 2)]
  const fromStart = walk(d, [start])
  for (const room of rooms) out.set(room.n, room === entrance ? start : room.doors.map((q) => q.y * cols + q.x).sort((a, b) => (fromStart.get(a) ?? 1e9) - (fromStart.get(b) ?? 1e9))[0] ?? room.cells[0])
  return out
}

/** Fights for the rooms of a generated dungeon, and where their creatures stand. */
export function dungeonFoes(d: MapDoc, rooms: DungeonRoom[], kind: DungeonKind, cands: Candidate[], o: FoeOptions): FoesResult {
  const notes: string[] = []
  if (o.fights === 'none' || !rooms.length) return { fights: [], notes }
  if (!o.levels.length) return { fights: [], notes: ['Say who the party is to place enemies.'] }
  if (!cands.length) return { fights: [], notes: ['There are no creatures to place: add some to the world or download the library.'] }
  const rand = rng(o.seed)
  const k = DUNGEON_KINDS[kind]
  let preset = o.preset || PRESET_FOR_DUNGEON[kind] || 'any'
  // the kind of foe the dungeon suggests, when none of the creatures are of that kind: any creature will do
  const own = PRESETS.find((p) => p.id === preset)
  if (!o.preset && own && preset !== 'any' && !cands.some((c) => fits(own, c))) {
    notes.push(`None of the creatures are ${own.name.toLowerCase()}, so the dungeon has any creatures.`)
    preset = 'any'
  }
  const diffs = difficulties(o.system)
  const fronts = roomFronts(d, rooms, kind)
  const occupied = occupiedCells(d)
  const bossRoom = [...rooms].filter((r) => r.role === k.boss).sort((a, b) => b.n - a.n)[0]
  const fights: RoomFight[] = []
  let total = 0
  for (const room of rooms) {
    const boss = room === bossRoom
    const p = boss ? BOSS_PROFILE : PROFILES[room.role] ?? DEFAULT_PROFILE
    if (!boss && rand() >= Math.min(0.95, p.chance * SCALE[o.fights])) continue
    const front = fronts.get(room.n)!
    const free = room.cells.filter((c) => !occupied.has(c)).length
    const max = Math.max(1, Math.min(boss ? 10 : 8, Math.floor(free / 2.5)))
    // the difficulty that fits the room; a room too small for it (or creatures too few, or none of them with space to stand) gets an easier fight
    let made: GenResult | null = null, difficulty = diffs[0].id
    let r: ReturnType<typeof placeInRoom> = { foes: [], left: 0 }
    for (let tier = Math.min(p.tier, diffs.length - 1); tier >= 0 && !r.foes.length; tier--) {
      difficulty = diffs[tier].id
      made = null
      // the boss always has a fight: of any creatures when none of the dungeon's own kind fit
      for (const pr of boss && !o.preset && preset !== 'any' ? [preset, 'any'] : [preset]) {
        for (const shape of [...p.shapes, 'any' as Shape]) {
          made = generateEncounter(cands, { levels: o.levels, difficulty, system: o.system, preset: pr, shape, max, seed: Math.floor(rand() * 1e9) })
          if (made) break
        }
        if (made) break
      }
      if (made) r = placeInRoom(d, room, front, made.monsters, { boss, shape: made.shape, sentries: p.sentries, lurk: p.lurk || kind === 'cave', seed: Math.floor(rand() * 1e9) })
    }
    if (!made || !r.foes.length) continue
    if (total + r.foes.length > LIMITS.foes) { notes.push(`A map holds ${LIMITS.foes} creatures: the last rooms have none.`); break }
    total += r.foes.length
    if (r.left) notes.push(`Room ${room.n} had no room for ${r.left} of its creatures.`)
    fights.push({ room: room.n, name: room.name, difficulty, monsters: made.monsters, foes: r.foes })
  }
  if (!fights.length) notes.push('No fight fits this party from these creatures. Try another kind of foe or more creatures.')
  return { fights, notes }
}
