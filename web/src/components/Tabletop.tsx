import { Color } from 'pixi.js'
import { BrickWall, ChevronRight, CloudFog, Dices, Eraser, Eye, EyeOff, Focus, Lightbulb, Lock, LockOpen, Map as MapIcon, MapPin, Maximize, MessageSquare, Minus, MousePointer2, PanelRightClose, PanelRightOpen, Pencil, Plus, Ruler, RotateCw, ScanEye, ScrollText, Settings2, Skull, SquareDashed, Sun, SunDim, Swords, Trash2, UserPlus, ArrowUpToLine, ArrowDownToLine, Grid3x3, Images, ExternalLink, UserRound, Users, Ellipsis, Crosshair, X, Undo2, Redo2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { useNarrow } from '../lib/useNarrow'
import { speedNow } from '../lib/systems'
import { alertDialog, askText, confirmDialog } from '../lib/dialog'
import { colorFor } from '../lib/collab'
import { useStore } from '../store'
import { featureOn, useFeature } from '../lib/useFeature'
import { TableEngine, type FogShape, type Tool } from '../tabletop/engine'
import { snap } from '../tabletop/grid'
import { useFullGm, isLightSource, isScreen, joinTable, leaveTable, loadTables, onTableMessage, sendTable, toggleTargets, useTable, type DrawKind, type Scene, type Token, type Trigger } from '../tabletop/state'
import { pickBackground, pickImage, uploadImage, videoSize } from '../tabletop/upload'
import { exportUvtt, importUvtt } from '../tabletop/uvttFiles'
import { EncounterPanel } from './TableEncounters'
import { shownTiles, shownTokens, TilePanel, TilesSection, TokenLayer } from './TableTiles'
import { HandoutViewer, HandoutsPanel } from './TableHandouts'
import { AudioPlayer } from './TableAudio'
import { TriggersSection } from './TableTriggers'
import { RoomKey } from './TableRooms'
import { CueSheet } from './TableCues'
import { SpeakerCard, SpeakingNotes } from './TableSpeaker'
import { PreloadNext, SceneStrip } from './TableScenes'
import { SummonFields } from './TableSummon'
import { FoundPages } from './FoundPages'
import { LibraryCreatures } from './TableLibrary'
import { PopOut } from './PopOut'
import { importToWorld } from './Library'
import { MapEditor } from './MapEditor'
import { AssetLibrary } from './AssetLibrary'
import { Hotbar, runSlot, saveMessageAsMacro, slotOfKey } from './TableMacros'
import { partOfDay } from '../lib/daylight'
import { loadPerf, savePerf, statsText, type Perf } from '../lib/tableperf'
import { bind, DEFAULT_KEYS, KEY_ACTIONS, loadKeys, pressed, saveKeys, type KeyAction } from '../lib/tablekeys'
import { PinDialog } from './PinDialog'
import { ReadyBanner } from './ReadyBanner'
import { ThreatBanner } from './ThreatBanner'
import { DiceTray } from './DiceTray'
import { CallPanel } from './CallPanel'

// Voice and video at the table are on ice for now (see ROADMAP "Voice and video"): the code stays, the buttons are hidden.
const CALLS = false
import { Replay } from './Replay'
import { TokenActions, TokenBars, TokenLook } from './TokenLook'
import { TablesAndDecks } from './TableDecks'
import { Downtime } from './TableDowntime'
import { askForSystemNotices } from '../lib/notices'
import { openRoadScene, takeRoadScene } from '../tabletop/roadScene'
import { AREA_PRESETS, LIGHT_PRESETS, LightSourcePanel, SceneLights } from './TableLight'
import { ChatPanel, CombatPanel, TurnTimer, LinkPage, PagePicture, SightLight, TokenSheet, TokenStats } from './TableParts'
import { Select } from './Select'
import { MoodSelect } from './WorldLook'
import { blockedPath } from '../tabletop/movement'
import { HpBar } from './HpBar'
import { nextName } from '../lib/tokenNames'
import { DrawingPanel, PinPanel, drawingTitle } from './TableEdits'
import { TokenMenu } from './TokenMenu'
import { TokenHover } from './TokenHover'
import { alignedGrid } from '../tabletop/grid'
import { chime, titleNotice, turnIsMine } from '../lib/turnNotice'
import { addHours, useWorldClock } from './WorldClock'
import { formatDate } from '../lib/calendar'

const WALL_HINTS = {
  wall: 'Stops sight, light and tokens',
  door: 'Click it to open or close it; Ctrl-click locks it',
  secret: 'A door that looks like a wall to the players until it is opened',
  window: 'Sight and light pass, tokens do not',
  oneway: 'Seen through from the side its arrow points to only',
  terrain: 'A hill or hedge: seen past once, but two of them in a row block the view. Tokens walk over it.',
} as const

// shapes that can be marked as difficult terrain: areas, not lines
const TERRAIN_KINDS = new Set<DrawKind>(['rect', 'ellipse', 'polygon'])
/** The regions drawn on a scene for the GM: those that have a place there (an outline, a circle someone walks into, terrain or quiet weather). */
const regionsOn = (list: Trigger[], sceneId: string | null) => list
  .filter((t) => (!t.scene || t.scene === sceneId) && (t.shape || t.terrain || t.noWeather || t.behaviours.some((b) => b.on === 'enter' || b.on === 'leave' || b.on === 'turn')))
  .map((t) => ({ x: t.x, y: t.y, radius: t.radius, shape: t.shape, terrain: t.terrain, quiet: t.noWeather, fired: t.behaviours.length > 0 && t.behaviours.every((b) => b.once && b.fired) }))
/** The panels that can be opened in a window of their own. */
const POPPABLE = ['token', 'chat', 'combat', 'handouts', 'games'] as const as readonly string[]
const PALETTE = ['#c0392b', '#2e86c1', '#27ae60', '#d68910', '#8e44ad', '#16a085', '#7f8c8d', '#d35400']
const colorNum = (id: string) => new Color(colorFor(id)).toNumber()


/** The table; `screen` makes it a screen for a group that meets in person (a TV): the party's view of the map, no controls. */
export function TableView({ screen }: { screen?: { table: string | null } } = {}) {
  const wsId = useStore((s) => s.wsId)
  const conn = useTable((s) => s.conn)
  const waiting = useTable((s) => s.waiting)
  const role = useTable((s) => s.role)
  const scenes = useTable((s) => s.scenes)
  const active = useTable((s) => s.active)
  const sceneId = useTable((s) => s.sceneId)
  const error = useTable((s) => s.error)
  const [tool, setTool] = useState<Tool>('select')
  const [panel, setPanel] = useState<'token' | 'scene' | 'table' | 'chat' | 'combat' | 'encounters' | 'handouts' | 'games'>('token')
  /** panels open in windows of their own */
  const [popped, setPopped] = useState<(typeof panel)[]>([])
  const combat = useTable((s) => s.combat)
  const unread = useTable((s) => s.unread)
  const narrow = useNarrow()
  // parts of the table a GM turned off for the world
  const on = { combat: useFeature('combat'), encounters: useFeature('encounters'), handouts: useFeature('handouts'), games: useFeature('decks') }
  const [panelOpen, setPanelOpen] = useState(() => !window.matchMedia('(max-width: 900px)').matches)
  useEffect(() => { setPanelOpen(!narrow) }, [narrow])
  // an encounter met while travelling on the world map opens as a scene once the GM is here
  const you = useTable((s) => s.you)
  useEffect(() => { if (screen || !wsId || role !== 'gm' || !you) return; const r = takeRoadScene(wsId); if (r) openRoadScene(r) }, [wsId, role, you, screen])
  const host = useRef<HTMLDivElement>(null)
  const styleRef = useRef({ color: '#ff5252', width: 4 })
  const gmOnlyRef = useRef(false)
  const tempRef = useRef(false)
  const terrainRef = useRef(false)
  // your own drawings on this table, newest last, so Ctrl+Z can take them back
  const myDrawings = useRef<string[]>([])
  useEffect(() => {
    const seen = new Set<string>()
    return onTableMessage((m) => {
      if (m.t === 'draw' && m.drawing.userId === useTable.getState().you?.id && !seen.has(m.drawing.id)) {
        seen.add(m.drawing.id)
        myDrawings.current.push(m.drawing.id)
        if (myDrawings.current.length > 50) myDrawings.current.shift()
      } else if (m.t === 'draw.remove') myDrawings.current = myDrawings.current.filter((id) => !m.ids.includes(id))
    })
  }, [])
  const [pinAt, setPinAt] = useState<{ x: number; y: number } | null>(null)
  const [tokenMenu, setTokenMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null)
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const lastMoveAt = useRef(0)
  const undoState = useTable((s) => s.undo)
  const undoLast = () => {
    const u = useTable.getState().undo
    const moveIsNewer = lastMoveAt.current > u.at && !!engine.current?.canUndoMove()
    if (useTable.getState().role === 'gm' && u.undo > 0 && !moveIsNewer) sendTable({ t: 'undo' })
    else engine.current?.undoMove()
  }
  const engine = useRef<TableEngine | null>(null)
  const scene = scenes.find((s) => s.id === sceneId) ?? null
  const gm = role === 'gm'
  const canAdd = useTable((s) => s.role === 'gm' || (s.role === 'player' && s.settings.playersCreateTokens))

  useEffect(() => {
    if (!wsId) return
    if (screen) joinTable(wsId, screen.table, true)
    else joinTable(wsId)
    return () => leaveTable()
  }, [wsId, screen?.table])

  // the picture
  useEffect(() => {
    const el = host.current
    if (!el) return
    const e = new TableEngine(el, {
      canMove: (t) => {
        const st = useTable.getState()
        return st.role === 'gm' || (st.role === 'player' && st.settings.playersMoveOwn && !t.locked && !!st.you && t.owners.includes(st.you.id))
      },
      moveLeft: (t) => {
        const st = useTable.getState()
        const base = t.data?.speed
        if (typeof base !== 'number' || base <= 0) return null
        // exhaustion, grappled, restrained and slowed take their part off
        const system = useStore.getState().workspaces.find((w) => w.id === useStore.getState().wsId)?.settings?.system ?? '5e'
        const speed = speedNow(base, t.data?.conditions as string[] | undefined, t.data?.effects as { name?: string }[] | undefined, system)
        const turn = st.combat.active ? st.combat.list.find((x) => x.id === st.combat.turn) : undefined
        // in combat, what the token has already walked this turn is taken off, but only on its own turn
        return Math.max(0, speed - (turn && turn.tokenId === t.id ? turn.moved ?? 0 : 0))
      },
      onMove: (moves) => { lastMoveAt.current = Date.now(); sendTable({ t: 'token.move', moves }) },
      onSelect: (ids) => { useTable.setState(ids.length ? { selected: ids, selectedTile: null } : { selected: ids }); if (ids.length) setPanel('token') },
      onPing: (p) => { sendTable({ t: 'ping', x: p.x, y: p.y }) },
      onCursor: (p) => { sendTable({ t: 'cursor', x: p.x, y: p.y }) },
      onRuler: (points) => { sendTable({ t: 'ruler', points }) },
      onWallAdd: (walls) => { const id = useTable.getState().sceneId; const top = wallTop.current; if (id) sendTable({ t: 'wall.add', sceneId: id, walls: top > 0 ? walls.map((w) => ({ ...w, top })) : walls }) },
      onWallErase: (id) => { sendTable({ t: 'wall.delete', ids: [id] }) },
      onDoorLock: (id, locked) => { sendTable({ t: 'door.lock', id, locked }) },
      onReveal: (r) => { const id = useTable.getState().sceneId; if (id) sendTable({ t: 'fog.reveal', sceneId: id, x: r.x, y: r.y, w: Math.max(5, r.w), h: Math.max(5, r.h), ...(r.shape ? { shape: r.shape } : {}) }) },
      onForget: (r) => { const id = useTable.getState().sceneId; if (id) sendTable({ t: 'fog.forget', sceneId: id, x: r.x, y: r.y, w: Math.max(5, r.w), h: Math.max(5, r.h), ...(r.shape ? { shape: r.shape } : {}) }) },
      onNotice: (text) => { void alertDialog(text) },
      onUnreveal: (id) => { sendTable({ t: 'fog.unreveal', id }) },
      onWallSelect: (ids, at) => setWallPick({ ids, at }),
      onWallMove: (updates) => { for (const u of updates) sendTable({ t: 'wall.update', id: u.id, patch: u.patch }) },
      onDoor: (id) => { sendTable({ t: 'door.toggle', id }) },
      onDraw: (d) => { const id = useTable.getState().sceneId; if (id && d.points.length) sendTable({ t: 'draw.add', sceneId: id, kind: d.kind, points: d.points, color: d.color, width: d.width, ...(d.fill ? { fill: d.fill } : {}), gmOnly: gmOnlyRef.current && useTable.getState().role === 'gm', ...(tempRef.current ? { temp: true } : {}), ...(terrainRef.current && useTable.getState().role === 'gm' && TERRAIN_KINDS.has(d.kind) ? { terrain: true } : {}) }) },
      onDrawMove: (id, dx, dy) => { sendTable({ t: 'draw.move', id, dx, dy }) },
      onPull: (p) => { const v = engine.current?.getView(); if (v) sendTable({ t: 'camera.pull', x: p.x - v.w / 2, y: p.y - v.h / 2, w: v.w, h: v.h }) },
      onPinPlace: (p) => setPinAt(p),
      onLightPlace: (p) => {
        const st = useTable.getState()
        const id = st.sceneId
        if (!id) return
        const n = st.tokens.filter(isLightSource).length + 1
        const area = AREA_PRESETS.find((x) => x.id === lightPresetRef.current)
        if (area) { sendTable({ t: 'token.add', sceneId: id, token: { name: `${area.label} ${n}`, hidden: true, size: 0.5, x: p.x, y: p.y, data: { lightSource: true, obscure: { ...area.area } } } }); return }
        const preset = LIGHT_PRESETS.find((x) => x.id === lightPresetRef.current) ?? LIGHT_PRESETS[1]
        sendTable({ t: 'token.add', sceneId: id, token: { name: `${preset.label} ${n}`, hidden: true, size: 0.5, x: p.x, y: p.y, data: { lightSource: true, light: { ...preset.light } } } })
      },
      onPin: (pin) => { if (pin.pageId) useStore.getState().navigate({ type: 'page', id: pin.pageId }) },
      onPinDelete: (id) => { sendTable({ t: 'pin.delete', id }) },
      onText: async (p) => {
        const id = useTable.getState().sceneId
        const text = await askText('Write on the map', { label: 'Text', placeholder: 'The cellar door', okLabel: 'Place' })
        if (id && text?.trim()) sendTable({ t: 'draw.add', sceneId: id, kind: 'text', points: [p], color: styleRef.current.color, width: styleRef.current.width, text: text.trim(), gmOnly: gmOnlyRef.current && useTable.getState().role === 'gm' })
      },
      onDrawErase: (id) => { sendTable({ t: 'draw.delete', ids: [id] }) },
      onTileSelect: (id) => { useTable.setState(id ? { selectedTile: id, selected: [] } : { selectedTile: null }); if (id) setPanel('token') },
      onTileMove: (id, x, y) => { sendTable({ t: 'tile.update', id, patch: { x, y } }) },
      onDrawSelect: (id) => { useTable.setState(id ? { selectedDrawing: id, selectedPin: null, selected: [], selectedTile: null } : { selectedDrawing: null }); if (id) setPanel('token') },
      onPinSelect: (id) => { useTable.setState(id ? { selectedPin: id, selectedDrawing: null, selected: [], selectedTile: null } : { selectedPin: null }); if (id) setPanel('token') },
      onPinMove: (id, x, y) => { sendTable({ t: 'pin.update', id, patch: { x, y } }) },
      onAlign: (r) => { void alignGrid(r) },
      onTokenMenu: (id, at) => {
        // the menu acts on the selection when the token is part of it, otherwise on this token alone
        if (!useTable.getState().selected.includes(id)) useTable.setState({ selected: [id], selectedTile: null, selectedDrawing: null, selectedPin: null })
        setTokenMenu({ id, x: at.x, y: at.y })
      },
      onHover: (id, at) => setHover(id ? { id, x: at.x, y: at.y } : null),
      onRegionShape: (points) => { window.dispatchEvent(new CustomEvent('tt-region-shape', { detail: points })); setTool('select') },
      onExplored: (png) => { const id = useTable.getState().sceneId; if (id) sendTable({ t: 'fog.save', sceneId: id, mask: png }) },
      colorOf: colorNum,
    })
    engine.current = e
    let off = () => {}
    e.init().then(() => {
      const push = () => {
        const s = useTable.getState()
        e.setScene(s.scenes.find((x) => x.id === s.sceneId) ?? null)
        e.setDaylight(s.sceneId && s.settings.daylight?.includes(s.sceneId) ? s.settings.hour ?? 12 : null)
      }
      const viewer = () => {
        const s = useTable.getState()
        e.setDowned({ fade: s.settings.downFade !== false, under: s.settings.downUnder !== false })
        // a spectator sees what the whole party sees, unless the GM shows them the whole map
        const watching = s.role === 'spectator' && (isScreen() || s.settings.spectatorsFog !== false)
        e.setViewer({ shared: s.settings.sharedVision || watching, id: watching ? '' : s.you?.id ?? '', gm: s.role === 'gm', spectator: s.role === 'spectator' && !watching, canDoors: s.role === 'player' && s.settings.playersOpenDoors, wallsBlock: s.settings.wallsBlockMovement !== false })
      }
      viewer()
      push()
      e.setWalls(useTable.getState().walls)
      e.setReveals(useTable.getState().reveals)
      e.setPins(useTable.getState().pins)
      e.setTriggers(regionsOn(useTable.getState().triggers, useTable.getState().sceneId))
      e.setRegions(useTable.getState().regions)
      e.setLights(useTable.getState().lights)
      e.setTokens(shownTokens(useTable.getState()))
      e.setSelected(useTable.getState().selected)
      e.setTargets(Object.entries(useTable.getState().targets).map(([user, ids]) => ({ user, ids })))
      e.setExplored(useTable.getState().fog, useTable.getState().forgets)
      e.setDrawings(useTable.getState().drawings)
      e.setTiles(shownTiles(useTable.getState()))
      e.setSelectedTile(useTable.getState().selectedTile)
      e.setDrawStyle({ kind: 'free', color: '#ff5252', width: 4, fill: '' })
      const turn = () => { const s = useTable.getState(); e.setTurn(s.combat.active ? s.combat.list.find((x) => x.id === s.combat.turn)?.tokenId ?? null : null) }
      turn()
      const unsub = useTable.subscribe((s, prev) => {
        if (s.role !== prev.role || s.you !== prev.you || s.settings.playersOpenDoors !== prev.settings.playersOpenDoors || s.settings.sharedVision !== prev.settings.sharedVision || s.settings.spectatorsFog !== prev.settings.spectatorsFog || s.settings.wallsBlockMovement !== prev.settings.wallsBlockMovement || s.settings.downFade !== prev.settings.downFade || s.settings.downUnder !== prev.settings.downUnder) viewer()
        if (s.scenes !== prev.scenes || s.sceneId !== prev.sceneId || s.settings.hour !== prev.settings.hour || s.settings.daylight !== prev.settings.daylight) push()
        if (s.combat !== prev.combat || s.tokens !== prev.tokens) turn()
        if (s.drawings !== prev.drawings) e.setDrawings(s.drawings)
        if (s.tiles !== prev.tiles || s.hiddenLayers !== prev.hiddenLayers) e.setTiles(shownTiles(s))
        if (s.selectedTile !== prev.selectedTile) e.setSelectedTile(s.selectedTile)
        if (s.walls !== prev.walls) e.setWalls(s.walls)
        if (s.reveals !== prev.reveals) e.setReveals(s.reveals)
        if (s.pins !== prev.pins) e.setPins(s.pins)
        if (s.triggers !== prev.triggers || s.sceneId !== prev.sceneId) e.setTriggers(regionsOn(s.triggers, s.sceneId))
        if (s.regions !== prev.regions) e.setRegions(s.regions)
        if (s.lights !== prev.lights) e.setLights(s.lights)
        if (s.sceneId !== prev.sceneId || s.fog !== prev.fog) e.setExplored(s.fog, s.forgets)
        if (s.tokens !== prev.tokens || s.hiddenLayers !== prev.hiddenLayers) e.setTokens(shownTokens(s))
        if (s.selected !== prev.selected) e.setSelected(s.selected)
        if (s.targets !== prev.targets) e.setTargets(Object.entries(s.targets).map(([user, ids]) => ({ user, ids })))
        if (s.selectedDrawing !== prev.selectedDrawing || s.selectedPin !== prev.selectedPin) e.setPicked(s.selectedDrawing ? { kind: 'draw', id: s.selectedDrawing } : s.selectedPin ? { kind: 'pin', id: s.selectedPin } : null)
        if (s.cursors !== prev.cursors || s.rulers !== prev.rulers) e.setOthers(s.cursors, s.rulers)
      })
      const unmsg = onTableMessage((m) => { if (m.t === 'ping') e.ping({ x: m.x, y: m.y }, m.user); if (m.t === 'camera') e.setView({ x: m.x, y: m.y, w: m.w, h: m.h }); if (m.t === 'fog.reset') e.setExplored(null); if (m.t === 'fog.forget' && m.sceneId === useTable.getState().sceneId) e.forgetExplored([m.area]) })
      off = () => { unsub(); unmsg() }
    })
    return () => { off(); e.destroy(); engine.current = null }
  }, [])

  const [draw, setDraw] = useState<{ kind: DrawKind; color: string; width: number; fill: boolean; opacity: number; temp: boolean; terrain: boolean }>({ kind: 'free', color: '#ff5252', width: 4, fill: false, opacity: 35, temp: false, terrain: false })
  const [gmOnly, setGmOnly] = useState(false)
  const canDraw = useTable((s) => s.role === 'gm' || (s.role === 'player' && s.settings.playersDraw))
  useEffect(() => {
    styleRef.current = { color: draw.color, width: draw.width }
    gmOnlyRef.current = gmOnly
    tempRef.current = draw.temp
    terrainRef.current = draw.terrain
    engine.current?.setDrawStyle({ kind: draw.kind, color: draw.color, width: draw.width, fill: draw.fill ? draw.color + Math.round((draw.opacity / 100) * 255).toString(16).padStart(2, '0') : '' })
  }, [draw, gmOnly])
  const allWalls = useTable((s) => s.walls)
  const [wallKind, setWallKind] = useState<'wall' | 'door' | 'secret' | 'window' | 'oneway' | 'terrain'>('wall')
  const [wallShape, setWallShape] = useState<'line' | 'rect' | 'select'>('line')
  /** walls picked with Select, and where the last one was clicked */
  const [wallPick, setWallPick] = useState<{ ids: string[]; at: { x: number; y: number } | null }>({ ids: [], at: null })
  const picked = useMemo(() => allWalls.filter((w) => wallPick.ids.includes(w.id)), [allWalls, wallPick.ids])
  const [fogShape, setFogShape] = useState<FogShape>('rect')
  // how high new walls are (0: up to the ceiling), read when a wall is made
  const [wallHeight, setWallHeight] = useState(0)
  const wallTop = useRef(0)
  wallTop.current = wallHeight
  const [brushCells, setBrushCells] = useState(2)
  // what a light placed with the light tool is like, and whether the GM sees the scene's light (both kept in this browser)
  const [lightPreset, setLightPresetState] = useState(() => { try { return localStorage.getItem('tt-light-preset') || 'torch' } catch { return 'torch' } })
  const lightPresetRef = useRef(lightPreset)
  const setLightPreset = (id: string) => { setLightPresetState(id); lightPresetRef.current = id; try { localStorage.setItem('tt-light-preset', id) } catch { /* private window */ } }
  const [strip, setStripState] = useState(() => { try { return localStorage.getItem('tt-scene-strip') === '1' } catch { return false } })
  const setStrip = (on: boolean) => { setStripState(on); try { localStorage.setItem('tt-scene-strip', on ? '1' : '0') } catch { /* private mode */ } }
  const [gmLight, setGmLightState] = useState(() => { try { return localStorage.getItem('tt-gm-light') !== '0' } catch { return true } })
  const setGmLight = (on: boolean) => { setGmLightState(on); try { localStorage.setItem('tt-gm-light', on ? '1' : '0') } catch { /* private window */ } }
  useEffect(() => { engine.current?.setGmLight(gmLight) }, [gmLight])
  // the GM can look at the scene as a player (or one token) sees it: fog, darkness, secret doors and hidden tokens, without a decoy account
  const [previewKey, setPreviewKey] = useState('')
  // views the GM wants to come back to (a room, the stairs): kept in this browser, per scene
  const viewsKey = `tt-views:${sceneId ?? ''}`
  const [views, setViews] = useState<{ name: string; x: number; y: number; w: number; h: number }[]>([])
  useEffect(() => { try { setViews(JSON.parse(localStorage.getItem(viewsKey) ?? '[]')) } catch { setViews([]) } }, [viewsKey])
  const keepViews = (v: typeof views) => { setViews(v); try { localStorage.setItem(viewsKey, JSON.stringify(v)) } catch { /* private window */ } }
  const people = useTable((s) => s.members)
  const sceneTokens = useTable((s) => s.tokens)
  const previewOptions = useMemo(() => {
    const owners = [...new Set(sceneTokens.flatMap((t) => t.owners))].filter((id) => people.some((m) => m.id === id))
    return {
      players: owners.map((id) => ({ key: `u:${id}`, label: `As ${people.find((m) => m.id === id)!.username}`, users: [id], tokens: [] as string[] })),
      all: owners.length > 1 ? { key: 'all', label: 'As all players', users: owners, tokens: [] as string[] } : null,
      tokens: sceneTokens.map((t) => ({ key: `t:${t.id}`, label: `Through ${t.name || 'a token'}`, users: [] as string[], tokens: [t.id] })),
    }
  }, [sceneTokens, people])
  const previewing = [...previewOptions.players, ...(previewOptions.all ? [previewOptions.all] : []), ...previewOptions.tokens].find((o) => o.key === previewKey) ?? null
  useEffect(() => { engine.current?.setPreview(previewing ? { users: previewing.users, tokens: previewing.tokens } : null) }, [previewing?.key, previewing?.users.join(), previewing?.tokens.join(), sceneId])
  useEffect(() => { engine.current?.setTool(tool) }, [tool])
  useEffect(() => { engine.current?.setWallKind(wallKind) }, [wallKind])
  useEffect(() => { engine.current?.setWallShape(wallShape); if (wallShape !== 'select') setWallPick({ ids: [], at: null }) }, [wallShape])
  useEffect(() => { engine.current?.setFogShape(fogShape, brushCells) }, [fogShape, brushCells])

  const tokens = useTable((s) => s.tokens)
  const selected = useTable((s) => s.selected)
  const selectedTile = useTable((s) => s.selectedTile)
  const one = selected.length === 1 ? tokens.find((t) => t.id === selected[0]) ?? null : null
  const pickedDrawing = useTable((s) => (s.selectedDrawing ? s.drawings.find((d) => d.id === s.selectedDrawing) ?? null : null))
  const pickedPin = useTable((s) => (s.selectedPin && s.role === 'gm' ? s.pins.find((p) => p.id === s.selectedPin) ?? null : null))

  const [keys, setKeys] = useState(loadKeys)
  // a right click on a roll button of a sheet keeps that roll as a macro
  useEffect(() => { const on = (e: Event) => void saveMessageAsMacro((e as CustomEvent<string>).detail); window.addEventListener('tt-save-macro', on); return () => window.removeEventListener('tt-save-macro', on) }, [])
  const [perf, setPerf] = useState(loadPerf)
  const [stats, setStats] = useState('')
  useEffect(() => { const on = () => setPerf(loadPerf()); window.addEventListener('tt-perf', on); return () => window.removeEventListener('tt-perf', on) }, [])
  useEffect(() => { engine.current?.setPerformance(perf); document.documentElement.classList.toggle('tt-large', perf.large) }, [perf])
  useEffect(() => () => document.documentElement.classList.remove('tt-large'), [])
  // a person who asks their system for less motion while the table is open gets a still map at once
  useEffect(() => {
    const q = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (!q) return
    const on = () => engine.current?.setPerformance(loadPerf())
    q.addEventListener('change', on)
    return () => q.removeEventListener('change', on)
  }, [])
  const inView = useTable((s) => s.tokens.filter((t) => t.sceneId === s.sceneId && !isLightSource(t)).length)
  useEffect(() => {
    engine.current?.describe(scene ? `Map of ${scene.name}, ${inView === 1 ? 'one token' : `${inView} tokens`} on it. The tokens are listed under Token, where the selected one moves with the arrow keys.` : 'No scene is open.')
  }, [scene?.name, inView, scene])
  useEffect(() => {
    if (!perf.show) { setStats(''); return }
    const t = window.setInterval(() => { const s = engine.current?.getStats(); if (s) setStats(statsText(s)) }, 1000)
    return () => clearInterval(t)
  }, [perf.show])
  useEffect(() => { const on = () => setKeys(loadKeys()); window.addEventListener('tt-keys', on); return () => window.removeEventListener('tt-keys', on) }, [])
  // a panel asks for a tool (the region panel, to click out an outline)
  useEffect(() => { const on = (e: Event) => setTool((e as CustomEvent<Tool>).detail); window.addEventListener('tt-tool', on); return () => window.removeEventListener('tt-tool', on) }, [])
  // keys act on the selection
  const onKey = (e: React.KeyboardEvent) => {
    // a ticked option keeps the focus, but keys still belong to the table; only typing in a field is left alone
    if ((e.target as HTMLElement).closest('input:not([type=checkbox]), textarea, [role=listbox]')) return
    const st = useTable.getState()
    const sel = st.tokens.filter((t) => st.selected.includes(t.id))
    if (e.key === 'Enter' && tool === 'wall') engine.current?.finishWalls()
    else if (e.key === 'Enter' && (tool === 'reveal' || tool === 'forget' || tool === 'region')) engine.current?.finishFogPoly()
    else if (e.key === 'Enter' && tool === 'draw') engine.current?.finishPolygon()
    else if (e.key === 'Escape') { engine.current?.finishWalls(); useTable.setState({ selected: [] }); setTool('select') }
    else if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) {
      e.preventDefault()
      // while drawing, Ctrl+Z takes back your last drawing; otherwise your last move or (the GM's) your last edit, whichever came last
      const last = (tool === 'draw' || tool === 'erase') ? myDrawings.current.pop() : undefined
      if (last) sendTable({ t: 'draw.delete', ids: [last] }); else undoLast()
    }
    else if ((e.ctrlKey || e.metaKey) && ((e.key === 'z' || e.key === 'Z') && e.shiftKey || e.key === 'y' || e.key === 'Y') && gm) { e.preventDefault(); sendTable({ t: 'redo' }) }
    else if ((e.ctrlKey || e.metaKey) && (e.key === 'c' || e.key === 'C') && sel.length) { clipboard = sel.map((t) => structuredClone(t)) }
    else if ((e.ctrlKey || e.metaKey) && (e.key === 'v' || e.key === 'V') && clipboard.length && scene) {
      e.preventDefault()
      const taken = st.tokens.map((x) => x.name)
      for (const t of clipboard) { const name = t.name ? nextName(t.name, taken) : ''; taken.push(name); sendTable({ t: 'token.add', sceneId: scene.id, token: { name, x: t.x + scene.gridSize, y: t.y + scene.gridSize, size: t.size, rotation: t.rotation, image: t.image, color: t.color, hidden: t.hidden, owners: gm ? t.owners : [], data: t.data, ...(t.pageId ? { pageId: t.pageId } : {}) } }) }
    }
    else if (pressed(e, keys, 'target') && e.shiftKey) toggleTargets([], true)
    else if (pressed(e, keys, 'target')) {
      // the token under the pointer, or else the selected ones
      const under = pointer.current ? engine.current?.tokenAtClient(pointer.current.x, pointer.current.y) : null
      const ids = under ? [under.id] : sel.map((t) => t.id)
      if (ids.length) toggleTargets(ids)
    }
    else if (pressed(e, keys, 'fit')) engine.current?.fit()
    else if (pressed(e, keys, 'rotate') && sel.length) for (const t of sel) sendTable({ t: 'token.update', id: t.id, patch: { rotation: (t.rotation + 45) % 360 } })
    else if (gm && (e.key === 'Delete' || e.key === 'Backspace') && tool === 'wall' && picked.length) { e.preventDefault(); sendTable({ t: 'wall.delete', ids: picked.map((w) => w.id).slice(0, 200) }); setWallPick({ ids: [], at: null }); engine.current?.setWallSelection([]) }
    else if (gm && (e.key === 'Delete' || e.key === 'Backspace') && st.selectedTile && !sel.length) { e.preventDefault(); sendTable({ t: 'tile.delete', ids: [st.selectedTile] }) }
    else if (gm && (e.key === 'Delete' || e.key === 'Backspace') && sel.length) { e.preventDefault(); sendTable({ t: 'token.delete', ids: sel.map((t) => t.id) }) }
    else if (gm && pressed(e, keys, 'hide') && sel.length) for (const t of sel) sendTable({ t: 'token.update', id: t.id, patch: { hidden: !t.hidden } })
    else if (gm && featureOn('cues') && pressed(e, keys, 'cueNext') && useTable.getState().cues.cues.length) sendTable({ t: 'cue.go', id: 'next' })
    else if (gm && featureOn('cues') && pressed(e, keys, 'cueBack') && useTable.getState().cues.cues.length) sendTable({ t: 'cue.go', id: 'back' })
    else if (gm && pressed(e, keys, 'lock') && sel.length) for (const t of sel) sendTable({ t: 'token.update', id: t.id, patch: { locked: !t.locked } })
    else if ((e.ctrlKey || e.metaKey) && e.key === 'a') { e.preventDefault(); useTable.setState({ selected: st.tokens.map((t) => t.id) }) }
    else if (role !== 'spectator' && !e.ctrlKey && !e.metaKey && !e.altKey && slotOfKey(e.key) >= 0 && runSlot(slotOfKey(e.key))) e.preventDefault()
    else if (e.key.startsWith('Arrow') && sel.length && scene) {
      e.preventDefault()
      const d = e.key === 'ArrowLeft' ? [-1, 0] : e.key === 'ArrowRight' ? [1, 0] : e.key === 'ArrowUp' ? [0, -1] : [0, 1]
      // a nudge into a wall goes nowhere (the GM passes with Ctrl, as when dragging)
      const free = st.settings.wallsBlockMovement === false || (gm && (e.ctrlKey || e.metaKey))
      const moves = sel.map((t) => ({ id: t.id, x: t.x + d[0] * scene.gridSize, y: t.y + d[1] * scene.gridSize })).filter((m, i) => free || !blockedPath(sel[i], m, st.walls))
      if (moves.length) sendTable({ t: 'token.move', moves })
    } else return
  }

  const addScene = async () => {
    const name = await askText('New scene', { label: 'Name', placeholder: 'The crypt under the chapel', okLabel: 'Create' })
    if (name?.trim()) sendTable({ t: 'scene.create', name: name.trim() })
  }
  const addToken = async () => {
    if (!scene) return
    const name = await askText('New token', { label: 'Name', placeholder: 'Goblin 1', okLabel: 'Add' })
    if (name == null) return
    const c = engine.current?.centre() ?? { x: scene.width / 2, y: scene.height / 2 }
    const p = snap(c, 1, scene)
    const n = useTable.getState().tokens.length
    sendTable({ t: 'token.add', sceneId: scene.id, token: { name: name.trim(), x: p.x, y: p.y, color: PALETTE[n % PALETTE.length] } })
  }

  // pages dragged from the sidebar become tokens where they are dropped (the GM's); pictures from the computer become tokens, or props with Shift held
  const dropTypes = (e: React.DragEvent) => [...e.dataTransfer.types]
  const canDrop = (e: React.DragEvent) => !!scene && ((gm && (dropTypes(e).includes('page') || dropTypes(e).includes('library'))) || (canAdd && dropTypes(e).includes('Files')))
  /** A creature of the Library on the map: its page in the world (made the first time), then a token of that page. */
  const fromLibrary = async (key: string, at: { x: number; y: number }, hidden = false) => {
    if (!scene) return
    let page = null
    try { page = await importToWorld(key) } catch (err) { void alertDialog(`That creature could not be brought in from the Library: ${(err as Error).message}`); return }
    if (!page) { void alertDialog('That creature could not be brought in from the Library.'); return }
    sendTable({ t: 'token.fromPage', sceneId: scene.id, pageId: page.id, x: at.x, y: at.y, hidden })
  }
  const placeRef = useRef(fromLibrary)
  placeRef.current = fromLibrary
  useEffect(() => {
    const on = (e: Event) => {
      const sc = useTable.getState().scenes.find((x) => x.id === useTable.getState().sceneId)
      if (!sc) return
      const c = engine.current?.centre() ?? { x: sc.width / 2, y: sc.height / 2 }
      void placeRef.current((e as CustomEvent<string>).detail, snap(c, 1, sc))
    }
    window.addEventListener('tt-library-place', on)
    return () => window.removeEventListener('tt-library-place', on)
  }, [])
  const dropOnMap = async (e: React.DragEvent) => {
    if (!scene || !canDrop(e)) return
    e.preventDefault()
    const at = engine.current?.worldAtClient(e.clientX, e.clientY)
    if (!at) return
    const p = snap(at, 1, scene)
    const pageId = e.dataTransfer.getData('page')
    if (pageId && gm) { sendTable({ t: 'token.fromPage', sceneId: scene.id, pageId, x: p.x, y: p.y, hidden: e.altKey }); return }
    const libKey = e.dataTransfer.getData('library')
    if (libKey && gm) { await fromLibrary(libKey, p, e.altKey); return }
    const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/')).slice(0, 12)
    const asProp = e.shiftKey && gm
    let i = 0
    for (const f of files) {
      const url = wsId ? await uploadImage(wsId, f) : null
      if (!url) continue
      const x = p.x + i * scene.gridSize, y = p.y
      i++
      if (asProp) sendTable({ t: 'tile.add', sceneId: scene.id, image: url, x, y })
      else sendTable({ t: 'token.add', sceneId: scene.id, token: { name: f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 60), image: url, x, y } })
    }
  }

  if (!wsId) return <div className="view muted">Create a world first.</div>

  const tabs: { id: typeof panel; label: string; icon: React.ReactNode; badge?: string; show: boolean }[] = [
    { id: 'token', label: 'Token', icon: <MousePointer2 size={16} />, show: true },
    { id: 'combat', label: 'Combat', icon: <Swords size={16} />, badge: combat.active ? `R${combat.round}` : undefined, show: on.combat },
    { id: 'chat', label: 'Chat', icon: <MessageSquare size={16} />, badge: unread > 0 && panel !== 'chat' ? String(unread) : undefined, show: true },
    { id: 'scene', label: 'Scene', icon: <MapIcon size={16} />, show: gm },
    { id: 'encounters', label: 'Encounters', icon: <Skull size={16} />, show: gm && on.encounters },
    { id: 'handouts', label: 'Handouts', icon: <ScrollText size={16} />, show: on.handouts },
    { id: 'games', label: 'Tables and decks', icon: <Dices size={16} />, show: on.games },
    { id: 'table', label: 'Table', icon: <Settings2 size={16} />, show: true },
  ]
  const title: Record<typeof panel, string> = { token: pickedDrawing && !selected.length ? drawingTitle(pickedDrawing) : pickedPin && !selected.length ? `Pin: ${pickedPin.label}` : one ? (isLightSource(one) ? (one.data.obscure ? (one.data.obscure.kind === 'fog' ? 'Fog' : 'Magical darkness') : 'Light') : one.name || 'Token') : selected.length > 1 ? `${selected.length} tokens` : selectedTile ? 'Prop' : 'Tokens', combat: 'Combat', chat: 'Chat and dice', scene: scene?.name ?? 'Scene', encounters: 'Encounters', handouts: 'Handouts', games: 'Tables, decks and sound', table: 'The table' }
  const panelBody = (id: typeof panel) => (<>
    {id === 'token' && (pickedDrawing && !selected.length ? <DrawingPanel drawing={pickedDrawing} /> : pickedPin && !selected.length ? <PinPanel pin={pickedPin} /> : selectedTile && !selected.length && gm ? <TilePanel /> : <TokenPanel token={one} count={selected.length} />)}
    {id === 'scene' && gm && scene && <ScenePanel scene={scene} active={active === scene.id} wsId={wsId} onPlaceLight={() => setTool('light')} centre={() => engine.current?.centre() ?? { x: scene.width / 2, y: scene.height / 2 }} />}
    {id === 'scene' && gm && !scene && <p className="muted tt-hint">Create a scene first.</p>}
    {id === 'table' && <TablePanel />}
    {id === 'chat' && <ChatPanel />}
    {id === 'handouts' && on.handouts && <HandoutsPanel />}
    {id === 'games' && on.games && <TablesAndDecks />}
    {id === 'combat' && on.combat && <CombatPanel />}
    {id === 'encounters' && gm && on.encounters && <EncounterPanel />}
  </>)
  const toolButton = (t: Tool, label: string, hint: string, icon: React.ReactNode) => (
    <button className={`tt-tool${tool === t ? ' on' : ''}`} title={hint} aria-label={label} aria-pressed={tool === t} onClick={() => setTool(tool === t && t !== 'select' ? 'select' : t)}>{icon}</button>
  )
  const lit = !!scene && scene.lighting !== false && scene.darkness > 0

  return (
    <div className={`tt${screen ? ' tt-screen' : ''}`} tabIndex={0} onKeyDown={screen ? undefined : onKey}>
      {gm && <ClockToTable />}
      {screen && <ScreenOrder />}
      {!screen && <div className="tt-bar">
        <TablePicker wsId={wsId!} gm={gm} />
        {gm
          ? <Select className="input tt-scene" value={sceneId ?? ''} placeholder="No scenes yet" onChange={(id) => sendTable({ t: 'view', sceneId: id })}>
              {[...scenes].sort((a, b) => (a.folder ?? '').localeCompare(b.folder ?? '') || a.sort - b.sort).map((s) => <option key={s.id} value={s.id}>{s.folder ? `${s.folder} › ` : ''}{s.name}{s.id === active ? ' (players are here)' : ''}</option>)}
            </Select>
          : <b className="tt-scene-name ellipsis">{scene?.name ?? 'Waiting for the GM'}</b>}
        {gm && scenes.length > 0 && <button className={`btn sm square${strip ? ' on' : ''}`} aria-pressed={strip} title={strip ? 'Hide the scene cards' : 'Show every scene as a card: drag to reorder, see who is where'} aria-label="Scene cards" onClick={() => setStrip(!strip)}><Images size={14} /></button>}
        {gm && <button className="btn sm square" title="New scene" aria-label="New scene" onClick={addScene}><Plus size={14} /></button>}
        {gm && scene && scene.id !== active && <button className="btn sm primary" title="Bring every player to this scene" onClick={() => sendTable({ t: 'scene.activate', id: scene.id })}><Users size={13} /> Move players here</button>}
        {gm && scene && scene.id === active && <span className="tt-live" title="The players are on this scene">Players are here</span>}
        {gm && <MoodSelect id={wsId} className="input tt-preview" />}
        <span className="grow" />
        {gm && scene && lit && (
          <button className={`btn sm square${gmLight ? ' on' : ''}`} aria-pressed={gmLight} aria-label="Show the light on my screen" title={gmLight ? 'You see the darkness and the light, softened. Click to see the plain map.' : 'Show the darkness and the light, softened'} onClick={() => setGmLight(!gmLight)}>{gmLight ? <Sun size={14} /> : <SunDim size={14} />}</button>
        )}
        {gm && scene && (
          <Select className="input tt-preview" value={previewing ? previewKey : ''} title="See the scene as a player does" onChange={setPreviewKey}>
            <option value="">GM view</option>
            {previewOptions.all && <option value={previewOptions.all.key}>{previewOptions.all.label}</option>}
            {previewOptions.players.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
            {previewOptions.tokens.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          </Select>
        )}
        {previewing && <button className="btn sm primary" aria-label="Leave the preview" onClick={() => setPreviewKey('')}><Eye size={13} /> {previewing.label.replace(/^(As|Through) /, '')}</button>}
        {gm && scene && (
          <Select className="input tt-preview" value="" placeholder="Views" title="Saved views" onChange={async (v) => {
            if (v === '*save') {
              const name = await askText('Save this view', { label: 'Name', placeholder: 'The stairs', okLabel: 'Save' })
              const view = engine.current?.getView()
              if (name?.trim() && view) keepViews([...views.filter((x) => x.name !== name.trim()), { name: name.trim(), ...view }])
            } else if (v.startsWith('x:')) keepViews(views.filter((x) => x.name !== v.slice(2)))
            else { const hit = views.find((x) => x.name === v); if (hit) engine.current?.setView(hit) }
          }}>
            <option value="">Views</option>
            {views.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
            <option value="*save">Save this view…</option>
            {views.map((x) => <option key={`x${x.name}`} value={`x:${x.name}`}>Forget {x.name}</option>)}
          </Select>
        )}
        {gm && scene && <button className="btn sm square" title="Show everyone on this scene the part of it you are looking at" aria-label="Bring everyone here" onClick={() => { const v = engine.current?.getView(); if (v) sendTable({ t: 'camera.pull', x: v.x, y: v.y, w: v.w, h: v.h }) }}><Focus size={14} /></button>}
        {conn === 'away'
          ? <button className="btn sm" onClick={() => { if (wsId) joinTable(wsId, useTable.getState().tableId) }}>Sit down again</button>
          : <span className={`tt-conn ${conn}`} role="status" title={conn === 'open' ? 'Connected' : 'Reconnecting'}>{conn === 'open' ? '' : conn === 'connecting' ? 'Connecting…' : 'Offline, reconnecting…'}{conn !== 'open' && waiting > 0 ? ` ${waiting === 1 ? '1 thing waits' : `${waiting} things wait`} to be sent.` : ''}</span>}
        {!narrow && <button className="btn sm square tt-toggle" aria-label={panelOpen ? 'Hide panel' : 'Show panel'} title={panelOpen ? 'Hide the panel' : 'Show the panel'} onClick={() => setPanelOpen(!panelOpen)}>{panelOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}</button>}
      </div>}
      {gm && strip && <SceneStrip />}
      <PreloadNext />
      {error && !screen && <div className="tt-error" role="alert" onClick={() => useTable.setState({ error: '' })}>{error}</div>}
      <Announcer />
      <div className="tt-main">
        <div className="tt-canvas" ref={host} onDragOver={(e) => { if (canDrop(e)) { e.preventDefault(); e.dataTransfer.dropEffect = dropTypes(e).includes('page') ? 'move' : 'copy' } }} onDrop={(e) => void dropOnMap(e)} onPointerMove={(e) => { pointer.current = { x: e.clientX, y: e.clientY } }}>
          {!scene && <div className="tt-empty">{screen ? <span className="muted">The table has no scene yet.</span> : gm ? <><b>No scene yet</b><span className="muted">A scene is a battle map: a picture, a grid, walls and light.</span><button className="btn primary" onClick={addScene}><Plus size={14} /> Make the first scene</button></> : <span className="muted">The GM has not opened a scene yet.</span>}</div>}
          {scene && !screen && (
            <div className="tt-rail" role="toolbar" aria-label="Tools" aria-orientation="vertical">
              {toolButton('select', 'Select', 'Select and move (Esc)', <MousePointer2 size={16} />)}
              {toolButton('ruler', 'Ruler', 'Measure a distance (Shift keeps the last leg)', <Ruler size={16} />)}
              {canDraw && toolButton('draw', 'Draw', 'Draw on the map, or mark a spell area', <Pencil size={16} />)}
              {canDraw && toolButton('erase', 'Erase', 'Click a drawing to remove it (the GM also removes walls and pins)', <Eraser size={16} />)}
              {gm && <span className="tt-rail-sep" />}
              {gm && toolButton('wall', 'Draw walls', 'Walls, doors and windows: they stop sight, light and tokens', <BrickWall size={16} />)}
              {gm && toolButton('light', 'Place a light', 'Click the map to place a light', <Lightbulb size={16} />)}
              {gm && toolButton('pin', 'Pin a note', 'Click the map to pin a note, with a page if you like', <MapPin size={16} />)}
              {gm && toolButton('reveal', 'Show an area', 'Show part of the map to the players: a rectangle, a shape, a brush or a whole room', <ScanEye size={16} />)}
              {gm && toolButton('conceal', 'Hide a shown area', 'Click an area you showed to take it back', <SquareDashed size={16} />)}
              {gm && scene?.fog && toolButton('forget', 'Put the fog back', 'Players forget what they explored in an area, as if they had never been there', <CloudFog size={16} />)}
              {gm && toolButton('align', 'Line up the grid', 'Drag a box over cells of the map’s own grid to line the scene’s grid up with it', <Grid3x3 size={16} />)}
              {canAdd && <span className="tt-rail-sep" />}
              {canAdd && <button className="tt-tool" title="Add a token in the middle of the view" aria-label="New token" onClick={addToken}><UserPlus size={16} /></button>}
              {gm && <button className="tt-tool" title="Take back your last change to walls, props, pins, lights or tokens (Ctrl+Z)" aria-label="Undo" disabled={!undoState.undo} onClick={undoLast}><Undo2 size={16} /></button>}
              {gm && <button className="tt-tool" title="Make it again (Ctrl+Y)" aria-label="Redo" disabled={!undoState.redo} onClick={() => sendTable({ t: 'redo' })}><Redo2 size={16} /></button>}
              <span className="tt-rail-sep" />
              <button className="tt-tool" title="Zoom in" aria-label="Zoom in" onClick={() => engine.current?.zoomBy(1.25)}><Plus size={16} /></button>
              <button className="tt-tool" title="Zoom out" aria-label="Zoom out" onClick={() => engine.current?.zoomBy(0.8)}><Minus size={16} /></button>
              <button className="tt-tool" title="Fit the scene (F)" aria-label="Fit the scene" onClick={() => engine.current?.fit()}><Maximize size={16} /></button>
            </div>
          )}
          {scene && tool !== 'select' && (
            <div className="tt-options" role="group" aria-label="Tool options">
              {tool === 'ruler' && <span className="tt-hint-inline">Drag to measure. Hold Shift to keep the last leg and go round a corner.</span>}
              {tool === 'draw' && (
                <>
                  <span className="seg tt-kinds" role="group" aria-label="Kind of drawing">
                    {([['free', 'Pen', 'Draw freehand'], ['line', 'Line', 'A straight line'], ['arrow', 'Arrow', 'A line with a head'], ['polygon', 'Shape', 'Click the corners, double-click to close it'], ['rect', 'Box', 'A rectangle'], ['ellipse', 'Circle', 'An ellipse'], ['text', 'Text', 'Write on the map']] as const).map(([k, label, hint]) => <button key={k} className={draw.kind === k ? 'on' : ''} title={hint} onClick={() => setDraw({ ...draw, kind: k })}>{label}</button>)}
                  </span>
                  <span className="seg tt-kinds" role="group" aria-label="Spell areas">
                    {([['cone', 'Cone', 'Spell area: a cone from the origin, as long as it is wide at the end'], ['beam', 'Ray', 'Spell area: a line one cell wide'], ['blast', 'Burst', 'Spell area: a circle from its centre'], ['cube', 'Cube', 'Spell area: a square from the middle of one side']] as const).map(([k, label, hint]) => <button key={k} className={draw.kind === k ? 'on' : ''} title={hint} onClick={() => setDraw({ ...draw, kind: k })}>{label}</button>)}
                  </span>
                  <span className="tt-swatches" role="group" aria-label="Colour">
                    {['#ff5252', '#ffb300', '#66bb6a', '#29b6f6', '#ab47bc', '#ffffff', '#212121'].map((c) => <button key={c} className={`tt-swatch${draw.color === c ? ' on' : ''}`} style={{ background: c }} title={c} aria-label={`Colour ${c}`} onClick={() => setDraw({ ...draw, color: c })} />)}
                  </span>
                  <label className="tt-inline" title="Line width">Width<input type="range" min={2} max={16} value={draw.width} onChange={(e) => setDraw({ ...draw, width: Number(e.target.value) })} /></label>
                  {(draw.kind === 'rect' || draw.kind === 'ellipse' || draw.kind === 'polygon') && <label className="tt-inline"><input type="checkbox" checked={draw.fill} onChange={(e) => setDraw({ ...draw, fill: e.target.checked })} />Filled</label>}
                  {draw.fill && <label className="tt-inline" title="How solid the fill is">Fill<input type="range" min={10} max={100} aria-label="Fill strength" value={draw.opacity} onChange={(e) => setDraw({ ...draw, opacity: Number(e.target.value) })} /></label>}
                  <label className="tt-inline" title="Gone after a few seconds, to point something out"><input type="checkbox" checked={draw.temp} onChange={(e) => setDraw({ ...draw, temp: e.target.checked })} />Fades away</label>
                  {gm && <label className="tt-inline" title="Only you see it"><input type="checkbox" checked={gmOnly} onChange={(e) => setGmOnly(e.target.checked)} />GM only</label>}
                  {gm && TERRAIN_KINDS.has(draw.kind) && <label className="tt-inline" title="Walking through this area costs double"><input type="checkbox" checked={draw.terrain} onChange={(e) => setDraw({ ...draw, terrain: e.target.checked, temp: e.target.checked ? false : draw.temp })} />Difficult terrain</label>}
                </>
              )}
              {tool === 'erase' && (
                <>
                  <span className="tt-hint-inline">Click a drawing to remove it{gm ? ', or a wall or pin' : ''}.</span>
                  {gm && <button className="btn sm" title="Remove every drawing on this scene" onClick={async () => { if (await confirmDialog('Every drawing on this scene is removed for everyone.', { title: 'Clear drawings', okLabel: 'Clear', danger: true })) sendTable({ t: 'draw.clear', sceneId: scene.id }) }}>Clear drawings</button>}
                </>
              )}
              {gm && tool === 'wall' && (
                <>
                  <span className="seg tt-kinds" role="group" aria-label="Kind of wall">
                    {(['wall', 'door', 'secret', 'window', 'oneway', 'terrain'] as const).map((k) => <button key={k} className={(wallShape === 'select' && picked.length ? picked.every((w) => w.kind === k) : wallKind === k) ? 'on' : ''} title={wallShape === 'select' && picked.length ? `Make the picked walls: ${WALL_HINTS[k]}` : WALL_HINTS[k]} onClick={() => { setWallKind(k); if (wallShape === 'select' && picked.length) sendTable({ t: 'wall.bulk', ids: picked.map((w) => w.id), patch: { kind: k } }) }}>{k === 'wall' ? 'Wall' : k === 'door' ? 'Door' : k === 'secret' ? 'Secret door' : k === 'window' ? 'Window' : k === 'oneway' ? 'One-way' : 'Terrain'}</button>)}
                  </span>
                  <span className="seg tt-kinds" role="group" aria-label="Shape of wall drawing">
                    <button className={wallShape === 'line' ? 'on' : ''} onClick={() => setWallShape('line')}>Lines</button>
                    <button className={wallShape === 'rect' ? 'on' : ''} onClick={() => setWallShape('rect')}>Rectangle</button>
                    <button className={wallShape === 'select' ? 'on' : ''} onClick={() => setWallShape('select')}>Select</button>
                  </span>
                  {wallShape !== 'select' && <label className="tt-inline" title="A token flying higher than a low wall sees and moves over it. 0: the wall goes up to the ceiling.">Height<input className="input tt-num" type="number" min={0} aria-label="Height of new walls" value={wallHeight || ''} placeholder="full" onChange={(e) => setWallHeight(Math.max(0, Number(e.target.value) || 0))} />{wallHeight > 0 ? scene.unit : ''}</label>}
                  {wallShape === 'select' && <WallPickTools pick={picked} at={wallPick.at} unit={scene.unit} onClear={() => { setWallPick({ ids: [], at: null }); engine.current?.setWallSelection([]) }} />}
                  <span className="tt-hint-inline">{wallShape === 'line' ? 'Click to place points, double-click or Enter to finish. Drag an end to move it.' : wallShape === 'rect' ? 'Drag a rectangle: four walls at once.' : picked.length ? '' : 'Click a wall, Shift-click for more, or drag a box round several.'}</span>
                </>
              )}
              {gm && tool === 'light' && (
                <>
                  <label className="tt-inline">Place
                    <Select className="input" value={lightPreset} onChange={setLightPreset} title="What a click places; change it later in its panel">
                      {LIGHT_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label} ({p.light.bright}/{p.light.dim} {scene.unit})</option>)}
                      {AREA_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label} ({p.area.radius} {scene.unit} radius)</option>)}
                    </Select>
                  </label>
                  <span className="tt-hint-inline">{AREA_PRESETS.some((p) => p.id === lightPreset)
                    ? (scene.fog || lit ? 'Click the map to place it. It blocks the view of players, darkvision included.' : 'Click the map to place it. Switch fog of war or lighting on in the Scene panel to see it work.')
                    : lit ? 'Click the map to place one.' : 'Click the map to place one. Switch lighting on in the Scene panel to see it work.'}</span>
                </>
              )}
              {gm && tool === 'pin' && <span className="tt-hint-inline">Click the map to pin a note.</span>}
              {gm && (tool === 'reveal' || tool === 'forget') && (
                <>
                  <span className="seg tt-kinds" role="group" aria-label="How to mark the area">
                    {(['rect', 'poly', 'brush', 'room'] as const).map((k) => <button key={k} className={fogShape === k ? 'on' : ''} onClick={() => setFogShape(k)}>{k === 'rect' ? 'Rectangle' : k === 'poly' ? 'Shape' : k === 'brush' ? 'Brush' : 'Room'}</button>)}
                  </span>
                  {fogShape === 'brush' && (
                    <span className="seg tt-kinds" role="group" aria-label="Brush size">
                      {[1, 2, 4, 8].map((n) => <button key={n} className={brushCells === n ? 'on' : ''} title={`${n} ${n === 1 ? 'cell' : 'cells'} across`} onClick={() => setBrushCells(n)}>{n}</button>)}
                    </span>
                  )}
                  <span className="tt-hint-inline">{(tool === 'reveal' ? 'Players see it as if their tokens had. ' : 'Players forget what they explored there. ') + (fogShape === 'rect' ? 'Drag a rectangle.' : fogShape === 'poly' ? 'Click the corners, then the first one again, double-click or press Enter.' : fogShape === 'brush' ? 'Paint over the map.' : 'Click inside a room: it ends at its walls and doors.')}</span>
                </>
              )}
              {gm && tool === 'region' && <span className="tt-hint-inline">Click the corners of the region, then the first one again, double-click or press Enter.</span>}
              {gm && tool === 'conceal' && <span className="tt-hint-inline">Click a shown area to hide it again.</span>}
              {gm && tool === 'align' && <span className="tt-hint-inline">Drag a box from corner to corner over some whole cells of the grid drawn in the map. Zoom in for a close fit.</span>}
              <button className="btn ghost sm square" title="Back to select (Esc)" aria-label="Close the tool" onClick={() => setTool('select')}><X size={14} /></button>
            </div>
          )}
          {stats && <div className="tt-stats-badge" role="status" aria-label="Performance">{stats}</div>}
          <DiceTray />
          {!gm && <SpeakerCard />}
          {gm && !screen && <SpeakingNotes />}
          <TurnTimer className="tt-timer-map" />
          {scene && role !== 'spectator' && <Hotbar taken={Object.values(keys)} />}
          {CALLS && <CallPanel />}
        </div>
        {panelOpen && !screen && (
          <aside className={`tt-panel${narrow ? ' sheet' : ''}`} aria-label="Table panel">
            <div className="tt-tabs" role="group" aria-label="Panel">
              {tabs.filter((t) => t.show).map((t) => (
                <button key={t.id} aria-pressed={panel === t.id} className={panel === t.id ? 'on' : ''} aria-label={t.label} title={t.label} onClick={() => setPanel(t.id)}>
                  {t.icon}{t.badge && <span className="tt-badge">{t.badge}</span>}
                </button>
              ))}
            </div>
            <div className="tt-panel-head">
              <h3 className="tt-panel-title ellipsis">{title[panel]}</h3>
              {POPPABLE.includes(panel) && !popped.includes(panel) && !narrow && <button className="btn ghost sm square" title="Open this panel in a window of its own, for a second screen" aria-label={`Open ${title[panel]} in its own window`} onClick={() => setPopped([...popped, panel])}><ExternalLink size={13} /></button>}
            </div>
            <div className="tt-panel-body">
              {popped.includes(panel)
                ? <div className="tt-popped"><p className="muted">This panel is open in a window of its own.</p><button className="btn sm" onClick={() => setPopped(popped.filter((p) => p !== panel))}>Bring it back here</button></div>
                : panelBody(panel)}
            </div>
          </aside>
        )}
      </div>
      <HandoutViewer />
      <TurnNotice />
      {!tokenMenu && !screen && <TokenHover hover={hover} />}
      {tokenMenu && <TokenMenu id={tokenMenu.id} x={tokenMenu.x} y={tokenMenu.y} onClose={() => setTokenMenu(null)} onEdit={() => { setPanel('token'); setPanelOpen(true) }} />}
      {!screen && <ReadyBanner />}
      {!screen && <ThreatBanner />}
      {popped.map((id) => (
        <PopOut key={id} name={`${wsId}-${id}`} title={`${title[id]} · Chronicle`} onClose={(blocked) => { setPopped((l) => l.filter((p) => p !== id)); if (blocked) void alertDialog('The browser did not open the window. Allow pop-up windows for Chronicle and try again.') }}>
          <h3 className="tt-panel-title">{title[id]}</h3>
          <div className="tt-panel-body">{panelBody(id)}</div>
        </PopOut>
      ))}
      {pinAt && <PinDialog at={pinAt} onClose={() => setPinAt(null)} />}
      <AudioPlayer />
      {narrow && !screen && <MyStrip />}
      {narrow && !screen && (
        <nav className="tt-nav" aria-label="Table sections">
          <button className={!panelOpen ? 'on' : ''} aria-label="Map" onClick={() => setPanelOpen(false)}><MapIcon size={18} /><span>Map</span></button>
          <button className={panelOpen && panel === 'token' ? 'on' : ''} aria-label="Me" onClick={() => {
            const st = useTable.getState()
            const mine = st.tokens.find((t) => st.you && t.owners.includes(st.you.id))
            if (mine && !st.selected.length) useTable.setState({ selected: [mine.id], selectedTile: null })
            setPanel('token'); setPanelOpen(true)
          }}><UserRound size={18} /><span>Me</span></button>
          {on.combat && <button className={panelOpen && panel === 'combat' ? 'on' : ''} aria-label="Combat" onClick={() => { setPanel('combat'); setPanelOpen(true) }}><Swords size={18} /><span>{combat.active ? `Round ${combat.round}` : 'Combat'}</span></button>}
          <button className={panelOpen && panel === 'chat' ? 'on' : ''} aria-label="Chat and dice" onClick={() => { setPanel('chat'); setPanelOpen(true) }}><Dices size={18} /><span>Chat{unread > 0 && !(panelOpen && panel === 'chat') ? ` (${unread})` : ''}</span></button>
          <button className={panelOpen && (panel === 'table' || panel === 'scene' || panel === 'encounters') ? 'on' : ''} aria-label="More" onClick={() => { setPanel(gm ? 'scene' : 'table'); setPanelOpen(true) }}><Ellipsis size={18} /><span>More</span></button>
        </nav>
      )}
    </div>
  )
}

