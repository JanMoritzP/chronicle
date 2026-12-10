import { create } from 'zustand'
import type { GridSpec } from './grid'
import type { Light, Rect, Wall } from './fog'
import { bindCall, handleCall, handleRtc, setCallIdentity } from './call'
import { api } from '../api'
import type { TableInfo } from '../types'
import { Outbox } from './outbox'

// What the browser knows about the table. The server is the only writer: this store only ever holds what it was told.

export type TableRole = 'gm' | 'player' | 'spectator'
export interface Scene extends GridSpec { id: string; name: string; sort: number; bg: string; width: number; height: number; fog: boolean; darkness: number; /** light and darkness are worked out (old scenes: on when dark) */ lighting?: boolean; weather?: Weather; folder?: string; /** only the GM is sent the notes */ notes?: string; gridColor?: string; gridOpacity?: number; ambient?: string; /** named layers for props */ layers?: SceneLayer[] }
/** What falls or drifts over a scene: a storm adds lightning, fog rolls across in banks. */
export type Weather = 'none' | 'rain' | 'snow' | 'storm' | 'fog'
export interface SceneLayer { id: string; name: string; players: boolean; locked: boolean }
export interface Token {
  id: string; sceneId: string; name: string; x: number; y: number; size: number; rotation: number
  image: string; color: string; pageId: string | null; hidden: boolean; locked: boolean
  owners: string[]; z: number; data: Record<string, any>
}
/** A light the GM put on the map (with the light tool, the map editor or a map file): not a creature, only light. */
export const isLightSource = (t: Pick<Token, 'data'>) => t.data?.lightSource === true || t.data?.editorLight === true
export interface Settings {
  gms: string[]; assistants?: string[]; playersMoveOwn: boolean; playersCreateTokens: boolean; playersEditOwnStats: boolean; playersOpenDoors: boolean; playersDraw: boolean; playersPing: boolean; playersRuler: boolean; playersSummon?: boolean; wallsBlockMovement?: boolean; showCursors: boolean; sharedVision: boolean; spectatorsFog?: boolean; healthWords?: boolean; rememberMet?: boolean; rememberTime?: boolean; rememberPlaces?: boolean; byPost?: boolean
  /** at 0 hit points a token fades, goes under the living, and (a creature nobody plays) leaves the fight */
  downFade?: boolean; downUnder?: boolean; downOut?: boolean
  banned?: string[]; muted?: string[]
  /** who may sit at this table besides its GMs; everyone when empty */
  seats?: string[]
  /** the hour of the day at the table, and the scenes whose darkness follows it */
  hour?: number; daylight?: string[]
  /** seconds a turn in a fight should take (0: no timer) */
  turnTimer?: number
  /** Rules the table applies for the GM (all off by default). */
  automation: { damage: boolean; concentration: boolean; deathSaves: boolean; attacks: boolean }
}
export interface Who { id: string; username: string; role: string; /** runs the table as an assistant GM: not its rules, its people or deleting scenes */ assistant?: boolean }
export interface Cursor { user: string; name: string; x: number; y: number; at: number }
export interface Ruler { user: string; name: string; points: { x: number; y: number }[] }
/** `away`: the GM sent this person away (or banned them, or their access ended); no reconnecting until they sit down again */
export type Conn = 'connecting' | 'open' | 'closed' | 'away'
export type DrawKind = 'free' | 'line' | 'arrow' | 'polygon' | 'rect' | 'ellipse' | 'text' | 'cone' | 'beam' | 'blast' | 'cube'
export type TileLayer = 'bg' | 'overhead' | 'gm'
export interface Tile { flip?: boolean; layerId?: string | null; id: string; sceneId: string; image: string; x: number; y: number; w: number; h: number; rotation: number; layer: TileLayer; locked: boolean; hidden: boolean; z: number }
export interface Drawing { id: string; sceneId: string; userId: string; kind: DrawKind; points: { x: number; y: number }[]; color: string; width: number; fill: string; text: string; gmOnly: boolean; terrain?: boolean; /** the token a spell area moves with */ tokenId?: string }
export interface Handout { id: string; title: string; text: string; image: string; /** only the GM is told who can read it */ revealed?: 'all' | string[] }
export interface RollTable { id: string; name: string; secret: boolean; size: number; /** only the GM is sent the entries */ entries?: string }
export interface DeckCard { id: number; name: string; text: string }
export interface Deck { id: string; name: string; size: number; remaining: number; discard: DeckCard[]; hand: DeckCard[]; held: Record<string, number>; cardsText?: string }
/** One thing that happens in a region: when, what, and whether only the first time. */
export interface Behaviour { on: 'enter' | 'leave' | 'turn' | 'round' | 'down'; do: 'say' | 'handout' | 'play' | 'stop' | 'travel' | 'teleport' | 'damage' | 'condition' | 'light' | 'reveal'; arg: string; once: boolean; fired?: boolean }
/** A region (once a trigger): a circle round x, y (radius in cells) or an outline, what happens there, and what the place is like. Only the GM is sent these. */
export interface Trigger { id: string; name: string; scene: string | null; x: number; y: number; radius: number; shape: { x: number; y: number }[] | null; behaviours: Behaviour[]; terrain: boolean; noWeather: boolean; event: Behaviour['on']; action: Behaviour['do']; arg: string; once: boolean; fired: boolean }
/** An area of a region as everyone's screen is sent it: difficult terrain, or a place with no weather. */
export interface RegionArea { kind: string; points: { x: number; y: number }[] }
/** What a cue does when played: the hour, the sound stopped, the scene, tracks started, tokens shown and hidden, a handout, words. */
export interface CueSteps { hour?: number | null; stopOthers?: boolean; scene?: string | null; play?: string[]; show?: string[]; hide?: string[]; handout?: string | null; say?: string }
export interface Downtime { id: string; user: string; name: string; text: string; outcome: string; done: boolean; at: number; updated: number }
export interface Cue { id: string; name: string; steps: CueSteps }
export interface Track { id: string; name: string; url: string; loop: boolean; /** starts when this scene is shown to the table */ scene?: string | null; /** how loud it plays for everyone, 0 to 1 */ volume?: number; /** a sound of the board: heard once on a click */ board?: boolean }
/** goesTo: the scene the pin leads to, told only to the GM */
export interface Pin { id: string; x: number; y: number; label: string; pageId: string | null; gmOnly: boolean; goesTo?: string | null }
export interface Combatant { id: string; tokenId: string | null; name: string; init: number | null; hidden: boolean; done: boolean; reaction?: boolean; actions?: number; moved?: number; legendary?: number; note?: string; tie?: number; legendaryMax?: number; surprised?: boolean; ready?: string; recharge?: { name: string; min: number; spent: boolean }[] }
/** turnAt: when the turn now played began, in this browser's clock */
export interface Combat { active: boolean; round: number; turn: string | null; list: Combatant[]; turnAt?: number }
/** The server's time of a turn's start in this browser's clock, as the two clocks may differ. */
const localTurn = (c: Combat, serverNow?: number): Combat => (c?.turnAt && serverNow ? { ...c, turnAt: Date.now() - (serverNow - c.turnAt) } : c)
export const NO_COMBAT: Combat = { active: false, round: 0, turn: null, list: [] }
export interface Die { v: number; dropped?: boolean; extra?: boolean; rerolled?: boolean; hit?: boolean; miss?: boolean }
export type RollTerm = { kind: 'num'; sign: 1 | -1; value: number } | { kind: 'dice'; sign: 1 | -1; count: number; sides: number; dice: Die[]; subtotal: number; text: string; successes?: boolean } | { kind: 'op'; text: string }
export interface RollJson { expr: string; label: string; total: number; terms: RollTerm[]; crit: 'hit' | 'miss' | null; dc?: number; degree?: 'critical success' | 'success' | 'failure' | 'critical failure' }
export type InlinePart = { t: 'text'; text: string } | { t: 'roll'; roll: RollJson }
export type ChatPart = InlinePart | { t: 'card'; title: string; rows: { label: string; parts: InlinePart[] }[] }
export interface ChatMsg { id: string; ts: number; userId: string; name: string; kind: 'say' | 'roll' | 'gmroll' | 'blindroll' | 'emote' | 'whisper' | 'ooc'; to: string[]; parts: ChatPart[] }

