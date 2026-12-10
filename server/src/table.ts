import fs from 'node:fs'
import path from 'node:path'
import type { Server as HttpServer } from 'node:http'
import sharp from 'sharp'
import { WebSocketServer, WebSocket, type RawData } from 'ws'
import { worldRole, type WorldRole } from './access.js'
import { userFromCookieHeader, type AuthUser } from './auth.js'
import { config } from './config.js'
import { db, now } from './db.js'
import { contentHooks, uid } from './pages.js'
import { publishWorld } from './live.js'
import { notify, seenAtTable, tableGms } from './notices.js'
import { presenceChanged } from './presence.js'
import { ALLOWED, AUDIO, VIDEO } from './routes/uploads.js'
import { darknessAt } from './daylight.js'
import { forReader, mayDelete, parseChat, readable, withInline, type Kind, type Part } from './chat.js'
import { buildSight, canSee, type ObscureData, type Sight, type SightToken } from './sight.js'
import { pointInPolygon } from './visibility.js'
import { boundsOf, type RevealShape } from '../../web/src/tabletop/reveal.js'
import { blockedPath, type MoveWall } from './movement.js'
import { terrainExtra } from './terrain.js'
import { playersOf, playsInWorld } from './players.js'
import { revalidateCollab } from './collab.js'

/** Only a read-only member needs asking: everyone else is a player anyway. */
const plays = (ws: string, userId: string, wr: WorldRole) => wr === 'viewer' && playsInWorld(W(ws), userId)
import { advance, placeAfter, rechargesOf, surprisedPassed, reorder as reorderCombat, delay as delayTurn, marker as lairMarker, emptyCombat, end as endCombat, groupKey, spoilsOf, start as startCombat, visible as visibleCombat, withList, type Combat, type Spoils } from './combat.js'
import { cryptoRng, parseRoll } from './dice.js'
import { DAMAGE_TYPES_PF2E, firstAttack, leftReach, adjustDamage, concentrationDc, deathSave, exhaustionAfterRest, exhaustionOf, exhaustionRoll, longRest, walkSpeedOf, modOf, saveBonusOf, shortRest, type Effect } from './rules5e.js'
import { parseSheet, type Sheet } from './sheet.js'
import { cardsText, discardFromHand, drawCards, entriesText, freshDeck, handOf, parseCards, parseEntries, pick, toDiscard, toHand, type DeckState } from './tables.js'
import { activePack } from './routes/packs.js'
import { packDamageTypes } from './pack.js'
import { addEffect, effectsOf, MAX_EFFECTS, modsOf, tick, withEffects } from './effects.js'
import { levelOnPage } from './pageAccess.js'
import { discover } from './discover.js'
import { speakerNotes } from './speaker.js'
import { encounterRow } from './routes/encounters.js'
import {
  canCreateToken, canEditStats, canMoveToken, canPing, canRuler, canSeeToken, clientMessage, FULL_GM_ONLY, isFullGm, makeLimiter, parseSettings, redact, roleAt, settingsSchema,
  type ClientMessage, type TableRole, type TableSettings, type TokenRow,
} from './tabletop.js'

/**
 * The live table of a world: scenes, tokens and who is looking at them. One WebSocket per open browser tab at /api/table/:world.
 * The server is the only writer. A client sends small JSON messages, the server checks each one against the sender's role,
 * stores the result and tells everyone who may see it. Nothing hidden is ever sent to a connection that may not see it.
 */
const CLOSE_DENIED = 4003
/** The table's seats are for others: the browser goes to another table. */
const CLOSE_UNSEATED = 4005

interface Conn {
  socket: WebSocket; user: AuthUser; ws: string; wr: WorldRole; role: TableRole; scene: string | null
  alive: boolean; limit: () => boolean; queue: Promise<void>
  /** What this player's tokens see on the scene they are on (null when nothing is hidden from them), and which tokens they were told about. */
  sight: Sight | null; shown: Set<string>
  /** the GM's own changes to walls, props, pins and tokens that Ctrl+Z can take back, and what was taken back */
  undo?: UndoStep[]; redo?: UndoStep[]
  /** a screen for a table that meets in person (a TV): it watches what the party sees, whoever signed it in */
  screen?: boolean
}
const conns = new Set<Conn>()
/** Who a connection is at its table now: a screen always watches; anyone else as their account and the table's settings say. */
const roleOf = (c: Conn, settings: TableSettings): TableRole => (c.screen ? 'spectator' : roleAt(c.user, c.wr, settings, plays(c.ws, c.user.id, c.wr)))

// Undo for the GM's edits of a scene: each step keeps the rows of what it changed as they were before, so taking it back
// puts exactly those rows back (an item that did not exist is removed). Taking a step back keeps the rows as they are now, for redo.
type UndoTable = 'scene_walls' | 'scene_tiles' | 'scene_pins' | 'tokens'
interface UndoStep { table: UndoTable; ids: string[]; rows: Record<string, unknown>[]; /** for a change: only these columns are put back, so later changes to the rest stay */ cols?: string[] }
const UNDO_LIMIT = 50
const rowsOf = (table: UndoTable, ids: string[]) => (ids.length ? db.prepare(`SELECT * FROM ${table} WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids) as Record<string, unknown>[] : [])
const sendUndoState = (c: Conn, fresh = false) => send(c, { t: 'undo.state', undo: c.undo?.length ?? 0, redo: c.redo?.length ?? 0, fresh })
/** Keeps how these items are now, before the GM changes them (rows: [] for items about to be made). */
function remember(c: Conn, table: UndoTable, ids: string[], rows: Record<string, unknown>[] = rowsOf(table, ids), cols?: string[]) {
  if (c.role !== 'gm' || !ids.length) return
  const undo = (c.undo ??= [])
  undo.push({ table, ids, rows, ...(cols ? { cols } : {}) })
  if (undo.length > UNDO_LIMIT) undo.shift()
  c.redo = []
  sendUndoState(c, true)
}
/** Puts the rows of a step back and tells everyone; returns the step that would undo this, or null when it cannot be done any more (its scene is gone). */
function restoreStep(ws: string, step: UndoStep): UndoStep | null {
  const now = rowsOf(step.table, step.ids)
  const tokensBefore = step.table === 'tokens' ? new Map(step.ids.map((id) => [id, tokenRow(id, ws) ?? null])) : null
  // only rows of this world's scenes at this table
  const scenes = new Set([...now, ...step.rows].map((r) => String(r.scene_id)))
  if ([...scenes].some((id) => !sceneRow(id, ws))) return null
  const cols = step.cols?.filter((k) => /^[a-z_0-9]+$/.test(k))
  try {
    db.transaction(() => {
      if (cols) {
        // a change: only its columns go back, on the items that are still there
        for (const r of step.rows) db.prepare(`UPDATE ${step.table} SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((k) => r[k] as string | number | null), r.id as string)
        return
      }
      db.prepare(`DELETE FROM ${step.table} WHERE id IN (${step.ids.map(() => '?').join(',')})`).run(...step.ids)
      for (const r of step.rows) {
        const cols = Object.keys(r)
        db.prepare(`INSERT INTO ${step.table}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`).run(...cols.map((k) => r[k] as string | number | null))
      }
    })()
  } catch { return null }
  for (const scene of scenes) {
    if (step.table === 'scene_walls') sendWalls(ws, scene)
    else if (step.table === 'scene_tiles') sendTiles(ws, scene)
    else if (step.table === 'scene_pins') sendPins(ws, scene)
  }
  if (tokensBefore) for (const [id, before] of tokensBefore) {
    const after = tokenRow(id, ws) ?? null
    if (before || after) emitToken(ws, before, after)
  }
  return { table: step.table, ids: step.ids, rows: now, ...(step.cols ? { cols: step.cols } : {}) }
}

interface SceneRow {
  id: string; workspace_id: string; name: string; sort: number; bg: string; width: number; height: number
  grid: string; grid_size: number; unit: string; dist: number; diagonal: string; fog: number; darkness: number; lighting?: number; weather: string
  folder: string; notes: string; grid_color: string; grid_opacity: number; ambient: string; layers?: string; grid_x?: number; grid_y?: number
}
interface SceneLayer { id: string; name: string; players: boolean; locked: boolean }
const layersOf = (r: Pick<SceneRow, 'layers'> | undefined): SceneLayer[] => parse<SceneLayer[]>(r?.layers ?? '[]', [])
const sceneJson = (r: SceneRow) => ({
  id: r.id, name: r.name, sort: r.sort, bg: r.bg, width: r.width, height: r.height,
  grid: r.grid, gridSize: r.grid_size, unit: r.unit, dist: r.dist, diagonal: r.diagonal, fog: !!r.fog, darkness: r.darkness, lighting: !!r.lighting, weather: r.weather ?? 'none',
  folder: r.folder ?? '', gridColor: r.grid_color ?? '#ffffff', gridOpacity: r.grid_opacity ?? 0.28, ambient: r.ambient ?? '', layers: layersOf(r), gridX: r.grid_x ?? 0, gridY: r.grid_y ?? 0,
})
/** What one person is sent of a scene: the notes are the GM's. */
const sceneFor = (c: Conn, r: SceneRow) => ({ ...sceneJson(r), ...(c.role === 'gm' ? { notes: r.notes ?? '' } : {}) })
const SCENE_COLUMNS: Record<string, string> = { name: 'name', bg: 'bg', width: 'width', height: 'height', grid: 'grid', gridSize: 'grid_size', unit: 'unit', dist: 'dist', diagonal: 'diagonal', fog: 'fog', darkness: 'darkness', lighting: 'lighting', weather: 'weather', folder: 'folder', notes: 'notes', gridColor: 'grid_color', gridOpacity: 'grid_opacity', ambient: 'ambient', layers: 'layers', gridX: 'grid_x', gridY: 'grid_y' }

interface TokenDb {
  id: string; scene_id: string; name: string; x: number; y: number; size: number; rotation: number; image: string; color: string
  page_id: string | null; hidden: number; locked: number; owners: string; z: number; data: string
}
const parse = <T>(s: string, fallback: T): T => { try { return JSON.parse(s) as T } catch { return fallback } }
/** The named layers of scenes, kept so that asking about a token does not ask the database about its scene each time. Forgotten when a scene's layers change. */
const layerCache = new Map<string, SceneLayer[]>()
const layersOfScene = (sceneId: string): SceneLayer[] => {
  let l = layerCache.get(sceneId)
  if (!l) { l = layersOf(db.prepare('SELECT layers FROM scenes WHERE id = ?').get(sceneId) as { layers: string } | undefined); layerCache.set(sceneId, l) }
  return l
}
/** The named layer a token is on, if it is on one that still exists. */
const layerOfToken = (sceneId: string, data: Record<string, unknown>) => (typeof data.layerId === 'string' ? layersOfScene(sceneId).find((l) => l.id === data.layerId) : undefined)
export const tokenJson = (r: TokenDb): TokenRow => ({
  id: r.id, sceneId: r.scene_id, name: r.name, x: r.x, y: r.y, size: r.size, rotation: r.rotation, image: r.image, color: r.color,
  pageId: r.page_id, hidden: !!r.hidden, locked: !!r.locked || !!layerOfToken(r.scene_id, parse<Record<string, unknown>>(r.data, {}))?.locked, owners: parse<string[]>(r.owners, []), z: r.z, data: parse<Record<string, unknown>>(r.data, {}),
})
const TOKEN_COLUMNS: Record<string, string> = { name: 'name', x: 'x', y: 'y', size: 'size', rotation: 'rotation', image: 'image', color: 'color', pageId: 'page_id', hidden: 'hidden', locked: 'locked', owners: 'owners', z: 'z', data: 'data' }

/**
 * A world can have more than one table. A table is known by a key: the world's id for the world's own table (whose state is in
 * table_state, as it always was), and "world~table" for one added later (whose state is in tables). Scenes, chat and the session log
 * belong to one table; pages, handouts, roll tables, decks, tracks and triggers to the whole world.
 */
export const W = (k: string) => k.split('~')[0]
export const T = (k: string): string | null => (k.includes('~') ? k.slice(k.indexOf('~') + 1) : null)
export const tableKey = (ws: string, table: string | null | undefined) => (table ? `${ws}~${table}` : ws)
/** Everyone at any table of the world. */
const allOf = (k: string) => [...conns].filter((c) => W(c.ws) === W(k))

const scenesOf = (ws: string, c?: Conn) => (db.prepare('SELECT * FROM scenes WHERE workspace_id = ? AND table_id IS ? ORDER BY sort, created_at').all(W(ws), T(ws)) as SceneRow[]).map((r) => (c ? sceneFor(c, r) : sceneJson(r)))
const sceneRow = (id: string, ws: string) => db.prepare('SELECT * FROM scenes WHERE id = ? AND workspace_id = ? AND table_id IS ?').get(id, W(ws), T(ws)) as SceneRow | undefined

// ---- creatures as tokens (an encounter staged, a map's creatures placed) -------------------------------------------------------------------

const TOKEN_COLORS = ['#c0392b', '#8e44ad', '#d35400', '#16a085', '#7f8c8d', '#2e86c1']
const CREATURE_SIZE: Record<string, number> = { tiny: 0.5, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 4 }