/** Is this page a screen for a table (opened as /?screen=1&ws=…&table=…)? */
export function screenWanted(): { ws: string; table: string | null } | null {
  const p = new URLSearchParams(location.search)
  const ws = p.get('ws')
  return p.get('screen') === '1' && ws && /^[A-Za-z0-9-]{1,64}$/.test(ws) ? { ws, table: p.get('table') || null } : null
}
/** The address of a table's screen, to open on the TV. */
export const screenUrl = (ws: string, table: string | null) => `${location.origin}/?${new URLSearchParams({ screen: '1', ws, ...(table ? { table } : {}) })}`

/** A screen for a table that meets in person: the table as a spectator sees it, filling the window, kept awake. */
export function TableScreen({ ws, table }: { ws: string; table: string | null }) {
  const wsId = useStore((s) => s.wsId)
  const known = useStore((s) => s.workspaces.some((w) => w.id === ws))
  useEffect(() => { if (known && wsId !== ws) void useStore.getState().selectWorkspace(ws) }, [known, wsId, ws])
  useEffect(() => {
    // a TV that dims or sleeps in the middle of the game is no use
    let lock: { release: () => Promise<void> } | null = null
    const nav = navigator as Navigator & { wakeLock?: { request: (k: 'screen') => Promise<{ release: () => Promise<void> }> } }
    const take = () => { if (document.visibilityState === 'visible') nav.wakeLock?.request('screen').then((l) => { lock = l }).catch(() => {}) }
    take()
    document.addEventListener('visibilitychange', take)
    return () => { document.removeEventListener('visibilitychange', take); void lock?.release().catch(() => {}) }
  }, [])
  if (!known) return <div className="tt-screen-wait">This account is not in that world.</div>
  if (wsId !== ws) return <div className="tt-screen-wait">Opening the table…</div>
  return <div className="tt-screen-root"><TableView screen={{ table }} /></div>
}