export const DEFAULT_SETTINGS: Settings = { gms: [], assistants: [], playersMoveOwn: true, playersCreateTokens: false, playersEditOwnStats: true, playersOpenDoors: false, playersDraw: true, playersPing: true, playersRuler: true, playersSummon: true, wallsBlockMovement: true, showCursors: true, sharedVision: false, spectatorsFog: true, healthWords: false, downFade: true, downUnder: true, downOut: false, rememberMet: true, rememberTime: true, rememberPlaces: true, byPost: false, automation: { damage: false, concentration: false, deathSaves: false, attacks: false } }

interface TableState {
  conn: Conn
  /** chat and moves done while the connection was down, waiting to be sent */
  waiting: number
  you: Who | null
  role: TableRole
  settings: Settings
  scenes: Scene[]
  active: string | null
  sceneId: string | null
  tokens: Token[]
  /** who is here; for the GM also the scene each is looking at */
  online: { id: string; username: string; role: TableRole; scene?: string | null }[]
  members: Who[]
  selected: string[]
  cursors: Record<string, Cursor>
  rulers: Record<string, Ruler>
  /** the tokens each person on this scene has targeted, by user id */
  targets: Record<string, string[]>
  /** how many of the GM's own edits can be taken back and made again; at: when the last new edit was made */
  undo: { undo: number; redo: number; at: number }
  chat: ChatMsg[]
  /** whether there is older chat to load */
  chatMore: boolean
  /** a search through the chat: what was looked for and what holds it */
  chatFound: { q: string; msgs: ChatMsg[]; more: boolean } | null
  unread: number
  combat: Combat
  drawings: Drawing[]
  tiles: Tile[]
  selectedTile: string | null
  /** the drawing or pin being edited in the panel */
  selectedDrawing: string | null
  selectedPin: string | null
  walls: Wall[]
  /** areas the GM showed the players */
  reveals: Rect[]
  pins: Pin[]
  /** a ready check in progress: who answered, and how */
  ready: { answers: Record<string, boolean> } | null
  /** creatures that could hit someone who just walked away from them */
  /** layers the person hid on their own screen (not for anyone else) */
  hiddenLayers: string[]
  threats: { from: string; fromName: string; target: string; targetName: string }[]
  lights: Light[]
  /** The explored area of this scene for this person, as a PNG in base64 */
  fog: string | null
  /** areas whose explored fog the GM put back since this person's screen last saved what they explored */
  forgets: Rect[]
  handouts: Handout[]
  rolltables: RollTable[]
  decks: Deck[]
  /** fade: seconds the tracks that started or stopped with the last change take to come in or go out */
  jukebox: { tracks: Track[]; playing: string[]; fade?: number }
  /** the last sound of the board the GM played, for everyone to hear once */
  sound: { url: string; volume: number; n: number } | null
  /** only the GM is sent these */
  triggers: Trigger[]
  /** someone the GM speaks as, shown large to the others for a while */
  speaker: { name: string; portrait: string; at: number } | null
  /** for the GM: how the page of the one they speak as says to play them */
  speaking: { name: string; pageId: string; title: string; portrait: string; notes: { heading: string; text: string }[] } | null
  /** the GM's cue sheet, and the cue played last */
  cues: { cues: Cue[]; at: string | null }
  /** what the characters do between sessions: your own, or all of them for a GM */
  downtime: Downtime[]
  /** the outlines of difficult terrain and of places with no weather on this scene, from its regions */
  regions: { terrain: RegionArea[]; quiet: RegionArea[] }
  /** the handout open on this person's screen */
  shown: Handout | null
  error: string
  /** which table of the world this is: null for the world's own */
  tableId: string | null
  /** the world's tables, for switching between them */
  tables: TableInfo[]
}

