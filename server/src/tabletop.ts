import { z } from 'zod'
import { effectSchema } from './effects.js'

// Rules of the tabletop that need no database: who is what at the table, who may do what to a token, and the shape of every message.
// The table channel (table.ts) calls these for every message, so the rules live in one place and are tested without a server.

export type TableRole = 'gm' | 'player' | 'spectator'

export const settingsSchema = z.object({
  /** Accounts that may run the table besides the owner. */
  gms: z.array(z.string().max(64)).max(20).default([]),
  /** Assistant GMs: they run scenes, tokens and combat and see what the GM sees, but cannot change the table's rules, its people or delete scenes. */
  assistants: z.array(z.string().max(64)).max(20).default([]),
  /** What players may do. Spectators can do none of it. */
  playersMoveOwn: z.boolean().default(true),
  playersCreateTokens: z.boolean().default(false),
  playersEditOwnStats: z.boolean().default(true),
  playersOpenDoors: z.boolean().default(false),
  playersDraw: z.boolean().default(true),
  playersPing: z.boolean().default(true),
  playersRuler: z.boolean().default(true),
  /** Players bring in summons and familiars beside their own tokens, even when they may not add tokens of any kind. */
  playersSummon: z.boolean().default(true),
  /** Walls, closed doors and windows stop the players' tokens. The GM can still pass by holding Ctrl. */
  wallsBlockMovement: z.boolean().default(true),
  /** Players see each other's cursors. */
  showCursors: z.boolean().default(true),
  /** Spectators (a stream, a screen at the table) see what the party sees, under the fog and in the dark, not the whole map. */
  spectatorsFog: z.boolean().default(true),
  /** Players see through each other's tokens (a party that looks out for each other). */
  sharedVision: z.boolean().default(false),
  /** Players are told in words how hurt a creature is whose hit points are kept from them ("Bloodied"). */
  healthWords: z.boolean().default(false),
  /** What happens to a token at 0 hit points: it fades, it goes under the living, and (a creature nobody plays) it leaves the fight. */
  downFade: z.boolean().default(true),
  downUnder: z.boolean().default(true),
  downOut: z.boolean().default(false),
  /** What the table writes back into the world: the characters met the people of the wiki they come upon, rests move the clock, the places played are marked on the world map. */
  rememberMet: z.boolean().default(true),
  rememberTime: z.boolean().default(true),
  rememberPlaces: z.boolean().default(true),
  /** Play by post: turns and downtime wait for days, and whoever is away is told when their turn comes. */
  byPost: z.boolean().default(false),
  /** Accounts that may not sit at this table, and accounts that may not talk. */
  banned: z.array(z.string().max(64)).max(50).default([]),
  muted: z.array(z.string().max(64)).max(50).default([]),
  /** Who may sit at this table besides its GMs: everyone in the world when empty (a world with more than one group gives each its own). */
  seats: z.array(z.string().max(64)).max(100).default([]),
  /** The hour of the day at the table (0 to 23), and the scenes whose darkness follows it. */
  hour: z.number().int().min(0).max(23).default(12),
  daylight: z.array(z.string().max(64)).max(200).default([]),
  /** Seconds a turn in a fight should take, shown counting down to everyone; 0 for no timer. */
  turnTimer: z.number().int().min(0).max(1800).default(0),
  /** Rules the table applies for the GM. All off until switched on, so a table plays fully by hand out of the box. */
  automation: z.object({ damage: z.boolean().default(false), concentration: z.boolean().default(false), deathSaves: z.boolean().default(false), attacks: z.boolean().default(false) }).default({ damage: false, concentration: false, deathSaves: false, attacks: false }),
})
/** A change to the settings: only the keys that are present (a partial of the schema above would fill the defaults back in). */
export const settingsPatch = z.object({
  gms: z.array(z.string().max(64)).max(20),
  assistants: z.array(z.string().max(64)).max(20),
  playersMoveOwn: z.boolean(), playersCreateTokens: z.boolean(), playersEditOwnStats: z.boolean(), playersOpenDoors: z.boolean(), playersDraw: z.boolean(), playersPing: z.boolean(), playersRuler: z.boolean(), playersSummon: z.boolean(), wallsBlockMovement: z.boolean(), showCursors: z.boolean(), sharedVision: z.boolean(), spectatorsFog: z.boolean(), healthWords: z.boolean(), downFade: z.boolean(), downUnder: z.boolean(), downOut: z.boolean(), rememberMet: z.boolean(), rememberTime: z.boolean(), rememberPlaces: z.boolean(), byPost: z.boolean(), banned: z.array(z.string().max(64)).max(50), muted: z.array(z.string().max(64)).max(50),
  automation: z.object({ damage: z.boolean(), concentration: z.boolean(), deathSaves: z.boolean(), attacks: z.boolean() }),
  hour: z.number().int().min(0).max(23),
  daylight: z.array(z.string().max(64)).max(200),
  seats: z.array(z.string().max(64)).max(100),
  turnTimer: z.number().int().min(0).max(1800),
}).partial().strict()
export type TableSettings = z.infer<typeof settingsSchema>
export const DEFAULT_SETTINGS: TableSettings = settingsSchema.parse({})