/** On the table's screen in a fight: the round and the order of play, large, with whose turn it is. */
function ScreenOrder() {
  const combat = useTable((s) => s.combat)
  if (!combat.active) return null
  return (
    <div className="tt-screen-order" aria-label={`Round ${combat.round}`}>
      <b>Round {combat.round}</b>
      <ol>{combat.list.filter((x) => !x.hidden).map((x) => <li key={x.id} className={x.id === combat.turn ? 'now' : x.done ? 'done' : ''} aria-current={x.id === combat.turn ? 'step' : undefined}>{x.name}</li>)}</ol>
    </div>
  )
}

/** On a phone: your own character's hit points, always in reach, without opening anything. */
function MyStrip() {
  const you = useTable((s) => s.you)
  const role = useTable((s) => s.role)
  const settings = useTable((s) => s.settings)
  const mine = useTable((s) => s.tokens.find((t) => !!you && t.owners.includes(you.id) && (t.data.hp as { max?: number } | undefined)?.max))
  if (!mine) return null
  const hp = mine.data.hp as { value?: number; max?: number; temp?: number }
  const can = role === 'gm' || (role === 'player' && settings.playersEditOwnStats)
  const ratio = hp.max ? Math.max(0, Math.min(1, (hp.value ?? 0) / hp.max)) : 0
  const change = async (sign: 1 | -1) => {
    const raw = await askText(sign === 1 ? 'Damage taken' : 'Healing received', { label: 'Amount', placeholder: '7', okLabel: sign === 1 ? 'Take damage' : 'Heal' })
    const n = Math.abs(parseInt(raw ?? '', 10))
    if (n) sendTable({ t: 'token.stat', id: mine.id, damage: sign * n })
  }
  return (
    <div className="tt-strip" aria-label={`${mine.name} hit points`}>
      <b className="ellipsis">{mine.name}</b>
      <HpBar ratio={ratio} />
      <span className="tt-strip-hp">{hp.value ?? 0}/{hp.max}{hp.temp ? ` +${hp.temp}` : ''}</span>
      {can && <><button className="btn sm" onClick={() => change(1)}>Damage</button><button className="btn sm" onClick={() => change(-1)}>Heal</button></>}
    </div>
  )
}