/** A creature's page, with what its token starts with: size, portrait, hit points, armor class and speed. */
function creaturePage(pageId: string, ws: string) {
  const page = db.prepare('SELECT title, props FROM pages WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(pageId, ws) as { title: string; props: string } | undefined
  if (!page) return null
  const props = parse<{ sheet?: { kind?: string; ruleset?: string; size?: string; hp?: { max?: number }; ac?: { value?: number }; speed?: { walk?: number }; classes?: { name: string; level: number }[]; inventory?: { name: string; equipped?: boolean; acBonus?: number }[] }; portrait?: string; data?: { token?: string }; tokenDefault?: DefaultToken }>(page.props, {})
  const sheet = props.sheet
  // the page's default token, kept from a token the GM set up, comes before what the sheet says
  const def = props.tokenDefault && typeof props.tokenDefault === 'object' ? props.tokenDefault : null
  const upload = (u: unknown) => (typeof u === 'string' && /^\/api\/uploads\/[A-Za-z0-9-]+$/.test(u) ? u : '')
  const image = upload(def?.image) || upload(props.data?.token) || upload(props.portrait)
  const data: Record<string, unknown> = { hpPrivate: true, group: page.title, ...(def?.data && typeof def.data === 'object' ? def.data : {}) }
  if (sheet?.hp?.max) data.hp = { value: sheet.hp.max, max: sheet.hp.max }
  // a character's equipped items add to its armor class (a +1 shield), as on the sheet
  if (sheet?.ac?.value != null) data.ac = sheet.ac.value + (sheet.kind === 'character' ? (sheet.inventory ?? []).filter((i) => i.equipped).reduce((n, i) => n + (Number(i.acBonus) || 0), 0) : 0)
  // with what the class adds (a monk's Unarmored Movement)
  if (sheet?.speed?.walk) data.speed = walkSpeedOf(sheet)
  const size = typeof def?.size === 'number' && def.size >= 0.25 && def.size <= 20 ? def.size : CREATURE_SIZE[String(sheet?.size ?? '').toLowerCase()] ?? 1
  const color = typeof def?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(def.color) ? def.color : ''
  return { id: pageId, title: page.title, size, image, data, color, rotation: typeof def?.rotation === 'number' ? def.rotation % 360 : 0, character: sheet?.kind === 'character' }
}

/** What a page keeps as its default token: how a token of it looks, not what happened to one (hit points, conditions, where it stands). */
type DefaultToken = { image?: string; size?: number; color?: string; rotation?: number; data?: Record<string, unknown> }
const DEFAULT_TOKEN_KEYS = ['light', 'vision', 'sharedSight', 'tint', 'border', 'bars', 'shape', 'nameplate', 'flip', 'aura', 'variants', 'actions', 'hpPrivate']
export function defaultTokenOf(t: { image: string; size: number; color: string; rotation: number; data: Record<string, unknown> }): DefaultToken {
  const data: Record<string, unknown> = {}
  for (const k of DEFAULT_TOKEN_KEYS) if (t.data[k] !== undefined) data[k] = t.data[k]
  return { ...(t.image ? { image: t.image } : {}), size: t.size, ...(t.color ? { color: t.color } : {}), ...(t.rotation ? { rotation: t.rotation } : {}), data }
}
/** "Goblin" when no token on the scene has that name yet, else the next number after the highest in use ("Goblin 3"). */
function freeName(sceneId: string, title: string) {
  const names = (db.prepare('SELECT name FROM tokens WHERE scene_id = ?').all(sceneId) as { name: string }[]).map((r) => r.name)
  let top = 0, any = false
  for (const n of names) {
    if (n === title) { any = true; top = Math.max(top, 1); continue }
    if (n.startsWith(title + ' ') && /^\d+$/.test(n.slice(title.length + 1))) { any = true; top = Math.max(top, Number(n.slice(title.length + 1))) }
  }
  return any ? `${title} ${top + 1}` : title
}

/** Makes a token of a creature's page and tells everyone; returns its id. */
function creatureToken(ws: string, sceneId: string, page: NonNullable<ReturnType<typeof creaturePage>>, name: string, x: number, y: number, size: number, hidden: boolean, color: string, extra: Record<string, unknown>, owners: string[] = []): string {
  const id = uid(), t = now()
  const z = ((db.prepare('SELECT MAX(z) AS z FROM tokens WHERE scene_id = ?').get(sceneId) as { z: number | null }).z ?? 0) + 1
  db.prepare(
    `INSERT INTO tokens(id,scene_id,workspace_id,name,x,y,size,rotation,image,color,page_id,hidden,locked,owners,z,data,created_at,updated_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(id, sceneId, W(ws), name, x, y, size, page.rotation, page.image, page.color || color, page.id, hidden ? 1 : 0, 0, JSON.stringify(owners), z, JSON.stringify({ ...page.data, ...extra }), t, t)
  emitToken(ws, null, tokenRow(id, ws)!)
  return id
}
const tokenRow = (id: string, ws: string) => {
  const r = db.prepare('SELECT t.* FROM tokens t JOIN scenes s ON s.id = t.scene_id WHERE t.id = ? AND t.workspace_id = ? AND s.table_id IS ?').get(id, W(ws), T(ws)) as TokenDb | undefined
  return r ? tokenJson(r) : undefined
}
/** The table a scene is at. */
export const keyOfScene = (sceneId: string) => {
  const r = db.prepare('SELECT workspace_id AS ws, table_id AS t FROM scenes WHERE id = ?').get(sceneId) as { ws: string; t: string | null } | undefined
  return r ? tableKey(r.ws, r.t) : null
}

function stateOf(ws: string) {
  const row = (T(ws)
    ? db.prepare('SELECT active_scene_id AS a, settings FROM tables WHERE id = ? AND workspace_id = ?').get(T(ws), W(ws))
    : db.prepare('SELECT active_scene_id AS a, settings FROM table_state WHERE workspace_id = ?').get(ws)) as { a: string | null; settings: string | null } | undefined
  return { active: row?.a ?? null, settings: parseSettings(row?.settings ?? undefined) }
}
function saveState(ws: string, active: string | null, settings: TableSettings) {
  if (T(ws)) { db.prepare('UPDATE tables SET active_scene_id = ?, settings = ? WHERE id = ? AND workspace_id = ?').run(active, JSON.stringify(settings), T(ws), W(ws)); return }
  db.prepare(
    `INSERT INTO table_state(workspace_id,active_scene_id,settings) VALUES(?,?,?)
     ON CONFLICT(workspace_id) DO UPDATE SET active_scene_id = excluded.active_scene_id, settings = excluded.settings`,
  ).run(ws, active, JSON.stringify(settings))
}

const send = (c: Conn, msg: unknown) => {
  if (c.socket.readyState !== WebSocket.OPEN) return
  c.socket.send(JSON.stringify(msg), (err) => { if (err) c.socket.terminate() })
}
const inWorld = (ws: string) => [...conns].filter((c) => c.ws === ws)
/** A token as this person may read it (see redact). */
const shownToken = (c: Conn, t: TokenRow) => redact(c.role, c.user.id, t, !!stateOf(c.ws).settings.healthWords)

/** Who is at the table; a GM also learns which scene each of them is looking at. */
function onlineIn(ws: string, gm = false) {
  const seen = new Map<string, { id: string; username: string; role: TableRole; scene?: string | null }>()
  for (const c of inWorld(ws)) seen.set(c.user.id, { id: c.user.id, username: c.user.username, role: c.role, ...(gm ? { scene: c.scene } : {}) })
  return [...seen.values()]
}
const announce = (ws: string) => { for (const c of inWorld(ws)) send(c, { t: 'online', users: onlineIn(ws, c.role === 'gm') }) }
/** Moving between scenes is announced once the moves of one click are all made. */
const announcing = new Set<string>()
const announceSoon = (ws: string) => { if (announcing.has(ws)) return; announcing.add(ws); setTimeout(() => { announcing.delete(ws); announce(ws) }, 50) }

/** The scene this connection is looking at: players follow the table's active scene, the GM may look anywhere. */
function viewFor(c: Conn, wanted?: string | null) {
  const { active } = stateOf(c.ws)
  const pick = c.role === 'gm' && wanted && sceneRow(wanted, c.ws) ? wanted : active
  const scene = pick && sceneRow(pick, c.ws) ? pick : scenesOf(c.ws)[0]?.id ?? null
  c.scene = scene
  return scene
}

/** Does this connection look through the fog: a player, or a spectator at a table that shows them what the party sees. */
const fogged = (c: Conn) => c.role === 'player' || !!c.screen || (c.role === 'spectator' && stateOf(c.ws).settings.spectatorsFog !== false)
/** What a player's tokens can see on a scene, from the walls, lights and tokens as they are stored now; a spectator sees through every player's token.
 * Null for the GM and spectators who see everything, and where there is no fog. */
function sightFor(c: Conn, sceneId: string | null): Sight | null {
  if (!fogged(c) || !sceneId) return null
  const sc = sceneRow(sceneId, c.ws)
  if (!sc || !(sc.fog || (sc.lighting && sc.darkness > 0))) return null
  const walls = (db.prepare('SELECT x1, y1, x2, y2, kind, open, top FROM scene_walls WHERE scene_id = ?').all(sceneId) as WallDb[])
    .filter((w) => w.kind === 'wall' || w.kind === 'oneway' || w.kind === 'terrain' || ((w.kind === 'door' || w.kind === 'secret') && !w.open))
    .map((w) => ({ x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2, ...(w.kind === 'oneway' ? { oneway: true } : {}), ...(w.kind === 'terrain' ? { limited: true } : {}), ...(w.top ? { top: w.top } : {}) }))
  const reveals = revealsOf(c.ws, sceneId)
  const tokens = (db.prepare('SELECT id, x, y, owners, data FROM tokens WHERE scene_id = ?').all(sceneId) as { id: string; x: number; y: number; owners: string; data: string }[])
    .map((t): SightToken => ({ id: t.id, x: t.x, y: t.y, owners: parse<string[]>(t.owners, []), data: parse<SightToken['data']>(t.data, {}) }))
  const spectator = c.role === 'spectator'
  return buildSight({ width: sc.width, height: sc.height, gridSize: sc.grid_size, dist: sc.dist, fog: !!sc.fog, darkness: sc.lighting ? sc.darkness : 0 }, walls, tokens, spectator ? '' : c.user.id, spectator || stateOf(c.ws).settings.sharedVision, reveals)
}

/** May this connection be told about the token: allowed to see it at all (hidden ones), and in sight where there is fog. */
const tellable = (c: Conn, t: TokenRow) => canSeeToken(c.role, c.user.id, t) && canSee(c.sight, t) && (c.role === 'gm' || t.owners.includes(c.user.id) || layerOfToken(t.sceneId, t.data)?.players !== false)

function tokensFor(c: Conn, scene: string | null) {
  if (!scene) { c.sight = null; c.shown = new Set(); return [] }
  c.sight = sightFor(c, scene)
  const list = (db.prepare('SELECT * FROM tokens WHERE scene_id = ? AND workspace_id = ? ORDER BY z, created_at').all(scene, W(c.ws)) as TokenDb[]).map(tokenJson).filter((t) => tellable(c, t))
  c.shown = new Set(list.map((t) => t.id))
  return list.map((t) => shownToken(c, t))
}

interface WallDb { id: string; x1: number; y1: number; x2: number; y2: number; kind: string; open: number; locked?: number; top?: number }
/** How high a token is, in the scene's unit (flying or below ground). */
const heightOf = (t: { data: Record<string, unknown> }) => (typeof t.data.elevation === 'number' ? t.data.elevation : 0)
/** The walls a token walks into: a wall lower than the token is flown over. */
const movementWalls = (sceneId: string, height = 0) => (db.prepare('SELECT x1, y1, x2, y2, kind, open, top FROM scene_walls WHERE scene_id = ?').all(sceneId) as (MoveWall & { top: number })[]).filter((w) => !(w.top > 0 && height >= w.top))
/** Areas of a scene the GM has shown to the players. */
const revealsOf = (ws: string, scene: string | null) => (scene
  ? (db.prepare('SELECT id, x, y, w, h, shape FROM scene_reveals WHERE scene_id = ? AND workspace_id = ?').all(scene, W(ws)) as { id: string; x: number; y: number; w: number; h: number; shape: string }[])
    .map(({ shape, ...r }) => (shape ? { ...r, shape: parse<RevealShape | null>(shape, null) } : r))
  : [])
/** An area from a message: the box round its shape when it has one, so the box is always right. */
const areaOf = (m: { x: number; y: number; w: number; h: number; shape?: RevealShape }) => {
  const box = m.shape ? boundsOf(m.shape) : { x: m.x, y: m.y, w: m.w, h: m.h }
  return { ...box, shape: m.shape ? JSON.stringify(m.shape) : '' }
}
/** Areas whose explored fog the GM put back since this person's screen last saved what they explored there. */
function forgetsFor(c: Conn, scene: string | null) {
  if (!scene || c.role === 'gm') return []
  const saved = db.prepare('SELECT updated_at FROM scene_fog WHERE scene_id = ? AND user_id = ?').get(scene, c.user.id) as { updated_at: number } | undefined
  if (!saved) return []
  return (db.prepare('SELECT x, y, w, h, shape FROM scene_fog_forget WHERE scene_id = ? AND ts > ? ORDER BY ts').all(scene, saved.updated_at) as { x: number; y: number; w: number; h: number; shape: string }[])
    .map(({ shape, ...r }) => (shape ? { ...r, shape: parse<RevealShape | null>(shape, null) } : r))
}
const sendReveals = (ws: string, sceneId: string) => { const reveals = revealsOf(ws, sceneId); for (const c of inWorld(ws)) if (c.scene === sceneId) send(c, { t: 'reveals', sceneId, reveals }); scheduleSight(ws, sceneId) }
/** Everyone gets the walls (their screen needs them to work out what is hidden); a secret door looks like any other wall until the GM changes it. */
function wallsFor(c: Conn, scene: string | null) {
  if (!scene) return []
  return (db.prepare('SELECT id, x1, y1, x2, y2, kind, open, locked, top FROM scene_walls WHERE scene_id = ? AND workspace_id = ?').all(scene, W(c.ws)) as WallDb[])
    .map((w) => ({ id: w.id, locked: !!w.locked, ...(w.top ? { top: w.top } : {}), x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2, kind: w.kind === 'secret' && c.role !== 'gm' ? (w.open ? 'door' : 'wall') : w.kind, open: !!w.open }))
}
/** Light given off by tokens, hidden ones too: a torch in the dark is seen whoever carries it. Placed fog and magical darkness ride along as `obscure`. */
function lightsOf(ws: string, scene: string | null) {
  if (!scene) return []
  return (db.prepare("SELECT id, x, y, data FROM tokens WHERE scene_id = ? AND workspace_id = ? AND (data LIKE '%\"light\"%' OR data LIKE '%\"obscure\"%')").all(scene, W(ws)) as { id: string; x: number; y: number; data: string }[])
    .map((r): Record<string, any> => {
      const data = parse<Record<string, any>>(r.data, {})
      const o = data.obscure as ObscureData | undefined
      if (o) return { id: r.id, x: r.x, y: r.y, obscure: { kind: o.kind === 'fog' ? 'fog' : 'darkness', radius: o.radius ?? 0, ...(o.off ? { off: true } : {}) } }
      return { id: r.id, x: r.x, y: r.y, ...(data.light ?? {}) }
    })
    .filter((l) => (l.obscure ? !l.obscure.off && l.obscure.radius > 0 : !l.off && ((l.bright ?? 0) > 0 || (l.dim ?? 0) > 0)))
}
const fogOf = (c: Conn, scene: string | null) => {
  if (!scene) return null
  const r = db.prepare('SELECT mask FROM scene_fog WHERE scene_id = ? AND user_id = ?').get(scene, c.user.id) as { mask: Buffer } | undefined
  return r ? r.mask.toString('base64') : null
}
function combatOf(ws: string): Combat {
  const row = (T(ws)
    ? db.prepare('SELECT combat FROM tables WHERE id = ? AND workspace_id = ?').get(T(ws), W(ws))
    : db.prepare('SELECT combat FROM table_state WHERE workspace_id = ?').get(ws)) as { combat: string | null } | undefined
  const c = parse<Partial<Combat>>(row?.combat ?? '{}', {})
  return { ...emptyCombat(), ...c, list: Array.isArray(c.list) ? c.list : [] }
}
function saveCombat(ws: string, combat: Combat) {
  // the turn timer counts from when a turn begins
  const was = combatOf(ws)
  if (combat.active && (combat.turn !== was.turn || combat.round !== was.round || !was.active)) combat = { ...combat, turnAt: now() }
  else if (!combat.active && combat.turnAt) { const { turnAt: _t, ...rest } = combat; combat = rest }
  const st = stateOf(ws)
  saveState(ws, st.active, st.settings)
  if (T(ws)) db.prepare('UPDATE tables SET combat = ? WHERE id = ? AND workspace_id = ?').run(JSON.stringify(combat), T(ws), W(ws))
  else db.prepare('UPDATE table_state SET combat = ? WHERE workspace_id = ?').run(JSON.stringify(combat), ws)
  for (const x of inWorld(ws)) send(x, { t: 'combat', combat: visibleCombat(combat, x.role === 'gm'), now: now() })
}
/** The initiative bonus of a creature, from the sheet on its page: its printed bonus, else its Dexterity modifier. */
/** In combat, how far the token whose turn it is has moved this turn, in the scene's units (the longer way across the cells). */
function trackMove(ws: string, before: TokenRow, after: TokenRow) {
  const combat = combatOf(ws)
  if (!combat.active || !combat.turn) return
  const who = combat.list.find((x) => x.id === combat.turn)
  if (!who || who.tokenId !== after.id) return
  const sc = sceneRow(after.sceneId, ws)
  if (!sc) return
  const steps = Math.max(Math.abs(after.x - before.x), Math.abs(after.y - before.y)) / sc.grid_size
  const terrain = (db.prepare('SELECT kind, points FROM drawings WHERE scene_id = ? AND terrain = 1').all(sc.id) as { kind: string; points: string }[]).map((r) => ({ kind: r.kind, points: parse<{ x: number; y: number }[]>(r.points, []) }))
    .concat(regionAreasFor(ws, sc.id).terrain)
  // walking through difficult terrain costs double
  const cells = steps + terrainExtra(before, after, Math.round(steps), sc.grid === 'none', sc.grid_size, terrain)
  const moved = Math.round(((who.moved ?? 0) + cells * sc.dist) * 10) / 10
  saveCombat(ws, withList(combat, combat.list.map((x) => (x.id === who.id ? { ...x, moved } : x))))
  // stepping away from someone who could hit back: whoever has their reaction ready may make an opportunity attack
  if (after.hidden || ((after.data.conditions as string[] | undefined) ?? []).includes('Disengaged')) return
  const mine = after.owners.length > 0
  const foes = combat.list.filter((x) => x.tokenId && x.tokenId !== after.id && !x.done && !x.reaction && x.id !== who.id)
    .map((x) => ({ x, t: tokenRow(x.tokenId!, ws) })).filter((p): p is { x: typeof p.x; t: TokenRow } => !!p.t && p.t.sceneId === after.sceneId && !p.t.hidden && (p.t.owners.length > 0) !== mine)
  const z = (t: TokenRow) => (heightOf(t) / sc.dist) * sc.grid_size
  for (const id of leftReach({ id: after.id, x: before.x, y: before.y, z: z(before) }, { ...after, z: z(after) }, foes.map((p) => ({ id: p.t.id, x: p.t.x, y: p.t.y, z: z(p.t) })), sc.grid_size)) {
    const foe = foes.find((p) => p.t.id === id)!.t
    postChat(ws, '', foe.name, 'emote', [], [{ t: 'text', text: `can make an opportunity attack against ${after.name}` }])
    for (const c of inWorld(ws)) if (c.role === 'gm' || foe.owners.includes(c.user.id)) send(c, { t: 'threat', from: foe.id, fromName: foe.name, target: after.id, targetName: after.name })
  }
}

function initiativeBonus(ws: string, pageId: string | null) {
  if (!pageId) return 0
  const row = db.prepare('SELECT props FROM pages WHERE id = ? AND workspace_id = ?').get(pageId, W(ws)) as { props: string } | undefined
  const sheet = parse<{ sheet?: { initiative?: number; ruleset?: string; pf2e?: { perception?: number }; abilities?: { dex?: number } } }>(row?.props ?? '{}', {}).sheet
  if (!sheet) return 0
  if (typeof sheet.initiative === 'number') return sheet.initiative
  // Pathfinder 2e rolls initiative with Perception
  if (sheet.ruleset === 'pf2e' && typeof sheet.pf2e?.perception === 'number') return sheet.pf2e.perception
  return Math.floor(((sheet.abilities?.dex ?? 10) - 10) / 2)
}
/** What breaks a tie of initiative, and how many legendary actions a creature has, from its sheet. */
function combatSheetFacts(ws: string, pageId: string | null): { tie?: number; legendaryMax?: number; recharge?: { name: string; min: number; spent: boolean }[] } {
  if (!pageId) return {}
  const row = db.prepare('SELECT props FROM pages WHERE id = ? AND workspace_id = ?').get(pageId, W(ws)) as { props: string } | undefined
  type F = { name?: string }[]
  const sheet = parse<{ sheet?: { abilities?: { dex?: number }; legendaryUses?: number; features?: { legendary?: F; actions?: F; bonus?: F; reactions?: F; traits?: F } } }>(row?.props ?? '{}', {}).sheet
  if (!sheet) return {}
  const dex = sheet.abilities?.dex
  const legendary = sheet.features?.legendary?.length ? sheet.legendaryUses ?? 3 : undefined
  const f = sheet.features ?? {}
  const recharge = rechargesOf([...(f.actions ?? []), ...(f.bonus ?? []), ...(f.reactions ?? []), ...(f.traits ?? []), ...(f.legendary ?? [])].filter((x) => x && typeof x === 'object'))
  return { ...(typeof dex === 'number' ? { tie: dex } : {}), ...(legendary ? { legendaryMax: legendary } : {}), ...(recharge.length ? { recharge } : {}) }
}
/** Under the 2014 rules a surprised combatant loses their first turn; the 2024 rules give them disadvantage on initiative instead. */
const surpriseSkips = (ws: string) => worldSystem(ws) !== '5e-2024'
/** A barbarian's Feral Instinct: the character rolls initiative with advantage. */
function initiativeAdvantage(ws: string, pageId: string | null) {
  if (!pageId) return false
  const row = db.prepare('SELECT props FROM pages WHERE id = ? AND workspace_id = ?').get(pageId, W(ws)) as { props: string } | undefined
  const sheet = parse<{ sheet?: { kind?: string; features?: { traits?: { name?: string }[] } } }>(row?.props ?? '{}', {}).sheet
  return sheet?.kind === 'character' && (sheet.features?.traits ?? []).some((t) => /^Feral Instinct\b/i.test(t?.name ?? ''))
}
/** A character's hit points on the table are the hit points on their sheet: the page follows the token. */
function followHp(ws: string, pageId: string | null, hp: { value?: number; max?: number; temp?: number } | undefined) {
  if (!pageId || !hp) return
  const row = db.prepare('SELECT props FROM pages WHERE id = ? AND workspace_id = ?').get(pageId, W(ws)) as { props: string } | undefined
  const props = parse<{ sheet?: { kind?: string; hp?: { max?: number; current?: number; temp?: number } } }>(row?.props ?? '{}', {})
  if (props.sheet?.kind !== 'character' || !props.sheet.hp) return
  const h = props.sheet.hp
  if (typeof hp.value === 'number') h.current = Math.max(-9999, Math.min(100000, Math.round(hp.value)))
  if (typeof hp.temp === 'number') h.temp = Math.max(0, Math.min(100000, Math.round(hp.temp)))
  if (typeof hp.max === 'number') h.max = Math.max(0, Math.min(100000, Math.round(hp.max)))
  db.prepare('UPDATE pages SET props = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(props), now(), pageId)
  publishWorld(W(ws), { k: 'refresh', area: 'pages', pageId })
}

/** The structured sheet of the page a token stands for, with the props it lives in. */
function readSheet(ws: string, pageId: string | null) {
  if (!pageId) return null
  const row = db.prepare('SELECT props FROM pages WHERE id = ? AND workspace_id = ?').get(pageId, W(ws)) as { props: string } | undefined
  if (!row) return null
  const props = parse<Record<string, unknown>>(row.props, {})
  const sheet = parseSheet(props.sheet)
  return sheet ? { props, sheet } : null
}
function writeSheet(ws: string, pageId: string, props: Record<string, unknown>, sheet: Sheet) {
  db.prepare('UPDATE pages SET props = ?, updated_at = ? WHERE id = ?').run(JSON.stringify({ ...props, sheet }), now(), pageId)
  publishWorld(W(ws), { k: 'refresh', area: 'pages', pageId })
}

/** The rules the world plays by, which decides how a roll against a difficulty class is read. */
function worldSystem(ws: string): string {
  const row = db.prepare('SELECT settings FROM workspaces WHERE id = ?').get(ws) as { settings: string } | undefined
  return parse<{ system?: string }>(row?.settings ?? '{}', {}).system ?? '5e'
}

function postChat(ws: string, userId: string, name: string, kind: Kind, to: string[], parts: Part[]) {
  const msg = { id: uid(), ts: now(), userId, name, kind, to, parts }
  db.prepare('INSERT INTO chat_messages(id,workspace_id,table_id,user_id,name,ts,kind,to_ids,parts) VALUES(?,?,?,?,?,?,?,?,?)').run(msg.id, W(ws), T(ws), userId, name, msg.ts, kind, JSON.stringify(to), JSON.stringify(parts))
  for (const x of inWorld(ws)) if (readable(msg, x.user.id, x.role === 'gm')) send(x, { t: 'chat.msg', msg: { ...msg } })
}

interface DrawingDb { id: string; scene_id: string; user_id: string; kind: string; points: string; color: string; width: number; fill: string; text: string; gm_only: number; terrain: number; token_id?: string | null }
const drawingJson = (r: DrawingDb) => ({
  id: r.id, sceneId: r.scene_id, userId: r.user_id, kind: r.kind, points: parse<{ x: number; y: number }[]>(r.points, []), color: r.color, width: r.width, fill: r.fill, text: r.text, gmOnly: !!r.gm_only, terrain: !!r.terrain, ...(r.token_id ? { tokenId: r.token_id } : {}),
})
interface PinDb { id: string; x: number; y: number; label: string; page_id: string | null; gm_only: number; goes_to: string | null }
/** Pins on a scene; the GM's own are left out for everyone else. Only the GM is told the scene a pin leads to (one deleted since leads nowhere). */
const pinsFor = (c: Conn, scene: string | null) => !scene ? [] : (db.prepare('SELECT id, x, y, label, page_id, gm_only, goes_to FROM scene_pins WHERE scene_id = ? AND workspace_id = ?').all(scene, W(c.ws)) as PinDb[])
  .filter((p) => c.role === 'gm' || !p.gm_only)
  .map((p) => ({ id: p.id, x: p.x, y: p.y, label: p.label, pageId: p.page_id, gmOnly: !!p.gm_only, ...(c.role === 'gm' ? { goesTo: p.goes_to && sceneRow(p.goes_to, c.ws) ? p.goes_to : null } : {}) }))
const sendPins = (ws: string, sceneId: string) => { for (const c of inWorld(ws)) if (c.scene === sceneId) send(c, { t: 'pins', sceneId, pins: pinsFor(c, sceneId) }) }
const drawingRow = (id: string) => { const r = db.prepare('SELECT * FROM drawings WHERE id = ?').get(id) as DrawingDb | undefined; return r ? drawingJson(r) : undefined }
/** Drawings the GM keeps to themselves are left out for everyone else. */
const drawingsFor = (c: Conn, scene: string | null) => !scene ? [] : (db.prepare('SELECT * FROM drawings WHERE scene_id = ? AND workspace_id = ? ORDER BY created_at').all(scene, W(c.ws)) as DrawingDb[]).filter((r) => c.role === 'gm' || !r.gm_only).map(drawingJson)

interface TileDb { id: string; scene_id: string; image: string; x: number; y: number; w: number; h: number; rotation: number; layer: string; layer_id: string | null; locked: number; hidden: number; z: number }
/** Props and overlays. What the GM keeps hidden, or on the GM layer, is left out for everyone else. */
function tilesFor(c: Conn, scene: string | null) {
  if (!scene) return []
  const named = new Map(layersOf(sceneRow(scene, c.ws)).map((l) => [l.id, l]))
  return (db.prepare('SELECT * FROM scene_tiles WHERE scene_id = ? AND workspace_id = ? ORDER BY z').all(scene, W(c.ws)) as TileDb[])
    .filter((t) => c.role === 'gm' || (!t.hidden && t.layer !== 'gm' && named.get(t.layer_id ?? '')?.players !== false))
    .map((t) => ({ id: t.id, sceneId: t.scene_id, image: t.image, x: t.x, y: t.y, w: t.w, h: t.h, rotation: t.rotation, layer: t.layer, layerId: t.layer_id && named.has(t.layer_id) ? t.layer_id : null, locked: !!t.locked || !!named.get(t.layer_id ?? '')?.locked, hidden: !!t.hidden, z: t.z, flip: !!(t as { flip?: number }).flip }))
}
const sendTiles = (ws: string, sceneId: string) => { for (const c of inWorld(ws)) if (c.scene === sceneId) send(c, { t: 'tiles', sceneId, tiles: tilesFor(c, sceneId) }) }

const sceneState = (c: Conn) => ({ regions: regionAreasFor(c.ws, c.scene), pins: pinsFor(c, c.scene), walls: wallsFor(c, c.scene), reveals: revealsOf(c.ws, c.scene), lights: lightsOf(c.ws, c.scene), fog: fogOf(c, c.scene), forgets: forgetsFor(c, c.scene), drawings: drawingsFor(c, c.scene), tiles: tilesFor(c, c.scene) })

function sendView(c: Conn) {
  send(c, { t: 'view', sceneId: c.scene, tokens: tokensFor(c, c.scene), ...sceneState(c) })
  announceSoon(c.ws)
}
const sendWalls = (ws: string, sceneId: string) => { for (const c of inWorld(ws)) if (c.scene === sceneId) send(c, { t: 'walls', sceneId, walls: wallsFor(c, sceneId) }); scheduleSight(ws, sceneId) }
const sendLights = (ws: string, sceneId: string) => { const lights = lightsOf(ws, sceneId); for (const c of inWorld(ws)) if (c.scene === sceneId) send(c, { t: 'lights', sceneId, lights }) }

/** Everyone who may open the world, so the GM can hand out tokens to people who are not online. */
const membersOf = (ws: string) => db.prepare(
  `SELECT u.id, u.username, u.role FROM users u WHERE u.role = 'owner' OR u.id IN (SELECT user_id FROM workspace_members WHERE workspace_id = ?) ORDER BY u.username`,
).all(W(ws)) as { id: string; username: string; role: string }[]

interface ChatOut { id: string; ts: number; userId: string; name: string; kind: Kind; to: string[]; parts: Part[] }
/** A message as a reader sees it: a whisper also says who it was for. */
const chatJson = (m: ChatOut, _reader: string, gm = false) => { const r = forReader(m, gm); return { id: r.id, ts: r.ts, userId: r.userId, name: r.name, kind: r.kind, to: r.to, parts: r.parts } }

/**
 * The chat a reader may see, newest last: the latest hundred, or a hundred before `before` (scrolling back), or those that hold `q`.
 * `more` says whether there is older chat still.
 */
function chatPage(c: Conn, before?: number, q?: string) {
  const like = q ? `%${q.replace(/[!%_]/g, (x) => `!${x}`)}%` : null
  const rows = db.prepare(`SELECT id, user_id, name, ts, kind, to_ids, parts FROM chat_messages WHERE workspace_id = ? AND table_id IS ? AND ts < ?${like ? " AND (parts LIKE ? ESCAPE '!' OR name LIKE ? ESCAPE '!')" : ''} ORDER BY ts DESC LIMIT 400`)
    .all(W(c.ws), T(c.ws), before ?? Number.MAX_SAFE_INTEGER, ...(like ? [like, like] : [])) as { id: string; user_id: string; name: string; ts: number; kind: Kind; to_ids: string; parts: string }[]
  const mine = rows
    .map((r): ChatOut => ({ id: r.id, ts: r.ts, userId: r.user_id, name: r.name, kind: r.kind, to: parse<string[]>(r.to_ids, []), parts: parse<Part[]>(r.parts, []) }))
    .filter((m) => readable(m, c.user.id, c.role === 'gm'))
  const msgs = mine.slice(0, 100).reverse().map((m) => chatJson(m, c.user.id, c.role === 'gm'))
  return { msgs, more: mine.length > 100 || rows.length === 400 }
}

interface HandoutDb { id: string; title: string; text: string; image: string; revealed: string; updated_at: number }
const revealedOf = (h: HandoutDb): 'all' | string[] => { const r = parse<'all' | string[]>(h.revealed, []); return r === 'all' ? 'all' : Array.isArray(r) ? r : [] }
const mayRead = (h: HandoutDb, userId: string) => { const r = revealedOf(h); return r === 'all' || r.includes(userId) }
/** What a person is shown of the handouts: the GM sees all and who can read each, the others only what was revealed to them. */
function handoutsFor(c: Conn) {
  const rows = db.prepare('SELECT id, title, text, image, revealed, updated_at FROM handouts WHERE workspace_id = ? ORDER BY created_at').all(W(c.ws)) as HandoutDb[]
  return rows
    .filter((h) => c.role === 'gm' || mayRead(h, c.user.id))
    .map((h) => ({ id: h.id, title: h.title, text: h.text, image: h.image, ...(c.role === 'gm' ? { revealed: revealedOf(h) } : {}) }))
}
function sendHandouts(ws: string) { for (const c of allOf(ws)) send(c, { t: 'handouts', handouts: handoutsFor(c) }) }
function showHandout(ws: string, h: HandoutDb, only?: (c: Conn) => boolean) {
  for (const c of allOf(ws)) if (c.role !== 'gm' && mayRead(h, c.user.id) && (!only || only(c))) send(c, { t: 'handout.show', handout: { id: h.id, title: h.title, text: h.text, image: h.image } })
}

// ---------- roll tables and decks ----------

interface RollTableDb { id: string; name: string; entries: string; secret: number; updated_at: number }
const rollTableRows = (ws: string) => db.prepare('SELECT id, name, entries, secret, updated_at FROM roll_tables WHERE workspace_id = ? ORDER BY name COLLATE NOCASE').all(W(ws)) as RollTableDb[]
/** The tables a person can see: the GM all of them with their entries, the others the names of the ones that are not secret. */
function rollTablesFor(c: Conn) {
  return rollTableRows(c.ws).filter((t) => c.role === 'gm' || !t.secret).map((t) => ({ id: t.id, name: t.name, secret: !!t.secret, size: parseEntries(t.entries).length, ...(c.role === 'gm' ? { entries: t.entries } : {}) }))
}
function sendRollTables(ws: string) { for (const c of allOf(ws)) send(c, { t: 'rolltables', tables: rollTablesFor(c) }) }

interface DeckDb { id: string; name: string; cards: string; state: string }
const deckRows = (ws: string) => db.prepare('SELECT id, name, cards, state FROM decks WHERE workspace_id = ? ORDER BY name COLLATE NOCASE').all(W(ws)) as DeckDb[]
const deckState = (d: DeckDb): DeckState => {
  const st = parse<Partial<DeckState>>(d.state, {})
  return { draw: st.draw ?? [], discard: st.discard ?? [], hands: st.hands ?? {} }
}
const saveDeck = (id: string, st: DeckState) => db.prepare('UPDATE decks SET state = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(st), now(), id)
/** Everyone sees the decks, the face-up discard pile and how many cards each person holds; a person sees only their own cards. */
function decksFor(c: Conn) {
  return deckRows(c.ws).map((d) => {
    const cards = parseCards(d.cards), st = deckState(d)
    const view = (i: number) => ({ id: i, name: cards[i]?.name ?? '?', text: cards[i]?.text ?? '' })
    return {
      id: d.id, name: d.name, size: cards.length, remaining: st.draw.length, discard: st.discard.map(view),
      hand: handOf(st, c.user.id).map(view), held: Object.fromEntries(Object.entries(st.hands).filter(([u]) => u !== c.user.id).map(([u, h]) => [u, h.length])),
      ...(c.role === 'gm' ? { cardsText: d.cards } : {}),
    }
  })
}
function sendDecks(ws: string) { for (const c of allOf(ws)) send(c, { t: 'decks', decks: decksFor(c) }) }

/** Rolls on a table and says what came up. A secret table, or a GM roll of one, is for the GMs and the roller only. */
function rollOnTable(ws: string, c: Conn, t: RollTableDb) {
  const entries = parseEntries(t.entries)
  const hit = pick(entries, cryptoRng)
  if (!hit) return false
  const roll = { expr: `1d${hit.total}`, label: t.name, total: hit.roll, terms: [{ kind: 'dice' as const, sign: 1 as const, count: 1, sides: hit.total, dice: [{ v: hit.roll }], subtotal: hit.roll, text: `1d${hit.total}` }], crit: null }
  postChat(ws, c.user.id, c.user.username, t.secret ? 'gmroll' : 'roll', [], [{ t: 'roll', roll }, { t: 'text', text: ' → ' }, ...withInline(entries[hit.index].text, cryptoRng)])
  return true
}

// ---------- the jukebox ----------

/** What plays at each table right now, read from the database the first time and kept there, so a restart of the server plays on. */
const playing = new Map<string, Set<string>>()
function playingOf(ws: string) {
  let on = playing.get(ws)
  if (!on) {
    on = new Set((db.prepare('SELECT track_id FROM jukebox_playing WHERE table_key = ?').all(ws) as { track_id: string }[]).map((r) => r.track_id))
    playing.set(ws, on)
  }
  return on
}
function keepPlaying(ws: string) {
  const on = playingOf(ws)
  db.transaction(() => {
    db.prepare('DELETE FROM jukebox_playing WHERE table_key = ?').run(ws)
    const put = db.prepare('INSERT OR IGNORE INTO jukebox_playing(table_key, track_id) VALUES(?,?)')
    for (const id of on) put.run(ws, id)
  })()
}
// ---------- voice and video ----------

/** Who is in the call in each world, and whether they send video. Not kept. */
const calls = new Map<string, Map<string, { video: boolean }>>()
const callMembers = (ws: string) => [...(calls.get(ws) ?? [])].map(([id, v]) => ({ id, video: v.video }))
function sendCall(ws: string) { const members = callMembers(ws); for (const c of inWorld(ws)) send(c, { t: 'call', members, ice: config.iceServers }) }
function leaveCall(ws: string, userId: string) { if (calls.get(ws)?.delete(userId)) sendCall(ws) }

// ---------- who is at the table, and a ready check ----------

/** A ready check in each world: who has answered, and how. Not kept. */
const readyChecks = new Map<string, Map<string, boolean>>()
const readyState = (ws: string) => { const r = readyChecks.get(ws); return r ? { answers: Object.fromEntries(r) } : null }
function sendReady(ws: string) { const check = readyState(ws); for (const c of inWorld(ws)) send(c, { t: 'ready', check }) }

/** The tracks of a playlist in the order they were added: a track named "Tavern/Fiddle" is in the playlist Tavern. */
function playlistOf(ws: string, name: string) {
  return (db.prepare('SELECT id, name FROM tracks WHERE workspace_id = ? ORDER BY created_at').all(W(ws)) as { id: string; name: string }[]).filter((t) => t.name.includes('/') && t.name.split('/')[0].trim().toLowerCase() === name.trim().toLowerCase())
}
interface TrackDb { id: string; name: string; upload_id: string; loop: number; scene_id: string | null; volume: number; board: number }
const trackUrl = (t: { upload_id: string }) => (t.upload_id.startsWith('https://') ? t.upload_id : `/api/uploads/${t.upload_id}`)
function jukeboxFor(ws: string) {
  const rows = db.prepare('SELECT id, name, upload_id, loop, scene_id, volume, board FROM tracks WHERE workspace_id = ? ORDER BY created_at').all(W(ws)) as TrackDb[]
  const on = playingOf(ws)
  return { tracks: rows.map((t) => ({ id: t.id, name: t.name, url: trackUrl(t), loop: !!t.loop, scene: t.scene_id, volume: t.volume, board: !!t.board })), playing: rows.filter((t) => on.has(t.id)).map((t) => t.id) }
}
/**
 * The track list is the world's; what plays is each table's own. What plays at this table is kept, and `fade` (seconds) says how long the
 * tracks that start or stop with this change take to come in or go out.
 */
function sendJukebox(ws: string, fade = 0) {
  keepPlaying(ws)
  for (const c of allOf(ws)) send(c, { t: 'jukebox', ...jukeboxFor(c.ws), ...(fade && c.ws === ws ? { fade } : {}) })
}

// ---------- what the table writes back into the world ----------

/**
 * The party comes upon someone of the wiki: each character on the scene gets a "met" relation to that page, once.
 * Only on the scene the table plays, for a page nobody plays, while the table remembers who was met.
 */
function meet(ws: string, sceneId: string, pageId: string) {
  const st = stateOf(ws)
  if (st.settings.rememberMet === false || st.active !== sceneId) return
  const npc = db.prepare('SELECT props FROM pages WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(pageId, W(ws)) as { props: string } | undefined
  if (!npc || playersOf(npc.props).length) return
  const party = db.prepare(
    `SELECT DISTINCT t.page_id AS id FROM tokens t JOIN pages p ON p.id = t.page_id AND p.workspace_id = t.workspace_id AND p.deleted_at IS NULL
     WHERE t.scene_id = ? AND t.page_id IS NOT NULL AND t.page_id != ? AND t.owners != '[]' AND t.hidden = 0`,
  ).all(sceneId, pageId) as { id: string }[]
  let made = 0
  for (const pc of party) {
    const known = db.prepare("SELECT 1 FROM relations WHERE workspace_id = ? AND kind = 'other' AND label = 'met' AND ((source_id = ? AND target_id = ?) OR (source_id = ? AND target_id = ?))").get(W(ws), pc.id, pageId, pageId, pc.id)
    if (known) continue
    db.prepare("INSERT INTO relations(id,workspace_id,source_id,target_id,kind,label,created_at) VALUES(?,?,?,?,'other','met',?)").run(uid(), W(ws), pc.id, pageId, now())
    made++
  }
  if (made) publishWorld(W(ws), { k: 'refresh', area: 'pages', pageId })
}
/** Everyone of the wiki who stands in the open on a scene when the table goes there is met. */
function meetAll(ws: string, sceneId: string) {
  const rows = db.prepare("SELECT DISTINCT page_id AS id FROM tokens WHERE scene_id = ? AND page_id IS NOT NULL AND owners = '[]' AND hidden = 0").all(sceneId) as { id: string }[]
  for (const r of rows) meet(ws, sceneId, r.id)
}

/**
 * The place a scene shows: the page its notes name as {{Title}}, or else the page with the scene's name. Its markers on the
 * world maps are marked as visited, with the day and the session, the first time the table plays there.
 */
function visit(ws: string, sceneId: string) {
  const st = stateOf(ws)
  if (st.settings.rememberPlaces === false) return
  const scene = sceneRow(sceneId, ws)
  if (!scene) return
  const named = /\{\{\s*([^}|#]+?)\s*(?:[|#][^}]*)?\}\}/.exec(scene.notes ?? '')?.[1]
  const page = db.prepare('SELECT id FROM pages WHERE workspace_id = ? AND deleted_at IS NULL AND title = ? COLLATE NOCASE').get(W(ws), (named ?? scene.name).trim()) as { id: string } | undefined
  if (!page) return
  const items = db.prepare('SELECT i.id, i.style FROM map_items i JOIN maps m ON m.id = i.map_id WHERE m.workspace_id = ? AND i.page_id = ?').all(W(ws), page.id) as { id: string; style: string }[]
  const day = new Date().toISOString().slice(0, 10)
  const session = (db.prepare('SELECT number FROM game_sessions WHERE workspace_id = ? AND played_on <= ? ORDER BY played_on DESC, number DESC LIMIT 1').get(W(ws), day) as { number: number } | undefined)?.number
  for (const it of items) {
    const style = parse<Record<string, unknown>>(it.style, {})
    if (style.visited) continue
    db.prepare('UPDATE map_items SET style = ?, updated_at = ? WHERE id = ?').run(JSON.stringify({ ...style, visited: { on: day, ...(session ? { session } : {}) } }), now(), it.id)
  }
}

/** The rest the party is taking, by table, scene and length of rest: when it began and who has rested in it. */
const resting = new Map<string, { at: number; who: Set<string> }>()
/**
 * Time passes at the table (a rest of this token): the hour of the table moves on, with its daylight and lights, and so does
 * the date in the world when one is kept. The others on the scene resting as long within ten minutes are the same rest and
 * move nothing; the same character resting again is a new one. True when time moved.
 */
function passHours(ws: string, sceneId: string, tokenId: string, hours: number): boolean {
  const st = stateOf(ws)
  if (st.settings.rememberTime === false) return false
  const key = `${ws}:${sceneId}:${hours}`
  const cur = resting.get(key)
  if (cur && now() - cur.at < 10 * 60_000 && !cur.who.has(tokenId)) { cur.who.add(tokenId); return false }
  resting.set(key, { at: now(), who: new Set([tokenId]) })
  const next = { ...st.settings, hour: (st.settings.hour + hours) % 24 }
  saveState(ws, st.active, next)
  applyDaylight(ws, next)
  switchLights(ws)
  for (const x of inWorld(ws)) send(x, { t: 'settings', settings: next, you: { id: x.user.id, username: x.user.username, role: x.role, assistant: x.role === 'gm' && !isFullGm(x.user, x.wr, next) } })
  const row = db.prepare('SELECT settings FROM workspaces WHERE id = ?').get(W(ws)) as { settings: string } | undefined
  const world = parse<{ clock?: { t?: unknown; hour?: unknown }; nextSession?: unknown }>(row?.settings ?? '{}', {})
  if (world.clock && Number.isInteger(world.clock.t)) {
    const h = (Number(world.clock.hour) || 0) + hours
    const clock = { t: (world.clock.t as number) + Math.floor(h / 24), hour: h % 24 }
    db.prepare('UPDATE workspaces SET settings = ? WHERE id = ?').run(JSON.stringify({ ...world, clock }), W(ws))
    publishWorld(W(ws), { k: 'time', clock, nextSession: world.nextSession ?? null })
  }
  return true
}

// ---------- time of day ----------

/** Sets the darkness of the scenes that follow the time of day to what the hour says, and tells everyone. */
// ---------- lights that switch by themselves ----------

/** What switches a light: a door (lit while it is open, or while it is shut), or the hour of the day at the table (lit from one hour to another). */
type LightSwitch = { by: 'door'; wall: string; when: 'open' | 'shut' } | { by: 'hours'; from: number; to: number }
const switchOf = (t: TokenRow): LightSwitch | null => {
  const s = t.data.switch as LightSwitch | undefined
  if (s?.by === 'door' && typeof s.wall === 'string') return s
  if (s?.by === 'hours' && Number.isInteger(s.from) && Number.isInteger(s.to)) return s
  return null
}
const lightOff = (t: TokenRow) => !!(t.data.light as { off?: boolean } | undefined)?.off
function setLightOff(ws: string, t: TokenRow, off: boolean) {
  const light = t.data.light as Record<string, unknown> | undefined
  if (!light || lightOff(t) === off) return
  db.prepare('UPDATE tokens SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify({ ...t.data, light: { ...light, off } }), now(), t.id)
  emitToken(ws, t, tokenRow(t.id, ws)!)
}
/** Lit between two hours of the day, round midnight too (18 to 6 is the night). */
export const litAt = (hour: number, from: number, to: number) => (from === to ? true : from < to ? hour >= from && hour < to : hour >= from || hour < to)
/** Sets the lights of the scenes of a table that follow a door or the hour as they should be now; only the scene given, if one is. */
function switchLights(ws: string, sceneId?: string) {
  const hour = stateOf(ws).settings.hour
  const rows = (sceneId
    ? db.prepare('SELECT * FROM tokens WHERE scene_id = ? AND workspace_id = ?').all(sceneId, W(ws))
    : db.prepare('SELECT * FROM tokens WHERE workspace_id = ? AND scene_id IN (SELECT id FROM scenes WHERE workspace_id = ? AND table_id IS ?)').all(W(ws), W(ws), T(ws))) as TokenDb[]
  for (const t of rows.map(tokenJson)) {
    const sw = switchOf(t)
    if (!sw || !t.data.light) continue
    if (sw.by === 'hours') setLightOff(ws, t, !litAt(hour, sw.from, sw.to))
    else {
      const door = db.prepare('SELECT open FROM scene_walls WHERE id = ? AND scene_id = ?').get(sw.wall, t.sceneId) as { open: number } | undefined
      if (door) setLightOff(ws, t, sw.when === 'open' ? !door.open : !!door.open)
    }
  }
}

function applyDaylight(ws: string, s: TableSettings) {
  const dark = darknessAt(s.hour)
  for (const id of s.daylight) {
    const row = sceneRow(id, ws)
    if (!row || (row.darkness === dark && row.lighting)) continue
    // a scene that follows the time of day has its lighting on, or night would never fall on it
    db.prepare('UPDATE scenes SET darkness = ?, lighting = 1, updated_at = ? WHERE id = ?').run(dark, now(), id)
    const fresh = sceneRow(id, ws)!
    for (const x of inWorld(ws)) send(x, { t: 'scene', scene: sceneFor(x, fresh) })
    scheduleSight(ws, id)
  }
}

// ---------- triggers ----------

interface TriggerDb { id: string; scene_id: string | null; name: string; event: string; x: number; y: number; radius: number; action: string; arg: string; once: number; fired: number; shape: string; behaviours: string; terrain: number; no_weather: number }
type Behaviour = { on: 'enter' | 'leave' | 'turn' | 'round' | 'down'; do: 'say' | 'handout' | 'play' | 'stop' | 'travel' | 'teleport' | 'damage' | 'condition' | 'light' | 'reveal'; arg: string; once: boolean; fired?: boolean }
type Pt2 = { x: number; y: number }
/** The regions (triggers) of a table: those on its scenes, and those on no scene (which go off at any table of the world). */
const triggerRows = (ws: string) => db.prepare(
  'SELECT id, scene_id, name, event, x, y, radius, action, arg, once, fired, shape, behaviours, terrain, no_weather FROM triggers WHERE workspace_id = ? AND (scene_id IS NULL OR scene_id IN (SELECT id FROM scenes WHERE workspace_id = ? AND table_id IS ?)) ORDER BY created_at',
).all(W(ws), W(ws), T(ws)) as TriggerDb[]
const triggerHere = (ws: string, id: string) => triggerRows(ws).some((t) => t.id === id)
/** What happens in a region; a trigger made before regions had one event and one action. */
const behavioursOf = (t: TriggerDb): Behaviour[] => {
  const list = parse<Behaviour[] | null>(t.behaviours, null)
  if (list?.length) return list
  return t.event && t.action ? [{ on: t.event as Behaviour['on'], do: t.action as Behaviour['do'], arg: t.arg, once: !!t.once, fired: !!t.fired }] : []
}
const outlineOf = (t: TriggerDb) => { const s = parse<Pt2[] | null>(t.shape, null); return s && s.length > 2 ? s : null }
/** Is the point inside the region: its outline, or the circle of a region that has none (radius in cells)? */
const inRegion = (t: TriggerDb, p: Pt2, gridSize: number) => { const s = outlineOf(t); return s ? pointInPolygon(p, s) : Math.hypot(p.x - t.x, p.y - t.y) <= t.radius * gridSize }
/** A region as an area for difficult terrain or quiet weather: its outline, or the circle as an ellipse in its box. */
const regionArea = (t: TriggerDb, gridSize: number) => { const s = outlineOf(t); const r = t.radius * gridSize; return s ? { kind: 'polygon', points: s } : { kind: 'ellipse', points: [{ x: t.x - r, y: t.y - r }, { x: t.x + r, y: t.y + r }] } }
const triggerJson = (t: TriggerDb) => {
  const list = behavioursOf(t)
  return {
    id: t.id, name: t.name, scene: t.scene_id, x: t.x, y: t.y, radius: t.radius, shape: outlineOf(t), behaviours: list, terrain: !!t.terrain, noWeather: !!t.no_weather,
    // the first thing that happens, as a trigger used to say it
    event: list[0]?.on ?? 'enter', action: list[0]?.do ?? 'say', arg: list[0]?.arg ?? '', once: !!list[0]?.once, fired: !!list[0]?.fired,
  }
}
/**
 * Only the GM is told about regions: a player must not learn where the traps are. What a place is like is another matter: everyone's
 * screen is sent the outlines of difficult terrain (for the cost of a walk) and of places with no weather, and nothing else.
 */
// ---------- the GM speaking as someone ----------

/**
 * The GM speaks as someone (/as Mayor): a token of that name on the scene the GM looks at, or else a page of that title. The others
 * see the portrait large; the GM is shown how the page says to play them (voice, manner, what they know, secrets).
 */
function speakAs(ws: string, c: Conn, name: string) {
  const tok = c.scene ? db.prepare('SELECT page_id, image FROM tokens WHERE scene_id = ? AND name = ? COLLATE NOCASE LIMIT 1').get(c.scene, name.trim()) as { page_id: string | null; image: string } | undefined : undefined
  const page = (tok?.page_id
    ? db.prepare('SELECT id, title, props, content FROM pages WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(tok.page_id, W(ws))
    : db.prepare('SELECT id, title, props, content FROM pages WHERE workspace_id = ? AND deleted_at IS NULL AND title = ? COLLATE NOCASE LIMIT 1').get(W(ws), name.trim())) as { id: string; title: string; props: string; content: string } | undefined
  const portrait = parse<{ portrait?: unknown }>(page?.props ?? '{}', {}).portrait
  const picture = typeof portrait === 'string' && portrait ? portrait : tok?.image ?? ''
  if (picture) for (const x of inWorld(ws)) if (x.role !== 'gm') send(x, { t: 'speaker', name, portrait: picture })
  if (page) send(c, { t: 'speaking', name, pageId: page.id, title: page.title, portrait: picture, notes: speakerNotes(parse(page.content, null)) })
}

// ---------- the cue sheet ----------

interface CueDb { id: string; sort: number; name: string; steps: string; played_at: number | null }
const cueRows = (ws: string) => db.prepare('SELECT id, sort, name, steps, played_at FROM cues WHERE workspace_id = ? AND table_id IS ? ORDER BY sort, created_at').all(W(ws), T(ws)) as CueDb[]
/** The cues of a table in order, and the one played last (where "next" goes on from). */
function cuesFor(ws: string) {
  const rows = cueRows(ws)
  const last = rows.reduce<CueDb | null>((a, r) => (r.played_at && (!a || r.played_at > (a.played_at ?? 0)) ? r : a), null)
  return { cues: rows.map((r) => ({ id: r.id, name: r.name, steps: parse<Record<string, unknown>>(r.steps, {}) })), at: last?.id ?? null }
}
// ---------- play by post: downtime between sessions, and notices for whoever is away ----------

interface DowntimeDb { id: string; user_id: string; text: string; outcome: string; done: number; created_at: number; updated_at: number }
/** What the characters do between sessions: a player sees their own, a GM all of the table's. */
function downtimeFor(c: Conn) {
  if (c.role === 'spectator') return []
  const rows = db.prepare('SELECT id, user_id, text, outcome, done, created_at, updated_at FROM downtime WHERE workspace_id = ? AND table_id IS ? ORDER BY created_at DESC LIMIT 200').all(W(c.ws), T(c.ws)) as DowntimeDb[]
  const names = new Map(membersOf(c.ws).map((m) => [m.id, m.username]))
  return rows.filter((r) => c.role === 'gm' || r.user_id === c.user.id)
    .map((r) => ({ id: r.id, user: r.user_id, name: names.get(r.user_id) ?? 'Someone', text: r.text, outcome: r.outcome, done: !!r.done, at: r.created_at, updated: r.updated_at }))
}
const sendDowntime = (ws: string) => { for (const c of inWorld(ws)) send(c, { t: 'downtime', list: downtimeFor(c) }) }
const here = (ws: string, userId: string) => inWorld(ws).some((x) => x.user.id === userId && !x.screen)
/** The words for where a table is: the world, and the table's own name for an added one. */
function tablePlace(ws: string) {
  const world = (db.prepare('SELECT name FROM workspaces WHERE id = ?').get(W(ws)) as { name: string } | undefined)?.name ?? 'the world'
  const table = T(ws) ? (db.prepare('SELECT name FROM tables WHERE id = ?').get(T(ws)) as { name: string } | undefined)?.name : null
  return table ? `${table} in ${world}` : world
}
/** At a table played by post, the people whose turn it is are told if they are away: the players of the token, or its GMs for a creature nobody plays. */
function noticeTurn(ws: string, combat: Combat) {
  const { settings } = stateOf(ws)
  const who = combat.list.find((x) => x.id === combat.turn)
  if (!settings.byPost || !combat.active || !who) return
  const t = who.tokenId ? tokenRow(who.tokenId, ws) : undefined
  const players = t?.owners.filter((u) => u) ?? []
  const to = players.length ? players : tableGms(W(ws), settings)
  for (const u of new Set(to)) if (!here(ws, u)) notify(u, W(ws), T(ws), 'turn', `${players.length ? 'Your turn' : 'A turn for you to play'}: ${who.name}, round ${combat.round}, at ${tablePlace(ws)}.`)
}

const sendCues = (ws: string) => { const list = cuesFor(ws); for (const c of inWorld(ws)) if (c.role === 'gm') send(c, { t: 'cues', ...list }) }

function sendTriggers(ws: string) {
  for (const c of allOf(ws)) if (c.role === 'gm') send(c, { t: 'triggers', triggers: triggerRows(c.ws).map(triggerJson) })
  for (const c of inWorld(ws)) if (c.scene) send(c, { t: 'regions', sceneId: c.scene, ...regionAreasFor(c.ws, c.scene) })
}
function regionAreasFor(ws: string, scene: string | null) {
  const sc = scene ? sceneRow(scene, ws) : undefined
  if (!sc) return { terrain: [], quiet: [] }
  const here = triggerRows(ws).filter((t) => t.scene_id === sc.id)
  return { terrain: here.filter((t) => t.terrain).map((t) => regionArea(t, sc.grid_size)), quiet: here.filter((t) => t.no_weather).map((t) => regionArea(t, sc.grid_size)) }
}

/** The scene, column and row a travel trigger sends a token to, from its text "sceneId|column|row". */
const travelArg = (arg: string) => { const m = /^([A-Za-z0-9-]{1,60})\|(\d{1,4})\|(\d{1,4})$/.exec(arg); return m ? { scene: m[1], col: Number(m[2]), row: Number(m[3]) } : null }

/** Takes a token to another scene (stairs, a trapdoor, a gate to another floor). Its owners come along to look at that scene. */
function travelToken(ws: string, who: TokenRow, dest: { scene: string; col: number; row: number }) {
  const sc = sceneRow(dest.scene, ws)
  if (!sc || sc.id === who.sceneId) return
  const x = Math.min(sc.width, (sc.grid_x ?? 0) + (dest.col + 0.5) * sc.grid_size), y = Math.min(sc.height, (sc.grid_y ?? 0) + (dest.row + 0.5) * sc.grid_size)
  emitToken(ws, who, null)
  db.prepare('UPDATE tokens SET scene_id = ?, x = ?, y = ?, updated_at = ? WHERE id = ?').run(sc.id, x, y, now(), who.id)
  const after = tokenRow(who.id, ws)!
  emitToken(ws, null, after)
  for (const c of inWorld(ws)) if (c.role === 'player' && after.owners.includes(c.user.id)) { c.scene = sc.id; sendView(c) }
}

/**
 * What one thing in a region does: says its text at the table, shows a handout to everyone, starts or stops a track, takes the token
 * to another scene or another place on this one, hurts it, or gives it a condition. Used up when it happens only once.
 */
function fireTrigger(ws: string, userId: string, t: TriggerDb, i: number, who?: TokenRow) {
  const list = behavioursOf(t)
  const b = list[i]
  if (!b) return
  if (b.once) db.prepare('UPDATE triggers SET behaviours = ?, fired = ? WHERE id = ?').run(JSON.stringify(list.map((x, j) => (j === i ? { ...x, fired: true } : x))), i === 0 ? 1 : t.fired, t.id)
  const settings = stateOf(ws).settings
  if (b.do === 'say') {
    postChat(ws, userId, t.name, 'say', [], [{ t: 'text', text: b.arg.replace(/\{name\}/g, who?.name ?? 'Someone') }])
  } else if (b.do === 'stop') {
    if (playingOf(ws).delete(b.arg)) sendJukebox(ws)
  } else if (b.do === 'teleport') {
    const to = /^(-?\d{1,6})\|(-?\d{1,6})$/.exec(b.arg)
    const sc = who ? sceneRow(who.sceneId, ws) : undefined
    if (who && to && sc) {
      db.prepare('UPDATE tokens SET x = ?, y = ?, updated_at = ? WHERE id = ?').run(Math.max(0, Math.min(sc.width, Number(to[1]))), Math.max(0, Math.min(sc.height, Number(to[2]))), now(), who.id)
      emitToken(ws, who, tokenRow(who.id, ws)!)
    }
  } else if (b.do === 'damage') {
    const [, expr, type] = /^\s*(\S+)\s*([A-Za-z]+)?/.exec(b.arg) ?? []
    const roll = expr ? parseRoll(expr) : null
    if (who && roll) {
      postChat(ws, userId, t.name, who.hidden ? 'gmroll' : 'roll', [], [{ t: 'roll', roll: { ...roll, label: `${type ? type.toLowerCase() + ' ' : ''}damage to ${who.name || 'a token'}` } }])
      if (roll.total > 0) applyStat(ws, userId, who, undefined, roll.total, type?.toLowerCase(), settings)
    }
  } else if (b.do === 'condition') {
    const have = (who?.data.conditions as string[] | undefined) ?? []
    if (who && b.arg.trim() && !have.includes(b.arg.trim())) applyStat(ws, userId, who, { conditions: [...have, b.arg.trim()] }, 0, undefined, settings, false)
  } else if (b.do === 'handout') {
    const h = db.prepare('SELECT id, title, text, image, revealed, updated_at FROM handouts WHERE id = ? AND workspace_id = ?').get(b.arg, W(ws)) as HandoutDb | undefined
    if (h) {
      db.prepare("UPDATE handouts SET revealed = '\"all\"', updated_at = ? WHERE id = ?").run(now(), h.id)
      sendHandouts(ws)
      showHandout(ws, { ...h, revealed: '"all"' }, (x) => !mayRead(h, x.user.id))
    }
  } else if (b.do === 'travel') {
    const dest = travelArg(b.arg)
    if (who && dest) travelToken(ws, who, dest)
  } else if (b.do === 'light') {
    // a light of the world is lit, put out, or turned the other way: "id|on", "id|off", "id|toggle"
    const [lid, how] = b.arg.split('|')
    const l = lid ? tokenRow(lid, ws) : undefined
    const light = l?.data.light as { off?: boolean } | undefined
    if (l && light) setLightOff(ws, l, how === 'on' ? false : how === 'off' ? true : !light.off)
  } else if (b.do === 'reveal') {
    // the region itself is shown through the fog (a room the party walks into): its outline, or its circle
    const sc = t.scene_id ? sceneRow(t.scene_id, ws) : undefined
    if (sc && revealsOf(ws, sc.id).length < 200) {
      const r = t.radius * sc.grid_size
      const points = outlineOf(t) ?? Array.from({ length: 24 }, (_, k) => ({ x: t.x + r * Math.cos((k / 24) * 2 * Math.PI), y: t.y + r * Math.sin((k / 24) * 2 * Math.PI) }))
      const a = areaOf({ x: 0, y: 0, w: 0, h: 0, shape: { kind: 'poly', points } })
      db.prepare('INSERT INTO scene_reveals(id,scene_id,workspace_id,x,y,w,h,shape) VALUES(?,?,?,?,?,?,?,?)').run(uid(), sc.id, W(ws), a.x, a.y, a.w, a.h, a.shape)
      sendReveals(ws, sc.id)
    }
  } else if (b.do === 'play') {
    if (db.prepare('SELECT 1 FROM tracks WHERE id = ? AND workspace_id = ?').get(b.arg, W(ws))) {
      playingOf(ws).add(b.arg)
      sendJukebox(ws)
    }
  }
  sendTriggers(ws)
}

/** Fires what regions do on an event (a round begins, a token goes down) that has not been used up. */
function fireEvent(ws: string, userId: string, event: 'round' | 'down', who?: TokenRow) {
  for (const t of triggerRows(ws)) {
    if (t.scene_id && who && t.scene_id !== who.sceneId) continue
    behavioursOf(t).forEach((b, i) => { if (b.on === event && !(b.once && b.fired)) fireTrigger(ws, userId, t, i, who) })
  }
}

/** A player's token moved: the regions it came into or went out of do what they do then. */
function fireEnter(ws: string, userId: string, before: TokenRow, after: TokenRow) {
  if (!after.owners.length) return
  const sc = sceneRow(after.sceneId, ws)
  if (!sc) return
  for (const t of triggerRows(ws)) {
    if (t.scene_id && t.scene_id !== after.sceneId) continue
    const was = inRegion(t, before, sc.grid_size), is = inRegion(t, after, sc.grid_size)
    if (was === is) continue
    behavioursOf(t).forEach((b, i) => {
      if (b.on === (is ? 'enter' : 'leave') && !(b.once && b.fired)) fireTrigger(ws, userId, t, i, tokenRow(after.id, ws) ?? after)
    })
  }
}

/** Pages a handout links to by title ({{The Mayor}}) are found when the players are given it. */
function discoverIn(ws: string, text: string, via: string) {
  for (const [, title] of text.matchAll(/\{\{([^{}|]{1,200})(?:\|[^{}]*)?\}\}/g)) {
    const row = db.prepare('SELECT id FROM pages WHERE workspace_id = ? AND title = ? COLLATE NOCASE AND deleted_at IS NULL').get(W(ws), title.trim()) as { id: string } | undefined
    if (row) discover(W(ws), row.id, via)
  }
}

/** A turn starts: the regions the token stands in do what they do at the start of a turn there (a burning floor, a healing spring). */
function fireTurn(ws: string, userId: string, combat: Combat) {
  const who = combat.list.find((x) => x.id === combat.turn)
  const tok = who?.tokenId ? tokenRow(who.tokenId, ws) : undefined
  const sc = tok ? sceneRow(tok.sceneId, ws) : undefined
  if (!tok || !sc || !combat.active) return
  for (const t of triggerRows(ws)) {
    if ((t.scene_id && t.scene_id !== tok.sceneId) || !inRegion(t, tok, sc.grid_size)) continue
    behavioursOf(t).forEach((b, i) => { if (b.on === 'turn' && !(b.once && b.fired)) fireTrigger(ws, userId, t, i, tokenRow(tok.id, ws) ?? tok) })
  }
}

function sendSnapshot(c: Conn) {
  const { active, settings } = stateOf(c.ws)
  send(c, { t: 'call', members: callMembers(c.ws), ice: config.iceServers })
  viewFor(c, c.scene)
  const chat = chatPage(c)
  send(c, {
    t: 'snapshot', you: { id: c.user.id, username: c.user.username, role: c.role, assistant: c.role === 'gm' && !isFullGm(c.user, c.wr, settings) }, settings, scenes: scenesOf(c.ws, c), active,
    sceneId: c.scene, tokens: tokensFor(c, c.scene), online: onlineIn(c.ws, c.role === 'gm'), members: membersOf(c.ws), chat: chat.msgs, chatMore: chat.more, combat: visibleCombat(combatOf(c.ws), c.role === 'gm'), now: now(), handouts: handoutsFor(c), rolltables: rollTablesFor(c), decks: decksFor(c), jukebox: jukeboxFor(c.ws), ready: readyState(c.ws), ...(c.role === 'gm' ? { triggers: triggerRows(c.ws).map(triggerJson), cueSheet: cuesFor(c.ws) } : {}), downtime: downtimeFor(c), ...sceneState(c),
  })
  // sitting down at the table is seeing what waited here
  if (!c.screen) seenAtTable(c.user.id, W(c.ws), T(c.ws))
}

/** After a token changed (or appeared, or went away) tell each viewer of its scene what they are entitled to know. */
/** Writes down what happened at the table, so a session can be played back. Old entries go after a month. */
function logEvent(ws: string, kind: string, sceneId: string | null, data: Record<string, unknown>) {
  try {
    db.prepare('INSERT INTO session_events(workspace_id,table_id,ts,kind,scene_id,data) VALUES(?,?,?,?,?,?)').run(W(ws), T(ws), now(), kind, sceneId, JSON.stringify(data))
    if (Math.random() < 0.01) db.prepare('DELETE FROM session_events WHERE workspace_id = ? AND ts < ?').run(W(ws), now() - 30 * 24 * 3600 * 1000)
  } catch { /* the replay is a nicety: a failed note must not stop play */ }
}

/** A fight in the replay log, for battle reports: when it began and ended, and whose turn each was in which round. */
function noteFight(ws: string, kind: 'start' | 'turn' | 'end', combat: Combat) {
  const at = combat.list.find((x) => x.id === combat.turn)
  const tok = combat.list.map((x) => (x.tokenId ? tokenRow(x.tokenId, ws) : undefined)).find(Boolean)
  const scene = tok?.sceneId ?? stateOf(ws).active
  if (kind === 'start') logEvent(ws, 'fight', scene, { state: 'start', round: combat.round, names: combat.list.map((x) => x.name) })
  if (kind === 'end') logEvent(ws, 'fight', scene, { state: 'end', round: combat.round })
  if (kind !== 'end' && at && combat.active) logEvent(ws, 'turn', scene, { name: at.name, round: combat.round })
}

function emitToken(ws: string, before: TokenRow | null, after: TokenRow | null) {
  const sceneId = (after ?? before)!.sceneId
  if (!before && after) logEvent(ws, 'add', sceneId, { id: after.id, name: after.name, x: after.x, y: after.y, hidden: after.hidden })
  else if (before && !after) logEvent(ws, 'remove', sceneId, { id: before.id, name: before.name })
  else if (before && after) {
    if (before.x !== after.x || before.y !== after.y) logEvent(ws, 'move', sceneId, { id: after.id, name: after.name, x: after.x, y: after.y, fx: before.x, fy: before.y, hidden: after.hidden })
    const hp = (t: TokenRow) => (t.data.hp as { value?: number; max?: number } | undefined)
    if (hp(before)?.value !== hp(after)?.value) logEvent(ws, 'hp', sceneId, { id: after.id, name: after.name, value: hp(after)?.value ?? null, max: hp(after)?.max ?? null })
  }
  // spell areas that move with the token go where it went; one whose token is gone stays where it was
  if (before && after && (before.x !== after.x || before.y !== after.y)) carryAreas(ws, after.id, sceneId, after.x - before.x, after.y - before.y)
  else if (before && !after) db.prepare('UPDATE drawings SET token_id = NULL WHERE token_id = ?').run(before.id)
  // a creature of the wiki comes out where the players see it: its page is found (when the world finds pages at the table)
  if (after?.pageId && !after.hidden && (!before || before.hidden || before.pageId !== after.pageId)) {
    discover(W(ws), after.pageId, `${after.name || 'a token'} on the map`)
    if (!after.owners.length) meet(ws, sceneId, after.pageId)
  }
  const glows = (t: TokenRow | null) => { const l = t?.data.light as { bright?: number; dim?: number } | undefined; return !!t?.data.obscure || (!!l && ((l.bright ?? 0) > 0 || (l.dim ?? 0) > 0)) }
  if (glows(before) || glows(after)) sendLights(ws, sceneId)
  for (const c of inWorld(ws)) {
    if (c.scene !== sceneId) continue
    const id = (after ?? before)!.id
    if (after && tellable(c, after)) { c.shown.add(id); send(c, { t: 'token', token: shownToken(c, after) }) }
    else if (c.shown.delete(id)) send(c, { t: 'token.remove', ids: [id] })
  }
  // whatever this changed about who can see what is worked out a moment later, once, however many changes came together
  scheduleSight(ws, sceneId)
}

function carryAreas(ws: string, tokenId: string, sceneId: string, dx: number, dy: number) {
  const rows = db.prepare('SELECT * FROM drawings WHERE token_id = ? AND scene_id = ?').all(tokenId, sceneId) as DrawingDb[]
  for (const r of rows) {
    const points = parse<{ x: number; y: number }[]>(r.points, []).map((p) => ({ x: p.x + dx, y: p.y + dy }))
    db.prepare('UPDATE drawings SET points = ? WHERE id = ?').run(JSON.stringify(points), r.id)
    const moved = drawingRow(r.id)!
    for (const x of inWorld(ws)) if (x.scene === sceneId && (x.role === 'gm' || !moved.gmOnly)) send(x, { t: 'draw', drawing: moved })
  }
}

const sightTimers = new Map<string, NodeJS.Timeout>()
function scheduleSight(ws: string, sceneId: string) {
  const key = ws + ':' + sceneId
  if (sightTimers.has(key)) return
  sightTimers.set(key, setTimeout(() => { sightTimers.delete(key); refreshSight(ws, sceneId) }, 50))
}

/** Players are told about the tokens that came into view and told to forget the ones that left it. */
function refreshSight(ws: string, sceneId: string) {
  const watchers = inWorld(ws).filter((c) => c.scene === sceneId && fogged(c))
  if (!watchers.length) return
  const rows = (db.prepare('SELECT * FROM tokens WHERE scene_id = ? AND workspace_id = ?').all(sceneId, W(ws)) as TokenDb[]).map(tokenJson)
  for (const c of watchers) {
    c.sight = sightFor(c, sceneId)
    for (const t of rows) {
      if (tellable(c, t)) { if (!c.shown.has(t.id)) { c.shown.add(t.id); send(c, { t: 'token', token: shownToken(c, t) }) } }
      else if (c.shown.delete(t.id)) send(c, { t: 'token.remove', ids: [t.id] })
    }
  }
}

async function sizeOfUpload(url: string, ws: string) {
  const id = /^\/api\/uploads\/([A-Za-z0-9-]+)$/.exec(url)?.[1]
  const row = id ? db.prepare('SELECT mime FROM uploads WHERE id = ? AND workspace_id = ?').get(id, W(ws)) as { mime: string } | undefined : undefined
  if (!id || !row || !ALLOWED[row.mime]) return null
  const file = path.join(config.dataDir, 'uploads', id + ALLOWED[row.mime])
  if (!fs.existsSync(file)) return null
  const meta = await sharp(file).metadata()
  return meta.width && meta.height ? { width: meta.width, height: meta.height } : null
}

const realUsers = (ids: string[]) => ids.filter((i) => db.prepare('SELECT 1 FROM users WHERE id = ?').get(i))

const nack = (c: Conn, m: ClientMessage, error: string) => send(c, { t: 'nack', op: m.op ?? null, error })

/**
 * Applies a change to a token's numbers and, when the GM switched the rules on, what follows from a hit: resistance, a spell kept going,
 * falling unconscious. `say` is false when the caller reports the hit itself.
 */
function applyStat(ws: string, userId: string, before: TokenRow, stat: Record<string, any> | undefined, damage: number, type: string | undefined, settings: TableSettings, say = true): { error?: string; dealt?: number; effect?: Effect } {
  const data: Record<string, any> = { ...before.data }
  const st = stat ?? {}
  if (st.hp) data.hp = { ...(data.hp ?? {}), ...st.hp }
  if (st.ac !== undefined) { if (st.ac === null) delete data.ac; else data.ac = st.ac }
  if (st.speed !== undefined) { if (st.speed === null) delete data.speed; else data.speed = st.speed }
  if (st.conditions) data.conditions = [...new Set(st.conditions)]
  if (st.hpPrivate !== undefined) data.hpPrivate = st.hpPrivate
  // rules the GM switched on: resistances, a spell kept going after a hit, falling unconscious
  const auto = settings.automation
  const pg = damage ? readSheet(ws, before.pageId) : null
  const isChar = pg?.sheet.kind === 'character'
  const notes: string[] = []
  const rolls: Part[] = []
  let dmg = damage
  let effect: Effect = null
  if (dmg > 0 && auto.damage) {
    const adj = adjustDamage(dmg, type, pg?.sheet, packDamageTypes(activePack(W(ws))) ?? (worldSystem(ws) === 'pf2e' ? DAMAGE_TYPES_PF2E : undefined))
    dmg = adj.amount
    if (say) notes.push(`takes ${dmg} ${type?.trim().toLowerCase() ?? ''} damage${adj.effect ? ` (${adj.effect})` : ''}`.replace(/  +/g, ' '))
  }
  const wasHp = (data.hp as { value?: number } | undefined)?.value ?? 0
  if (dmg) {
    // damage wears down temporary hit points first; healing stops at the maximum
    const hp = { value: 0, max: 0, temp: 0, ...(data.hp ?? {}) }
    if (dmg > 0) {
      const soak = Math.min(hp.temp, dmg)
      hp.temp -= soak
      hp.value = Math.max(0, hp.value - (dmg - soak))
    } else hp.value = hp.max > 0 ? Math.min(hp.max, hp.value - dmg) : hp.value - dmg
    data.hp = hp
  }
  const hpNow = (data.hp as { value?: number } | undefined)?.value ?? 0
  let conditions = (data.conditions as string[] | undefined) ?? []
  let resetSaves = false
  // damage to someone who is already down is a failed death save; as much as their maximum kills outright
  let failsToAdd = 0
  if (dmg > 0 && auto.deathSaves && isChar && wasHp === 0) {
    failsToAdd = dmg >= (pg?.sheet.hp.max ?? Infinity) ? 3 : 1
    notes.push(failsToAdd >= 3 ? 'is struck down and dies' : 'is hurt while down and fails a death save')
  }
  if (dmg > 0 && auto.deathSaves && isChar && wasHp > 0 && hpNow === 0) { conditions = [...new Set([...conditions, 'Unconscious'])]; resetSaves = true; notes.push('falls unconscious') }
  if (dmg < 0 && auto.deathSaves && isChar && wasHp === 0 && hpNow > 0) { conditions = conditions.filter((x) => x !== 'Unconscious'); resetSaves = true; notes.push('is back on their feet') }
  if (dmg > 0 && auto.concentration && conditions.includes('Concentrating')) {
    if (hpNow === 0 && wasHp > 0) { conditions = conditions.filter((x) => x !== 'Concentrating'); notes.push('loses concentration') }
    else if (hpNow > 0) {
      const dc = concentrationDc(dmg)
      const bonus = pg ? saveBonusOf(pg.sheet, 'con') : 0
      const ex = exhaustionRoll(exhaustionOf(conditions), worldSystem(ws))
      const parsed = parseChat(`/r 1d20${bonus < 0 ? '-' : '+'}${Math.abs(bonus)}${modsOf(effectsOf(before.data)).save}${ex.minus ? `-${ex.minus}` : ''}${ex.disadvantage ? ' dis' : ''} Concentration save dc ${dc}`, undefined, worldSystem(ws))
      if (!('error' in parsed)) {
        rolls.push(...parsed.parts)
        const roll = parsed.parts[0]
        if (roll.t === 'roll' && (roll.roll.degree === 'failure' || roll.roll.degree === 'critical failure')) { conditions = conditions.filter((x) => x !== 'Concentrating'); notes.push('loses concentration') }
      }
    }
  }
  if (conditions.length || data.conditions) data.conditions = conditions
  if (JSON.stringify(data).length > 8000) return { error: 'too much data' }
  db.prepare('UPDATE tokens SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(data), now(), before.id)
  if (st.hp || dmg) followHp(ws, before.pageId, data.hp)
  if (failsToAdd && before.pageId) {
    const again = readSheet(ws, before.pageId)
    if (again) { const ds = again.sheet.deathSaves ?? { ok: 0, fail: 0 }; writeSheet(ws, before.pageId, again.props, { ...again.sheet, deathSaves: { ...ds, fail: Math.min(3, ds.fail + failsToAdd) } }) }
  }
  if (resetSaves && before.pageId) { const again = readSheet(ws, before.pageId); if (again?.sheet.deathSaves) writeSheet(ws, before.pageId, again.props, { ...again.sheet, deathSaves: { ok: 0, fail: 0 } }) }
  // what happened is said at the table, but quietly (to the GM) when the token itself is a secret
  const quiet = before.hidden || !!before.data.hpPrivate
  if (notes.length) postChat(ws, userId, before.name, quiet ? 'gmroll' : 'emote', [], [{ t: 'text', text: notes.join(' and ') }])
  if (rolls.length) postChat(ws, userId, before.name, quiet ? 'gmroll' : 'roll', [], rolls)
  emitToken(ws, before, tokenRow(before.id, ws)!)
  if (dmg > 0 && wasHp > 0 && hpNow === 0) {
    // a creature nobody plays leaves the fight when the table says so; characters stay in it for their death saves
    const combat = combatOf(ws)
    if (settings.downOut && !before.owners.length && combat.list.some((x) => x.tokenId === before.id && !x.done)) saveCombat(ws, withList(combat, combat.list.map((x) => (x.tokenId === before.id ? { ...x, done: true } : x))))
    fireEvent(ws, userId, 'down', before)
  }
  if (((before.data.conditions as string[] | undefined) ?? []).includes('Concentrating') && !conditions.includes('Concentrating')) endConcentration(ws, userId, before)
  return { dealt: dmg, effect }
}

/** Effects that were kept up by concentrating end when the caster stops. */
function endConcentration(ws: string, userId: string, caster: TokenRow) {
  const rows = db.prepare('SELECT id FROM tokens WHERE workspace_id = ?').all(W(ws)) as { id: string }[]
  for (const { id } of rows) {
    const t = tokenRow(id, ws)
    if (!t) continue
    const all = effectsOf(t.data)
    const gone = all.filter((e) => e.concentration && e.from === caster.id)
    if (!gone.length) continue
    const data = withEffects(t.data, all.filter((e) => !gone.includes(e)))
    db.prepare('UPDATE tokens SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(data), now(), id)
    postChat(ws, userId, t.name, t.hidden || t.data.hpPrivate ? 'gmroll' : 'emote', [], [{ t: 'text', text: `${gone.map((e) => e.name).join(', ')} ends: ${caster.name} stopped concentrating` }])
    emitToken(ws, t, tokenRow(id, ws)!)
  }
}

/** A round of combat is over: effects with a duration lose a round on every token, and the ones that run out are said to end. */
function tickEffects(ws: string, userId: string) {
  const rows = db.prepare('SELECT id FROM tokens WHERE workspace_id = ?').all(W(ws)) as { id: string }[]
  for (const { id } of rows) {
    const t = tokenRow(id, ws)
    const all = t ? effectsOf(t.data) : []
    if (!t || !all.some((e) => e.rounds != null)) continue
    const { kept, ended } = tick(all)
    db.prepare('UPDATE tokens SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(withEffects(t.data, kept)), now(), id)
    if (ended.length) postChat(ws, userId, t.name, t.hidden || t.data.hpPrivate ? 'gmroll' : 'emote', [], [{ t: 'text', text: `${ended.map((e) => e.name).join(', ')} ${ended.length === 1 ? 'ends' : 'end'}` }])
    emitToken(ws, t, tokenRow(id, ws)!)
  }
}

/** The turn of this combatant just ended: effects that last until then are over. */
function endTurnEffects(ws: string, userId: string, combat: Combat) {
  const who = combat.list.find((x) => x.id === combat.turn)
  const t = who?.tokenId ? tokenRow(who.tokenId, ws) : undefined
  if (!t) return
  const all = effectsOf(t.data)
  const over = all.filter((e) => e.until === 'turn' && e.armed)
  if (!over.length) return
  db.prepare('UPDATE tokens SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(withEffects(t.data, all.filter((e) => !over.includes(e)))), now(), t.id)
  postChat(ws, userId, t.name, t.hidden || t.data.hpPrivate ? 'gmroll' : 'emote', [], [{ t: 'text', text: `${over.map((e) => e.name).join(', ')} ${over.length === 1 ? 'ends' : 'end'}` }])
  emitToken(ws, t, tokenRow(t.id, ws)!)
}

/** A turn begins: its effects that wait for it start counting, and its reminder is said. */
function announceTurn(ws: string, userId: string, combat: Combat) {
  const who = combat.list.find((x) => x.id === combat.turn)
  if (!who || !combat.active) return
  const t = who.tokenId ? tokenRow(who.tokenId, ws) : undefined
  if (t) {
    const all = effectsOf(t.data)
    if (all.some((e) => e.until === 'turn' && !e.armed)) {
      db.prepare('UPDATE tokens SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify({ ...t.data, effects: all.map((e) => (e.until === 'turn' && !e.armed ? { ...e, armed: true } : e)) }), now(), t.id)
      emitToken(ws, t, tokenRow(t.id, ws)!)
    }
  }
  if (who.note) postChat(ws, userId, who.name, who.hidden || t?.hidden ? 'gmroll' : 'emote', [], [{ t: 'text', text: `${who.name}: ${who.note}` }])
  // spent abilities that recharge on a die are rolled for as the creature's turn begins, where only the GM sees
  if (who.recharge?.some((r) => r.spent)) {
    const back: string[] = []
    for (const r of who.recharge) {
      if (!r.spent) continue
      const roll = parseRoll(`1d6 Recharge ${r.name} (${r.min}${r.min < 6 ? '-6' : ''})`)
      if (!roll) continue
      postChat(ws, userId, who.name, 'gmroll', [], [{ t: 'roll', roll }])
      if (roll.total >= r.min) back.push(r.name)
    }
    if (back.length) saveCombat(ws, withList(combat, combat.list.map((x) => (x.id === who.id ? { ...x, recharge: x.recharge!.map((r) => (back.includes(r.name) ? { ...r, spent: false } : r)) } : x))))
  }
}

/** When a fight ends: who was put out of it, what that is worth in experience and each character's share, and what they leave behind, said to the GM. */
function combatSummary(ws: string, userId: string, combat: Combat) {
  if (!combat.active) return
  const beaten: (Spoils & { xp: number })[] = []
  let characters = 0
  for (const x of combat.list) {
    const t = x.tokenId ? tokenRow(x.tokenId, ws) : undefined
    const sheet = t ? readSheet(ws, t.pageId)?.sheet : undefined
    if (sheet?.kind === 'character' || (t && t.owners.length > 0)) { characters++; continue }
    if (!x.done || !sheet) continue
    beaten.push({ name: x.name, xp: typeof sheet.xp === 'number' ? sheet.xp : 0, inventory: sheet.inventory, currency: sheet.currency })
  }
  const s = spoilsOf(beaten, characters)
  const lines = [`The fight ended in round ${combat.round}.`]
  if (beaten.some((b) => b.xp)) lines.push(`Beaten: ${beaten.map((b) => `${b.name} (${b.xp} XP)`).join(', ')}. ${s.xp} XP in all${s.share ? `, ${s.share} XP for each of ${characters} ${characters === 1 ? 'character' : 'characters'}` : ''}.`)
  else lines.push('Nothing with an experience value was beaten.')
  if (s.items || s.coins) lines.push(`Left behind: ${[s.items, s.coins].filter(Boolean).join('; ')}.`)
  postChat(ws, userId, 'Combat', 'gmroll', [], [{ t: 'text', text: lines.join(' ') }])
}

/** May this person sit at a table with these settings: its GMs always, others when the seats are open or one is theirs. */
export function mayTakeSeat(settings: TableSettings, user: AuthUser, wr: WorldRole) {
  return !settings.seats.length || settings.seats.includes(user.id) || roleAt(user, wr, settings, false) === 'gm'
}
const seated = (settings: TableSettings, c: Conn) => mayTakeSeat(settings, c.user, c.wr)

/** The table a scene is copied or moved to: the world's own (null) or an added one of the same world. */
function otherTable(ws: string, table: string | null): string | null {
  if (table && !db.prepare('SELECT 1 FROM tables WHERE id = ? AND workspace_id = ?').get(table, W(ws))) return null
  return tableKey(W(ws), table)
}
/** A scene is no longer at this table (deleted or moved away): it leaves everyone's list, and whoever looked at it goes to the table's scene. */
function sceneLeft(ws: string, id: string) {
  const st = stateOf(ws)
  const next = st.active === id ? scenesOf(ws)[0]?.id ?? null : st.active
  if (next !== st.active) saveState(ws, next, st.settings)
  for (const x of inWorld(ws)) {
    send(x, { t: 'scene.remove', id, active: next })
    if (x.scene === id) { viewFor(x, null); sendView(x) }
  }
}
/** A scene came to a table (made as a copy or moved there): everyone at it is told, and a table with no scene yet starts on it. */
function sceneArrived(ws: string, id: string) {
  const st = stateOf(ws)
  if (!st.active) saveState(ws, id, st.settings)
  const row = sceneRow(id, ws)!
  for (const x of inWorld(ws)) send(x, { t: 'scene', scene: sceneFor(x, row), ...(!st.active ? { active: id } : {}) })
  for (const x of inWorld(ws)) if (!st.active && !x.scene) { x.scene = id; sendView(x) }
}

async function handle(c: Conn, m: ClientMessage) {
  const ws = c.ws
  const { settings } = stateOf(ws)
  c.role = roleOf(c, settings)
  const gm = c.role === 'gm'
  // an assistant GM runs the table, but its rules and its people stay with the GMs
  if (gm && FULL_GM_ONLY.has(m.t) && !isFullGm(c.user, c.wr, settings)) return nack(c, m, 'Only a GM of the table can do that; assistant GMs cannot.')

  switch (m.t) {
    case 'view': {
      if (!gm) return
      if (!sceneRow(m.sceneId, ws)) return nack(c, m, 'no such scene')
      c.scene = m.sceneId
      return sendView(c)
    }
    case 'scene.create': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const t = now()
      const id = uid()
      const sort = ((db.prepare('SELECT MAX(sort) AS s FROM scenes WHERE workspace_id = ?').get(W(ws)) as { s: number | null }).s ?? 0) + 1
      db.prepare('INSERT INTO scenes(id,workspace_id,table_id,name,sort,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(id, W(ws), T(ws), m.name ?? m.patch?.name ?? `Scene ${sort}`, sort, t, t)
      // a new scene starts with the grid of the world's pack, if it has one
      const gridOf = activePack(W(ws))?.grid
      if (m.patch || gridOf) await applyScenePatch(c, m, id, { ...(gridOf ? { unit: gridOf.unit, dist: gridOf.dist, grid: gridOf.type } : {}), ...(m.patch ?? {}) })
      const st = stateOf(ws)
      if (!st.active) saveState(ws, id, st.settings)
      const row = sceneRow(id, ws)!
      for (const x of inWorld(ws)) send(x, { t: 'scene', scene: sceneFor(x, row), ...(!st.active ? { active: id } : {}) })
      for (const x of inWorld(ws)) if (!st.active && !x.scene) { x.scene = id; sendView(x) }
      // an encounter met on the road comes out in the middle of its new scene, hidden until the GM shows it
      if (m.encounter && encounterRow(m.encounter, W(ws))) {
        const sc = sceneRow(id, ws)!
        await handle(c, { t: 'encounter.stage', id: m.encounter, sceneId: id, x: Math.round(sc.width / 2 - sc.grid_size * 2.5), y: Math.round(sc.height / 2), hidden: true, combat: false })
      }
      send(c, { t: 'scene.made', id })
      return
    }
    case 'scene.update': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (!sceneRow(m.id, ws)) return nack(c, m, 'no such scene')
      if (!(await applyScenePatch(c, m, m.id, m.patch))) return
      { const row = sceneRow(m.id, ws)!; for (const x of inWorld(ws)) send(x, { t: 'scene', scene: sceneFor(x, row) }) }
      // tokens on a layer that was locked or taken away from the players are told again, as they now are
      if ('layers' in m.patch) {
        const rows = (db.prepare('SELECT * FROM tokens WHERE scene_id = ? AND workspace_id = ?').all(m.id, W(ws)) as TokenDb[]).map(tokenJson)
        for (const x of inWorld(ws)) if (x.scene === m.id) for (const t of rows) { if (tellable(x, t)) { x.shown.add(t.id); send(x, { t: 'token', token: shownToken(x, t) }) } else if (x.shown.delete(t.id)) send(x, { t: 'token.remove', ids: [t.id] }) }
      }
      scheduleSight(ws, m.id)
      return
    }
    case 'scene.order': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const mine = new Set(scenesOf(ws).map((x) => x.id))
      const ids = m.ids.filter((x) => mine.has(x))
      const put = db.prepare('UPDATE scenes SET sort = ? WHERE id = ?')
      db.transaction(() => ids.forEach((x, i) => put.run(i + 1, x)))()
      for (const x of inWorld(ws)) send(x, { t: 'scenes', scenes: scenesOf(ws, x) })
      return
    }
    case 'scene.duplicate': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const src = sceneRow(m.id, ws)
      if (!src) return nack(c, m, 'no such scene')
      const to = m.table === undefined ? ws : otherTable(ws, m.table)
      if (!to) return nack(c, m, 'There is no such table in this world.')
      if (scenesOf(to).length >= 200) return nack(c, m, 'That is as many scenes as a world can keep.')
      const id = uid(), t = now()
      const sort = ((db.prepare('SELECT MAX(sort) AS s FROM scenes WHERE workspace_id = ?').get(W(ws)) as { s: number | null }).s ?? 0) + 1
      db.transaction(() => {
        db.prepare(`INSERT INTO scenes(id,workspace_id,table_id,name,sort,bg,width,height,grid,grid_size,unit,dist,diagonal,fog,darkness,lighting,weather,folder,notes,grid_color,grid_opacity,ambient,layers,grid_x,grid_y,created_at,updated_at)
          SELECT ?,workspace_id,?,?,?,bg,width,height,grid,grid_size,unit,dist,diagonal,fog,darkness,lighting,weather,folder,notes,grid_color,grid_opacity,ambient,layers,grid_x,grid_y,?,? FROM scenes WHERE id = ?`).run(id, T(to), (to === ws ? `${src.name} copy` : src.name).slice(0, 120), sort, t, t, src.id)
        for (const w of db.prepare('SELECT x1,y1,x2,y2,kind,open,locked FROM scene_walls WHERE scene_id = ?').all(src.id) as { x1: number; y1: number; x2: number; y2: number; kind: string; open: number; locked: number }[])
          db.prepare('INSERT INTO scene_walls(id,scene_id,workspace_id,x1,y1,x2,y2,kind,open,locked) VALUES(?,?,?,?,?,?,?,?,?,?)').run(uid(), id, W(ws), w.x1, w.y1, w.x2, w.y2, w.kind, w.open, w.locked)
        for (const tl of db.prepare('SELECT image,x,y,w,h,rotation,layer,locked,hidden,z,flip,layer_id FROM scene_tiles WHERE scene_id = ?').all(src.id) as Record<string, any>[])
          db.prepare('INSERT INTO scene_tiles(id,scene_id,workspace_id,image,x,y,w,h,rotation,layer,locked,hidden,z,flip,layer_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(uid(), id, W(ws), tl.image, tl.x, tl.y, tl.w, tl.h, tl.rotation, tl.layer, tl.locked, tl.hidden, tl.z, tl.flip, tl.layer_id)
        for (const tk of db.prepare('SELECT name,x,y,size,rotation,image,color,page_id,hidden,locked,owners,z,data FROM tokens WHERE scene_id = ?').all(src.id) as Record<string, any>[])
          db.prepare('INSERT INTO tokens(id,scene_id,workspace_id,name,x,y,size,rotation,image,color,page_id,hidden,locked,owners,z,data,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(uid(), id, W(ws), tk.name, tk.x, tk.y, tk.size, tk.rotation, tk.image, tk.color, tk.page_id, tk.hidden, tk.locked, tk.owners, tk.z, tk.data, t, t)
        const md = db.prepare('SELECT doc FROM map_docs WHERE scene_id = ?').get(src.id) as { doc: string } | undefined
        if (md) db.prepare('INSERT INTO map_docs(scene_id,workspace_id,doc,updated_at) VALUES(?,?,?,?)').run(id, W(ws), md.doc, t)
      })()
      sceneArrived(to, id)
      return
    }
    case 'scene.move': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (!sceneRow(m.id, ws)) return nack(c, m, 'no such scene')
      const to = otherTable(ws, m.table)
      if (!to) return nack(c, m, 'There is no such table in this world.')
      if (to === ws) return
      if (scenesOf(to).length >= 200) return nack(c, m, 'That is as many scenes as a world can keep.')
      db.prepare('UPDATE scenes SET table_id = ?, updated_at = ? WHERE id = ?').run(T(to), now(), m.id)
      // its fighters leave this table's fight with it
      const fight = combatOf(ws)
      const left = new Set((db.prepare('SELECT id FROM tokens WHERE scene_id = ?').all(m.id) as { id: string }[]).map((r) => r.id))
      if (fight.list.some((x) => x.tokenId && left.has(x.tokenId))) saveCombat(ws, withList(fight, fight.list.filter((x) => !x.tokenId || !left.has(x.tokenId))))
      sceneLeft(ws, m.id)
      sceneArrived(to, m.id)
      return
    }
    case 'scene.send': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (!sceneRow(m.id, ws)) return nack(c, m, 'no such scene')
      // some of the players look at another scene for now (the party splits); they come back to the table's scene when they reconnect
      for (const x of inWorld(ws)) if (x.role !== 'gm' && m.to.includes(x.user.id)) { x.scene = m.id; sendView(x) }
      return
    }
    case 'scene.delete': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (!sceneRow(m.id, ws)) return nack(c, m, 'no such scene')
      db.prepare('DELETE FROM scenes WHERE id = ?').run(m.id)
      sceneLeft(ws, m.id)
      return
    }
    case 'scene.activate': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (!sceneRow(m.id, ws)) return nack(c, m, 'no such scene')
      saveState(ws, m.id, settings)
      logEvent(ws, 'scene', m.id, { name: sceneRow(m.id, ws)?.name ?? '' })
      visit(ws, m.id)
      meetAll(ws, m.id)
      // sound that belongs to a scene starts with it, and sound that belongs to another scene stops
      { const tracks = db.prepare('SELECT id, scene_id FROM tracks WHERE workspace_id = ?').all(W(ws)) as { id: string; scene_id: string | null }[]
        if (tracks.some((t) => t.scene_id)) {
          const on = playingOf(ws)
          for (const t of tracks) { if (t.scene_id === m.id) on.add(t.id); else if (t.scene_id) on.delete(t.id) }
          sendJukebox(ws, 3)
        } }
      for (const x of inWorld(ws)) {
        send(x, { t: 'active', id: m.id })
        // the players move with the table; the GM who pressed the button comes along, other GMs keep their own view
        if (x.role !== 'gm' || x === c) { x.scene = m.id; sendView(x) }
      }
      return
    }
    case 'token.add': {
      if (!canCreateToken(c.role, settings)) return nack(c, m, 'not allowed')
      if (!sceneRow(m.sceneId, ws)) return nack(c, m, 'no such scene')
      const p = { ...m.token }
      if (!gm) { p.hidden = false; p.locked = false; p.owners = [c.user.id]; p.pageId = null }
      else if (p.owners) p.owners = realUsers(p.owners)
      if (p.pageId && !db.prepare('SELECT 1 FROM pages WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(p.pageId, W(ws))) return nack(c, m, 'no such page')
      // a token of a character is moved by the people who play it
      if (p.pageId) p.owners = withPlayers(p.owners ?? [], p.pageId)
      const z = ((db.prepare('SELECT MAX(z) AS z FROM tokens WHERE scene_id = ?').get(m.sceneId) as { z: number | null }).z ?? 0) + 1
      const id = uid()
      const t = now()
      db.prepare(
        `INSERT INTO tokens(id,scene_id,workspace_id,name,x,y,size,rotation,image,color,page_id,hidden,locked,owners,z,data,created_at,updated_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(id, m.sceneId, W(ws), p.name ?? '', p.x ?? 0, p.y ?? 0, p.size ?? 1, p.rotation ?? 0, p.image ?? '', p.color ?? '', p.pageId ?? null,
        p.hidden ? 1 : 0, p.locked ? 1 : 0, JSON.stringify(p.owners ?? []), p.z ?? z, JSON.stringify(p.data ?? {}), t, t)
      remember(c, 'tokens', [id], [])
      emitToken(ws, null, tokenRow(id, ws)!)
      return ownersChanged(ws, [], p.owners ?? [])
    }
    case 'token.update': {
      const before = tokenRow(m.id, ws)
      if (!before) return nack(c, m, 'no such token')
      const patch = { ...m.patch }
      // players may only turn their own token; everything else (name, owners, visibility...) is the GM's
      if (!gm) {
        const keys = Object.keys(patch)
        if (!keys.length || keys.some((k) => k !== 'rotation') || !canMoveToken(c.role, c.user.id, before, settings)) return nack(c, m, 'not allowed')
      }
      if (patch.owners) patch.owners = realUsers(patch.owners)
      if (patch.pageId && !db.prepare('SELECT 1 FROM pages WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(patch.pageId, W(ws))) return nack(c, m, 'no such page')
      if (patch.pageId) patch.owners = withPlayers(patch.owners ?? before.owners, patch.pageId)
      const cols = Object.keys(patch).filter((k) => k in TOKEN_COLUMNS)
      if (!cols.length) return
      remember(c, 'tokens', [m.id], undefined, [...cols.map((k) => TOKEN_COLUMNS[k]), 'updated_at'])
      const val = (k: string) => {
        const v = (patch as Record<string, unknown>)[k]
        return k === 'owners' || k === 'data' ? JSON.stringify(v) : typeof v === 'boolean' ? (v ? 1 : 0) : v
      }
      db.prepare(`UPDATE tokens SET ${cols.map((k) => `${TOKEN_COLUMNS[k]} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...cols.map(val), now(), m.id)
      emitToken(ws, before, tokenRow(m.id, ws)!)
      if (patch.owners) ownersChanged(ws, before.owners, patch.owners)
      // a light given a switch is set as the door or the hour says straight away
      if (gm && patch.data && JSON.stringify(patch.data.switch ?? null) !== JSON.stringify(before.data.switch ?? null)) switchLights(ws, before.sceneId)
      return
    }
    case 'token.light': {
      const before = tokenRow(m.id, ws)
      if (!before) return nack(c, m, 'no such token')
      if (!gm && !(c.role === 'player' && before.owners.includes(c.user.id))) return nack(c, m, 'not allowed')
      const data: Record<string, unknown> = { ...before.data }
      if (m.light) { data.light = { ...(before.data.light as object | undefined), ...m.light }; data.litItem = m.item ?? '' } else { delete data.light; delete data.litItem }
      db.prepare('UPDATE tokens SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(data), now(), m.id)
      return emitToken(ws, before, tokenRow(m.id, ws)!)
    }
    case 'token.move': {
      const upd = db.prepare('UPDATE tokens SET x = ?, y = ?, rotation = ?, updated_at = ? WHERE id = ?')
      for (const mv of m.moves) {
        const before = tokenRow(mv.id, ws)
        if (!before) continue
        if (!canMoveToken(c.role, c.user.id, before, settings)) { if (c.shown.has(before.id)) send(c, { t: 'token', token: shownToken(c, before) }); continue }
        // a player's token stops at walls: the step is refused and the token goes back to where the server has it
        if (!gm && settings.wallsBlockMovement && blockedPath(before, mv, movementWalls(before.sceneId, heightOf(before)))) { send(c, { t: 'token', token: shownToken(c, before) }); continue }
        upd.run(mv.x, mv.y, mv.rotation ?? before.rotation, now(), mv.id)
        const after = tokenRow(mv.id, ws)!
        emitToken(ws, before, after)
        fireEnter(ws, c.user.id, before, after)
        trackMove(ws, before, after)
      }
      return
    }
    case 'token.stat': {
      const before = tokenRow(m.id, ws)
      if (!before) return nack(c, m, 'no such token')
      if (!canEditStats(c.role, c.user.id, before, settings)) return nack(c, m, 'not allowed')
      if (m.stat?.hpPrivate !== undefined && !gm) return nack(c, m, 'only the GM can do that')
      const r = applyStat(ws, c.user.id, before, m.stat, m.damage ?? 0, m.type, settings)
      if (r.error) return nack(c, m, r.error)
      return
    }
    case 'attack': {
      if (!settings.automation.attacks) return nack(c, m, 'Attacks are not automated at this table. The GM can switch that on.')
      const from = tokenRow(m.from, ws)
      if (!from) return nack(c, m, 'no such token')
      if (!canEditStats(c.role, c.user.id, from, settings)) return nack(c, m, 'not allowed')
      if (!m.attack && !m.save) return nack(c, m, 'Nothing to roll.')
      const system = worldSystem(ws)
      const bonusText = (n: number) => `${n < 0 ? '-' : '+'}${Math.abs(n)}`
      for (const id of [...new Set(m.targets)]) {
        const target = tokenRow(id, ws)
        if (!target || target.sceneId !== from.sceneId || !canSeeToken(c.role, c.user.id, target)) continue
        // a secret target keeps its numbers secret: the report goes to the GMs and the person who attacked
        const quiet = target.hidden || !!target.data.hpPrivate
        const kind: Kind = quiet ? 'gmroll' : 'roll'
        const tsheet = readSheet(ws, target.pageId)?.sheet
        const parts: Part[] = []
        let multiplier = 1
        let crit = false
        let verdict = ''
        let missed = false
        // cover the attacker saw on the map (or chose): more armor class, and more on a Dexterity save
        const coverKind = m.cover?.[id]
        const cover = coverKind === 'half' ? 2 : coverKind === 'three' ? 5 : 0
        const coverText = coverKind === 'half' ? ' with half cover' : coverKind === 'three' ? ' with three-quarters cover' : coverKind === 'full' ? ' behind full cover' : ''
        if (m.attack) {
          const tm = modsOf(effectsOf(target.data))
          const ac = typeof target.data.ac === 'number' ? target.data.ac + tm.ac + cover : undefined
          // exhaustion: 2 less a level (2024), or disadvantage from level 3 (2014), which cancels advantage
          const ex = exhaustionRoll(exhaustionOf(from.data.conditions), system)
          const mode = ex.disadvantage ? (m.attack.mode === 'adv' ? undefined : 'dis') : m.attack.mode
          const line = `/r 1d20${bonusText(m.attack.bonus)}${modsOf(effectsOf(from.data)).attack}${ex.minus ? `-${ex.minus}` : ''}${mode ? ' ' + mode : ''} ${m.label}, attack on ${target.name}${ac != null ? ` dc ${ac}` : ''}`
          const parsed = parseChat(line, undefined, system)
          if ('error' in parsed || parsed.parts[0].t !== 'roll') continue
          const roll = parsed.parts[0].roll
          parts.push(parsed.parts[0])
          crit = roll.crit === 'hit'
          if (ac == null) { multiplier = 0; verdict = `${target.name} has no armor class set, so the GM decides` }
          else if (roll.crit === 'miss' || (roll.crit !== 'hit' && roll.total < ac)) { multiplier = 0; missed = true; verdict = `misses ${target.name}` }
          else verdict = `${crit ? 'critically hits' : 'hits'} ${target.name}`
        }
        if (m.save) {
          const ex = exhaustionRoll(exhaustionOf(target.data.conditions), system)
          const fromCover = m.save.ability === 'dex' ? cover : 0
          const line = `/r 1d20${bonusText(saveBonusOf(tsheet, m.save.ability) + fromCover)}${modsOf(effectsOf(target.data)).save}${ex.minus ? `-${ex.minus}` : ''}${ex.disadvantage ? ' dis' : ''} ${target.name}, ${m.save.ability.toUpperCase()} save dc ${m.save.dc}`
          const parsed = parseChat(line, undefined, system)
          if ('error' in parsed || parsed.parts[0].t !== 'roll') continue
          const roll = parsed.parts[0].roll
          parts.push(parsed.parts[0])
          const saved = roll.degree === 'success' || roll.degree === 'critical success'
          multiplier = saved ? (m.save.half ? 0.5 : 0) : 1
          verdict = saved ? `${target.name} saves${m.save.half ? ' and takes half' : ''}` : `${target.name} fails the save`
        }
        // damage: dice are rolled again on a critical hit, and the total goes through the target's resistances
        const dealt: string[] = []
        if (multiplier > 0 && m.damage?.length) {
          for (const d of m.damage) {
            const roll = parseRoll(d.expr)
            if (!roll) continue
            let total = roll.total
            if (crit) for (const t of parseRoll(d.expr)!.terms) if (t.kind === 'dice') total += t.sign * t.subtotal
            const amount = Math.max(0, Math.floor(total * multiplier))
            parts.push({ t: 'roll', roll: { ...roll, label: `${d.type ? d.type + ' ' : ''}damage${crit ? ' (critical)' : ''}`, total } })
            const fresh = tokenRow(id, ws)
            if (!fresh || amount <= 0) continue
            const r = applyStat(ws, c.user.id, fresh, undefined, amount, d.type, settings, false)
            if (!r.error) dealt.push(`${r.dealt} ${d.type?.trim().toLowerCase() ?? ''}${r.effect ? ` (${r.effect})` : ''}`.replace(/  +/g, ' ').trim())
          }
        }
        // weapon mastery (2024): Graze on a miss, the others on a hit
        const notes: string[] = []
        const hit = !!m.attack && multiplier > 0
        const mm = m.mastery && m.attack ? m.mastery : undefined
        if (mm?.name === 'Graze' && missed && mm.mod > 0) {
          const fresh = tokenRow(id, ws)
          const type = m.damage?.[0]?.type
          const r = fresh ? applyStat(ws, c.user.id, fresh, undefined, mm.mod, type, settings, false) : null
          if (r && !r.error) notes.push(`Graze: ${r.dealt}${type ? ` ${type.trim().toLowerCase()}` : ''} damage all the same`)
        }
        if (mm && hit) {
          const fresh = tokenRow(id, ws)
          if (fresh && mm.name === 'Topple' && mm.dc) {
            const ex = exhaustionRoll(exhaustionOf(fresh.data.conditions), system)
            const parsed = parseChat(`/r 1d20${bonusText(saveBonusOf(tsheet, 'con'))}${modsOf(effectsOf(fresh.data)).save}${ex.minus ? `-${ex.minus}` : ''}${ex.disadvantage ? ' dis' : ''} ${target.name}, CON save against Topple dc ${mm.dc}`, undefined, system)
            if (!('error' in parsed) && parsed.parts[0].t === 'roll') {
              const roll = parsed.parts[0].roll
              parts.push(parsed.parts[0])
              const saved = roll.degree === 'success' || roll.degree === 'critical success'
              const conditions = Array.isArray(fresh.data.conditions) ? (fresh.data.conditions as string[]) : []
              if (!saved && !conditions.includes('Prone')) {
                db.prepare('UPDATE tokens SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify({ ...fresh.data, conditions: [...conditions, 'Prone'].slice(0, 30) }), now(), id)
                emitToken(ws, fresh, tokenRow(id, ws)!)
              }
              notes.push(saved ? `Topple: ${target.name} keeps their feet` : `Topple: ${target.name} falls prone`)
            }
          } else if (fresh && (mm.name === 'Sap' || (mm.name === 'Slow' && dealt.length)) && effectsOf(fresh.data).length < MAX_EFFECTS) {
            const effect = mm.name === 'Sap'
              ? { name: 'Sapped', note: `Disadvantage on its next attack roll before ${from.name}'s next turn` }
              : { name: 'Slowed', note: `10 feet less speed until ${from.name}'s next turn` }
            db.prepare('UPDATE tokens SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(addEffect(fresh.data, { id: uid(), rounds: 1, from: from.id, ...effect })), now(), id)
            emitToken(ws, fresh, tokenRow(id, ws)!)
            notes.push(`${mm.name}: ${effect.note[0].toLowerCase()}${effect.note.slice(1)}`)
          } else if (mm.name === 'Vex' && dealt.length) notes.push(`Vex: advantage on ${from.name}'s next attack roll against ${target.name}`)
          else if (mm.name === 'Push') notes.push(`Push: ${target.name} can be pushed up to 10 feet away if Large or smaller`)
          else if (mm.name === 'Cleave') notes.push('Cleave: one more attack against a creature within 5 feet of the target')
        }
        if (mm?.name === 'Nick') notes.push('Nick: the light weapon\'s extra attack is part of the Attack action')
        postChat(ws, c.user.id, from.name, kind, [], parts)
        postChat(ws, c.user.id, from.name, quiet ? 'gmroll' : 'emote', [], [{ t: 'text', text: `${verdict}${coverText}${dealt.length ? ` for ${dealt.join(' and ')}` : ''}${notes.length ? `. ${notes.join('. ')}` : ''}` }])
      }
      return
    }
    case 'effect.add': {
      const before = tokenRow(m.id, ws)
      if (!before) return nack(c, m, 'no such token')
      if (!canEditStats(c.role, c.user.id, before, settings)) return nack(c, m, 'not allowed')
      const all = effectsOf(before.data)
      if (all.length >= MAX_EFFECTS) return nack(c, m, 'That token has as many effects as it can carry.')
      if (m.effect.from && !tokenRow(m.effect.from, ws)) return nack(c, m, 'no such token')
      const data = addEffect(before.data, { id: uid(), ...m.effect })
      db.prepare('UPDATE tokens SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(data), now(), m.id)
      const quiet = before.hidden || !!before.data.hpPrivate
      postChat(ws, c.user.id, before.name, quiet ? 'gmroll' : 'emote', [], [{ t: 'text', text: `is under ${m.effect.name}${m.effect.rounds ? ` for ${m.effect.rounds} ${m.effect.rounds === 1 ? 'round' : 'rounds'}` : ''}` }])
      return emitToken(ws, before, tokenRow(m.id, ws)!)
    }
    case 'effect.remove': {
      const before = tokenRow(m.id, ws)
      if (!before) return nack(c, m, 'no such token')
      if (!canEditStats(c.role, c.user.id, before, settings)) return nack(c, m, 'not allowed')
      const all = effectsOf(before.data)
      if (!all.some((e) => e.id === m.effectId)) return nack(c, m, 'no such effect')
      const data = withEffects(before.data, all.filter((e) => e.id !== m.effectId))
      db.prepare('UPDATE tokens SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(data), now(), m.id)
      return emitToken(ws, before, tokenRow(m.id, ws)!)
    }
    case 'token.rollhp': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      let n = 0
      for (const id of new Set(m.ids)) {
        const t = tokenRow(id, ws)
        const pg = t ? readSheet(ws, t.pageId) : null
        const formula = pg?.sheet.hp.formula?.replace(/\s+/g, '')
        const roll = formula ? parseRoll(formula) : null
        if (!t || !roll || roll.total < 1) continue
        const hp = { ...(t.data.hp as Record<string, number> | undefined), value: roll.total, max: roll.total, temp: 0 }
        db.prepare('UPDATE tokens SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify({ ...t.data, hp }), now(), id)
        emitToken(ws, t, tokenRow(id, ws)!)
        n++
      }
      if (!n) return nack(c, m, 'None of those tokens has a hit point formula on its sheet.')
      return
    }
    case 'token.rest': {
      const before = tokenRow(m.id, ws)
      if (!before) return nack(c, m, 'no such token')
      if (!canEditStats(c.role, c.user.id, before, settings)) return nack(c, m, 'not allowed')
      const pg = readSheet(ws, before.pageId)
      if (!pg || pg.sheet.kind !== 'character') return nack(c, m, 'Only a token with a character sheet can rest.')
      const out = m.kind === 'long' ? longRest(pg.sheet) : shortRest(pg.sheet, m.dice ?? 0, cryptoRng)
      writeSheet(ws, before.pageId!, pg.props, out.sheet)
      const data: Record<string, any> = { ...before.data }
      if (data.hp) data.hp = { ...data.hp, value: out.sheet.hp.current ?? out.sheet.hp.max, ...(m.kind === 'long' ? { temp: 0 } : {}) }
      // a long rest wakes the sleeper and takes away one level of exhaustion ("Exhaustion 3" becomes "Exhaustion 2")
      if (m.kind === 'long' && Array.isArray(data.conditions)) data.conditions = data.conditions.filter((x: string) => x !== 'Unconscious').flatMap((x: string) => {
        if (!/^Exhaustion(?:\s+\d+)?$/.test(x)) return [x]
        const after = exhaustionAfterRest(exhaustionOf([x]))
        return after ? [after] : []
      })
      db.prepare('UPDATE tokens SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(data), now(), m.id)
      const hours = m.kind === 'long' ? 8 : 1
      const passed = passHours(ws, before.sceneId, before.id, hours)
      postChat(ws, c.user.id, before.name, 'emote', [], [{ t: 'text', text: out.lines.join(', ') + (passed ? `. ${hours === 1 ? 'An hour passes' : `${hours} hours pass`}` : '') }])
      return emitToken(ws, before, tokenRow(m.id, ws)!)
    }
    case 'token.deathsave': {
      const before = tokenRow(m.id, ws)
      if (!before) return nack(c, m, 'no such token')
      if (!canEditStats(c.role, c.user.id, before, settings)) return nack(c, m, 'not allowed')
      const pg = readSheet(ws, before.pageId)
      if (!pg || pg.sheet.kind !== 'character') return nack(c, m, 'Only a token with a character sheet makes death saves.')
      if ((pg.sheet.hp.current ?? pg.sheet.hp.max) > 0) return nack(c, m, 'Death saves are for someone at 0 hit points.')
      const roll = parseRoll('1d20 Death saving throw')!
      const first = roll.terms[0]
      const d20 = first.kind === 'dice' ? first.dice[0].v : roll.total
      const res = deathSave(d20, pg.sheet.deathSaves)
      const sheet: Sheet = { ...pg.sheet, deathSaves: res.saves }
      const data: Record<string, any> = { ...before.data }
      let conditions = (data.conditions as string[] | undefined) ?? []
      if (res.outcome === 'revived') {
        sheet.hp = { ...sheet.hp, current: 1 }
        data.hp = { ...(data.hp ?? {}), value: 1 }
        conditions = conditions.filter((x) => x !== 'Unconscious')
      }
      if (conditions.length || data.conditions) data.conditions = conditions
      writeSheet(ws, before.pageId!, pg.props, sheet)
      db.prepare('UPDATE tokens SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(data), now(), m.id)
      const said = { revived: 'rolls a natural 20 and is back with 1 hit point', stable: 'is stable', dead: 'has died', success: 'succeeds', failure: 'fails', 'critical failure': 'fails twice' }[res.outcome]
      postChat(ws, c.user.id, before.name, 'roll', [], [{ t: 'roll', roll }])
      postChat(ws, c.user.id, before.name, 'emote', [], [{ t: 'text', text: `${said} (${res.saves.ok} successes, ${res.saves.fail} failures)` }])
      return emitToken(ws, before, tokenRow(m.id, ws)!)
    }
    case 'rolltable.save': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const t = now()
      if (m.id) {
        if (!db.prepare('SELECT 1 FROM roll_tables WHERE id = ? AND workspace_id = ?').get(m.id, W(ws))) return nack(c, m, 'no such table')
        db.prepare('UPDATE roll_tables SET name = ?, entries = ?, secret = ?, updated_at = ? WHERE id = ?').run(m.name, entriesText(parseEntries(m.entries)), m.secret ? 1 : 0, t, m.id)
      } else {
        if (rollTableRows(ws).length >= 100) return nack(c, m, 'That is as many tables as a world can keep.')
        db.prepare('INSERT INTO roll_tables(id,workspace_id,name,entries,secret,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(uid(), ws, m.name, entriesText(parseEntries(m.entries)), m.secret ? 1 : 0, t, t)
      }
      return sendRollTables(ws)
    }
    case 'rolltable.delete': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      db.prepare('DELETE FROM roll_tables WHERE id = ? AND workspace_id = ?').run(m.id, W(ws))
      return sendRollTables(ws)
    }
    case 'rolltable.roll': {
      if (c.role === 'spectator') return nack(c, m, 'Spectators can watch but not roll.')
      const t = rollTableRows(ws).find((x) => x.id === m.id)
      if (!t || (t.secret && !gm)) return nack(c, m, 'no such table')
      if (!rollOnTable(ws, c, t)) return nack(c, m, 'That table has no entries.')
      return
    }
    case 'user.kick':
    case 'user.ban':
    case 'user.mute': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (m.user === c.user.id) return nack(c, m, 'You cannot do that to yourself.')
      const target = inWorld(ws).find((x) => x.user.id === m.user)
      if (target?.role === 'gm') return nack(c, m, 'You cannot do that to another GM.')
      if (m.t === 'user.kick') { if (target) target.socket.close(CLOSE_DENIED, 'sent away'); return }
      const key = m.t === 'user.ban' ? 'banned' : 'muted', on = m.t === 'user.ban' ? m.banned : m.muted
      const list = new Set(settings[key])
      if (on) list.add(m.user); else list.delete(m.user)
      await handle(c, { t: 'settings.set', patch: { [key]: [...list] } } as ClientMessage)
      if (m.t === 'user.ban' && m.banned) for (const x of inWorld(ws)) if (x.user.id === m.user) x.socket.close(CLOSE_DENIED, 'banned')
      return
    }
    case 'call.join': {
      if (!calls.has(ws)) calls.set(ws, new Map())
      const room = calls.get(ws)!
      if (!room.has(c.user.id) && room.size >= 8) return nack(c, m, 'The call is full: eight people can be in it at once.')
      room.set(c.user.id, { video: m.video })
      return sendCall(ws)
    }
    case 'call.leave': return leaveCall(ws, c.user.id)
    case 'rtc': {
      const room = calls.get(ws)
      if (!room?.has(c.user.id) || !room.has(m.to) || m.to === c.user.id) return
      for (const x of inWorld(ws)) if (x.user.id === m.to) send(x, { t: 'rtc', from: c.user.id, data: m.data })
      return
    }
    case 'ready.start': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      readyChecks.set(ws, new Map())
      return sendReady(ws)
    }
    case 'ready.answer': {
      if (c.role === 'spectator') return
      const r = readyChecks.get(ws)
      if (!r) return
      r.set(c.user.id, m.yes)
      return sendReady(ws)
    }
    case 'ready.end': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      readyChecks.delete(ws)
      return sendReady(ws)
    }
    case 'jukebox.add': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      // a sound file of this world, or a stream at an address (https only)
      const uploadId = m.url.startsWith('https://') ? m.url : m.url.slice('/api/uploads/'.length)
      if (!m.url.startsWith('https://')) {
        const up = db.prepare('SELECT mime FROM uploads WHERE id = ? AND workspace_id = ?').get(uploadId, W(ws)) as { mime: string } | undefined
        if (!up || !AUDIO[up.mime]) return nack(c, m, 'That is not a sound file of this world.')
      }
      if ((db.prepare('SELECT COUNT(*) AS n FROM tracks WHERE workspace_id = ?').get(W(ws)) as { n: number }).n >= 100) return nack(c, m, 'That is as many tracks as a world can keep.')
      db.prepare('INSERT INTO tracks(id,workspace_id,name,upload_id,loop,created_at) VALUES(?,?,?,?,?,?)').run(uid(), W(ws), m.name, uploadId, m.loop ? 1 : 0, now())
      return sendJukebox(ws)
    }
    case 'jukebox.scene': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (m.scene && !sceneRow(m.scene, ws)) return nack(c, m, 'no such scene')
      if (!db.prepare('UPDATE tracks SET scene_id = ? WHERE id = ? AND workspace_id = ?').run(m.scene, m.id, W(ws)).changes) return nack(c, m, 'no such track')
      return sendJukebox(ws)
    }
    case 'jukebox.remove': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      db.prepare('DELETE FROM tracks WHERE id = ? AND workspace_id = ?').run(m.id, W(ws))
      db.prepare('DELETE FROM jukebox_playing WHERE track_id = ?').run(m.id)
      for (const on of playing.values()) on.delete(m.id)
      return sendJukebox(ws)
    }
    case 'jukebox.play': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (!db.prepare('SELECT 1 FROM tracks WHERE id = ? AND workspace_id = ?').get(m.id, W(ws))) return nack(c, m, 'no such track')
      playingOf(ws).add(m.id)
      return sendJukebox(ws, m.fade)
    }
    case 'jukebox.playlist': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const list = playlistOf(ws, m.name)
      if (!list.length) return nack(c, m, 'no such playlist')
      const on = playingOf(ws)
      for (const t of list) on.delete(t.id)
      on.add(list[0].id)
      return sendJukebox(ws, m.fade)
    }
    case 'jukebox.next': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const t = db.prepare('SELECT name FROM tracks WHERE id = ? AND workspace_id = ?').get(m.id, W(ws)) as { name: string } | undefined
      if (!t || !t.name.includes('/')) return
      const list = playlistOf(ws, t.name.split('/')[0].trim())
      const at = list.findIndex((x) => x.id === m.id)
      const on = playingOf(ws)
      // the next track of the playlist plays when one ends, and the first comes round again after the last; only while that track was playing
      if (!on?.has(m.id) || list.length < 2) return
      on.delete(m.id)
      on.add(list[(at + 1) % list.length].id)
      return sendJukebox(ws, m.fade)
    }
    case 'jukebox.stop': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (m.id === 'all') playingOf(ws).clear(); else playingOf(ws).delete(m.id)
      return sendJukebox(ws, m.fade)
    }
    case 'jukebox.set': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const sets: string[] = [], vals: (number | string)[] = []
      if (m.volume !== undefined) { sets.push('volume = ?'); vals.push(m.volume) }
      if (m.board !== undefined) { sets.push('board = ?'); vals.push(m.board ? 1 : 0) }
      if (m.loop !== undefined) { sets.push('loop = ?'); vals.push(m.loop ? 1 : 0) }
      if (!sets.length) return
      if (!db.prepare(`UPDATE tracks SET ${sets.join(', ')} WHERE id = ? AND workspace_id = ?`).run(...vals, m.id, W(ws)).changes) return nack(c, m, 'no such track')
      return sendJukebox(ws)
    }
    case 'sound.play': {
      // a sound of the board is heard once by everyone at the table, over whatever plays
      if (!gm) return nack(c, m, 'only the GM can do that')
      const t = db.prepare('SELECT upload_id, volume FROM tracks WHERE id = ? AND workspace_id = ?').get(m.id, W(ws)) as { upload_id: string; volume: number } | undefined
      if (!t) return nack(c, m, 'no such track')
      for (const x of inWorld(ws)) send(x, { t: 'sound', id: m.id, url: trackUrl(t), volume: t.volume })
      return
    }
    case 'cue.save': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (m.id) {
        if (!db.prepare('SELECT 1 FROM cues WHERE id = ? AND workspace_id = ? AND table_id IS ?').get(m.id, W(ws), T(ws))) return nack(c, m, 'no such cue')
        db.prepare('UPDATE cues SET name = ?, steps = ? WHERE id = ?').run(m.name, JSON.stringify(m.steps), m.id)
      } else {
        const rows = cueRows(ws)
        if (rows.length >= 200) return nack(c, m, 'That is as many cues as a table can keep.')
        db.prepare('INSERT INTO cues(id,workspace_id,table_id,sort,name,steps,created_at) VALUES(?,?,?,?,?,?,?)').run(uid(), W(ws), T(ws), (rows.at(-1)?.sort ?? -1) + 1, m.name, JSON.stringify(m.steps), now())
      }
      return sendCues(ws)
    }
    case 'downtime.post': {
      if (c.role === 'spectator') return nack(c, m, 'Spectators can watch but not play.')
      const n = (db.prepare('SELECT COUNT(*) AS n FROM downtime WHERE workspace_id = ? AND table_id IS ? AND done = 0').get(W(ws), T(ws)) as { n: number }).n
      if (n >= 200) return nack(c, m, 'That is as much open downtime as a table keeps. Answer some first.')
      const t = now()
      db.prepare('INSERT INTO downtime(id,workspace_id,table_id,user_id,text,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(uid(), W(ws), T(ws), c.user.id, m.text, t, t)
      if (!gm) for (const u of tableGms(W(ws), stateOf(ws).settings)) if (u !== c.user.id && !here(ws, u)) notify(u, W(ws), T(ws), 'downtime', `${c.user.username} wrote what they do between sessions: ${m.text.slice(0, 120)}`)
      return sendDowntime(ws)
    }
    case 'downtime.resolve': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const row = db.prepare('SELECT user_id, text FROM downtime WHERE id = ? AND workspace_id = ? AND table_id IS ?').get(m.id, W(ws), T(ws)) as { user_id: string; text: string } | undefined
      if (!row) return nack(c, m, 'no such downtime')
      db.prepare('UPDATE downtime SET outcome = ?, done = 1, updated_at = ? WHERE id = ?').run(m.outcome, now(), m.id)
      if (row.user_id !== c.user.id && !here(ws, row.user_id)) notify(row.user_id, W(ws), T(ws), 'downtime', `The GM answered "${row.text.slice(0, 60)}": ${m.outcome.slice(0, 160) || 'done'}`)
      return sendDowntime(ws)
    }
    case 'downtime.delete': {
      const row = db.prepare('SELECT user_id, done FROM downtime WHERE id = ? AND workspace_id = ? AND table_id IS ?').get(m.id, W(ws), T(ws)) as { user_id: string; done: number } | undefined
      if (!row) return nack(c, m, 'no such downtime')
      if (!gm && (row.user_id !== c.user.id || row.done)) return nack(c, m, 'Only the GM takes away what was answered.')
      db.prepare('DELETE FROM downtime WHERE id = ?').run(m.id)
      return sendDowntime(ws)
    }
    case 'cue.delete': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      db.prepare('DELETE FROM cues WHERE id = ? AND workspace_id = ? AND table_id IS ?').run(m.id, W(ws), T(ws))
      return sendCues(ws)
    }
    case 'cue.move': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const rows = cueRows(ws)
      const from = rows.findIndex((r) => r.id === m.id)
      if (from < 0) return nack(c, m, 'no such cue')
      const [moved] = rows.splice(from, 1)
      rows.splice(Math.min(m.to, rows.length), 0, moved)
      const put = db.prepare('UPDATE cues SET sort = ? WHERE id = ?')
      db.transaction(() => rows.forEach((r, i) => put.run(i, r.id)))()
      return sendCues(ws)
    }
    case 'cue.go': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const rows = cueRows(ws)
      const { at } = cuesFor(ws)
      const here = rows.findIndex((r) => r.id === at)
      const cue = m.id === 'next' ? rows[here + 1] : m.id === 'back' ? (here > 0 ? rows[here - 1] : undefined) : rows.find((r) => r.id === m.id)
      if (!cue) return nack(c, m, m.id === 'next' ? 'That was the last cue.' : m.id === 'back' ? 'There is no cue before this one.' : 'no such cue')
      const st = parse<Record<string, any>>(cue.steps, {})
      // each step goes through the table as if the GM had done it, with the same rules; something gone since is passed over
      const steps: ClientMessage[] = []
      if (Number.isInteger(st.hour)) steps.push({ t: 'settings.set', patch: { hour: st.hour } } as ClientMessage)
      if (st.stopOthers) steps.push({ t: 'jukebox.stop', id: 'all', fade: 2 } as ClientMessage)
      if (typeof st.scene === 'string' && sceneRow(st.scene, ws)) steps.push({ t: 'scene.activate', id: st.scene } as ClientMessage)
      for (const id of (st.play ?? []) as string[]) if (db.prepare('SELECT 1 FROM tracks WHERE id = ? AND workspace_id = ?').get(id, W(ws))) steps.push({ t: 'jukebox.play', id, fade: 2 } as ClientMessage)
      for (const id of (st.show ?? []) as string[]) if (tokenRow(id, ws)) steps.push({ t: 'token.update', id, patch: { hidden: false } } as ClientMessage)
      for (const id of (st.hide ?? []) as string[]) if (tokenRow(id, ws)) steps.push({ t: 'token.update', id, patch: { hidden: true } } as ClientMessage)
      if (typeof st.handout === 'string' && db.prepare('SELECT 1 FROM handouts WHERE id = ? AND workspace_id = ?').get(st.handout, W(ws))) steps.push({ t: 'handout.show', id: st.handout } as ClientMessage)
      if (typeof st.say === 'string' && st.say.trim()) steps.push({ t: 'chat', text: st.say.trim() } as ClientMessage)
      db.prepare('UPDATE cues SET played_at = ? WHERE id = ?').run(now(), cue.id)
      for (const s of steps) await handle(c, s)
      return sendCues(ws)
    }
    case 'trigger.save': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (m.scene && !sceneRow(m.scene, ws)) return nack(c, m, 'no such scene')
      const list: Behaviour[] = m.behaviours ?? (m.event && m.action ? [{ on: m.event, do: m.action, arg: m.arg ?? '', once: m.once ?? true }] : [])
      for (const b of list) {
        if (b.do === 'handout' && !db.prepare('SELECT 1 FROM handouts WHERE id = ? AND workspace_id = ?').get(b.arg, W(ws))) return nack(c, m, 'Choose a handout of this world.')
        if ((b.do === 'play' || b.do === 'stop') && !db.prepare('SELECT 1 FROM tracks WHERE id = ? AND workspace_id = ?').get(b.arg, W(ws))) return nack(c, m, 'Choose a track of this world.')
        if ((b.do === 'say' || b.do === 'condition') && !b.arg.trim()) return nack(c, m, b.do === 'say' ? 'Write what is said.' : 'Name the condition.')
        if (b.do === 'travel') { const d = travelArg(b.arg); if (!d || !sceneRow(d.scene, ws)) return nack(c, m, 'Choose a scene of this world to go to.') }
        if (b.do === 'teleport' && !/^-?\d{1,6}\|-?\d{1,6}$/.test(b.arg)) return nack(c, m, 'Choose where on the scene the token goes.')
        if (b.do === 'light') { const [id, how] = b.arg.split('|'); if (!['on', 'off', 'toggle'].includes(how ?? '') || !db.prepare('SELECT 1 FROM tokens WHERE id = ? AND workspace_id = ?').get(id, W(ws))) return nack(c, m, 'Choose a light of this scene.') }
        if (b.do === 'reveal' && !m.scene) return nack(c, m, 'A region that shows itself needs a place on a scene.')
        if (b.do === 'damage' && !parseRoll(b.arg.trim().split(/\s+/)[0] ?? '')) return nack(c, m, 'Write the damage as dice, like 2d6 fire.')
      }
      const first = list[0]
      const cols = { shape: m.shape ? JSON.stringify(m.shape) : '', behaviours: JSON.stringify(list.map(({ fired: _f, ...b }) => b)), terrain: m.terrain ? 1 : 0, no_weather: m.noWeather ? 1 : 0 }
      if (m.id) {
        if (!triggerHere(ws, m.id)) return nack(c, m, 'no such trigger')
        db.prepare('UPDATE triggers SET name = ?, scene_id = ?, event = ?, x = ?, y = ?, radius = ?, action = ?, arg = ?, once = ?, fired = 0, shape = ?, behaviours = ?, terrain = ?, no_weather = ? WHERE id = ?')
          .run(m.name, m.scene, first?.on ?? '', m.x, m.y, m.radius, first?.do ?? '', first?.arg ?? '', first?.once ? 1 : 0, cols.shape, cols.behaviours, cols.terrain, cols.no_weather, m.id)
      } else {
        if ((db.prepare('SELECT COUNT(*) AS n FROM triggers WHERE workspace_id = ?').get(W(ws)) as { n: number }).n >= 100) return nack(c, m, 'That is as many regions as a world can keep.')
        db.prepare('INSERT INTO triggers(id,workspace_id,scene_id,name,event,x,y,radius,action,arg,once,created_at,shape,behaviours,terrain,no_weather) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(uid(), W(ws), m.scene, m.name, first?.on ?? '', m.x, m.y, m.radius, first?.do ?? '', first?.arg ?? '', first?.once ? 1 : 0, now(), cols.shape, cols.behaviours, cols.terrain, cols.no_weather)
      }
      return sendTriggers(ws)
    }
    case 'trigger.delete': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (!triggerHere(ws, m.id)) return nack(c, m, 'no such trigger')
      db.prepare('DELETE FROM triggers WHERE id = ?').run(m.id)
      return sendTriggers(ws)
    }
    case 'trigger.reset': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (!triggerHere(ws, m.id)) return nack(c, m, 'no such trigger')
      const t = triggerRows(ws).find((x) => x.id === m.id)!
      db.prepare('UPDATE triggers SET fired = 0, behaviours = ? WHERE id = ?').run(t.behaviours ? JSON.stringify(behavioursOf(t).map(({ fired: _f, ...b }) => b)) : '', m.id)
      return sendTriggers(ws)
    }
    case 'deck.save': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const cards = cardsText(parseCards(m.cards)), t = now()
      const fresh = JSON.stringify(freshDeck(parseCards(cards).length, cryptoRng))
      if (m.id) {
        const old = db.prepare('SELECT cards FROM decks WHERE id = ? AND workspace_id = ?').get(m.id, W(ws)) as { cards: string } | undefined
        if (!old) return nack(c, m, 'no such deck')
        // changing the cards deals them out again; changing only the name keeps the game as it is
        if (old.cards !== cards) db.prepare('UPDATE decks SET name = ?, cards = ?, state = ?, updated_at = ? WHERE id = ?').run(m.name, cards, fresh, t, m.id)
        else db.prepare('UPDATE decks SET name = ?, updated_at = ? WHERE id = ?').run(m.name, t, m.id)
      } else {
        if (deckRows(ws).length >= 50) return nack(c, m, 'That is as many decks as a world can keep.')
        db.prepare('INSERT INTO decks(id,workspace_id,name,cards,state,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(uid(), W(ws), m.name, cards, fresh, t, t)
      }
      return sendDecks(ws)
    }
    case 'deck.delete': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      db.prepare('DELETE FROM decks WHERE id = ? AND workspace_id = ?').run(m.id, W(ws))
      return sendDecks(ws)
    }
    case 'deck.shuffle': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const d = deckRows(ws).find((x) => x.id === m.id)
      if (!d) return nack(c, m, 'no such deck')
      saveDeck(d.id, freshDeck(parseCards(d.cards).length, cryptoRng))
      postChat(ws, c.user.id, c.user.username, 'emote', [], [{ t: 'text', text: `shuffles the ${d.name} deck` }])
      return sendDecks(ws)
    }
    case 'deck.draw': {
      if (c.role === 'spectator') return nack(c, m, 'Spectators can watch but not draw.')
      const d = deckRows(ws).find((x) => x.id === m.id)
      if (!d) return nack(c, m, 'no such deck')
      const cards = parseCards(d.cards)
      const out = drawCards(deckState(d), m.count, cryptoRng)
      if (!out.drawn.length) return nack(c, m, `The ${d.name} deck is empty. The GM can shuffle it.`)
      const st = m.to === 'hand' ? toHand(out.state, c.user.id, out.drawn) : toDiscard(out.state, out.drawn)
      saveDeck(d.id, st)
      const named = out.drawn.map((i) => `${cards[i]?.name ?? '?'}${cards[i]?.text ? ` (${cards[i].text})` : ''}`).join(', ')
      postChat(ws, c.user.id, c.user.username, 'emote', [], [{ t: 'text', text: m.to === 'hand' ? `draws ${out.drawn.length} ${out.drawn.length === 1 ? 'card' : 'cards'} from the ${d.name} deck` : `draws ${named} from the ${d.name} deck` }])
      return sendDecks(ws)
    }
    case 'deck.play': {
      if (c.role === 'spectator') return nack(c, m, 'Spectators can watch but not play cards.')
      const d = deckRows(ws).find((x) => x.id === m.id)
      if (!d) return nack(c, m, 'no such deck')
      const st = discardFromHand(deckState(d), c.user.id, m.card)
      if (!st) return nack(c, m, 'That card is not in your hand.')
      const card = parseCards(d.cards)[m.card]
      saveDeck(d.id, st)
      postChat(ws, c.user.id, c.user.username, 'emote', [], [{ t: 'text', text: `plays ${card?.name ?? 'a card'}${card?.text ? ` (${card.text})` : ''} from the ${d.name} deck` }])
      return sendDecks(ws)
    }
    case 'chat': {
      const cmd = /^\/(?:table|tbl)\s+(.+)$/i.exec(m.text.trim())
      if (cmd) {
        if (c.role === 'spectator') return nack(c, m, 'Spectators can talk but not roll.')
        const want = cmd[1].trim().toLowerCase()
        const rows = rollTableRows(ws).filter((t) => gm || !t.secret)
        const t = rows.find((x) => x.name.toLowerCase() === want) ?? rows.find((x) => x.name.toLowerCase().startsWith(want))
        if (!t) return nack(c, m, `There is no table called “${cmd[1].trim()}”. The tables are in the Tables tab.`)
        if (!rollOnTable(ws, c, t)) return nack(c, m, 'That table has no entries.')
        return
      }
      const parsed = parseChat(m.text, undefined, worldSystem(ws))
      if ('error' in parsed) return nack(c, m, parsed.error)
      if (c.role === 'spectator' && parsed.kind !== 'say' && parsed.kind !== 'ooc') return nack(c, m, 'Spectators can talk but not roll or whisper.')
      if (!gm && settings.muted.includes(c.user.id)) return nack(c, m, 'The GM has muted you at this table.')
      let to: string[] = []
      if (parsed.kind === 'whisper') {
        const target = membersOf(ws).find((u) => u.username.toLowerCase() === parsed.to!.toLowerCase())
        if (target) to = [target.id]
        // "/w gm" reaches every GM at the table, unless someone is called that
        else if (/^gms?$/i.test(parsed.to!)) to = [...new Set(inWorld(ws).filter((x) => x.role === 'gm' && x.user.id !== c.user.id).map((x) => x.user.id))]
        if (!to.length) return nack(c, m, /^gms?$/i.test(parsed.to!) ? 'No GM is at the table right now.' : `Nobody called “${parsed.to}” can be reached at this table.`)
      }
      if (parsed.as && !gm) return nack(c, m, 'Only the GM can speak as someone else.')
      const name = parsed.as ?? (gm && m.as ? m.as.trim() || c.user.username : c.user.username)
      const msg = { id: uid(), ts: now(), userId: c.user.id, name, kind: parsed.kind, to, parts: parsed.parts }
      db.prepare('INSERT INTO chat_messages(id,workspace_id,table_id,user_id,name,ts,kind,to_ids,parts) VALUES(?,?,?,?,?,?,?,?,?)').run(msg.id, W(ws), T(ws), msg.userId, name, msg.ts, msg.kind, JSON.stringify(to), JSON.stringify(msg.parts))
      db.prepare('DELETE FROM chat_messages WHERE workspace_id = ? AND ts < ?').run(W(ws), msg.ts - 90 * 24 * 3600 * 1000)
      for (const x of inWorld(ws)) if (readable(msg, x.user.id, x.role === 'gm')) send(x, { t: 'chat.msg', msg: chatJson(msg, x.user.id, x.role === 'gm') })
      if (gm && name !== c.user.username && (parsed.kind === 'say' || parsed.kind === 'emote')) speakAs(ws, c, name)
      return
    }
    case 'chat.older': {
      const page = chatPage(c, m.before, m.q?.trim() || undefined)
      return send(c, { t: 'chat.page', ...page, before: m.before ?? null, q: m.q?.trim() ?? '' })
    }
    case 'chat.delete': {
      const row = db.prepare('SELECT user_id FROM chat_messages WHERE id = ? AND workspace_id = ? AND table_id IS ?').get(m.id, W(ws), T(ws)) as { user_id: string } | undefined
      if (!row) return nack(c, m, 'no such message')
      if (!mayDelete({ userId: row.user_id }, c.user.id, gm)) return nack(c, m, 'Only the GM or whoever wrote it can take a message back.')
      db.prepare('DELETE FROM chat_messages WHERE id = ?').run(m.id)
      for (const x of inWorld(ws)) send(x, { t: 'chat.remove', id: m.id })
      return
    }
    case 'wall.add': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (!sceneRow(m.sceneId, ws)) return nack(c, m, 'no such scene')
      const ins = db.prepare('INSERT INTO scene_walls(id,scene_id,workspace_id,x1,y1,x2,y2,kind,top) VALUES(?,?,?,?,?,?,?,?,?)')
      const made: string[] = []
      db.transaction(() => { for (const w of m.walls) if (w.x1 !== w.x2 || w.y1 !== w.y2) { const wid = uid(); made.push(wid); ins.run(wid, m.sceneId, W(ws), w.x1, w.y1, w.x2, w.y2, w.kind, w.top ?? 0) } })()
      remember(c, 'scene_walls', made, [])
      return sendWalls(ws, m.sceneId)
    }
    case 'wall.update': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const w = db.prepare('SELECT scene_id AS s FROM scene_walls WHERE id = ? AND workspace_id = ?').get(m.id, W(ws)) as { s: string } | undefined
      if (!w) return nack(c, m, 'no such wall')
      const cols = Object.keys(m.patch)
      if (!cols.length) return
      remember(c, 'scene_walls', [m.id], undefined, cols)
      db.prepare(`UPDATE scene_walls SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((k) => { const v = (m.patch as Record<string, unknown>)[k]; return typeof v === 'boolean' ? (v ? 1 : 0) : (v as string | number) }), m.id)
      sendWalls(ws, w.s)
      if ('open' in m.patch) switchLights(ws, w.s)
      return
    }
    case 'wall.delete': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const gone = rowsOf('scene_walls', m.ids).filter((r) => r.workspace_id === W(ws) || r.workspace_id === ws)
      remember(c, 'scene_walls', gone.map((r) => String(r.id)), gone)
      const scenes = new Set<string>()
      for (const id of m.ids) {
        const w = db.prepare('SELECT scene_id AS s FROM scene_walls WHERE id = ? AND workspace_id = ?').get(id, W(ws)) as { s: string } | undefined
        if (!w) continue
        scenes.add(w.s)
        db.prepare('DELETE FROM scene_walls WHERE id = ?').run(id)
      }
      for (const s of scenes) sendWalls(ws, s)
      return
    }
    case 'wall.bulk': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const rows = rowsOf('scene_walls', m.ids).filter((r) => r.workspace_id === W(ws))
      const cols = Object.keys(m.patch)
      if (!rows.length || !cols.length) return
      remember(c, 'scene_walls', rows.map((r) => String(r.id)), undefined, cols)
      const put = db.prepare(`UPDATE scene_walls SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
      const vals = cols.map((k) => { const v = (m.patch as Record<string, unknown>)[k]; return typeof v === 'boolean' ? (v ? 1 : 0) : (v as string | number) })
      db.transaction(() => { for (const r of rows) put.run(...vals, r.id as string) })()
      for (const sid of new Set(rows.map((r) => String(r.scene_id)))) { sendWalls(ws, sid); if ('open' in m.patch) switchLights(ws, sid) }
      return
    }
    case 'wall.split': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const w = rowsOf('scene_walls', [m.id]).find((r) => r.workspace_id === W(ws)) as unknown as (WallDb & { id: string; scene_id: string; workspace_id: string; locked: number }) | undefined
      if (!w) return nack(c, m, 'no such wall')
      // the point is taken onto the wall, and must leave some of it on both sides
      const dx = w.x2 - w.x1, dy = w.y2 - w.y1, len2 = dx * dx + dy * dy
      const t = len2 ? ((m.x - w.x1) * dx + (m.y - w.y1) * dy) / len2 : 0
      if (t <= 0.02 || t >= 0.98) return nack(c, m, 'Cut the wall somewhere along it, not at its ends.')
      const x = w.x1 + dx * t, y = w.y1 + dy * t
      const nid = uid()
      remember(c, 'scene_walls', [w.id, nid], [w as unknown as Record<string, unknown>])
      db.transaction(() => {
        db.prepare('UPDATE scene_walls SET x2 = ?, y2 = ? WHERE id = ?').run(x, y, w.id)
        db.prepare('INSERT INTO scene_walls(id,scene_id,workspace_id,x1,y1,x2,y2,kind,top,open,locked) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(nid, w.scene_id, W(ws), x, y, w.x2, w.y2, w.kind, w.top ?? 0, w.open ? 1 : 0, w.locked ? 1 : 0)
      })()
      return sendWalls(ws, w.scene_id)
    }
    case 'wall.join': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      type Row = WallDb & { id: string; scene_id: string; workspace_id: string }
      const all = rowsOf('scene_walls', m.ids).filter((r) => r.workspace_id === W(ws)) as unknown as Row[]
      const a = all.find((r) => r.id === m.ids[0]), b = all.find((r) => r.id === m.ids[1])
      if (!a || !b || a.id === b.id || a.scene_id !== b.scene_id) return nack(c, m, 'Choose two walls of one scene.')
      const ends = (r: Row) => [{ x: r.x1, y: r.y1 }, { x: r.x2, y: r.y2 }]
      let pair: [{ x: number; y: number }, { x: number; y: number }] | null = null
      for (const [i, p] of ends(a).entries()) for (const [j, q] of ends(b).entries()) if (Math.hypot(p.x - q.x, p.y - q.y) < 1) pair = [ends(a)[1 - i], ends(b)[1 - j]]
      if (!pair) return nack(c, m, 'Only walls that meet at an end can be made one.')
      const nid = uid()
      remember(c, 'scene_walls', [a.id, b.id, nid], [a, b] as unknown as Record<string, unknown>[])
      db.transaction(() => {
        db.prepare('DELETE FROM scene_walls WHERE id IN (?, ?)').run(a.id, b.id)
        db.prepare('INSERT INTO scene_walls(id,scene_id,workspace_id,x1,y1,x2,y2,kind,top) VALUES(?,?,?,?,?,?,?,?,?)').run(nid, a.scene_id, W(ws), pair![0].x, pair![0].y, pair![1].x, pair![1].y, a.kind, a.top ?? 0)
      })()
      return sendWalls(ws, a.scene_id)
    }
    case 'door.toggle': {
      if (!gm && !(c.role === 'player' && settings.playersOpenDoors)) return nack(c, m, 'not allowed')
      const w = db.prepare('SELECT scene_id AS s, kind, open FROM scene_walls WHERE id = ? AND workspace_id = ?').get(m.id, W(ws)) as { s: string; kind: string; open: number } | undefined
      if (!w || (w.kind !== 'door' && w.kind !== 'secret')) return nack(c, m, 'that is not a door')
      if (w.kind === 'secret' && !gm) return nack(c, m, 'not allowed')
      if (!gm && db.prepare('SELECT locked FROM scene_walls WHERE id = ?').get(m.id) && (db.prepare('SELECT locked FROM scene_walls WHERE id = ?').get(m.id) as { locked: number }).locked) return nack(c, m, 'The door is locked.')
      db.prepare('UPDATE scene_walls SET open = ? WHERE id = ?').run(w.open ? 0 : 1, m.id)
      sendWalls(ws, w.s)
      return switchLights(ws, w.s)
    }
    case 'door.lock': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const w = db.prepare('SELECT scene_id AS s, kind FROM scene_walls WHERE id = ? AND workspace_id = ?').get(m.id, W(ws)) as { s: string; kind: string } | undefined
      if (!w || (w.kind !== 'door' && w.kind !== 'secret')) return nack(c, m, 'that is not a door')
      db.prepare('UPDATE scene_walls SET locked = ?' + (m.locked ? ', open = 0' : '') + ' WHERE id = ?').run(m.locked ? 1 : 0, m.id)
      return sendWalls(ws, w.s)
    }
    case 'fog.reveal': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (!sceneRow(m.sceneId, ws)) return nack(c, m, 'no such scene')
      if (revealsOf(ws, m.sceneId).length >= 200) return nack(c, m, 'That is as many shown areas as a scene can keep.')
      const a = areaOf(m)
      db.prepare('INSERT INTO scene_reveals(id,scene_id,workspace_id,x,y,w,h,shape) VALUES(?,?,?,?,?,?,?,?)').run(uid(), m.sceneId, W(ws), a.x, a.y, a.w, a.h, a.shape)
      return sendReveals(ws, m.sceneId)
    }
    case 'fog.unreveal': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const r = db.prepare('SELECT scene_id AS s FROM scene_reveals WHERE id = ? AND workspace_id = ?').get(m.id, W(ws)) as { s: string } | undefined
      if (!r) return nack(c, m, 'no such area')
      db.prepare('DELETE FROM scene_reveals WHERE id = ?').run(m.id)
      return sendReveals(ws, r.s)
    }
    case 'fog.forget': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (!sceneRow(m.sceneId, ws)) return nack(c, m, 'no such scene')
      const a = areaOf(m)
      db.prepare('INSERT INTO scene_fog_forget(id,scene_id,workspace_id,ts,x,y,w,h,shape) VALUES(?,?,?,?,?,?,?,?,?)').run(uid(), m.sceneId, W(ws), now(), a.x, a.y, a.w, a.h, a.shape)
      // a scene keeps the last hundred; a screen that has not saved since the oldest of them forgets what it explored altogether
      db.prepare('DELETE FROM scene_fog_forget WHERE scene_id = ? AND id NOT IN (SELECT id FROM scene_fog_forget WHERE scene_id = ? ORDER BY ts DESC LIMIT 100)').run(m.sceneId, m.sceneId)
      const area = { x: a.x, y: a.y, w: a.w, h: a.h, ...(m.shape ? { shape: m.shape } : {}) }
      for (const x of inWorld(ws)) if (x.scene === m.sceneId && x.role !== 'gm') send(x, { t: 'fog.forget', sceneId: m.sceneId, area })
      return
    }
    case 'fog.save': {
      if (!fogged(c) || c.scene !== m.sceneId) return
      const mask = Buffer.from(m.mask, 'base64')
      if (!mask.length || mask.length > 300_000) return
      db.prepare('INSERT INTO scene_fog(scene_id,user_id,mask,updated_at) VALUES(?,?,?,?) ON CONFLICT(scene_id,user_id) DO UPDATE SET mask = excluded.mask, updated_at = excluded.updated_at').run(m.sceneId, c.user.id, mask, now())
      return
    }
    case 'fog.reset': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (!sceneRow(m.sceneId, ws)) return nack(c, m, 'no such scene')
      if (m.user) db.prepare('DELETE FROM scene_fog WHERE scene_id = ? AND user_id = ?').run(m.sceneId, m.user)
      else db.prepare('DELETE FROM scene_fog WHERE scene_id = ?').run(m.sceneId)
      for (const x of inWorld(ws)) if (x.scene === m.sceneId && (!m.user || x.user.id === m.user)) send(x, { t: 'fog.reset', sceneId: m.sceneId })
      return
    }
    case 'encounter.stage': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const enc = encounterRow(m.id, W(ws))
      const scene = sceneRow(m.sceneId, ws)
      if (!enc || !scene) return nack(c, m, 'no such encounter or scene')
      const created: string[] = []
      let slot = 0, col = 0
      for (const mon of enc.monsters) {
        const page = creaturePage(mon.pageId, W(ws))
        if (!page) continue
        for (let i = 1; i <= mon.count; i++) {
          // a row of tokens that wraps after six, each one cell or more apart
          const x = m.x + (slot % 6) * scene.grid_size * Math.max(1, page.size)
          const y = m.y + Math.floor(slot / 6) * scene.grid_size * Math.max(1, page.size)
          slot++
          created.push(creatureToken(ws, m.sceneId, page, mon.count > 1 ? `${page.title} ${i}` : page.title, x, y, page.size, m.hidden, TOKEN_COLORS[col % TOKEN_COLORS.length], {}))
        }
        col++
      }
      send(c, { t: 'staged', count: created.length })
      if (m.combat && created.length) {
        await handle(c, { t: 'combat.add', tokenIds: created })
        await handle(c, { t: 'combat.roll' })
      }
      return
    }
    case 'token.fromPage': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (!sceneRow(m.sceneId, ws)) return nack(c, m, 'no such scene')
      const page = creaturePage(m.pageId, W(ws))
      if (!page) return nack(c, m, 'no such page')
      // a character's token is moved by the people who play it, and is not hidden from them
      const owners = withPlayers([], m.pageId)
      const count = (db.prepare('SELECT COUNT(DISTINCT page_id) AS n FROM tokens WHERE scene_id = ? AND page_id IS NOT NULL').get(m.sceneId) as { n: number }).n
      const made = creatureToken(ws, m.sceneId, page, page.character ? page.title : freeName(m.sceneId, page.title), m.x, m.y, page.size, m.hidden && !page.character, TOKEN_COLORS[count % TOKEN_COLORS.length], {}, owners)
      remember(c, 'tokens', [made], [])
      return ownersChanged(ws, [], owners)
    }
    case 'token.default': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const tok = tokenRow(m.id, ws)
      if (!tok) return nack(c, m, 'no such token')
      if (!tok.pageId) return nack(c, m, 'This token is not linked to a page.')
      const row = db.prepare('SELECT props FROM pages WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(tok.pageId, W(ws)) as { props: string } | undefined
      if (!row) return nack(c, m, 'no such page')
      const props = parse<Record<string, unknown>>(row.props, {})
      if (m.clear) delete props.tokenDefault
      else props.tokenDefault = defaultTokenOf(tok)
      db.prepare('UPDATE pages SET props = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(props), now(), tok.pageId)
      publishWorld(W(ws), { k: 'refresh', area: 'pages', pageId: tok.pageId })
      return send(c, { t: 'token.defaulted', pageId: tok.pageId, saved: !m.clear })
    }
    case 'foes.place': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (!sceneRow(m.sceneId, ws)) return nack(c, m, 'no such scene')
      // numbered by kind across the map ("Goblin 1", "Goblin 2"), hidden from the players until the GM shows them
      const pages = new Map<string, ReturnType<typeof creaturePage>>()
      for (const f of m.foes) if (!pages.has(f.pageId)) pages.set(f.pageId, creaturePage(f.pageId, W(ws)))
      const many = new Map<string, number>(), seen = new Map<string, number>()
      for (const f of m.foes) many.set(f.pageId, (many.get(f.pageId) ?? 0) + 1)
      const kinds = [...pages.keys()]
      for (const f of m.foes) {
        const page = pages.get(f.pageId)
        if (!page) continue
        const n = (seen.get(f.pageId) ?? 0) + 1
        seen.set(f.pageId, n)
        creatureToken(ws, m.sceneId, page, many.get(f.pageId)! > 1 ? `${page.title} ${n}` : page.title, f.x, f.y, f.size, true, TOKEN_COLORS[kinds.indexOf(f.pageId) % TOKEN_COLORS.length],
          { editorFoe: { id: f.id, x: f.x, y: f.y }, foeRole: f.role })
      }
      return
    }
    case 'draw.add': {
      if (!(gm || (c.role === 'player' && settings.playersDraw))) return nack(c, m, 'not allowed')
      if (!sceneRow(m.sceneId, ws)) return nack(c, m, 'no such scene')
      const id = uid()
      // only the GM marks difficult terrain, and only an area can be one
      const terrain = gm && m.terrain && (m.kind === 'rect' || m.kind === 'ellipse' || (m.kind === 'polygon' && m.points.length > 2)) ? 1 : 0
      db.prepare('INSERT INTO drawings(id,scene_id,workspace_id,user_id,kind,points,color,width,fill,text,gm_only,terrain,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(id, m.sceneId, W(ws), c.user.id, m.kind, JSON.stringify(m.points), m.color, m.width, m.fill ?? '', m.text ?? '', gm && m.gmOnly ? 1 : 0, terrain, now())
      const d = drawingRow(id)!
      for (const x of inWorld(ws)) if (x.scene === m.sceneId && (x.role === 'gm' || !d.gmOnly)) send(x, { t: 'draw', drawing: d })
      // a temporary drawing goes by itself
      if (m.temp) setTimeout(() => {
        if (!db.prepare('DELETE FROM drawings WHERE id = ?').run(id).changes) return
        for (const x of inWorld(ws)) if (x.scene === m.sceneId) send(x, { t: 'draw.remove', ids: [id] })
      }, 9000)
      return
    }
    case 'draw.delete': {
      const gone: Record<string, string[]> = {}
      for (const id of m.ids) {
        const d = drawingRow(id)
        const scene = d ? sceneRow(d.sceneId, ws) : undefined
        if (!d || !scene) continue
        if (!gm && d.userId !== c.user.id) { nack(c, m, 'not allowed'); continue }
        db.prepare('DELETE FROM drawings WHERE id = ?').run(id)
        ;(gone[d.sceneId] ??= []).push(id)
      }
      for (const [sceneId, ids] of Object.entries(gone)) for (const x of inWorld(ws)) if (x.scene === sceneId) send(x, { t: 'draw.remove', ids })
      return
    }
    case 'draw.move': {
      const d = drawingRow(m.id)
      if (!d || !sceneRow(d.sceneId, ws)) return nack(c, m, 'no such drawing')
      if (!gm && d.userId !== c.user.id) return nack(c, m, 'not allowed')
      const points = d.points.map((p: { x: number; y: number }) => ({ x: p.x + m.dx, y: p.y + m.dy }))
      db.prepare('UPDATE drawings SET points = ? WHERE id = ?').run(JSON.stringify(points), m.id)
      const moved = drawingRow(m.id)!
      for (const x of inWorld(ws)) if (x.scene === d.sceneId && (x.role === 'gm' || !moved.gmOnly)) send(x, { t: 'draw', drawing: moved })
      return
    }
    case 'draw.update': {
      const d = drawingRow(m.id)
      if (!d || !sceneRow(d.sceneId, ws)) return nack(c, m, 'no such drawing')
      if (!gm && d.userId !== c.user.id) return nack(c, m, 'not allowed')
      if (!gm && (m.patch.gmOnly !== undefined || m.patch.terrain !== undefined)) return nack(c, m, 'only the GM can do that')
      const p = m.patch
      const sets: string[] = [], vals: unknown[] = []
      if (p.color !== undefined) { sets.push('color = ?'); vals.push(p.color) }
      if (p.width !== undefined) { sets.push('width = ?'); vals.push(p.width) }
      if (p.fill !== undefined) { sets.push('fill = ?'); vals.push(p.fill) }
      if (p.text !== undefined) { sets.push('text = ?'); vals.push(p.text) }
      if (p.points !== undefined) { sets.push('points = ?'); vals.push(JSON.stringify(p.points)) }
      if (p.gmOnly !== undefined) { sets.push('gm_only = ?'); vals.push(p.gmOnly ? 1 : 0) }
      if (p.tokenId !== undefined) {
        const t = p.tokenId ? tokenRow(p.tokenId, ws) : null
        if (p.tokenId && (!t || t.sceneId !== d.sceneId || !(gm || canMoveToken(c.role, c.user.id, t, settings)))) return nack(c, m, 'That token cannot carry it.')
        sets.push('token_id = ?'); vals.push(p.tokenId)
      }
      if (p.terrain !== undefined) { sets.push('terrain = ?'); vals.push(p.terrain && (d.kind === 'rect' || d.kind === 'ellipse' || (d.kind === 'polygon' && (p.points ?? d.points).length > 2)) ? 1 : 0) }
      if (!sets.length) return
      db.prepare(`UPDATE drawings SET ${sets.join(', ')} WHERE id = ?`).run(...vals, m.id)
      const after = drawingRow(m.id)!
      for (const x of inWorld(ws)) {
        if (x.scene !== d.sceneId) continue
        // a drawing that became the GM's own leaves the players' screens
        if (x.role === 'gm' || !after.gmOnly) send(x, { t: 'draw', drawing: after })
        else if (!d.gmOnly) send(x, { t: 'draw.remove', ids: [m.id] })
      }
      return
    }
    case 'pin.update': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const row = db.prepare('SELECT scene_id AS s FROM scene_pins WHERE id = ? AND workspace_id = ?').get(m.id, W(ws)) as { s: string } | undefined
      if (!row) return nack(c, m, 'no such pin')
      if (m.patch.pageId && !db.prepare('SELECT 1 FROM pages WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(m.patch.pageId, W(ws))) return nack(c, m, 'no such page')
      if (m.patch.goesTo && (!sceneRow(m.patch.goesTo, ws) || m.patch.goesTo === row.s)) return nack(c, m, 'Choose another scene of this table.')
      const cols: Record<string, string> = { x: 'x', y: 'y', label: 'label', pageId: 'page_id', gmOnly: 'gm_only', goesTo: 'goes_to' }
      const entries = Object.entries(m.patch).filter(([, v]) => v !== undefined)
      if (!entries.length) return
      remember(c, 'scene_pins', [m.id], undefined, entries.map(([k]) => cols[k]))
      db.prepare(`UPDATE scene_pins SET ${entries.map(([k]) => `${cols[k]} = ?`).join(', ')} WHERE id = ?`).run(...entries.map(([k, v]) => (k === 'gmOnly' ? (v ? 1 : 0) : v)), m.id)
      const pin = db.prepare('SELECT label, page_id, gm_only FROM scene_pins WHERE id = ?').get(m.id) as { label: string; page_id: string | null; gm_only: number }
      if (!pin.gm_only) discover(W(ws), pin.page_id, `the pin ${pin.label}`)
      return sendPins(ws, row.s)
    }
    case 'pin.add': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (!sceneRow(m.sceneId, ws)) return nack(c, m, 'no such scene')
      if (m.pageId && !db.prepare('SELECT 1 FROM pages WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(m.pageId, W(ws))) return nack(c, m, 'no such page')
      if ((db.prepare('SELECT COUNT(*) AS n FROM scene_pins WHERE scene_id = ?').get(m.sceneId) as { n: number }).n >= 300) return nack(c, m, 'That is as many pins as a scene can keep.')
      if (m.goesTo && (!sceneRow(m.goesTo, ws) || m.goesTo === m.sceneId)) return nack(c, m, 'Choose another scene of this table.')
      const pid = uid()
      db.prepare('INSERT INTO scene_pins(id,scene_id,workspace_id,x,y,label,page_id,gm_only,goes_to) VALUES(?,?,?,?,?,?,?,?,?)').run(pid, m.sceneId, W(ws), m.x, m.y, m.label, m.pageId, m.gmOnly ? 1 : 0, m.goesTo ?? null)
      remember(c, 'scene_pins', [pid], [])
      if (!m.gmOnly) discover(W(ws), m.pageId, `the pin ${m.label}`)
      return sendPins(ws, m.sceneId)
    }
    case 'pin.delete': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const p = db.prepare('SELECT scene_id AS s FROM scene_pins WHERE id = ? AND workspace_id = ?').get(m.id, W(ws)) as { s: string } | undefined
      if (!p) return nack(c, m, 'no such pin')
      remember(c, 'scene_pins', [m.id])
      db.prepare('DELETE FROM scene_pins WHERE id = ?').run(m.id)
      return sendPins(ws, p.s)
    }
    case 'draw.clear': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      if (!sceneRow(m.sceneId, ws)) return nack(c, m, 'no such scene')
      db.prepare('DELETE FROM drawings WHERE scene_id = ? AND workspace_id = ?').run(m.sceneId, W(ws))
      for (const x of inWorld(ws)) if (x.scene === m.sceneId) send(x, { t: 'draw.cleared', sceneId: m.sceneId })
      return
    }
    case 'tile.add': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const scene = sceneRow(m.sceneId, ws)
      if (!scene) return nack(c, m, 'no such scene')
      const dims = await sizeOfUpload(m.image, ws)
      if (!dims) return nack(c, m, 'that image is not in this world')
      // a new prop is about three cells across unless the GM gave a size
      const k = Math.min(1, (scene.grid_size * 3) / Math.max(dims.width, dims.height))
      const w = m.w ?? Math.max(8, Math.round(dims.width * k)), h = m.h ?? Math.max(8, Math.round(dims.height * k))
      const z = ((db.prepare('SELECT MAX(z) AS z FROM scene_tiles WHERE scene_id = ?').get(m.sceneId) as { z: number | null }).z ?? 0) + 1
      const tid = uid()
      db.prepare('INSERT INTO scene_tiles(id,scene_id,workspace_id,image,x,y,w,h,rotation,layer,locked,hidden,z,layer_id) VALUES(?,?,?,?,?,?,?,?,0,?,0,0,?,?)').run(tid, m.sceneId, W(ws), m.image, m.x, m.y, w, h, m.layer ?? 'bg', z, m.layerId ?? null)
      remember(c, 'scene_tiles', [tid], [])
      return sendTiles(ws, m.sceneId)
    }
    case 'tile.update': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const t = db.prepare('SELECT scene_id AS s FROM scene_tiles WHERE id = ? AND workspace_id = ?').get(m.id, W(ws)) as { s: string } | undefined
      if (!t) return nack(c, m, 'no such tile')
      const cols = Object.keys(m.patch)
      if (!cols.length) return
      remember(c, 'scene_tiles', [m.id], undefined, cols.map((k) => (k === 'layerId' ? 'layer_id' : k)))
      db.prepare(`UPDATE scene_tiles SET ${cols.map((k) => `${k === 'layerId' ? 'layer_id' : k} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((k) => { const v = (m.patch as Record<string, unknown>)[k]; return typeof v === 'boolean' ? (v ? 1 : 0) : (v as string | number) }), m.id)
      return sendTiles(ws, t.s)
    }
    case 'tile.delete': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const goneTiles = rowsOf('scene_tiles', m.ids).filter((r) => r.workspace_id === W(ws))
      remember(c, 'scene_tiles', goneTiles.map((r) => String(r.id)), goneTiles)
      const scenes = new Set<string>()
      for (const id of m.ids) {
        const t = db.prepare('SELECT scene_id AS s FROM scene_tiles WHERE id = ? AND workspace_id = ?').get(id, W(ws)) as { s: string } | undefined
        if (!t) continue
        scenes.add(t.s)
        db.prepare('DELETE FROM scene_tiles WHERE id = ?').run(id)
      }
      for (const s of scenes) sendTiles(ws, s)
      return
    }
    case 'combat.add': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const combat = combatOf(ws)
      const have = new Set(combat.list.map((x) => x.tokenId))
      const added = m.tokenIds.map((id) => tokenRow(id, ws)).filter((t): t is TokenRow => !!t && !have.has(t.id))
      if (!added.length) return
      return saveCombat(ws, withList(combat, [...combat.list, ...added.map((t) => ({ id: uid(), tokenId: t.id, name: t.name || 'Unnamed', init: null, hidden: t.hidden, done: false, ...combatSheetFacts(ws, t.pageId) }))]))
    }
    case 'combat.remove': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const combat = combatOf(ws)
      return saveCombat(ws, withList(combat, combat.list.filter((x) => !m.ids.includes(x.id))))
    }
    case 'combat.init': {
      const combat = combatOf(ws)
      const who = combat.list.find((x) => x.id === m.id)
      if (!who) return nack(c, m, 'no such combatant')
      const token = who.tokenId ? tokenRow(who.tokenId, ws) : undefined
      if (!gm && !(c.role === 'player' && token && token.owners.includes(c.user.id))) return nack(c, m, 'not allowed')
      return saveCombat(ws, withList(combat, combat.list.map((x) => (x.id === m.id ? { ...x, init: m.value } : x))))
    }
    case 'combat.roll': {
      const combat = combatOf(ws)
      const targets = combat.list.filter((x) => (m.ids ? m.ids.includes(x.id) : x.init === null))
      if (!targets.length) return
      // a player rolls for their own tokens only
      if (!gm && !(c.role === 'player' && m.ids && targets.every((x) => { const tok = x.tokenId ? tokenRow(x.tokenId, ws) : undefined; return !!tok && tok.owners.includes(c.user.id) }))) return nack(c, m, 'not allowed')
      const rolled = new Map<string, number>()
      // rolled by group: tokens of one page (or one name) roll once and share the result
      const shared = new Map<string, number>()
      for (const x of targets) {
        const token = x.tokenId ? tokenRow(x.tokenId, ws) : undefined
        const key = m.group ? groupKey(x.name, token?.pageId ?? null) : null
        if (key && shared.has(key)) { rolled.set(x.id, shared.get(key)!); continue }
        const b = initiativeBonus(ws, token?.pageId ?? null)
        const die = activePack(W(ws))?.initiative?.replace(/^d/i, '1d') ?? '1d20'
        const advantage = initiativeAdvantage(ws, token?.pageId ?? null), surprised = !!x.surprised && !surpriseSkips(ws)
        const adv = die !== '1d20' || advantage === surprised ? '' : advantage ? ' adv' : ' dis'
        const roll = parseRoll(`${die}${b >= 0 ? '+' : '-'}${Math.abs(b)}${adv} Initiative: ${x.name}`)
        if (!roll) continue
        rolled.set(x.id, roll.total)
        if (key) shared.set(key, roll.total)
        // a hidden combatant rolls where only the GM sees it
        postChat(ws, c.user.id, c.user.username, x.hidden ? 'gmroll' : 'roll', [], [{ t: 'roll', roll }])
      }
      return saveCombat(ws, withList(combat, combat.list.map((x) => (rolled.has(x.id) ? { ...x, init: rolled.get(x.id)! } : x))))
    }
    case 'handout.save': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const t = now()
      if (m.id) {
        if (!db.prepare('SELECT 1 FROM handouts WHERE id = ? AND workspace_id = ?').get(m.id, W(ws))) return nack(c, m, 'no such handout')
        db.prepare('UPDATE handouts SET title = ?, text = ?, image = ?, updated_at = ? WHERE id = ?').run(m.title, m.text, m.image, t, m.id)
      } else {
        if ((db.prepare('SELECT COUNT(*) AS n FROM handouts WHERE workspace_id = ?').get(W(ws)) as { n: number }).n >= 200) return nack(c, m, 'That is as many handouts as a world can keep.')
        db.prepare('INSERT INTO handouts(id,workspace_id,title,text,image,revealed,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run(uid(), W(ws), m.title, m.text, m.image, '[]', t, t)
      }
      return sendHandouts(ws)
    }
    case 'handout.delete': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      db.prepare('DELETE FROM handouts WHERE id = ? AND workspace_id = ?').run(m.id, W(ws))
      return sendHandouts(ws)
    }
    case 'handout.reveal': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const before = db.prepare('SELECT id, title, text, image, revealed, updated_at FROM handouts WHERE id = ? AND workspace_id = ?').get(m.id, W(ws)) as HandoutDb | undefined
      if (!before) return nack(c, m, 'no such handout')
      const members = new Set(membersOf(ws).map((u) => u.id))
      const to = m.to === 'all' ? 'all' : m.to === 'none' ? [] : [...new Set(m.to)].filter((u) => members.has(u))
      db.prepare('UPDATE handouts SET revealed = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(to), now(), m.id)
      const after = { ...before, revealed: JSON.stringify(to) }
      sendHandouts(ws)
      if (to === 'all' || to.length) discoverIn(ws, after.text, `the handout ${after.title}`)
      // whoever could not read it before is shown it now
      return showHandout(ws, after, (x) => !mayRead(before, x.user.id))
    }
    case 'handout.show': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const h = db.prepare('SELECT id, title, text, image, revealed, updated_at FROM handouts WHERE id = ? AND workspace_id = ?').get(m.id, W(ws)) as HandoutDb | undefined
      if (!h) return nack(c, m, 'no such handout')
      discoverIn(ws, h.text, `the handout ${h.title}`)
      return showHandout(ws, h)
    }
    case 'reaction.attack': {
      if (!settings.automation.attacks) return nack(c, m, 'Attacks are not automated at this table. The GM can switch that on.')
      const foe = tokenRow(m.from, ws), target = tokenRow(m.target, ws)
      if (!foe || !target) return nack(c, m, 'no such token')
      if (!canEditStats(c.role, c.user.id, foe, settings)) return nack(c, m, 'not allowed')
      const combat = combatOf(ws)
      const entry = combat.list.find((x) => x.tokenId === foe.id)
      if (!combat.active || !entry || entry.reaction) return nack(c, m, 'Their reaction is not ready.')
      const sheet = readSheet(ws, foe.pageId)?.sheet
      const atk = sheet ? firstAttack(sheet) : null
      if (!atk) return nack(c, m, 'That creature has no attack written on its sheet to make.')
      saveCombat(ws, withList(combat, combat.list.map((x) => (x.id === entry.id ? { ...x, reaction: true } : x))))
      return handle(c, { t: 'attack', from: foe.id, targets: [target.id], label: `${atk.label} (opportunity attack)`, attack: { bonus: atk.bonus }, damage: atk.damage } as ClientMessage)
    }
    case 'combat.delay': {
      const combat = combatOf(ws)
      const who = combat.list.find((x) => x.id === m.id)
      if (!who) return nack(c, m, 'no such combatant')
      const tok = who.tokenId ? tokenRow(who.tokenId, ws) : undefined
      if (!gm && !(c.role === 'player' && !!tok && tok.owners.includes(c.user.id))) return nack(c, m, 'not allowed')
      const next = delayTurn(combat, m.id)
      if (!next) return nack(c, m, 'Only the one whose turn it is can wait, and not the last in the order.')
      postChat(ws, c.user.id, who.name, who.hidden ? 'gmroll' : 'emote', [], [{ t: 'text', text: 'waits and acts later in the round' }])
      saveCombat(ws, next)
      announceTurn(ws, c.user.id, next)
      return
    }
    case 'combat.marker': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      return saveCombat(ws, lairMarker(combatOf(ws), uid(), m.name, m.init))
    }
    case 'combat.legendary': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const combat = combatOf(ws)
      if (!combat.list.some((x) => x.id === m.id)) return nack(c, m, 'no such combatant')
      return saveCombat(ws, withList(combat, combat.list.map((x) => {
        if (x.id !== m.id) return x
        const { legendary: _l, ...rest } = x
        if (m.used === null) return rest
        // switched on: the count comes from the sheet when it says one, or from the GM
        const max = m.max ?? x.legendaryMax ?? (x.tokenId ? combatSheetFacts(ws, tokenRow(x.tokenId, ws)?.pageId ?? null).legendaryMax : undefined)
        return { ...rest, legendary: Math.min(m.used, max ?? 3), ...(max ? { legendaryMax: max } : {}) }
      })))
    }
    case 'combat.reminder': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const combat = combatOf(ws)
      if (!combat.list.some((x) => x.id === m.id)) return nack(c, m, 'no such combatant')
      return saveCombat(ws, withList(combat, combat.list.map((x) => { if (x.id !== m.id) return x; const { note: _n, ...rest } = x; return m.text.trim() ? { ...rest, note: m.text.trim() } : rest })))
    }
    case 'combat.actions': {
      const combat = combatOf(ws)
      const who = combat.list.find((x) => x.id === m.id)
      if (!who) return nack(c, m, 'no such combatant')
      const tok = who.tokenId ? tokenRow(who.tokenId, ws) : undefined
      if (!gm && !(c.role === 'player' && !!tok && tok.owners.includes(c.user.id))) return nack(c, m, 'not allowed')
      return saveCombat(ws, withList(combat, combat.list.map((x) => (x.id === m.id ? { ...x, actions: m.left } : x))))
    }
    case 'combat.reaction': {
      const combat = combatOf(ws)
      const who = combat.list.find((x) => x.id === m.id)
      if (!who) return nack(c, m, 'no such combatant')
      const tok = who.tokenId ? tokenRow(who.tokenId, ws) : undefined
      if (!gm && !(c.role === 'player' && !!tok && tok.owners.includes(c.user.id))) return nack(c, m, 'not allowed')
      return saveCombat(ws, withList(combat, combat.list.map((x) => (x.id === m.id ? { ...x, reaction: m.used } : x))))
    }
    case 'combat.flag': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const combat = combatOf(ws)
      return saveCombat(ws, withList(combat, combat.list.map((x) => (x.id === m.id ? { ...x, ...(m.hidden !== undefined ? { hidden: m.hidden } : {}), ...(m.done !== undefined ? { done: m.done } : {}), ...(m.surprised !== undefined ? { surprised: m.surprised || undefined } : {}) } : x))))
    }
    case 'combat.move': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      return saveCombat(ws, reorderCombat(combatOf(ws), m.id, m.before))
    }
    case 'combat.ready': {
      const combat = combatOf(ws)
      const who = combat.list.find((x) => x.id === m.id)
      if (!who) return nack(c, m, 'no such combatant')
      const tok = who.tokenId ? tokenRow(who.tokenId, ws) : undefined
      if (!gm && !(c.role === 'player' && !!tok && tok.owners.includes(c.user.id))) return nack(c, m, 'not allowed')
      if (m.use) {
        if (!who.ready) return nack(c, m, 'Nothing is readied.')
        if (who.reaction) return nack(c, m, 'Their reaction is already spent this round.')
        postChat(ws, c.user.id, who.name, who.hidden ? 'gmroll' : 'emote', [], [{ t: 'text', text: `uses the readied action: ${who.ready}` }])
        return saveCombat(ws, withList(combat, combat.list.map((x) => { if (x.id !== m.id) return x; const { ready: _r, ...rest } = x; return { ...rest, reaction: true } })))
      }
      if (m.text) postChat(ws, c.user.id, who.name, who.hidden ? 'gmroll' : 'emote', [], [{ t: 'text', text: `readies an action: ${m.text}` }])
      return saveCombat(ws, withList(combat, combat.list.map((x) => { if (x.id !== m.id) return x; const { ready: _r, ...rest } = x; return m.text ? { ...rest, ready: m.text } : rest })))
    }
    case 'combat.recharge': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const combat = combatOf(ws)
      if (!combat.list.some((x) => x.id === m.id && x.recharge?.some((r) => r.name === m.name))) return nack(c, m, 'no such ability')
      return saveCombat(ws, withList(combat, combat.list.map((x) => (x.id === m.id ? { ...x, recharge: x.recharge!.map((r) => (r.name === m.name ? { ...r, spent: m.spent } : r)) } : x))))
    }
    case 'combat.control': {
      const combat = combatOf(ws)
      // the person whose turn it is may end it
      const turnToken = combat.turn ? tokenRow(combat.list.find((x) => x.id === combat.turn)?.tokenId ?? '', ws) : undefined
      const ownsTurn = c.role === 'player' && !!turnToken && turnToken.owners.includes(c.user.id)
      if (!gm && !(m.action === 'next' && ownsTurn)) return nack(c, m, 'only the GM can do that')
      if (m.action === 'start') {
        const started = startCombat(combat, surpriseSkips(ws))
        saveCombat(ws, started)
        if (started.active && !combat.active) noteFight(ws, 'start', started)
        if (surpriseSkips(ws)) for (const x of surprisedPassed(combat, started)) postChat(ws, c.user.id, x.name, x.hidden ? 'gmroll' : 'emote', [], [{ t: 'text', text: 'is surprised and loses this turn' }])
        announceTurn(ws, c.user.id, started)
        noticeTurn(ws, started)
        fireTurn(ws, c.user.id, started)
        return
      }
      if (m.action === 'next') {
        endTurnEffects(ws, c.user.id, combat)
        const next = advance(combat, 1, surpriseSkips(ws))
        const lost = surpriseSkips(ws) ? surprisedPassed(combat, next) : []
        saveCombat(ws, next)
        noteFight(ws, 'turn', next)
        for (const x of lost) postChat(ws, c.user.id, x.name, x.hidden ? 'gmroll' : 'emote', [], [{ t: 'text', text: 'is surprised and loses this turn' }])
        if (combat.active && next.round > combat.round) { tickEffects(ws, c.user.id); fireEvent(ws, c.user.id, 'round') }
        announceTurn(ws, c.user.id, next)
        noticeTurn(ws, next)
        fireTurn(ws, c.user.id, next)
        return
      }
      if (m.action === 'prev') return saveCombat(ws, advance(combat, -1))
      if (m.action === 'end') { combatSummary(ws, c.user.id, combat); if (combat.active) noteFight(ws, 'end', combat); return saveCombat(ws, endCombat(combat)) }
      return saveCombat(ws, emptyCombat())
    }
    case 'loot.give': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const t = tokenRow(m.id, ws)
      if (!t) return nack(c, m, 'no such token')
      const pg = readSheet(ws, t.pageId)
      if (!pg || pg.sheet.kind !== 'character') return nack(c, m, 'Only a character with a sheet can be given things.')
      const coins = (['pp', 'gp', 'ep', 'sp', 'cp'] as const).filter((k) => (m.coins[k] ?? 0) > 0)
      if (!m.items.length && !coins.length) return nack(c, m, 'Name something to give.')
      // the same thing again adds to what is there
      const inventory = [...(pg.sheet.inventory ?? [])]
      for (const it of m.items) {
        const i = inventory.findIndex((x) => x.name.trim().toLowerCase() === it.name.toLowerCase())
        if (i >= 0) inventory[i] = { ...inventory[i], qty: Math.min(99999, inventory[i].qty + it.qty) }
        else inventory.push({ name: it.name, qty: it.qty, equipped: false, note: '' })
      }
      if (inventory.length > 200) return nack(c, m, 'That sheet cannot hold any more things.')
      const currency = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0, ...(pg.sheet.currency ?? {}) }
      for (const k of coins) currency[k] = Math.min(10_000_000, currency[k] + (m.coins[k] ?? 0))
      writeSheet(ws, t.pageId!, pg.props, { ...pg.sheet, inventory, currency })
      const what = [...m.items.map((i) => (i.qty > 1 ? `${i.name} (${i.qty})` : i.name)), ...coins.map((k) => `${m.coins[k]} ${k}`)]
      postChat(ws, c.user.id, t.name, 'emote', [], [{ t: 'text', text: `receives ${what.join(', ')}.` }])
      return
    }
    case 'token.summon': {
      // a familiar, a summoned beast or a spiritual weapon: next to the token that calls it, played by the same people
      if (c.role === 'spectator') return nack(c, m, 'not allowed')
      if (!gm && settings.playersSummon === false) return nack(c, m, 'The GM has not allowed summons at this table.')
      const from = tokenRow(m.from, ws)
      if (!from) return nack(c, m, 'no such token')
      if (!gm && !from.owners.includes(c.user.id)) return nack(c, m, 'Summon from one of your own tokens.')
      const sc = sceneRow(from.sceneId, ws)
      if (!sc) return nack(c, m, 'no such scene')
      const many = (db.prepare("SELECT COUNT(*) AS n FROM tokens WHERE workspace_id = ? AND json_extract(data, '$.summonedBy') = ?").get(W(ws), from.id) as { n: number }).n
      if (many >= 8) return nack(c, m, 'A token can have eight summons on the map at once. Dismiss one first.')
      const owners = from.owners.length ? from.owners : [c.user.id]
      const x = from.x + ((from.size + 1) / 2) * sc.grid_size, y = from.y
      let made: string
      if (m.pageId) {
        if (!gm && levelOnPage(c.user, m.pageId, c.wr) === 'none') return nack(c, m, 'no such page')
        const page = creaturePage(m.pageId, W(ws))
        if (!page) return nack(c, m, 'Choose a creature page.')
        made = creatureToken(ws, from.sceneId, page, m.name, x, y, page.size, false, from.color, { summonedBy: from.id, hpPrivate: false }, owners)
      } else {
        made = uid()
        const t = now()
        const z = ((db.prepare('SELECT MAX(z) AS z FROM tokens WHERE scene_id = ?').get(from.sceneId) as { z: number | null }).z ?? 0) + 1
        db.prepare(
          `INSERT INTO tokens(id,scene_id,workspace_id,name,x,y,size,rotation,image,color,page_id,hidden,locked,owners,z,data,created_at,updated_at)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        ).run(made, from.sceneId, W(ws), m.name, x, y, 1, 0, '', from.color, null, 0, 0, JSON.stringify(owners), z, JSON.stringify({ summonedBy: from.id }), t, t)
        emitToken(ws, null, tokenRow(made, ws)!)
      }
      if (gm) remember(c, 'tokens', [made], [])
      postChat(ws, c.user.id, from.name || 'Someone', 'emote', [], [{ t: 'text', text: `calls ${m.name}` }])
      // in a fight it acts right after the one who called it
      const combat = combatOf(ws)
      const caller = combat.list.find((x) => x.tokenId === from.id)
      const summon = tokenRow(made, ws)
      if (caller && summon) saveCombat(ws, placeAfter(combat, { id: uid(), tokenId: made, name: m.name, init: caller.init, hidden: false, done: false, ...combatSheetFacts(ws, summon.pageId) }, caller.id))
      return ownersChanged(ws, [], owners)
    }
    case 'token.dismiss': {
      const tok = tokenRow(m.id, ws)
      if (!tok || typeof tok.data.summonedBy !== 'string') return nack(c, m, 'Only a summon can be dismissed.')
      if (!gm && !(c.role === 'player' && tok.owners.includes(c.user.id))) return nack(c, m, 'not allowed')
      db.prepare('DELETE FROM tokens WHERE id = ?').run(tok.id)
      emitToken(ws, tok, null)
      const combat = combatOf(ws)
      if (combat.list.some((x) => x.tokenId === tok.id)) saveCombat(ws, withList(combat, combat.list.filter((x) => x.tokenId !== tok.id)))
      return
    }
    case 'token.delete': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const goneTokens = m.ids.filter((id) => tokenRow(id, ws))
      remember(c, 'tokens', goneTokens)
      for (const id of m.ids) {
        const before = tokenRow(id, ws)
        if (!before) continue
        db.prepare('DELETE FROM tokens WHERE id = ?').run(id)
        emitToken(ws, before, null)
        const combat = combatOf(ws)
        if (combat.list.some((x) => x.tokenId === id)) saveCombat(ws, withList(combat, combat.list.filter((x) => x.tokenId !== id)))
      }
      return
    }
    case 'settings.set': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const next = settingsSchema.parse({ ...settings, ...m.patch, ...(m.patch.seats ? { seats: realUsers(m.patch.seats) } : {}) })
      saveState(ws, stateOf(ws).active, next)
      // people who no longer have a seat here get up (they can sit at another table of the world)
      if (m.patch.seats) for (const x of inWorld(ws)) if (!seated(next, x)) x.socket.close(CLOSE_UNSEATED, 'no seat')
      if (m.patch.seats) for (const x of allOf(ws)) send(x, { t: 'tables' })
      if (m.patch.hour !== undefined || m.patch.daylight !== undefined) applyDaylight(ws, next)
      if (m.patch.hour !== undefined) switchLights(ws)
      for (const x of inWorld(ws)) {
        const was = x.role
        x.role = roleOf(x, next)
        send(x, { t: 'settings', settings: next, you: { id: x.user.id, username: x.user.username, role: x.role, assistant: x.role === 'gm' && !isFullGm(x.user, x.wr, next) } })
        // someone who stopped running the table goes back to the table's scene
        if (x.role !== 'gm' && x.scene !== stateOf(ws).active) { viewFor(x, null); sendView(x) }
        // what people see may have changed with shared vision
        if (x.role === 'player' && x.scene) scheduleSight(ws, x.scene)
        // a spectator switched to the party's view (or back to the whole map) is sent the scene again
        else if (m.patch.spectatorsFog !== undefined && x.role === 'spectator' && x.scene) { sendView(x); continue }
        // with health words switched, the players are sent the creatures again, with or without them
        if (m.patch.healthWords !== undefined && x.role !== 'gm' && x.scene) for (const t of tokensFor(x, x.scene)) send(x, { t: 'token', token: t })
        // a person who became a player (or stopped being one) is told again what they may see
        else if (x.role !== was) sendView(x)
      }
      return announce(ws)
    }
    case 'cursor': {
      if (!gm && !(c.role === 'player' && settings.showCursors)) return
      return sameScene(c, (x) => x !== c && (gm || settings.showCursors || x.role === 'gm'), { t: 'cursor', user: c.user.id, name: c.user.username, x: m.x, y: m.y })
    }
    case 'ping': {
      if (!canPing(c.role, settings)) return
      return sameScene(c, () => true, { t: 'ping', user: c.user.id, name: c.user.username, x: m.x, y: m.y })
    }
    case 'camera.pull': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      return sameScene(c, (x) => x !== c, { t: 'camera', x: m.x, y: m.y, w: m.w, h: m.h })
    }
    case 'undo':
    case 'redo': {
      if (!gm) return nack(c, m, 'only the GM can do that')
      const from = m.t === 'undo' ? (c.undo ??= []) : (c.redo ??= [])
      const to = m.t === 'undo' ? (c.redo ??= []) : (c.undo ??= [])
      const step = from.pop()
      if (!step) return sendUndoState(c)
      const back = restoreStep(ws, step)
      if (back) to.push(back)
      else nack(c, m, 'That can no longer be taken back: its scene is gone.')
      return sendUndoState(c)
    }
    case 'target': {
      if (c.role === 'spectator' || !c.scene) return
      const ids = [...new Set(m.ids)]
      const rows = ids.length ? db.prepare(`SELECT id, hidden FROM tokens WHERE scene_id = ? AND workspace_id = ? AND id IN (${ids.map(() => '?').join(',')})`).all(c.scene, W(ws), ...ids) as { id: string; hidden: number }[] : []
      // a player cannot target what they cannot see, and nobody is told of a hidden token they do not see
      const mine = rows.filter((r) => gm || !r.hidden)
      for (const x of inWorld(ws)) if (x.scene === c.scene) send(x, { t: 'targets', user: c.user.id, name: c.user.username, ids: mine.filter((r) => x.role === 'gm' || !r.hidden).map((r) => r.id) })
      return
    }
    case 'ruler': {
      if (!canRuler(c.role, settings)) return
      return sameScene(c, (x) => x !== c, { t: 'ruler', user: c.user.id, name: c.user.username, points: m.points })
    }
  }
}

const sameScene = (c: Conn, who: (x: Conn) => boolean, msg: unknown) => {
  for (const x of inWorld(c.ws)) if (x.scene === c.scene && who(x)) send(x, msg)
}

async function applyScenePatch(c: Conn, m: ClientMessage, id: string, patch: Record<string, unknown>) {
  const p = { ...patch } as Record<string, unknown>
  // making a scene dark means wanting light worked out: darkness switches lighting on unless the same change says otherwise
  if (typeof p.darkness === 'number' && p.darkness > 0 && p.lighting === undefined) p.lighting = true
  // a looping video is a background too; its size is given by the browser that chose it
  const isVideo = typeof p.bg === 'string' && /^\/api\/uploads\/[A-Za-z0-9-]+$/.test(p.bg) && ((db.prepare('SELECT mime FROM uploads WHERE id = ? AND workspace_id = ?').get(p.bg.slice('/api/uploads/'.length), W(c.ws)) as { mime: string } | undefined)?.mime ?? '') in VIDEO
  if (typeof p.bg === 'string' && p.bg && !isVideo) {
    const dims = await sizeOfUpload(p.bg, c.ws)
    if (!dims) { nack(c, m, 'that image is not in this world'); return false }
    // a new background sets the scene to its size unless the GM gave one
    p.width ??= Math.max(100, dims.width)
    p.height ??= Math.max(100, dims.height)
  }
  const cols = Object.keys(p).filter((k) => k in SCENE_COLUMNS)
  if (!cols.length) return true
  if ('layers' in p) layerCache.delete(id)
  db.prepare(`UPDATE scenes SET ${cols.map((k) => `${SCENE_COLUMNS[k]} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...cols.map((k) => (typeof p[k] === 'boolean' ? (p[k] ? 1 : 0) : Array.isArray(p[k]) ? JSON.stringify(p[k]) : (p[k] as string | number))), now(), id)
  return true
}

function refuse(socket: import('node:stream').Duplex, status: string) {
  socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`)
  socket.destroy()
}

export function attachTable(server: HttpServer) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 })
  server.on('upgrade', (req, socket, head) => {
    const m = /^\/api\/table\/([^/]+)$/.exec((req.url ?? '').split('?')[0])
    if (!m) return
    const world = m[1]
    // an added table of the world is asked for with ?table=; without it, it is the world's own table
    const query = new URLSearchParams((req.url ?? '').split('?')[1] ?? '')
    const tableId = query.get('table')
    // a screen for the table (a TV where the group meets) only ever watches
    const screen = query.get('screen') === '1'
    const origin = req.headers.origin
    if (origin) {
      try { if (new URL(origin).host !== req.headers.host) return refuse(socket, '403 Forbidden') } catch { return refuse(socket, '403 Forbidden') }
    }
    const user = userFromCookieHeader(req.headers.cookie)
    if (!user) return refuse(socket, '401 Unauthorized')
    const role = worldRole(user, world)
    if (!role) return refuse(socket, '404 Not Found')
    if (tableId && !db.prepare('SELECT 1 FROM tables WHERE id = ? AND workspace_id = ?').get(tableId, world)) return refuse(socket, '404 Not Found')
    const key = tableKey(world, tableId)
    const settings = stateOf(key).settings
    // someone the GM banned cannot sit at the table (the GMs themselves cannot be banned)
    if (settings.banned.includes(user.id) && roleAt(user, role, settings, plays(key, user.id, role)) !== 'gm') return refuse(socket, '403 Forbidden')
    // a table whose seats are given out is only for those people and its GMs
    if (!mayTakeSeat(settings, user, role)) return refuse(socket, '403 Forbidden')
    wss.handleUpgrade(req, socket, head, (socket) => {
      const c: Conn = {
        socket, user, ws: key, wr: role, role: screen ? 'spectator' : roleAt(user, role, settings, plays(key, user.id, role)), scene: null, alive: true, screen,
        limit: makeLimiter(90, 180), queue: Promise.resolve(), sight: null, shown: new Set(),
      }
      conns.add(c)
      presenceChanged()
      sendSnapshot(c)
      announce(c.ws)
      socket.on('message', (raw: RawData) => {
        // chatty messages (cursor, ruler, drag) are dropped when a client floods; the rest are never dropped
        const text = raw.toString()
        let json: unknown
        try { json = JSON.parse(text) } catch { return socket.close(1003, 'bad message') }
        const r = clientMessage.safeParse(json)
        if (!r.success) return send(c, { t: 'nack', op: (json as { op?: string } | null)?.op ?? null, error: 'bad message' })
        if (!c.limit() && ['cursor', 'ruler', 'token.move'].includes(r.data.t)) return
        c.queue = c.queue.then(() => handle(c, r.data)).catch((e) => { console.error('table message failed:', r.data.t, e); nack(c, r.data, 'The table could not do that. Reload the page and try again.') })
      })
      socket.on('pong', () => { c.alive = true })
      socket.on('close', () => { conns.delete(c); if (!inWorld(c.ws).some((x) => x.user.id === c.user.id)) leaveCall(c.ws, c.user.id); presenceChanged(); announce(c.ws); if (!inWorld(c.ws).some((x) => x.user.id === c.user.id && x.scene === c.scene)) sameScene(c, () => true, { t: 'cursor.gone', user: c.user.id }) })
      socket.on('error', () => socket.terminate())
    })
  })

  const beat = setInterval(() => {
    for (const c of conns) {
      if (!c.alive) { c.socket.terminate(); continue }
      c.alive = false
      c.socket.ping()
    }
  }, 30_000)
  beat.unref()
}