export const useTable = create<TableState>(() => ({
  conn: 'closed', waiting: 0, you: null, role: 'spectator', settings: DEFAULT_SETTINGS, scenes: [], active: null, sceneId: null, tokens: [], online: [], members: [],
  selected: [], cursors: {}, rulers: {}, targets: {}, undo: { undo: 0, redo: 0, at: 0 }, chat: [], chatMore: false, chatFound: null, unread: 0, combat: NO_COMBAT, drawings: [], tiles: [], selectedTile: null, selectedDrawing: null, selectedPin: null, walls: [], reveals: [], pins: [], ready: null, hiddenLayers: [], threats: [], lights: [], fog: null, forgets: [], handouts: [], rolltables: [], decks: [], jukebox: { tracks: [], playing: [] }, sound: null, triggers: [], cues: { cues: [], at: null }, downtime: [], speaker: null, speaking: null, regions: { terrain: [], quiet: [] }, shown: null, error: '', tableId: null, tables: [],
}))

type Listener = (m: any) => void
const listeners = new Set<Listener>()
/** Short-lived things (pings) are not state; the scene view subscribes to them. */
export const onTableMessage = (fn: Listener) => { listeners.add(fn); return () => { listeners.delete(fn) } }

const set = useTable.setState
const upsert = <T extends { id: string }>(list: T[], item: T) => list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item]