/** Lines the scene's grid up with the grid drawn in its map, from a box the GM dragged over some of its cells. */
async function alignGrid(r: { x: number; y: number; w: number; h: number }) {
  const st = useTable.getState()
  const scene = st.scenes.find((x) => x.id === st.sceneId)
  if (!scene) return
  const guess = Math.max(1, Math.round(r.w / scene.gridSize))
  const raw = await askText('Line up the grid', { label: 'How many cells across does the box cover?', initial: String(guess), okLabel: 'Line it up' })
  if (raw === null) return
  const fit = alignedGrid(r, Math.round(Number(raw)))
  if (!fit) { useTable.setState({ error: 'That box does not give a cell between 10 and 1000 pixels. Drag over whole cells and give their number.' }); return }
  sendTable({ t: 'scene.update', id: scene.id, patch: fit })
}

/** When a player's turn comes: a banner for a few seconds, a soft chime (unless switched off) and the tab's title while it is in the background. */
function TurnNotice() {
  const [who, setWho] = useState('')
  useEffect(() => {
    let timer = 0
    const off = useTable.subscribe((s, prev) => {
      if (s.role === 'gm') return
      const c = s.combat, p = prev.combat
      const tokenOf = (id: string) => { const x = c.list.find((y) => y.id === id); return x?.tokenId ? s.tokens.find((t) => t.id === x.tokenId) : undefined }
      if (!turnIsMine(p.active ? p.turn : null, c.turn, c.active, tokenOf, s.you?.id)) return
      const name = c.list.find((x) => x.id === c.turn)?.name ?? ''
      setWho(name)
      if (!loadPerf().quiet) chime()
      titleNotice(`Your turn: ${name}`)
      clearTimeout(timer)
      timer = window.setTimeout(() => setWho(''), 4000)
    })
    return () => { off(); clearTimeout(timer) }
  }, [])
  if (!who) return null
  return <div className="tt-turn-notice" role="status" onClick={() => setWho('')}>Your turn: <b>{who}</b></div>
}