/** After access changed: drop people who lost the world, and recompute who is a player, a spectator or a GM. */
export function revalidateTable(changedUsers?: string[]) {
  const worlds = new Set<string>()
  for (const c of [...conns]) {
    if (changedUsers && !changedUsers.includes(c.user.id)) continue
    const user = db.prepare('SELECT id, username, role FROM users WHERE id = ?').get(c.user.id) as AuthUser | undefined
    const role = user ? worldRole(user, W(c.ws)) : null
    if (!user || !role) { c.socket.close(CLOSE_DENIED, 'no access'); continue }
    const before = `${c.wr}:${c.role}`
    c.user = user
    c.wr = role
    c.role = roleOf(c, stateOf(c.ws).settings)
    // an admin changing someone else's access must not reset everyone's screen: only a table whose own role changed starts over
    if (`${c.wr}:${c.role}` === before) continue
    worlds.add(c.ws)
    sendSnapshot(c)
  }
  for (const ws of worlds) announce(ws)
  presenceChanged()
}

// ---------- players of characters ----------

/** The owners of a token linked to a page, with the people who play that page added. */
function withPlayers(owners: string[], pageId: string): string[] {
  const row = db.prepare('SELECT props FROM pages WHERE id = ?').get(pageId) as { props: string } | undefined
  return [...new Set([...owners, ...(row ? playersOf(row.props) : [])])]
}