export function parseSettings(raw: string | null | undefined): TableSettings {
  try { return settingsSchema.parse(JSON.parse(raw ?? '{}')) } catch { return DEFAULT_SETTINGS }
}

/**
 * The owner account, the GMs of the world and anyone named in the settings run the table. Members who write in the world are players. Members who only read it
 * watch, unless they play a character (a page names them, or they move a token): then they are players too.
 */
/** Runs the table with every right: the owner account, a GM of the world, or someone named a GM of this table. */
export const isFullGm = (user: { id: string; role: string }, worldRole: 'gm' | 'editor' | 'viewer', settings: TableSettings) =>
  user.role === 'owner' || worldRole === 'gm' || settings.gms.includes(user.id)

/** What only a full GM may do at the table: its rules and its people, and taking scenes away. Assistant GMs may do the rest. */
export const FULL_GM_ONLY = new Set(['settings.set', 'user.kick', 'user.ban', 'user.mute', 'scene.delete', 'scene.move', 'fog.reset'])

export function roleAt(user: { id: string; role: string }, worldRole: 'gm' | 'editor' | 'viewer', settings: TableSettings, plays = false): TableRole {
  if (isFullGm(user, worldRole, settings) || settings.assistants.includes(user.id)) return 'gm'
  return worldRole === 'viewer' && !plays ? 'spectator' : 'player'
}

export interface TokenRow {
  id: string; sceneId: string; name: string; x: number; y: number; size: number; rotation: number
  image: string; color: string; pageId: string | null; hidden: boolean; locked: boolean
  owners: string[]; z: number; data: Record<string, unknown>
}

export const ownsToken = (userId: string, t: Pick<TokenRow, 'owners'>) => t.owners.includes(userId)

/** Hidden tokens exist only for the table's runners and the people who own them. */
export const canSeeToken = (role: TableRole, userId: string, t: Pick<TokenRow, 'hidden' | 'owners'>) =>
  role === 'gm' || !t.hidden || ownsToken(userId, t)

export function canMoveToken(role: TableRole, userId: string, t: Pick<TokenRow, 'owners' | 'locked'>, s: TableSettings) {
  if (role === 'gm') return true
  return role === 'player' && s.playersMoveOwn && ownsToken(userId, t) && !t.locked
}

export const canEditStats = (role: TableRole, userId: string, t: Pick<TokenRow, 'owners'>, s: TableSettings) =>
  role === 'gm' || (role === 'player' && s.playersEditOwnStats && ownsToken(userId, t))

/** What a person is allowed to read of a token: hit points and armor class can be kept to the GM and the owners. */
/** How hurt a creature looks, in a word, from its hit points: what players are told when the numbers are kept from them. */
export function healthWord(hp: { value?: number; max?: number } | undefined): string | null {
  if (!hp || !hp.max || hp.max <= 0) return null
  const v = hp.value ?? hp.max
  if (v <= 0) return 'Down'
  if (v >= hp.max) return 'Unhurt'
  const r = v / hp.max
  return r > 0.5 ? 'Hurt' : r > 0.25 ? 'Bloodied' : 'Near death'
}

export function redact(role: TableRole, userId: string, t: TokenRow, words = false): TokenRow {
  if (role === 'gm') return t
  // auras the GM keeps to themselves are not sent
  if (Array.isArray(t.data.auras) && t.data.auras.some((a: { gm?: boolean }) => a.gm)) t = { ...t, data: { ...t.data, auras: t.data.auras.filter((a: { gm?: boolean }) => !a.gm) } }
  if (!t.data.hpPrivate || ownsToken(userId, t)) return t
  const { hp: _hp, ac: _ac, ...data } = t.data
  const word = words ? healthWord(t.data.hp as { value?: number; max?: number } | undefined) : null
  if (word) data.health = word
  // an effect that moves armor class would give the number away
  if (Array.isArray(data.effects)) data.effects = data.effects.map((e: Record<string, unknown>) => { const { ac: _a, ...rest } = e; return rest })
  return { ...t, data }
}

export const canCreateToken = (role: TableRole, s: TableSettings) => role === 'gm' || (role === 'player' && s.playersCreateTokens)
export const canPing = (role: TableRole, s: TableSettings) => role === 'gm' || (role === 'player' && s.playersPing)
export const canRuler = (role: TableRole, s: TableSettings) => role === 'gm' || (role === 'player' && s.playersRuler)

// ---------- messages from a client ----------