/** Applies one message from the server to the store. Exported so the rules can be tested without a socket. */
export function applyMessage(m: any) {
  switch (m.t) {
    case 'snapshot':
      // after a reconnect the same scene comes back: what the person had selected stays selected
      set((s) => ({
        you: m.you, role: m.you.role, settings: { ...DEFAULT_SETTINGS, ...m.settings }, scenes: m.scenes, active: m.active, sceneId: m.sceneId,
        handouts: m.handouts ?? [], rolltables: m.rolltables ?? [], decks: m.decks ?? [], jukebox: m.jukebox ?? { tracks: [], playing: [] }, ready: m.ready ?? null, triggers: m.triggers ?? [], cues: m.cueSheet ?? { cues: [], at: null }, downtime: m.downtime ?? [], tokens: m.tokens, online: m.online, members: m.members ?? [], chat: m.chat ?? [], chatMore: !!m.chatMore, chatFound: null, unread: 0, combat: m.combat ? localTurn(m.combat, m.now) : NO_COMBAT, drawings: m.drawings ?? [], tiles: m.tiles ?? [], selectedTile: m.sceneId === s.sceneId && (m.tiles ?? []).some((t: Tile) => t.id === s.selectedTile) ? s.selectedTile : null, walls: m.walls ?? [], lights: m.lights ?? [], fog: m.fog ?? null, forgets: m.forgets ?? [], regions: m.regions ?? { terrain: [], quiet: [] },
        selected: m.sceneId === s.sceneId ? s.selected.filter((id) => m.tokens.some((t: Token) => t.id === id)) : [], cursors: {}, rulers: {}, targets: {},
      }))
      break
    case 'view': set({ sceneId: m.sceneId, tokens: m.tokens, walls: m.walls ?? [], reveals: m.reveals ?? [], pins: m.pins ?? [], lights: m.lights ?? [], drawings: m.drawings ?? [], tiles: m.tiles ?? [], selectedTile: null, selectedDrawing: null, selectedPin: null, fog: m.fog ?? null, forgets: m.forgets ?? [], regions: m.regions ?? { terrain: [], quiet: [] }, selected: [], cursors: {}, rulers: {}, targets: {} }); break
    case 'tiles': set((s) => (m.sceneId === s.sceneId ? { tiles: m.tiles, selectedTile: m.tiles.some((t: Tile) => t.id === s.selectedTile) ? s.selectedTile : null } : {})); break
    case 'draw': set((s) => (m.drawing.sceneId === s.sceneId ? { drawings: upsert(s.drawings, m.drawing) } : {})); break
    case 'draw.remove': set((s) => ({ drawings: s.drawings.filter((d) => !m.ids.includes(d.id)) })); break
    case 'draw.cleared': set((s) => (m.sceneId === s.sceneId ? { drawings: [] } : {})); break
    case 'combat': set({ combat: localTurn(m.combat, m.now) }); break
    case 'ready': set({ ready: m.check }); break
    case 'call': setCallIdentity(useTable.getState().you?.id ?? ''); handleCall(m.members, m.ice ?? []); break
    case 'rtc': void handleRtc(m.from, m.data); break
    case 'threat': set((s) => ({ threats: [...s.threats.filter((t) => !(t.from === m.from && t.target === m.target)), { from: m.from, fromName: m.fromName, target: m.target, targetName: m.targetName }].slice(-6) })); break
    case 'pins': set((s) => (m.sceneId === s.sceneId ? { pins: m.pins } : {})); break
    case 'reveals': set((s) => (m.sceneId === s.sceneId ? { reveals: m.reveals } : {})); break
    case 'walls': set((s) => (m.sceneId === s.sceneId ? { walls: m.walls } : {})); break
    case 'lights': set((s) => (m.sceneId === s.sceneId ? { lights: m.lights } : {})); break
    case 'fog.reset': set((s) => (m.sceneId === s.sceneId ? { fog: null, forgets: [] } : {})); break
    case 'scenes': set({ scenes: m.scenes }); break
    case 'scene': set((s) => ({ scenes: upsert(s.scenes, m.scene).sort((a, b) => a.sort - b.sort), ...(m.active ? { active: m.active } : {}) })); break
    case 'scene.remove': set((s) => ({ scenes: s.scenes.filter((x) => x.id !== m.id), active: m.active })); break
    case 'active': set({ active: m.id }); break
    case 'token':
      set((s) => (m.token.sceneId === s.sceneId ? { tokens: upsert(s.tokens, m.token).sort((a, b) => a.z - b.z) } : {}))
      break
    case 'token.remove': set((s) => ({ tokens: s.tokens.filter((t) => !m.ids.includes(t.id)), selected: s.selected.filter((i) => !m.ids.includes(i)) })); break
    case 'settings': set((s) => ({ settings: { ...DEFAULT_SETTINGS, ...m.settings }, ...(m.you ? { you: m.you, role: m.you.role } : {}), tokens: s.tokens })); break
    case 'online': set({ online: m.users }); break
    case 'cursor': set((s) => ({ cursors: { ...s.cursors, [m.user]: { user: m.user, name: m.name, x: m.x, y: m.y, at: Date.now() } } })); break
    case 'cursor.gone': set((s) => { const { [m.user]: _c, ...cursors } = s.cursors; const { [m.user]: _r, ...rulers } = s.rulers; const { [m.user]: _t, ...targets } = s.targets; return { cursors, rulers, targets } }); break
    case 'undo.state': set((s) => ({ undo: { undo: m.undo, redo: m.redo, at: m.fresh ? Date.now() : s.undo.at } })); break
    case 'targets': set((s) => { const { [m.user]: _t, ...rest } = s.targets; return { targets: m.ids.length ? { ...rest, [m.user]: m.ids } : rest } }); break
    case 'ruler': set((s) => {
      const { [m.user]: _gone, ...rest } = s.rulers
      return { rulers: m.points ? { ...rest, [m.user]: { user: m.user, name: m.name, points: m.points } } : rest }
    }); break
    case 'chat.page': set((s) => {
      if (m.q) return { chatFound: { q: m.q, msgs: m.before && s.chatFound?.q === m.q ? [...m.msgs, ...(s.chatFound?.msgs ?? [])] : m.msgs, more: m.more } }
      const have = new Set(s.chat.map((x) => x.id))
      return { chat: [...m.msgs.filter((x: ChatMsg) => !have.has(x.id)), ...s.chat], chatMore: m.more }
    }); break
    case 'chat.msg': set((s) => ({ chat: [...s.chat.slice(-1999), m.msg], unread: m.msg.userId === s.you?.id ? s.unread : s.unread + 1 })); break
    case 'chat.remove': set((s) => ({ chat: s.chat.filter((x) => x.id !== m.id), chatFound: s.chatFound && { ...s.chatFound, msgs: s.chatFound.msgs.filter((x) => x.id !== m.id) } })); break
    case 'handouts': set((s) => ({ handouts: m.handouts, shown: s.shown && m.handouts.some((h: Handout) => h.id === s.shown!.id) ? m.handouts.find((h: Handout) => h.id === s.shown!.id) : null })); break
    case 'rolltables': set({ rolltables: m.tables }); break
    case 'decks': set({ decks: m.decks }); break
    case 'triggers': set({ triggers: m.triggers }); break
    case 'cues': set({ cues: { cues: m.cues ?? [], at: m.at ?? null } }); break
    case 'downtime': set({ downtime: m.list ?? [] }); break
    case 'speaker': set({ speaker: { name: m.name, portrait: m.portrait, at: Date.now() } }); break
    case 'speaking': set({ speaking: { name: m.name, pageId: m.pageId, title: m.title, portrait: m.portrait ?? '', notes: m.notes ?? [] } }); break
    case 'regions': set((s) => (m.sceneId === s.sceneId ? { regions: { terrain: m.terrain, quiet: m.quiet } } : {})); break
    case 'jukebox': set({ jukebox: { tracks: m.tracks, playing: m.playing, fade: m.fade ?? 0 } }); break
    case 'sound': set((s) => ({ sound: { url: m.url, volume: m.volume ?? 1, n: (s.sound?.n ?? 0) + 1 } })); break
    case 'handout.show': set({ shown: m.handout }); break
    case 'nack': set({ error: m.error }); break
    case 'tables': void loadTables(); break
  }
  for (const l of listeners) l(m)
}