/** Tokens copied with Ctrl+C, for Ctrl+V to put down again. */
let clipboard: Token[] = []

/** A part of a panel that folds away, so a long panel shows only what is being worked on. Open or closed is remembered in this browser. */
function Fold({ id, title, open: initial = false, children }: { id: string; title: string; open?: boolean; children: React.ReactNode }) {
  const key = `tt-fold:${id}`
  const [open, setOpen] = useState(() => { try { const v = localStorage.getItem(key); return v == null ? initial : v === '1' } catch { return initial } })
  return (
    <details className="tt-fold" open={open} onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; if (o === open) return; setOpen(o); try { localStorage.setItem(key, o ? '1' : '0') } catch { /* private window */ } }}>
      <summary><ChevronRight size={14} className="tt-fold-mark" />{title}</summary>
      {open && <div className="tt-fold-body">{children}</div>}
    </details>
  )
}

function TokenPanel({ token, count }: { token: Token | null; count: number }) {
  const role = useTable((s) => s.role)
  const members = useTable((s) => s.members)
  const tokens = useTable((s) => s.tokens)
  const wsId = useStore((s) => s.wsId)!
  const gm = role === 'gm'
  const [name, setName] = useState(token?.name ?? '')
  useEffect(() => setName(token?.name ?? ''), [token?.id, token?.name])
  if (!token) {
    const creatures = tokens.filter((t) => !isLightSource(t))
    return (
      <>
        {gm && count > 1 && <button className="btn sm" title="Roll each one's hit points from the dice on its sheet" onClick={() => sendTable({ t: 'token.rollhp', ids: useTable.getState().selected })}>Roll hit points for each</button>}
        <p className="muted tt-hint">{count > 1 ? `${count} tokens selected. R turns them, arrows move them${gm ? ', Delete removes them' : ''}.` : `Click a token to select it, right-click it for its menu. Alt-click the map to ping. Drag empty ground to move the view, scroll to zoom.${gm ? ' Drag a page from the sidebar or a creature from the Library onto the map to make a token of it, or a picture from your computer (with Shift: a prop).' : ''}`}</p>
        {gm && count === 0 && <LibraryCreatures />}
        {creatures.length > 0 && (
          <ul className="tt-tokens" aria-label="Tokens on this scene">
            {creatures.map((t) => <li key={t.id}><button className="btn ghost sm" onClick={() => useTable.setState({ selected: [t.id] })}><span className="tt-dot" style={{ background: t.color || '#6b7280' }} />{t.name || 'Unnamed'}{t.hidden ? ' (hidden)' : ''}</button></li>)}
          </ul>
        )}
      </>
    )
  }
  if (isLightSource(token)) return gm ? <LightSourcePanel token={token} /> : null
  const patch = (p: Record<string, unknown>) => sendTable({ t: 'token.update', id: token.id, patch: p })
  const owned = new Set(token.owners)
  const canTurn = gm || (!!useTable.getState().you && token.owners.includes(useTable.getState().you!.id))
  const mine = !!useTable.getState().you && token.owners.includes(useTable.getState().you!.id)
  const summoning = useTable.getState().settings.playersSummon !== false
  return (
    <div className="tt-form">
      {gm
        ? <label className="tt-name">Name<input className="input" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name !== token.name && patch({ name })} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} /></label>
        : null}
      <div className="tt-quick" role="group" aria-label="Token actions">
        {gm && <button className="btn sm" onClick={() => patch({ hidden: !token.hidden })}>{token.hidden ? <><Eye size={13} /> Reveal</> : <><EyeOff size={13} /> Hide</>}</button>}
        {gm && <button className="btn sm" onClick={() => patch({ locked: !token.locked })}>{token.locked ? <><LockOpen size={13} /> Unlock</> : <><Lock size={13} /> Lock</>}</button>}
        {canTurn && <button className="btn sm square" title="Turn 45 degrees (R)" aria-label="Turn" onClick={() => patch({ rotation: (token.rotation + 45) % 360 })}><RotateCw size={13} /></button>}
        {gm && <button className="btn sm square" title="In front of the other tokens" aria-label="Bring to front" onClick={() => patch({ z: Math.min(1000, Math.max(...tokens.map((t) => t.z)) + 1) })}><ArrowUpToLine size={13} /></button>}
        {gm && <button className="btn sm square" title="Behind the other tokens" aria-label="Send to back" onClick={() => patch({ z: Math.max(-1000, Math.min(...tokens.map((t) => t.z)) - 1) })}><ArrowDownToLine size={13} /></button>}
        {typeof token.data.summonedBy === 'string' && (gm || mine) && <button className="btn sm" title="The summon leaves the map" onClick={() => sendTable({ t: 'token.dismiss', id: token.id })}>Dismiss</button>}
        {gm && <button className="btn sm square danger" title="Delete token" aria-label="Delete token" onClick={async () => { if (await confirmDialog(`“${token.name || 'This token'}” is removed from the scene for everyone.`, { title: 'Delete token', okLabel: 'Delete', danger: true })) sendTable({ t: 'token.delete', ids: [token.id] }) }}><Trash2 size={13} /></button>}
      </div>
      <TokenStats token={token} />
      {!gm && <TokenBars token={token} can={false} />}
      {!gm && <TokenActions token={token} gm={false} />}
      <TokenSheet token={token} />
      {!gm && mine && summoning && typeof token.data.summonedBy !== 'string' && <><b>Summons and familiars</b><SummonFields token={token} /></>}
      {gm && (
        <>
          {typeof token.data.summonedBy !== 'string' && <Fold id="token-summons" title="Summons and familiars"><SummonFields token={token} /></Fold>}
          <Fold id="token-control" title="Character and control">
            <LinkPage token={token} />
            {token.pageId && <DefaultTokenButtons token={token} />}
            <div className="tt-owners">
              <b>Who moves it</b>
              {members.map((m) => (
                <label key={m.id} className="tt-check"><input type="checkbox" checked={owned.has(m.id)} onChange={(e) => patch({ owners: e.target.checked ? [...token.owners, m.id] : token.owners.filter((o) => o !== m.id) })} />{m.username}{m.role === 'viewer' ? <small className="muted"> (reads the world)</small> : null}</label>
              ))}
              {members.length < 2 && <p className="muted tt-hint">Invite players to the world first (Settings, Worlds).</p>}
            </div>
          </Fold>
          <Fold id="token-look" title="Appearance">
            <label>Size
              <Select className="input" value={String(token.size)} onChange={(v) => patch({ size: Number(v) })}>
                {[0.5, 1, 2, 3, 4, 5].map((s) => <option key={s} value={String(s)}>{s === 0.5 ? 'Tiny (half a cell)' : s === 1 ? 'Medium (1 cell)' : s === 2 ? 'Large (2 cells)' : s === 3 ? 'Huge (3 cells)' : s === 4 ? 'Gargantuan (4 cells)' : `${s} cells`}</option>)}
              </Select>
            </label>
            <div className="tt-row">
              <label className="tt-light-colour">Colour<input type="color" className="tt-color" value={token.color || '#6b7280'} onChange={(e) => patch({ color: e.target.value })} /></label>
              <button className="btn sm" onClick={async () => { const f = await pickImage(); if (f) { const url = await uploadImage(wsId, f); if (url) patch({ image: url }) } }}>Set picture</button>
              {token.image && <button className="btn ghost sm" onClick={() => patch({ image: '' })}>Remove picture</button>}
            </div>
            <PagePicture token={token} />
            <TokenLook token={token} />
            <TokenLayer token={token} />
            <button className="btn sm" title="Roll the hit points from the dice on the sheet" onClick={() => sendTable({ t: 'token.rollhp', ids: [token.id] })}>Roll hit points</button>
          </Fold>
          <Fold id="token-bars" title="Bars and action buttons">
            <TokenBars token={token} can />
            <TokenActions token={token} gm />
          </Fold>
          <Fold id="token-sight" title="Vision and light">
            <SightLight token={token} />
          </Fold>
        </>
      )}
    </div>
  )
}