const id = z.string().min(1).max(64)
const coord = z.number().finite().min(-100000).max(100000)
const color = z.string().max(20).regex(/^(#[0-9a-fA-F]{3,8}|)$/)
const fade = z.number().min(0).max(10).optional()
const imageUrl = z.string().max(300).regex(/^(\/api\/uploads\/[A-Za-z0-9-]+|)$/)

const num = (v: unknown, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max
/** Light a token gives off and how far it sees, in game units. */
function validLightVision(d: Record<string, unknown>) {
  const l = d.light as Record<string, unknown> | undefined
  const v = d.vision as Record<string, unknown> | undefined
  if (l !== undefined && !(l && typeof l === 'object' && num(l.bright ?? 0, 2000) && num(l.dim ?? 0, 2000) && (l.angle === undefined || (typeof l.angle === 'number' && l.angle >= 1 && l.angle <= 360)) && (l.dir === undefined || num(l.dir, 360)) && (l.color === undefined || (typeof l.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(l.color))))) return false
  if (v !== undefined && !(v && typeof v === 'object' && (v.sight === null || v.sight === undefined || num(v.sight, 20000)) && num(v.dark ?? 0, 2000))) return false
  return true
}

const hex6 = (v: unknown) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)
/** How a token looks (shape, border, tint, flip, aura, elevation), its extra bars and its action buttons. */
function validTokenLook(d: Record<string, unknown>) {
  if (d.shape !== undefined && !['round', 'square', 'hex'].includes(d.shape as string)) return false
  if (d.border !== undefined && !hex6(d.border)) return false
  if (d.tint !== undefined && !hex6(d.tint)) return false
  if (d.flip !== undefined && typeof d.flip !== 'boolean') return false
  if (d.nameplate !== undefined && typeof d.nameplate !== 'boolean') return false
  if (d.elevation !== undefined && !(typeof d.elevation === 'number' && Number.isFinite(d.elevation) && Math.abs(d.elevation) <= 99999)) return false
  const a = d.aura as Record<string, unknown> | undefined
  if (a !== undefined && !(a && typeof a === 'object' && num(a.radius, 2000) && hex6(a.color))) return false
  // several auras, each with a name, and some seen by the GM only
  const auras = d.auras
  if (auras !== undefined && !(Array.isArray(auras) && auras.length <= 6 && auras.every((x) => x && typeof x === 'object' && typeof x.id === 'string' && /^[A-Za-z0-9-]{1,40}$/.test(x.id)
    && num(x.radius, 2000) && x.radius > 0 && hex6(x.color) && (x.name === undefined || (typeof x.name === 'string' && x.name.length <= 40)) && (x.gm === undefined || typeof x.gm === 'boolean')))) return false
  const bars = d.bars
  if (bars !== undefined && !(Array.isArray(bars) && bars.length <= 3 && bars.every((b) => b && typeof b.name === 'string' && b.name.length <= 20 && Number.isInteger(b.value) && Number.isInteger(b.max) && b.max >= 0 && b.max <= 99999 && Math.abs(b.value) <= 99999 && hex6(b.color)))) return false
  const vars = d.variants
  if (vars !== undefined && !(Array.isArray(vars) && vars.length <= 8 && vars.every((v) => typeof v === 'string' && /^\/api\/uploads\/[A-Za-z0-9-]+$/.test(v)))) return false
  const acts = d.actions
  if (acts !== undefined && !(Array.isArray(acts) && acts.length <= 8 && acts.every((x) => x && typeof x.name === 'string' && x.name.length >= 1 && x.name.length <= 30 && typeof x.text === 'string' && x.text.length >= 1 && x.text.length <= 600))) return false
  return true
}

export const tokenPatch = z.object({
  name: z.string().max(100),
  x: coord, y: coord,
  size: z.number().min(0.25).max(20),
  rotation: z.number().finite().min(-3600).max(3600),
  image: imageUrl,
  color,
  pageId: id.nullable(),
  hidden: z.boolean(),
  locked: z.boolean(),
  owners: z.array(id).max(50),
  z: z.number().int().min(-1000).max(1000),
  data: z.record(z.string().max(40), z.unknown()).refine((d) => JSON.stringify(d).length <= 8000, 'data too large').refine(validLightVision, 'bad light or vision').refine(validTokenLook, 'bad token look'),
}).partial().strict()

export const scenePatch = z.object({
  name: z.string().min(1).max(120),
  bg: imageUrl,
  width: z.number().int().min(100).max(40000),
  height: z.number().int().min(100).max(40000),
  grid: z.enum(['square', 'hex-row', 'hex-col', 'none']),
  gridSize: z.number().min(10).max(1000),
  /** where the grid starts, in pixels (lining it up with a map's own grid) */
  gridX: z.number().finite().min(-1000).max(1000),
  gridY: z.number().finite().min(-1000).max(1000),
  unit: z.string().min(1).max(8),
  dist: z.number().min(0.1).max(1000),
  diagonal: z.enum(['5-5-5', '5-10-5', 'euclid', 'manhattan']),
  /** Players see only what their tokens see, and remember what they saw. */
  fog: z.boolean(),
  /** 0 is daylight, 1 is pitch dark; light sources push it back. */
  darkness: z.number().min(0).max(1),
  /** Light and darkness are worked out at all. Off, the scene is in plain daylight whatever the darkness says. */
  lighting: z.boolean(),
  /** Where the scene sits in the GM's list of scenes, and what the GM noted about it. */
  folder: z.string().max(60),
  notes: z.string().max(5000),
  gridColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  gridOpacity: z.number().min(0).max(1),
  /** A colour laid over the whole scene (candle light, dusk), or none. */
  ambient: z.string().regex(/^(#[0-9a-fA-F]{6})?$/),
  /** Named layers for props: the GM can hide one from the players or lock it. */
  layers: z.array(z.object({ id: z.string().regex(/^[A-Za-z0-9-]{1,40}$/), name: z.string().min(1).max(40), players: z.boolean(), locked: z.boolean() }).strict()).max(12),
  /** Rain, a storm with lightning, snow or banks of fog over the scene, for everyone. */
  weather: z.enum(['none', 'rain', 'snow', 'storm', 'fog']),
}).partial().strict()

const point = z.object({ x: coord, y: coord })
/** An area shown through the fog (or whose explored fog is put back) that is not a plain rectangle: a shape, a brush stroke or a room. */
export const revealShape = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('poly'), points: z.array(point).min(3).max(600) }),
  z.object({ kind: z.literal('brush'), r: z.number().min(2).max(2000), points: z.array(point).min(1).max(600) }),
  z.object({ kind: z.literal('cells'), rects: z.array(z.tuple([coord, coord, z.number().min(1).max(40000), z.number().min(1).max(40000)])).min(1).max(3000) }),
])
/** What a cue does, in this order: the hour, the sound that stops, the scene the table goes to, the tracks that start, tokens shown and hidden, a handout, words. */
export const cueSteps = z.object({
  hour: z.number().int().min(0).max(23).nullable().optional(),
  stopOthers: z.boolean().optional(),
  scene: id.nullable().optional(),
  play: z.array(id).max(10).optional(),
  show: z.array(id).max(100).optional(),
  hide: z.array(id).max(100).optional(),
  handout: id.nullable().optional(),
  say: z.string().max(600).optional(),
}).strict()
/** `top`: how high the wall is in the scene's unit, 0 when it goes up to the ceiling */
const wallTop = z.number().min(0).max(99999)
/** One thing that happens in a region: when (a player's token comes in or goes out, a turn starts there, a round begins, a token goes down) and what. */
export const behaviour = z.object({
  on: z.enum(['enter', 'leave', 'turn', 'round', 'down']),
  do: z.enum(['say', 'handout', 'play', 'stop', 'travel', 'teleport', 'damage', 'condition', 'light', 'reveal']),
  arg: z.string().max(300),
  once: z.boolean(),
})
const wall = z.object({ x1: coord, y1: coord, x2: coord, y2: coord, kind: z.enum(['wall', 'door', 'secret', 'window', 'oneway', 'terrain']).default('wall'), top: wallTop.optional() })
const tileImage = imageUrl.refine((v) => v.length > 0, 'a tile needs an image')
export const tilePatch = z.object({
  x: coord, y: coord, w: z.number().min(8).max(20000), h: z.number().min(8).max(20000), rotation: z.number().finite().min(-3600).max(3600),
  layer: z.enum(['bg', 'overhead', 'gm']), layerId: z.string().regex(/^[A-Za-z0-9-]{1,40}$/).nullable(), locked: z.boolean(), hidden: z.boolean(), flip: z.boolean(), z: z.number().int().min(-1000).max(1000),
}).partial().strict()
export const wallPatch = z.object({ x1: coord, y1: coord, x2: coord, y2: coord, kind: z.enum(['wall', 'door', 'secret', 'window', 'oneway', 'terrain']), open: z.boolean(), top: wallTop }).partial().strict()
const hpValue = z.number().int().min(-9999).max(99999)
export const statPatch = z.object({
  hp: z.object({ value: hpValue, max: z.number().int().min(0).max(99999), temp: z.number().int().min(0).max(99999) }).partial().strict(),
  ac: z.number().int().min(0).max(99).nullable(),
  /** walking speed in the scene's units, for the drag ruler */
  speed: z.number().int().min(0).max(1000).nullable(),
  conditions: z.array(z.string().min(1).max(30)).max(30),
  hpPrivate: z.boolean(),
}).partial().strict()