// ---------- connection ----------

/** the server closes with this when someone may not stay: sent away, banned, or no access to the world any more */
const CLOSE_DENIED = 4003
let socket: WebSocket | null = null
let wanted: string | null = null
let wantedTable: string | null = null
/** this browser is a screen for a table that meets in person: it only watches what the party sees */
let wantedScreen = false
/** Is this browser a screen for the table (it always shows what the party sees)? */
export const isScreen = () => wantedScreen
let retry = 0
let timer: number | undefined
let opSeq = 0
const outbox = new Outbox()

function open() {
  if (!wanted) return
  set({ conn: 'connecting' })
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/table/${wanted}?${new URLSearchParams({ ...(wantedTable ? { table: wantedTable } : {}), ...(wantedScreen ? { screen: '1' } : {}) })}`
  const s = new WebSocket(url)
  socket = s
  s.onopen = () => { retry = 0; set({ conn: 'open', error: '' }) }
  s.onmessage = (e) => {
    let m: { t?: string } | null = null
    try { m = JSON.parse(e.data); applyMessage(m) } catch { /* a broken frame is dropped */ }
    // back at the table: what was done while away goes out, on top of the fresh snapshot
    if (m?.t === 'snapshot' && outbox.size) {
      for (const w of outbox.take()) s.send(JSON.stringify({ ...w, op: `o${++opSeq}` }))
      set({ waiting: 0 })
    }
  }
  s.onclose = (e) => {
    if (socket !== s) return
    socket = null
    // the GM sent this person away or banned them, or they lost the world: stay away until they open the table again
    if (e.code === CLOSE_DENIED) {
      clearTimeout(timer)
      set({ conn: 'away', online: [], error: e.reason === 'sent away' ? 'The GM sent you away from the table.' : e.reason === 'banned' ? 'The GM banned you from this table.' : 'You can no longer open this table.' })
      return
    }
    set({ conn: 'closed' })
    // the table was taken away, its seats are for others now, or it cannot be opened: sit at another table of the world
    const now = e.code === 4004 || e.code === 4005
    if (wanted && (now || retry > 1)) {
      const ws = wanted, table = wantedTable
      void api.tables(ws).then((list) => {
        if (wanted !== ws || wantedTable !== table) return
        if (list.find((t) => t.id === table)?.open) { if (now) open(); return }
        clearTimeout(timer)
        const other = list.find((t) => t.open && t.id !== table)
        if (other) joinTable(ws, other.id)
        else set({ error: 'There is no seat for you at any table of this world. Ask the GM for one.' })
      }).catch(() => { if (now) open() })
      if (now) return
    }
    if (wanted) { timer = window.setTimeout(open, Math.min(8000, 400 * 2 ** retry++)) }
  }
  s.onerror = () => s.close()
}

const tableKey = (ws: string) => `tt-table:${ws}`
/** The table this browser last sat at in a world. */
export const rememberedTable = (ws: string): string | null => { try { return localStorage.getItem(tableKey(ws)) || null } catch { return null } }
export function rememberTable(ws: string, table: string | null) { try { if (table) localStorage.setItem(tableKey(ws), table); else localStorage.removeItem(tableKey(ws)) } catch { /* private window */ } }

/** The world's tables, asked again whenever one is added, renamed or removed. */
export async function loadTables() {
  const ws = wanted
  if (!ws) return
  try {
    const tables = await api.tables(ws)
    if (wanted === ws) set({ tables })
  } catch { /* the list stays as it was */ }
}

/**
 * Sits at a table of a world until `leaveTable` is called; reconnects by itself and starts over from a fresh snapshot.
 * Without a table it is the one this browser last sat at in that world, else the world's own.
 */
export function joinTable(ws: string, table: string | null = rememberedTable(ws), screen = false) {
  if (wanted === ws && wantedTable === table && wantedScreen === screen && socket) return
  leaveTable()
  wanted = ws
  wantedTable = table
  wantedScreen = screen
  if (!screen) rememberTable(ws, table)
  set({ tableId: table })
  open()
  void loadTables()
}

export function leaveTable() {
  outbox.clear()
  wanted = null
  wantedTable = null
  wantedScreen = false
  clearTimeout(timer)
  const s = socket
  socket = null
  s?.close()
  set({ conn: 'closed', waiting: 0, you: null, role: 'spectator', scenes: [], tokens: [], sceneId: null, active: null, selected: [], cursors: {}, rulers: {}, targets: {}, online: [], members: [], chat: [], chatMore: false, chatFound: null, unread: 0, combat: NO_COMBAT, drawings: [], tiles: [], selectedTile: null, walls: [], reveals: [], pins: [], lights: [], fog: null, forgets: [], handouts: [], rolltables: [], decks: [], jukebox: { tracks: [], playing: [] }, triggers: [], cues: { cues: [], at: null }, downtime: [], speaker: null, speaking: null, shown: null, error: '', tables: [] })
}

/** Sends a message; an operation id comes back with a refusal so the cause can be shown. */
export function sendTable(m: Record<string, unknown>) {
  if (socket?.readyState !== WebSocket.OPEN) {
    // chat and one's own moves wait for the connection while the table is trying to come back
    const st = useTable.getState()
    if (wanted && st.conn !== 'away' && st.role !== 'spectator' && st.you && outbox.add(m)) { set({ waiting: outbox.size }); return true }
    return false
  }
  socket.send(JSON.stringify({ ...m, op: `o${++opSeq}` }))
  return true
}

bindCall(sendTable)

/** Targets these tokens, or stops targeting them when all of them already are; with clear, stops targeting anything. */
export function toggleTargets(ids: string[], clear = false) {
  const st = useTable.getState()
  const me = st.you?.id
  if (!me) return
  const cur = st.targets[me] ?? []
  const allOn = ids.length > 0 && ids.every((id) => cur.includes(id))
  const next = clear ? [] : allOn ? cur.filter((id) => !ids.includes(id)) : [...new Set([...cur, ...ids])].slice(-20)
  sendTable({ t: 'target', ids: next })
}

/** Runs the table with every right (not as an assistant GM). */
export const useFullGm = () => useTable((s) => s.role === 'gm' && !s.you?.assistant)