/** Keeps how this token looks as its page's default: the next token of the page (dropped on the map, or from an encounter) starts out like it. */
function DefaultTokenButtons({ token }: { token: Token }) {
  const [done, setDone] = useState('')
  useEffect(() => setDone(''), [token.id])
  return (
    <div className="tt-row">
      <button className="btn sm" title="Its picture, size, colour, light, vision, bars and border become what new tokens of this page start with" onClick={() => { sendTable({ t: 'token.default', id: token.id }); setDone('Kept as the default token of the page.') }}>Keep as the page's token</button>
      <button className="btn ghost sm" title="New tokens of this page start from the sheet again" onClick={() => { sendTable({ t: 'token.default', id: token.id, clear: true }); setDone('New tokens start from the sheet again.') }}>Forget it</button>
      {done && <small className="muted" role="status">{done}</small>}
    </div>
  )
}

/** Sends chosen players to look at this scene while the rest of the table stays where it is (the party splits). */
function SendPlayers({ scene }: { scene: Scene }) {
  const online = useTable((st) => st.online)
  const you = useTable((st) => st.you)
  const [picked, setPicked] = useState<string[]>([])
  const players = online.filter((o) => o.role === 'player' && o.id !== you?.id)
  if (!players.length) return <p className="muted tt-hint">No players are at the table right now.</p>
  return (
    <div className="tt-form" role="group" aria-label="Send players to this scene">
      <b>Send some players here</b>
      {players.map((o) => <label key={o.id} className="tt-check"><input type="checkbox" checked={picked.includes(o.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, o.id] : picked.filter((x) => x !== o.id))} />{o.username}</label>)}
      <button className="btn sm" disabled={!picked.length} onClick={() => { sendTable({ t: 'scene.send', id: scene.id, to: picked }); setPicked([]) }}>Send them to “{scene.name}”</button>
    </div>
  )
}

function ScenePanel({ scene, active, wsId, onPlaceLight, centre }: { scene: Scene; active: boolean; wsId: string; onPlaceLight: () => void; centre: () => { x: number; y: number } }) {
  const [name, setName] = useState(scene.name)
  const [editing, setEditing] = useState(false)
  const full = useFullGm()
  const [library, setLibrary] = useState(false)
  useEffect(() => setName(scene.name), [scene.id, scene.name])
  const patch = (p: Record<string, unknown>) => sendTable({ t: 'scene.update', id: scene.id, patch: p })
  const num = (key: string, value: number, min: number, label: string) => (
    <input className="input" type="number" min={min} aria-label={label} defaultValue={value} key={`${scene.id}${key}${value}`} onBlur={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= min && n !== value) patch({ [key]: n }) }} />
  )
  const lighting = scene.lighting !== false && (scene.lighting === true || scene.darkness > 0)
  return (
    <div className="tt-form">
      <label>Name<input className="input" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== scene.name && patch({ name: name.trim() })} /></label>
      {library && <AssetLibrary scene={scene} wsId={wsId} onClose={() => setLibrary(false)} />}
      {editing && <MapEditor scene={scene} wsId={wsId} onClose={() => setEditing(false)} />}
      <Fold id="scene-map" title="Map and grid" open>
        <div className="tt-row">
          <button className="btn sm" onClick={async () => { const f = await pickBackground(); if (!f) return; const size = f.type.startsWith('video/') ? await videoSize(f) : null; const url = await uploadImage(wsId, f); if (url) patch({ bg: url, ...(size ? { width: Math.min(40000, Math.max(100, size.width)), height: Math.min(40000, Math.max(100, size.height)) } : {}) }) }}>Set map image or loop</button>
          {scene.bg && <button className="btn ghost sm" onClick={() => patch({ bg: '' })}>Remove image</button>}
        </div>
        <div className="tt-row">
          <button className="btn sm" title="Draw rooms, corridors, doors and lights and make this scene from them" onClick={() => setEditing(true)}>Open the map editor</button>
          <button className="btn sm" title="Every picture and sound of this world" onClick={() => setLibrary(true)}>Asset library</button>
        </div>
        <label>Grid
          <Select className="input" value={scene.grid} onChange={(v) => patch({ grid: v })}>
            <option value="square">Square</option>
            <option value="hex-row">Hexes, pointy top</option>
            <option value="hex-col">Hexes, flat top</option>
            <option value="none">No grid</option>
          </Select>
        </label>
        <div className="tt-row">
          <label>Cell size in pixels{num('gridSize', scene.gridSize, 10, 'Cell size in pixels')}</label>
          <label>Cell is{num('dist', scene.dist, 0.1, 'Cell is')}</label>
          <label>Unit<input className="input" defaultValue={scene.unit} key={scene.id + scene.unit} maxLength={8} onBlur={(e) => e.target.value.trim() && e.target.value !== scene.unit && patch({ unit: e.target.value.trim() })} /></label>
        </div>
        <label>Diagonal moves
          <Select className="input" value={scene.diagonal} onChange={(v) => patch({ diagonal: v })}>
            <option value="5-10-5">Every second diagonal counts double (5-10-5)</option>
            <option value="5-5-5">Every diagonal counts one cell (5-5-5)</option>
            <option value="euclid">Straight line length</option>
            <option value="manhattan">Across then down</option>
          </Select>
        </label>
        <div className="tt-row">
          <label className="tt-light-colour">Grid colour<input className="tt-color" type="color" aria-label="Grid colour" value={scene.gridColor ?? '#ffffff'} onChange={(e) => patch({ gridColor: e.target.value })} /></label>
          <label>Grid strength<input type="range" min={0} max={100} aria-label="Grid strength" value={Math.round((scene.gridOpacity ?? 0.28) * 100)} onChange={(e) => patch({ gridOpacity: Number(e.target.value) / 100 })} /></label>
        </div>
        <div className="tt-row">
          <label>Grid starts at x{num('gridX', scene.gridX ?? 0, -1000, 'Grid starts at x')}</label>
          <label>y{num('gridY', scene.gridY ?? 0, -1000, 'Grid starts at y')}</label>
        </div>
        <p className="muted tt-hint">To fit the grid drawn in the map, use Line up the grid in the tools on the left.</p>
        <div className="tt-row"><label>Width (px){num('width', scene.width, 100, 'Width (px)')}</label><label>Height (px){num('height', scene.height, 100, 'Height (px)')}</label></div>
      </Fold>
      <Fold id="scene-light" title="Light and vision" open>
        <label className="tt-check"><input type="checkbox" checked={scene.fog} onChange={(e) => patch({ fog: e.target.checked })} />Fog of war: players only see what their tokens see</label>
        {scene.fog && full && <ForgetExplored scene={scene} />}
        <label className="tt-check"><input type="checkbox" checked={lighting} onChange={(e) => patch(e.target.checked ? { lighting: true, ...(scene.darkness > 0 ? {} : { darkness: 0.7 }) } : { lighting: false })} />Lighting: darkness, light sources and darkvision</label>
        {!lighting && <p className="muted tt-hint">Off: the whole map is in daylight and lights do nothing.</p>}
        {lighting && (
          <>
            <label>Darkness ({Math.round(scene.darkness * 100)} %)<input type="range" min={0} max={100} value={Math.round(scene.darkness * 100)} onChange={(e) => patch({ darkness: Number(e.target.value) / 100 })} /></label>
            <DaylightControl scene={scene} />
          </>
        )}
        {/* fog clouds and magical darkness count with fog of war alone, so the list is there with either */}
        {(lighting || scene.fog) && <SceneLights scene={scene} onPlace={onPlaceLight} />}
      </Fold>
      <Fold id="scene-mood" title="Mood">
        <label>Weather
          <Select className="input" value={scene.weather ?? 'none'} onChange={(v) => patch({ weather: v })} title="Weather over the scene">
            <option value="none">Clear</option>
            <option value="rain">Rain</option>
            <option value="snow">Snow</option>
            <option value="storm">Storm with lightning</option>
            <option value="fog">Rolling fog</option>
          </Select>
        </label>
        <div className="tt-row">
          <label className="tt-light-colour">Ambient colour<input className="tt-color" type="color" aria-label="Ambient colour" value={scene.ambient || '#ffd9a0'} onChange={(e) => patch({ ambient: e.target.value })} /></label>
          {scene.ambient && <button className="btn ghost sm" onClick={() => patch({ ambient: '' })}>No ambient colour</button>}
        </div>
      </Fold>
      <Fold id="scene-props" title="Props and layers">
        <TilesSection scene={scene} wsId={wsId} centre={centre} />
      </Fold>
      <Fold id="scene-rooms" title="Room key">
        <RoomKey scene={scene} wsId={wsId} again={editing} />
      </Fold>
      <Fold id="scene-triggers" title="Regions">
        <TriggersSection scene={scene} />
      </Fold>
      <Fold id="scene-players" title="Players">
        {!active && <button className="btn sm" onClick={() => sendTable({ t: 'scene.activate', id: scene.id })}>Move all players here</button>}
        <SendPlayers scene={scene} />
      </Fold>
      <Fold id="scene-notes" title="Notes and organising">
        <label>Notes for you<textarea className="input" aria-label="Scene notes" rows={3} maxLength={5000} placeholder="Read-aloud text, secrets, where the traps are" defaultValue={scene.notes ?? ''} key={scene.id + 'n'} onBlur={(e) => e.target.value !== (scene.notes ?? '') && patch({ notes: e.target.value })} /></label>
        <label>Folder<input className="input" aria-label="Scene folder" maxLength={60} placeholder="Chapter 1" defaultValue={scene.folder ?? ''} key={scene.id + (scene.folder ?? '')} onBlur={(e) => e.target.value.trim() !== (scene.folder ?? '') && patch({ folder: e.target.value.trim() })} /></label>
        <div className="tt-row">
          <button className="btn sm" onClick={() => sendTable({ t: 'scene.duplicate', id: scene.id })}>Duplicate this scene</button>
          <button className="btn sm" title="Make a new scene from a map file made by Dungeondraft or another map tool" onClick={() => void importUvtt(wsId)}>Import a Universal VTT map</button>
          <button className="btn sm" title="Save this scene, its walls and lights as a map file" onClick={() => void exportUvtt(scene)}>Export as Universal VTT</button>
        </div>
        <SceneToTable scene={scene} />
        {full && <button className="btn sm danger" onClick={async () => { if (await confirmDialog(`“${scene.name}” and every token on it are deleted for good.`, { title: 'Delete scene', okLabel: 'Delete', danger: true })) sendTable({ t: 'scene.delete', id: scene.id }) }}><Trash2 size={13} /> Delete scene</button>}
      </Fold>
    </div>
  )
}