export const clientMessage = z.discriminatedUnion('t', [
  z.object({ t: z.literal('view'), sceneId: id }),
  z.object({ t: z.literal('scene.create'), name: z.string().min(1).max(120).optional(), patch: scenePatch.optional(), /** a saved encounter set out on the new scene, hidden, as travel on the world map opens it */ encounter: id.optional() }),
  z.object({ t: z.literal('scene.update'), id, patch: scenePatch }),
  z.object({ t: z.literal('scene.delete'), id }),
  /** a copy at this table, or at another table of the world (null: the world's own) */
  z.object({ t: z.literal('scene.duplicate'), id, table: id.nullable().optional() }),
  /** takes the scene with everything on it to another table of the world */
  z.object({ t: z.literal('scene.move'), id, table: id.nullable() }),
  /** some players look at this scene while the rest stay at the table's */
  z.object({ t: z.literal('scene.send'), id, to: z.array(id).max(50) }),
  z.object({ t: z.literal('scene.activate'), id }),
  /** the scenes of the table in the order the GM dragged them into */
  z.object({ t: z.literal('scene.order'), ids: z.array(id).min(1).max(200) }),
  z.object({ t: z.literal('token.add'), sceneId: id, token: tokenPatch }),
  /** the GM puts a token of a page on the map (dropped there from the sidebar): from the page's default token if it has one, else from its sheet */
  z.object({ t: z.literal('token.fromPage'), sceneId: id, pageId: id, x: coord, y: coord, hidden: z.boolean().default(false) }),
  /** the GM keeps how this token looks (picture, size, colour, light, vision, bars...) as the default token of its page; clear forgets it */
  z.object({ t: z.literal('token.default'), id, clear: z.boolean().default(false) }),
  z.object({ t: z.literal('token.update'), id, patch: tokenPatch }),
  /** light a torch or put it out: the token gives off this light (null for none). The GM or the token's owner. */
  z.object({ t: z.literal('token.light'), id, light: z.object({ bright: z.number().int().min(0).max(300), dim: z.number().int().min(0).max(300), angle: z.number().int().min(1).max(360).optional() }).strict().nullable(), item: z.string().max(60).optional() }),
  z.object({ t: z.literal('token.move'), moves: z.array(z.object({ id, x: coord, y: coord, rotation: z.number().finite().min(-3600).max(3600).optional() })).min(1).max(100) }),
  z.object({ t: z.literal('token.stat'), id, stat: statPatch.optional(), /** positive hurts, negative heals */ damage: z.number().int().min(-99999).max(99999).optional(), /** acid, fire, ... : lets resistances apply when automation is on */ type: z.string().max(30).optional() }),
  /** the GM rolls the hit points of tokens from the dice on their sheets (a mob of goblins that are not all the same) */
  z.object({ t: z.literal('token.rollhp'), ids: z.array(id).min(1).max(100) }),
  z.object({ t: z.literal('token.rest'), id, kind: z.enum(['short', 'long']), /** hit dice to spend on a short rest */ dice: z.number().int().min(0).max(40).optional() }),
  z.object({ t: z.literal('token.deathsave'), id }),
  z.object({ t: z.literal('effect.add'), id, effect: effectSchema }),
  z.object({ t: z.literal('effect.remove'), id, effectId: id }),
  z.object({
    t: z.literal('attack'), from: id, targets: z.array(id).min(1).max(20), label: z.string().max(80),
    attack: z.object({ bonus: z.number().int().min(-30).max(60), mode: z.enum(['adv', 'dis']).optional() }).optional(),
    damage: z.array(z.object({ expr: z.string().min(1).max(40), type: z.string().max(30).optional() })).max(4).optional(),
    save: z.object({ ability: z.enum(['str', 'dex', 'con', 'int', 'wis', 'cha']), dc: z.number().int().min(1).max(40), half: z.boolean() }).optional(),
    /** a 2024 weapon's mastery: the table applies Topple, Graze, Sap, Slow and Vex, and names the others */
    mastery: z.object({ name: z.enum(['Cleave', 'Graze', 'Nick', 'Push', 'Sap', 'Slow', 'Topple', 'Vex']), mod: z.number().int().min(-5).max(15), dc: z.number().int().min(1).max(40).optional() }).optional(),
    /** the cover of each target, as the attacker saw it on the map or chose it: more armor class and Dexterity saves */
    cover: z.record(id, z.enum(['half', 'three', 'full'])).refine((r) => Object.keys(r).length <= 20).optional(),
  }),
  z.object({ t: z.literal('token.delete'), ids: z.array(id).min(1).max(100) }),
  /** a summon or familiar beside one of the person's own tokens, plain or from a creature page they can read */
  /** The GM hands things to a character: onto the sheet of its page. */
  z.object({ t: z.literal('loot.give'), id, items: z.array(z.object({ name: z.string().trim().min(1).max(120), qty: z.number().int().min(1).max(99999) })).max(50), coins: z.object({ cp: z.number().int().min(0).max(10_000_000).optional(), sp: z.number().int().min(0).max(10_000_000).optional(), ep: z.number().int().min(0).max(10_000_000).optional(), gp: z.number().int().min(0).max(10_000_000).optional(), pp: z.number().int().min(0).max(10_000_000).optional() }).default({}) }),
  z.object({ t: z.literal('token.summon'), from: id, name: z.string().trim().min(1).max(60), pageId: id.optional() }),
  z.object({ t: z.literal('token.dismiss'), id }),
  z.object({ t: z.literal('settings.set'), patch: settingsPatch }),
  z.object({ t: z.literal('chat'), text: z.string().min(1).max(600), as: z.string().max(60).optional() }),
  /** takes a message back: the GM any, others their own */
  z.object({ t: z.literal('chat.delete'), id }),
  /** a hundred messages from before `before` (scrolling back), or the ones that hold `q` (a search) */
  z.object({ t: z.literal('chat.older'), before: z.number().int().min(0).optional(), q: z.string().max(80).optional() }),
  z.object({ t: z.literal('wall.add'), sceneId: id, walls: z.array(wall).min(1).max(200) }),
  z.object({ t: z.literal('wall.update'), id, patch: wallPatch }),
  z.object({ t: z.literal('wall.delete'), ids: z.array(id).min(1).max(200) }),
  /** the same change to many walls at once: their kind, their height, open or shut */
  z.object({ t: z.literal('wall.bulk'), ids: z.array(id).min(1).max(1000), patch: wallPatch.pick({ kind: true, top: true, open: true }) }),
  /** a wall cut in two at a point on it */
  z.object({ t: z.literal('wall.split'), id, x: coord, y: coord }),
  /** two walls that meet made into one, from the far end of the first to the far end of the second */
  z.object({ t: z.literal('wall.join'), ids: z.tuple([id, id]) }),
  z.object({ t: z.literal('door.toggle'), id }),
  /** a locked door stays shut for the players until the GM unlocks it */
  z.object({ t: z.literal('door.lock'), id, locked: z.boolean() }),
  /** the GM shows the players an area, as if their tokens had seen it */
  z.object({ t: z.literal('fog.reveal'), sceneId: id, x: coord, y: coord, w: z.number().min(5).max(40000), h: z.number().min(5).max(40000), shape: revealShape.optional() }),
  z.object({ t: z.literal('fog.unreveal'), id }),
  /** the GM puts the fog back over an area the players explored: they forget what they saw there */
  z.object({ t: z.literal('fog.forget'), sceneId: id, x: coord, y: coord, w: z.number().min(5).max(40000), h: z.number().min(5).max(40000), shape: revealShape.optional() }),
  z.object({ t: z.literal('fog.save'), sceneId: id, mask: z.string().max(400_000) }),
  /** forgets what everyone explored on the scene, or one person only */
  z.object({ t: z.literal('fog.reset'), sceneId: id, user: id.optional() }),
  z.object({ t: z.literal('combat.add'), tokenIds: z.array(id).min(1).max(100) }),
  z.object({ t: z.literal('combat.remove'), ids: z.array(id).min(1).max(100) }),
  z.object({ t: z.literal('combat.init'), id, value: z.number().int().min(-99).max(999).nullable() }),
  /** group: tokens of one page or one name roll once and share the result */
  z.object({ t: z.literal('combat.roll'), ids: z.array(id).max(100).optional(), group: z.boolean().optional() }),
  z.object({ t: z.literal('combat.flag'), id, hidden: z.boolean().optional(), done: z.boolean().optional(), surprised: z.boolean().optional() }),
  /** the GM drags a combatant before another one, or to the end (null) */
  z.object({ t: z.literal('combat.move'), id, before: id.nullable() }),
  /** a readied action and what sets it off (null takes it back); use: it goes off now, spending the reaction */
  z.object({ t: z.literal('combat.ready'), id, text: z.string().trim().max(200).nullable(), use: z.boolean().optional() }),
  /** an ability that recharges on a die is spent, or back */
  z.object({ t: z.literal('combat.recharge'), id, name: z.string().max(80), spent: z.boolean() }),
  z.object({ t: z.literal('combat.reaction'), id, used: z.boolean() }),
  z.object({ t: z.literal('combat.delay'), id }),
  /** a creature uses its reaction to hit someone who walked away from it */
  z.object({ t: z.literal('reaction.attack'), from: id, target: id }),
  z.object({ t: z.literal('combat.marker'), name: z.string().trim().min(1).max(60), init: z.number().int().min(-99).max(999) }),
  z.object({ t: z.literal('combat.legendary'), id, used: z.number().int().min(0).max(9).nullable(), max: z.number().int().min(1).max(9).optional() }),
  z.object({ t: z.literal('combat.reminder'), id, text: z.string().max(300) }),
  z.object({ t: z.literal('combat.actions'), id, left: z.number().int().min(0).max(3) }),
  /** the GM sends someone away from the table (they have to open it again), bans them from it, or stops them talking */
  z.object({ t: z.literal('user.kick'), user: id }),
  z.object({ t: z.literal('user.ban'), user: id, banned: z.boolean() }),
  z.object({ t: z.literal('user.mute'), user: id, muted: z.boolean() }),
  z.object({ t: z.literal('ready.start') }),
  z.object({ t: z.literal('ready.answer'), yes: z.boolean() }),
  /** voice and video: who is in the call, and the messages two browsers send each other to connect (the server only passes them on) */
  z.object({ t: z.literal('call.join'), video: z.boolean() }),
  z.object({ t: z.literal('call.leave') }),
  z.object({ t: z.literal('rtc'), to: id, data: z.object({ kind: z.enum(['offer', 'answer', 'ice']), sdp: z.string().max(30000).optional(), candidate: z.object({ candidate: z.string().max(2000), sdpMid: z.string().max(100).nullable().optional(), sdpMLineIndex: z.number().int().min(0).max(100).nullable().optional(), usernameFragment: z.string().max(100).nullable().optional() }).optional() }).strict() }),
  z.object({ t: z.literal('ready.end') }),
  z.object({ t: z.literal('handout.save'), id: id.optional(), title: z.string().trim().min(1).max(120), text: z.string().max(20000), image: imageUrl }),
  z.object({ t: z.literal('handout.delete'), id }),
  /** who may read it: everyone, nobody, or the people with these accounts */
  z.object({ t: z.literal('handout.reveal'), id, to: z.union([z.literal('all'), z.literal('none'), z.array(id).max(50)]) }),
  /** open it again on the screens of everyone who may read it */
  z.object({ t: z.literal('handout.show'), id }),
  z.object({ t: z.literal('rolltable.save'), id: id.optional(), name: z.string().trim().min(1).max(60), entries: z.string().max(20000), secret: z.boolean() }),
  z.object({ t: z.literal('rolltable.delete'), id }),
  z.object({ t: z.literal('rolltable.roll'), id }),
  z.object({ t: z.literal('jukebox.add'), name: z.string().trim().min(1).max(60), url: z.string().max(300).regex(/^(\/api\/uploads\/[A-Za-z0-9-]+|https:\/\/[^\s"'<>]{4,280})$/), loop: z.boolean() }),
  /** the track starts by itself when this scene is shown to the table (and stops when another scene is), or null for none */
  z.object({ t: z.literal('jukebox.scene'), id, scene: id.nullable() }),
  z.object({ t: z.literal('jukebox.remove'), id }),
  /** fade: seconds the sound takes to come in or go out */
  z.object({ t: z.literal('jukebox.play'), id, fade }),
  /** play a playlist from its first track, and the next track when one ends */
  z.object({ t: z.literal('jukebox.playlist'), name: z.string().min(1).max(60), fade }),
  z.object({ t: z.literal('jukebox.next'), id, fade }),
  z.object({ t: z.literal('jukebox.stop'), id: z.union([id, z.literal('all')]), fade }),
  /** how loud a track plays for everyone, whether it is a sound of the board (heard once on a click) and whether it loops */
  z.object({ t: z.literal('jukebox.set'), id, volume: z.number().min(0).max(1).optional(), board: z.boolean().optional(), loop: z.boolean().optional() }),
  z.object({ t: z.literal('sound.play'), id }),
  /**
   * A region (once called a trigger): a circle round x, y or an outline of any shape, the things that happen there (each one an
   * event and what it does), and what the place is like. The single event and action of a trigger are still taken.
   */
  z.object({
    t: z.literal('trigger.save'), id: id.optional(), name: z.string().trim().min(1).max(60), scene: id.nullable(),
    x: coord, y: coord, radius: z.number().min(0.5).max(50),
    shape: z.array(point).min(3).max(200).nullable().optional(),
    behaviours: z.array(behaviour).min(1).max(8).optional(),
    terrain: z.boolean().optional(), noWeather: z.boolean().optional(),
    event: behaviour.shape.on.optional(), action: behaviour.shape.do.optional(), arg: z.string().max(300).optional(), once: z.boolean().optional(),
  }).refine((m) => m.behaviours || (m.event && m.action && m.arg !== undefined) || m.terrain || m.noWeather, 'a region needs something to happen or to be'),
  z.object({ t: z.literal('trigger.delete'), id }),
  /** lets a trigger that fires once fire again */
  z.object({ t: z.literal('trigger.reset'), id }),
  /** the cue sheet: the beats of a session lined up by the GM (a scene, sound, a handout, tokens that come out, words) and played one by one */
  z.object({ t: z.literal('cue.save'), id: id.optional(), name: z.string().trim().min(1).max(60), steps: cueSteps }),
  z.object({ t: z.literal('cue.delete'), id }),
  z.object({ t: z.literal('cue.move'), id, to: z.number().int().min(0).max(500) }),
  z.object({ t: z.literal('downtime.post'), text: z.string().trim().min(1).max(2000) }),
  z.object({ t: z.literal('downtime.resolve'), id, outcome: z.string().trim().max(2000) }),
  z.object({ t: z.literal('downtime.delete'), id }),
  z.object({ t: z.literal('cue.go'), id: z.union([id, z.literal('next'), z.literal('back')]) }),
  z.object({ t: z.literal('deck.save'), id: id.optional(), name: z.string().trim().min(1).max(60), cards: z.string().max(20000) }),
  z.object({ t: z.literal('deck.delete'), id }),
  z.object({ t: z.literal('deck.shuffle'), id }),
  /** to a hand nobody else sees, or face up on the table (and then onto the discard pile) */
  z.object({ t: z.literal('deck.draw'), id, count: z.number().int().min(1).max(10), to: z.enum(['hand', 'table']) }),
  z.object({ t: z.literal('deck.play'), id, card: z.number().int().min(0).max(1000) }),
  z.object({ t: z.literal('combat.control'), action: z.enum(['start', 'next', 'prev', 'end', 'clear']) }),
  /** the creatures of a map made into a scene: hidden tokens of their pages where the map editor placed them (see placeFoes in MapEditor.tsx) */
  z.object({
    t: z.literal('foes.place'), sceneId: id,
    foes: z.array(z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/), pageId: id, x: coord, y: coord, size: z.number().min(0.5).max(4), role: z.enum(['boss', 'leader', 'ranged', 'melee', 'sentry', 'swarm', 'lurker']) })).min(1).max(200),
  }),
  z.object({ t: z.literal('encounter.stage'), id, sceneId: id, x: coord, y: coord, hidden: z.boolean().default(true), combat: z.boolean().default(false) }),
  z.object({
    t: z.literal('draw.add'), sceneId: id, kind: z.enum(['free', 'line', 'arrow', 'polygon', 'rect', 'ellipse', 'text', 'cone', 'beam', 'blast', 'cube']), points: z.array(point).min(1).max(600),
    color: z.string().regex(/^#[0-9a-fA-F]{3,8}$/), width: z.number().min(1).max(40), fill: z.string().regex(/^(#[0-9a-fA-F]{3,8}|)$/).optional(),
    text: z.string().max(200).optional(), gmOnly: z.boolean().optional(),
    /** walking through it costs double (an area drawn by the GM) */
    terrain: z.boolean().optional(),
    /** fades away by itself after a few seconds (pointing something out) */
    temp: z.boolean().optional(),
  }),
  z.object({ t: z.literal('draw.delete'), ids: z.array(id).min(1).max(100) }),
  /** moves a drawing by this much */
  z.object({ t: z.literal('draw.move'), id, dx: coord, dy: coord }),
  z.object({ t: z.literal('pin.add'), sceneId: id, x: coord, y: coord, label: z.string().trim().min(1).max(60), pageId: id.nullable(), gmOnly: z.boolean(), goesTo: id.nullable().optional() }),
  z.object({ t: z.literal('pin.delete'), id }),
  /** changes a drawing after it was placed: its colour, width, fill or words, or its points (turning or stretching a spell area) */
  z.object({ t: z.literal('draw.update'), id, patch: z.object({
    color: z.string().regex(/^#[0-9a-fA-F]{3,8}$/), width: z.number().min(1).max(40), fill: z.string().regex(/^(#[0-9a-fA-F]{3,8}|)$/),
    text: z.string().max(200), gmOnly: z.boolean(), terrain: z.boolean(), points: z.array(point).min(1).max(600),
    /** the token a spell area moves with (Spirit Guardians, a paladin's aura), or none */
    tokenId: id.nullable(),
  }).partial().strict() }),
  /** moves a pin or changes what it says, where it leads and who sees it */
  z.object({ t: z.literal('pin.update'), id, patch: z.object({ x: coord, y: coord, label: z.string().trim().min(1).max(60), pageId: id.nullable(), gmOnly: z.boolean(), goesTo: id.nullable() }).partial().strict() }),
  z.object({ t: z.literal('draw.clear'), sceneId: id }),
  z.object({ t: z.literal('tile.add'), sceneId: id, image: tileImage, x: coord, y: coord, w: z.number().min(8).max(20000).optional(), h: z.number().min(8).max(20000).optional(), layer: z.enum(['bg', 'overhead', 'gm']).optional(), layerId: z.string().regex(/^[A-Za-z0-9-]{1,40}$/).optional() }),
  z.object({ t: z.literal('tile.update'), id, patch: tilePatch }),
  z.object({ t: z.literal('tile.delete'), ids: z.array(id).min(1).max(100) }),
  z.object({ t: z.literal('cursor'), x: coord, y: coord }),
  z.object({ t: z.literal('ping'), x: coord, y: coord }),
  /** the GM brings everyone on the scene to look at this part of it */
  z.object({ t: z.literal('camera.pull'), x: coord, y: coord, w: z.number().min(1).max(100000), h: z.number().min(1).max(100000) }),
  z.object({ t: z.literal('ruler'), points: z.array(point).max(50).nullable() }),
  /** the tokens one has targeted on one's scene (all of them: an empty list clears them) */
  z.object({ t: z.literal('target'), ids: z.array(id).max(20) }),
  /** the GM takes back their last change to walls, props, pins or tokens (moves are taken back in the browser), or makes it again */
  z.object({ t: z.literal('undo') }),
  z.object({ t: z.literal('redo') }),
]).and(z.object({ op: id.optional() }))
export type ClientMessage = z.infer<typeof clientMessage>

/** A token-bucket limit for the messages that arrive many times a second (cursor, ruler, drag). */
export function makeLimiter(perSecond: number, burst = perSecond, clock: () => number = Date.now) {
  let tokens = burst, last = clock()
  return () => {
    const t = clock()
    tokens = Math.min(burst, tokens + ((t - last) / 1000) * perSecond)
    last = t
    if (tokens < 1) return false
    tokens -= 1
    return true
  }
}