/** A read-only member who was given a token (or lost their last one) sits at the table as a player (or a spectator) from now on. */
function ownersChanged(ws: string, before: string[], after: string[]) {
  const changed = [...before.filter((u) => !after.includes(u)), ...after.filter((u) => !before.includes(u))]
  if (changed.some((u) => allOf(ws).some((c) => c.user.id === u && c.wr === 'viewer'))) revalidateTable(changed)
}

// The people who play a page changed: the tokens of that character follow, and so does what those people may do.
contentHooks.playersChanged = (ws, pageId, before, after) => {
  const gone = before.filter((u) => !after.includes(u))
  for (const t of (db.prepare('SELECT * FROM tokens WHERE page_id = ? AND workspace_id = ?').all(pageId, W(ws)) as TokenDb[]).map(tokenJson)) {
    const owners = [...new Set([...t.owners.filter((u) => !gone.includes(u)), ...after])]
    if (owners.join() === t.owners.join()) continue
    db.prepare('UPDATE tokens SET owners = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(owners), now(), t.id)
    const k = keyOfScene(t.sceneId) ?? ws
    emitToken(k, t, tokenRow(t.id, k)!)
  }
  const changed = [...gone, ...after.filter((u) => !before.includes(u))]
  revalidateTable(changed)
  revalidateCollab(changed)
}

/**
 * Damage (positive) or healing (negative) to a character from outside the table (the party overview): temporary hit points go
 * first, healing stops at the maximum, and every token of the character shows the new hit points. Null when the page has no character sheet.
 */
export function pageHp(ws: string, pageId: string, damage: number) {
  const row = db.prepare('SELECT props FROM pages WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(pageId, ws) as { props: string } | undefined
  const props = parse<{ sheet?: { kind?: string; hp?: { max?: number; current?: number; temp?: number }; deathSaves?: unknown } }>(row?.props ?? '{}', {})
  const h = props.sheet?.hp
  if (props.sheet?.kind !== 'character' || !h || typeof h.max !== 'number') return null
  const cur = h.current ?? h.max, temp = h.temp ?? 0
  if (damage > 0) { const fromTemp = Math.min(temp, damage); h.temp = temp - fromTemp; h.current = Math.max(0, cur - (damage - fromTemp)) }
  else { h.current = Math.min(h.max, cur - damage); if (cur === 0 && h.current > 0) props.sheet.deathSaves = { ok: 0, fail: 0 } }
  db.prepare('UPDATE pages SET props = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(props), now(), pageId)
  publishWorld(ws, { k: 'refresh', area: 'pages', pageId })
  for (const t of (db.prepare('SELECT * FROM tokens WHERE page_id = ? AND workspace_id = ?').all(pageId, ws) as TokenDb[]).map(tokenJson)) {
    const k = keyOfScene(t.sceneId) ?? ws
    const data = { ...t.data, hp: { ...(t.data.hp as object | undefined), value: h.current, max: h.max, temp: h.temp ?? 0 } }
    db.prepare('UPDATE tokens SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(data), now(), t.id)
    emitToken(k, t, tokenRow(t.id, k)!)
  }
  return { current: h.current, max: h.max, temp: h.temp ?? 0 }
}

/** Who sits at a table right now, for the admin dashboard. */
/** The settings of a table, for the list of tables. */
export const tableSettings = (ws: string, table: string | null) => stateOf(tableKey(ws, table)).settings

export const tableSnapshot = () => [...conns].map((c) => ({ userId: c.user.id, username: c.user.username, worldId: W(c.ws), tableId: T(c.ws), role: c.role }))

/** An added table was renamed or removed: the people at it are told, or sent away. */
export function tableChanged(ws: string, tableId: string, gone: boolean) {
  const key = tableKey(ws, tableId)
  for (const c of [...conns]) if (c.ws === key && gone) c.socket.close(4004, 'table removed')
  for (const c of allOf(ws)) send(c, { t: 'tables' })
}

export function closeAllTable() {
  for (const c of conns) c.socket.close(1001, 'server stopping')
  conns.clear()
}

/** After a backup was restored the stored tables are different: send everyone fresh state. */
export function resetTable() {
  for (const c of conns) sendSnapshot(c)
}

// ---------- for plugins: pictures that fill an empty slot of the tabletop, announced to everyone at the table ----------

export const tableSlots = {
  /** Scenes with their background (empty when none) and exact size. */
  scenes: () => (db.prepare('SELECT s.id, s.workspace_id AS ws, s.name, s.folder, s.bg, s.width, s.height FROM scenes s JOIN workspaces w ON w.id = s.workspace_id WHERE w.deleted_at IS NULL ORDER BY s.created_at').all() as { id: string; ws: string; name: string; folder: string; bg: string; width: number; height: number }[]),
  tokens: () => (db.prepare('SELECT t.id, t.workspace_id AS ws, t.name, t.image FROM tokens t JOIN workspaces w ON w.id = t.workspace_id WHERE w.deleted_at IS NULL ORDER BY t.created_at').all() as { id: string; ws: string; name: string; image: string }[]),
  handouts: () => (db.prepare('SELECT h.id, h.workspace_id AS ws, h.title, h.image FROM handouts h JOIN workspaces w ON w.id = h.workspace_id WHERE w.deleted_at IS NULL ORDER BY h.created_at').all() as { id: string; ws: string; title: string; image: string }[]),
  setSceneBackground(id: string, url: string) {
    const k = keyOfScene(id)
    if (!k) return false
    db.prepare('UPDATE scenes SET bg = ?, updated_at = ? WHERE id = ?').run(url, now(), id)
    const scene = sceneRow(id, k)!
    for (const x of inWorld(k)) send(x, { t: 'scene', scene: sceneFor(x, scene) })
    return true
  },
  /** Gives the picture to every token of this name in the world that has none. Returns how many. */
  setTokenImages(ws: string, name: string, url: string) {
    const rows = db.prepare("SELECT id, scene_id FROM tokens WHERE workspace_id = ? AND image = '' AND lower(trim(name)) = ?").all(W(ws), name.trim().toLowerCase()) as { id: string; scene_id: string }[]
    for (const r of rows) {
      const k = keyOfScene(r.scene_id) ?? ws
      const before = tokenRow(r.id, k)!
      db.prepare('UPDATE tokens SET image = ?, updated_at = ? WHERE id = ?').run(url, now(), r.id)
      emitToken(k, before, tokenRow(r.id, k)!)
    }
    return rows.length
  },
  /** Tokens linked to the page that have no picture, or still the page's earlier token picture, get the new one. */
  setPageTokenImages(ws: string, pageId: string, url: string, before = '') {
    const rows = db.prepare("SELECT id, scene_id FROM tokens WHERE workspace_id = ? AND page_id = ? AND (image = '' OR image = ?)").all(W(ws), pageId, before) as { id: string; scene_id: string }[]
    for (const r of rows) {
      const k = keyOfScene(r.scene_id) ?? ws
      const old = tokenRow(r.id, k)!
      db.prepare('UPDATE tokens SET image = ?, updated_at = ? WHERE id = ?').run(url, now(), r.id)
      emitToken(k, old, tokenRow(r.id, k)!)
    }
    return rows.length
  },
  setHandoutImage(id: string, url: string) {
    const row = db.prepare('SELECT workspace_id AS ws FROM handouts WHERE id = ?').get(id) as { ws: string } | undefined
    if (!row) return false
    db.prepare('UPDATE handouts SET image = ?, updated_at = ? WHERE id = ?').run(url, now(), id)
    sendHandouts(row.ws)
    return true
  },
}