/** A copy of the scene for another table of the world, or the scene itself taken there with all that is on it. */
/** The GM makes everyone, or one player, forget what they explored on the scene. */
function ForgetExplored({ scene }: { scene: Scene }) {
  const members = useTable((s) => s.members)
  const me = useTable((s) => s.you?.id)
  const players = members.filter((m) => m.id !== me)
  const [who, setWho] = useState('')
  return (
    <div className="tt-row">
      {players.length > 0 && (
        <Select className="input" value={who} title="Whose explored map to forget" onChange={setWho}>
          <option value="">Every player</option>
          {players.map((p) => <option key={p.id} value={p.id}>{p.username}</option>)}
        </Select>
      )}
      <button className="btn ghost sm" onClick={() => sendTable({ t: 'fog.reset', sceneId: scene.id, ...(who ? { user: who } : {}) })}>Forget what {who ? 'they' : 'players'} explored</button>
    </div>
  )
}

function SceneToTable({ scene }: { scene: Scene }) {
  const tables = useTable((s) => s.tables)
  const tableId = useTable((s) => s.tableId)
  const others = tables.filter((t) => t.id !== tableId)
  const full = useFullGm()
  if (!others.length) return null
  const go = async (v: string) => {
    const [how, raw] = [v.slice(0, 1), v.slice(2)]
    const table = raw || null
    const name = others.find((t) => (t.id ?? '') === raw)?.name ?? 'that table'
    if (how === 'm' && !(await confirmDialog(`“${scene.name}” goes to ${name} with its tokens, walls and drawings. The people at this table no longer see it.`, { title: 'Move the scene', okLabel: 'Move' }))) return
    sendTable(how === 'm' ? { t: 'scene.move', id: scene.id, table } : { t: 'scene.duplicate', id: scene.id, table })
  }
  return (
    <Select className="input" value="" placeholder="To another table" title="Copy or move this scene to another table" onChange={(v) => void go(v)}>
      <option value="">To another table</option>
      {others.map((t) => <option key={'c' + t.id} value={`c:${t.id ?? ''}`}>Copy to {t.name}</option>)}
      {full && others.map((t) => <option key={'m' + t.id} value={`m:${t.id ?? ''}`}>Move to {t.name}</option>)}
    </Select>
  )
}

/**
 * Which table of the world this is. Shown once the world has more than one, and always to a GM, who can add one
 * (a second group, a side session), rename it or take it away.
 */
function TablePicker({ wsId, gm }: { wsId: string; gm: boolean }) {
  const tables = useTable((s) => s.tables)
  const tableId = useTable((s) => s.tableId)
  // a player sees the tables that have a seat for them
  const shown = gm ? tables : tables.filter((t) => t.open || t.id === tableId)
  if (!gm && shown.length < 2) return null
  const current = tables.find((t) => t.id === tableId)
  const onPick = async (v: string) => {
    try {
      if (v === '*new') {
        const name = await askText('New table', { label: 'Name', placeholder: 'Thursday group', okLabel: 'Create' })
        if (!name?.trim()) return
        const t = await api.createTable(wsId, name.trim())
        joinTable(wsId, t.id)
      } else if (v === '*rename' && tableId) {
        const name = await askText('Rename this table', { label: 'Name', initial: current?.name ?? '', okLabel: 'Rename' })
        if (name?.trim()) { await api.renameTable(tableId, name.trim()); void loadTables() }
      } else if ((v === '*up' || v === '*down') && tableId) {
        // the world's own table stays first; the added ones are put in the new order
        const extra = tables.filter((t) => t.id).map((t) => t.id!)
        const i = extra.indexOf(tableId), j = v === '*up' ? i - 1 : i + 1
        if (i < 0 || j < 0 || j >= extra.length) return
        ;[extra[i], extra[j]] = [extra[j], extra[i]]
        await Promise.all(extra.map((id, n) => api.renameTable(id, undefined, n + 1)))
        void loadTables()
      } else if (v === '*delete' && tableId) {
        if (!(await confirmDialog(`"${current?.name ?? 'This table'}" goes away with its scenes, tokens, drawings and chat. Pages, handouts and tracks stay in the world.`, { title: 'Remove this table', okLabel: 'Remove', danger: true }))) return
        await api.deleteTable(tableId)
        joinTable(wsId, null)
      } else joinTable(wsId, v || null)
    } catch (e: any) { useTable.setState({ error: e.message }) }
  }
  return (
    <Select className="input tt-table" title="Which table" value={tableId ?? ''} onChange={(v) => void onPick(v)}>
      {shown.map((t) => <option key={t.id ?? ''} value={t.id ?? ''}>{t.name}{t.online.length ? ` (${t.online.length} here)` : ''}{gm && t.seats ? ` · ${t.seats} ${t.seats === 1 ? 'seat' : 'seats'}` : ''}</option>)}
      {gm && <option value="*new">New table…</option>}
      {gm && tableId && <option value="*rename">Rename this table…</option>}
      {gm && tableId && tables.findIndex((t) => t.id === tableId) > 1 && <option value="*up">Move this table up</option>}
      {gm && tableId && tables.findIndex((t) => t.id === tableId) < tables.length - 1 && <option value="*down">Move this table down</option>}
      {gm && tableId && <option value="*delete">Remove this table…</option>}
    </Select>
  )
}

/** Who may sit at this table besides its GMs: everyone in the world, or only the people ticked (one group per table). */
function Seats() {
  const settings = useTable((s) => s.settings)
  const members = useTable((s) => s.members)
  const seats = settings.seats ?? []
  const people = members.filter((m) => m.role !== 'owner' && !(settings.gms ?? []).includes(m.id))
  const set = (next: string[]) => sendTable({ t: 'settings.set', patch: { seats: next } })
  return (
    <div className="tt-form" role="group" aria-label="Who sits at this table">
      <b><Users size={13} /> Who sits at this table</b>
      <Select className="input" title="Who may sit here" value={seats.length ? 'some' : 'all'} onChange={(v) => set(v === 'all' ? [] : people.slice(0, 1).map((p) => p.id))}>
        <option value="all">Everyone in the world</option>
        <option value="some">Only the people ticked</option>
      </Select>
      {seats.length > 0 && people.map((p) => (
        <label key={p.id} className="tt-check"><input type="checkbox" checked={seats.includes(p.id)} onChange={(e) => {
          const next = e.target.checked ? [...seats, p.id] : seats.filter((id) => id !== p.id)
          set(next.length ? next : seats)
        }} />{p.username}</label>
      ))}
      {seats.length > 0 && <small className="muted">Others in the world sit at another table. GMs may always sit here.</small>}
    </div>
  )
}

function TablePanel() {
  const online = useTable((s) => s.online)
  const cuesOn = useFeature('cues')
  const downtimeOn = useFeature('downtime')
  const full = useFullGm()
  const settings = useTable((s) => s.settings)
  const members = useTable((s) => s.members)
  const you = useTable((s) => s.you)
  const role = useTable((s) => s.role)
  const gm = role === 'gm'
  const [replaying, setReplaying] = useState(false)
  const [lefty, setLefty] = useState(() => { try { return !!localStorage.getItem('tt-left') } catch { return false } })
  useEffect(() => { document.documentElement.classList.toggle('tt-lefty', lefty) }, [lefty])
  const wsId = useStore((s) => s.wsId)!
  const set = (patch: Record<string, unknown>) => sendTable({ t: 'settings.set', patch })
  const flags = useMemo(() => [
    ['playersMoveOwn', 'Players move their own tokens'],
    ['playersCreateTokens', 'Players add tokens'],
    ['playersSummon', 'Players call summons and familiars beside their own tokens'],
    ['playersEditOwnStats', 'Players change their own hit points and conditions'],
    ['playersOpenDoors', 'Players open and close doors'],
    ['playersDraw', 'Players draw on the map'],
    ['playersPing', 'Players ping the map'],
    ['playersRuler', 'Players share their ruler'],
    ['wallsBlockMovement', 'Walls and closed doors stop tokens (hold Ctrl to pass as GM)'],
    ['showCursors', 'Show everyone’s pointer'],
    ['sharedVision', 'Players see through each other’s tokens'],
    ['spectatorsFog', 'Spectators see what the party sees, not the whole map'],
    ['healthWords', 'Players see how hurt a creature looks (unhurt, bloodied, near death) when its hit points are hidden'],
    ['downFade', 'A token at 0 hit points fades'],
    ['downUnder', 'A token at 0 hit points lies under the others'],
    ['downOut', 'A creature nobody plays leaves the fight at 0 hit points'],
    ['rememberMet', 'The characters meet the people of the wiki they come upon (a "met" relation)'],
    ['rememberTime', 'Rests move the hour at the table and the date in the world'],
    ['rememberPlaces', 'Places played are marked as visited on the world map'],
    ['byPost', 'Play by post: whoever is away is told when their turn comes, and when their downtime is answered'],
  ] as const, [])
  return (
    <div className="tt-form">
      {gm && <FoundPages wsId={wsId} waiting />}
      {role !== 'spectator' && downtimeOn && <Fold id="table-downtime" title="Between sessions"><Downtime /><SystemNotices /></Fold>}
      {gm && cuesOn && <Fold id="table-cues" title="Cue sheet"><CueSheet keyNext={loadKeys().cueNext} keyBack={loadKeys().cueBack} /></Fold>}
      <b><Swords size={13} /> At the table</b>
      <ul className="tt-people">
        {online.map((o) => (
          <li key={o.id}><span className="avatar" style={{ background: colorFor(o.id) }}>{o.username.slice(0, 1).toUpperCase()}</span>{o.username}{o.id === you?.id ? ' (you)' : ''}<small className="muted"> {o.role === 'gm' ? 'GM' : o.role === 'spectator' ? 'watching' : ''}{settings.muted?.includes(o.id) ? ' muted' : ''}</small>
            <span className="grow" />
            {full && o.id !== you?.id && o.role !== 'gm' && (
              <>
                <button className="btn ghost sm" aria-label={`${settings.muted?.includes(o.id) ? 'Unmute' : 'Mute'} ${o.username}`} onClick={() => sendTable({ t: 'user.mute', user: o.id, muted: !settings.muted?.includes(o.id) })}>{settings.muted?.includes(o.id) ? 'Unmute' : 'Mute'}</button>
                <button className="btn ghost sm" aria-label={`Send ${o.username} away`} title="Disconnects them; they can open the table again" onClick={() => sendTable({ t: 'user.kick', user: o.id })}>Kick</button>
                <button className="btn ghost sm danger" aria-label={`Ban ${o.username}`} onClick={async () => { if (await confirmDialog(`${o.username} is disconnected and cannot open this table until you let them back in.`, { title: 'Ban from the table', okLabel: 'Ban', danger: true })) sendTable({ t: 'user.ban', user: o.id, banned: true }) }}>Ban</button>
              </>
            )}
          </li>
        ))}
      </ul>
      {full && (settings.banned ?? []).length > 0 && (
        <ul className="tt-people" aria-label="Banned from the table">
          {(settings.banned ?? []).map((id) => <li key={id}><span className="grow">{members.find((m) => m.id === id)?.username ?? 'Someone'} <small className="muted">banned</small></span><button className="btn sm" aria-label={`Let ${members.find((m) => m.id === id)?.username ?? 'them'} back in`} onClick={() => sendTable({ t: 'user.ban', user: id, banned: false })}>Let back in</button></li>)}
        </ul>
      )}
      <div className="tt-form" role="group" aria-label="Playing in person">
        <b>Playing in person</b>
        <p className="muted tt-hint">A screen for the table, on a TV or a screen laid flat: the map as the party sees it, the order of play in a fight, and nothing to click. Open it on that screen's browser (signed in with any account of this world). Phones stay each player's own screen.</p>
        <div className="tt-row">
          <button className="btn sm" onClick={() => window.open(screenUrl(wsId, useTable.getState().tableId), '_blank', 'noopener')}>Open the table's screen</button>
          <button className="btn sm ghost" onClick={async () => { try { await navigator.clipboard.writeText(screenUrl(wsId, useTable.getState().tableId)); await alertDialog('The address of the screen is copied.', 'Table screen') } catch { await alertDialog(screenUrl(wsId, useTable.getState().tableId), 'Address of the table screen') } }}>Copy its address</button>
        </div>
      </div>
      <PerfBox k="large" label="Larger text: name plates on the map, chat and panels" />
      <label className="tt-check"><input type="checkbox" checked={lefty} onChange={(e) => { setLefty(e.target.checked); try { localStorage.setItem('tt-left', e.target.checked ? '1' : '') } catch { /* private window */ } }} />Panel on the left (for left-handed use)</label>
      <div className="tt-form" role="group" aria-label="Slower machine">
        <b>If the table is slow</b>
        <PerfBox k="light" label="Lighter drawing: coarser fog, no weather, no moving lights or effects" />
        <PerfBox k="noDice" label="No tumbling dice when someone rolls" />
        <PerfBox k="quiet" label="No chime when my turn comes" />
        <PerfBox k="show" label="Show frames per second" />
      </div>
      <div className="tt-form" role="group" aria-label="Keys">
        <b>Keys</b>
        {KEY_ACTIONS.filter((a) => !a.gm || gm).map((a) => <KeyField key={a.id} action={a.id} label={a.label} />)}
      </div>
      {gm && <button className="btn sm" title="Watch the last session again: tokens moving over the map, and what was said" onClick={() => setReplaying(true)}>Replay the last session</button>}
      {replaying && <Replay wsId={wsId} tableId={useTable.getState().tableId} onClose={() => setReplaying(false)} />}
      {gm && <button className="btn sm" title="Ask everyone whether they are ready" onClick={() => sendTable({ t: 'ready.start' })}>Ready check</button>}
      {full && <Seats />}
      {gm && !full && <p className="muted tt-hint">You are an assistant GM: you run scenes, tokens and combat. The table's rules and its people stay with its GMs.</p>}
      {full && (
        <>
          <b><Crosshair size={13} /> Rules of the table</b>
          {flags.map(([k, label]) => <label key={k} className="tt-check"><input type="checkbox" checked={!!settings[k]} onChange={(e) => set({ [k]: e.target.checked })} />{label}</label>)}
          <b>Rules the table applies for you</b>
          <p className="muted" style={{ fontSize: 12, margin: 0 }}>All off, so you play by hand until you choose. They apply to tokens linked to a sheet.</p>
          <label className="tt-row">Turn timer
            <Select className="input tt-type" value={String(settings.turnTimer ?? 0)} onChange={(v) => set({ turnTimer: Number(v) })}>
              {[0, 30, 60, 90, 120, 180, 300].map((n) => <option key={n} value={String(n)}>{n ? (n < 60 ? `${n} seconds` : n % 60 ? `${n / 60} minutes` : `${n / 60} minute${n === 60 ? '' : 's'}`) : 'None'}</option>)}
            </Select>
          </label>
          {([['damage', 'Damage types: resistance, vulnerability and immunity'], ['concentration', 'Concentration saves when someone who concentrates is hurt'], ['deathSaves', 'Falling unconscious at 0 hit points, and death saves'], ['attacks', 'Attacks and saves rolled against targets, with the damage applied']] as const).map(([k, label]) => (
            <label key={k} className="tt-check"><input type="checkbox" checked={settings.automation[k]} onChange={(e) => set({ automation: { ...settings.automation, [k]: e.target.checked } })} />{label}</label>
          ))}
          <b>Also runs the table</b>
          {members.filter((m) => m.role !== 'owner' && m.role !== 'viewer').map((m) => (
            <label key={m.id} className="tt-check"><input type="checkbox" checked={settings.gms.includes(m.id)} onChange={(e) => set({ gms: e.target.checked ? [...settings.gms, m.id] : settings.gms.filter((g) => g !== m.id), ...(e.target.checked ? { assistants: (settings.assistants ?? []).filter((g) => g !== m.id) } : {}) })} />{m.username}</label>
          ))}
          <b>Assistant GMs</b>
          <p className="muted tt-hint">They see what you see and run scenes, tokens, walls and combat, but cannot change these rules, mute, kick or ban, or delete scenes.</p>
          {members.filter((m) => m.role !== 'owner' && !settings.gms.includes(m.id)).map((m) => (
            <label key={m.id} className="tt-check"><input type="checkbox" checked={(settings.assistants ?? []).includes(m.id)} onChange={(e) => set({ assistants: e.target.checked ? [...(settings.assistants ?? []), m.id] : (settings.assistants ?? []).filter((g) => g !== m.id) })} />{m.username}</label>
          ))}
        </>
      )}
    </div>
  )
}

/** One shortcut: click the box and press the letter or number it should have from now on (kept in this browser). */
function KeyField({ action, label }: { action: KeyAction; label: string }) {
  const [keys, setKeys] = useState(loadKeys)
  const [error, setError] = useState('')
  return (
    <div className="tt-row">
      <span className="grow">{label}</span>
      <input className="input tt-num" aria-label={label} value={keys[action].toUpperCase()} readOnly maxLength={1} title="Click, then press the key"
        onKeyDown={(e) => {
          if (e.key === 'Tab') return
          e.preventDefault(); e.stopPropagation()
          const r = bind(keys, action, e.key)
          if ('error' in r) { setError(r.error); return }
          setError(''); setKeys(r.keys); saveKeys(r.keys); window.dispatchEvent(new Event('tt-keys'))
        }} />
      <button className="btn ghost sm" aria-label={`Reset to ${DEFAULT_KEYS[action].toUpperCase()} (${action})`} disabled={keys[action] === DEFAULT_KEYS[action]} onClick={() => { const next = { ...keys, [action]: DEFAULT_KEYS[action] }; setKeys(next); saveKeys(next); setError(''); window.dispatchEvent(new Event('tt-keys')) }}>Reset</button>
      {error && <small role="alert" className="muted">{error}</small>}
    </div>
  )
}

/** One option for a slow machine, kept in this browser. */
/** Says out loud, for a screen reader, what changes on the map without a click: whose turn it is, a new round, and where a token went with the arrow keys. */
function Announcer() {
  const [said, setSaid] = useState('')
  useEffect(() => useTable.subscribe((s, prev) => {
    const c = s.combat, p = prev.combat
    if (c.active && (c.turn !== p.turn || c.round !== p.round)) {
      const who = c.list.find((x) => x.id === c.turn)
      const mine = !!who?.tokenId && !!s.you && !!s.tokens.find((t) => t.id === who.tokenId)?.owners.includes(s.you.id)
      setSaid(`${c.round !== p.round ? `Round ${c.round}. ` : ''}${who ? (mine ? `Your turn, ${who.name}.` : `${who.name}'s turn.`) : ''}`)
    } else if (!c.active && p.active) setSaid('The fight is over.')
    const sc = s.scenes.find((x) => x.id === s.sceneId)
    if (sc && s.selected.length === 1 && s.selected[0] === prev.selected[0]) {
      const t = s.tokens.find((x) => x.id === s.selected[0]), was = prev.tokens.find((x) => x.id === s.selected[0])
      if (t && was && (t.x !== was.x || t.y !== was.y)) setSaid(`${t.name || 'The token'} is at column ${Math.floor(t.x / sc.gridSize) + 1}, row ${Math.floor(t.y / sc.gridSize) + 1}.`)
    }
  }), [])
  return <div className="sr-only" role="status" aria-live="polite">{said}</div>
}

function PerfBox({ k, label }: { k: keyof Perf; label: string }) {
  const [perf, setPerf] = useState(loadPerf)
  useEffect(() => { const on = () => setPerf(loadPerf()); window.addEventListener('tt-perf', on); return () => window.removeEventListener('tt-perf', on) }, [])
  return <label className="tt-check"><input type="checkbox" checked={perf[k]} onChange={(e) => savePerf({ ...loadPerf(), [k]: e.target.checked })} />{label}</label>
}

/** With a date set in the world, the table's hour follows it: a GM who moves the world's clock on (on the timeline, on Home)
 * moves the table's time of day too. Only an open table of a GM sends it, and only when the clock changed. */
function ClockToTable() {
  const { clock } = useWorldClock()
  const hour = clock?.hour
  useEffect(() => {
    if (hour == null || useTable.getState().settings.hour === hour) return
    sendTable({ t: 'settings.set', patch: { hour } })
  }, [hour])
  return null
}

/** The hour of the day at the table. A scene that follows it is dark at night and light by day, set by the server for everyone.
 * With a date set in the world, moving the hour here moves the world's clock (past midnight into the next day). */
function DaylightControl({ scene }: { scene: Scene }) {
  const hour = useTable((s) => s.settings.hour ?? 12)
  const daylight = useTable((s) => s.settings.daylight ?? [])
  const follows = daylight.includes(scene.id)
  const { clock, cal, canSet, set: setClock } = useWorldClock()
  const set = (patch: Record<string, unknown>) => sendTable({ t: 'settings.set', patch })
  const by = (n: number) => { if (clock && canSet) setClock(addHours(clock, n)); set({ hour: (hour + 24 + n) % 24 }) }
  const to = (h: number) => { if (clock && canSet) setClock({ ...clock, hour: h }); set({ hour: h }) }
  return (
    <div className="tt-form" role="group" aria-label="Time of day">
      <b>Time of day: {String(hour).padStart(2, '0')}:00, {partOfDay(hour)}</b>
      {clock && <span className="muted tt-hint">{formatDate(cal, clock.t)} in the world</span>}
      <div className="tt-row">
        <button className="btn sm" aria-label="One hour earlier" onClick={() => by(-1)}>-1 h</button>
        <input type="range" min={0} max={23} aria-label="Hour of the day" value={hour} onChange={(e) => to(Number(e.target.value))} />
        <button className="btn sm" aria-label="One hour later" onClick={() => by(1)}>+1 h</button>
      </div>
      <label className="tt-check"><input type="checkbox" checked={follows} onChange={(e) => set({ daylight: e.target.checked ? [...daylight, scene.id] : daylight.filter((x) => x !== scene.id) })} />This scene follows the time of day</label>
    </div>
  )
}

/** What can be done to the walls picked with the wall tool's Select: their height, doors open or shut, cut one in two, make two one, delete. */
function WallPickTools({ pick, at, unit, onClear }: { pick: import('../tabletop/fog').Wall[]; at: { x: number; y: number } | null; unit: string; onClear: () => void }) {
  const [top, setTop] = useState('')
  const same = pick.length && pick.every((w) => (w.top ?? 0) === (pick[0].top ?? 0)) ? pick[0].top ?? 0 : null
  useEffect(() => setTop(same === null ? '' : same ? String(same) : ''), [pick.map((w) => w.id).join(), same])
  if (!pick.length) return null
  const ids = pick.map((w) => w.id)
  const doors = pick.filter((w) => w.kind === 'door' || w.kind === 'secret')
  const meet = pick.length === 2 && [[pick[0].x1, pick[0].y1], [pick[0].x2, pick[0].y2]].some(([x, y]) => [[pick[1].x1, pick[1].y1], [pick[1].x2, pick[1].y2]].some(([a, b]) => Math.hypot(a - x, b - y) < 1))
  return (
    <>
      <span className="tt-hint-inline">{pick.length === 1 ? '1 wall' : `${pick.length} walls`}</span>
      <label className="tt-inline" title="0 or empty: up to the ceiling">Height<input className="input tt-num" type="number" min={0} aria-label="Height of the picked walls" value={top} placeholder={same === null ? 'mixed' : 'full'} onChange={(e) => setTop(e.target.value)} onBlur={() => { const n = Math.max(0, Number(top) || 0); if (n !== same) sendTable({ t: 'wall.bulk', ids, patch: { top: n } }) }} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />{unit}</label>
      {doors.length > 0 && <button className="btn sm" onClick={() => sendTable({ t: 'wall.bulk', ids: doors.map((w) => w.id), patch: { open: !doors.every((w) => w.open) } })}>{doors.every((w) => w.open) ? 'Shut the doors' : 'Open the doors'}</button>}
      {pick.length === 1 && at && <button className="btn sm" title="Cut the wall in two where you clicked it" onClick={() => { sendTable({ t: 'wall.split', id: pick[0].id, x: at.x, y: at.y }); onClear() }}>Split</button>}
      {pick.length === 2 && <button className="btn sm" disabled={!meet} title={meet ? 'Make the two walls one, end to end' : 'Only walls that meet at an end can be made one'} onClick={() => { sendTable({ t: 'wall.join', ids: [pick[0].id, pick[1].id] }); onClear() }}>Join</button>}
      <button className="btn sm danger" onClick={() => { sendTable({ t: 'wall.delete', ids: ids.slice(0, 200) }); onClear() }}>Delete</button>
    </>
  )
}

/** Lets the browser show a notice when your turn comes or your downtime is answered while Chronicle is in the background. */
function SystemNotices() {
  const byPost = useTable((s) => !!s.settings.byPost)
  const [state, setState] = useState(() => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission))
  if (!byPost || state === 'unsupported') return null
  if (state === 'granted') return <small className="muted">This browser tells you when your turn comes while Chronicle is in the background.</small>
  if (state === 'denied') return <small className="muted">This browser was told not to show notices from Chronicle. Its site settings can allow them again.</small>
  return <button className="btn sm" onClick={async () => setState(await askForSystemNotices())}>Tell me in this browser when my turn comes</button>
}
