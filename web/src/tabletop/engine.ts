import { Application, Color, ColorMatrixFilter, Container, Graphics, Sprite, Text, Texture, TilingSprite } from 'pixi.js'
import { darknessOf, FogLayer, overWall, type Light, type Rect, type Wall } from './fog'
import { bankTexture, blobTexture, cloudTexture, conditionFx, elementOf, mix, patternTexture, snowTexture, vignetteTexture, type ConditionFx, type Element } from './fx'
import type { Pin } from './state'
import type { DrawKind, Drawing, Tile } from './state'
import { formatDistance, gridOrigin, hexCentres, hexCorners, inTemplate, measure, snap, snapHalf, tokenDistance, tokenPixels, heightOf, type Pt } from './grid'
import { blockedPath, reach } from './movement'
import { terrainExtra, type TerrainArea } from './terrain'
import { fitInside, needsPieces, pieceLimit, pieces, type Piece } from './picture'
import { isLightSource, type Cursor, type Ruler, type Scene, type Token, type Weather } from './state'
import { inReveal, revealPolys, roomAt, simplify, type Reveal } from './reveal'

// The picture of a scene: background, grid, tokens, rulers, pings and other people's cursors, drawn with WebGL.
// The engine knows nothing about the network. It reports what the person did through hooks and shows what it is told.

export interface Hooks {
  canMove(t: Token): boolean
  /** how far a token may still walk this turn, in the scene's units, or null when that is not known */
  moveLeft(t: Token): number | null
  onMove(moves: { id: string; x: number; y: number }[]): void
  onSelect(ids: string[]): void
  onPing(p: Pt): void
  onCursor(p: Pt): void
  onRuler(points: Pt[] | null): void
  onWallAdd(walls: { x1: number; y1: number; x2: number; y2: number; kind: Wall['kind'] }[]): void
  onWallErase(id: string): void
  /** wall ends were dragged somewhere else */
  onWallMove(updates: { id: string; patch: Partial<Pick<Wall, 'x1' | 'y1' | 'x2' | 'y2'>> }[]): void
  /** walls picked with the wall tool's Select: their ids, and where the last one was clicked (to cut it there) */
  onWallSelect?(ids: string[], at: Pt | null): void
  onDoor(id: string): void
  onDoorLock(id: string, locked: boolean): void
  /** the GM showed an area to the players, or took one back */
  onReveal(r: Reveal): void
  onUnreveal(id: string): void
  /** the GM put the fog back over an area the players explored */
  onForget(r: Reveal): void
  /** the GM clicked out the outline of a region */
  onRegionShape?(points: Pt[]): void
  /** something the person should be told in a line (a room that the walls do not close in) */
  onNotice?(text: string): void
  /** the GM held Alt and Shift: ping here and bring everyone to look at it */
  onPull(p: Pt): void
  onPinPlace(p: Pt): void
  /** the GM clicked empty ground with the light tool */
  onLightPlace(p: Pt): void
  onPin(pin: Pin): void
  onPinDelete(id: string): void
  onExplored(png: string): void
  onDraw(d: { kind: DrawKind; points: Pt[]; color: string; width: number; fill: string }): void
  onText(p: Pt, done: (text: string | null) => void): void
  onDrawErase(id: string): void
  onDrawMove(id: string, dx: number, dy: number): void
  onTileSelect(id: string | null): void
  onTileMove(id: string, x: number, y: number): void
  /** a drawing or a pin was clicked (to edit it in the panel), or empty ground (null) */
  onDrawSelect(id: string | null): void
  onPinSelect(id: string | null): void
  onPinMove(id: string, x: number, y: number): void
  /** the GM dragged a box over cells of the map's own grid, to line the scene's grid up with it */
  onAlign(r: { x: number; y: number; w: number; h: number }): void
  /** a token was right-clicked (or held down on a touch screen): open its menu at this point of the page */
  onTokenMenu(id: string, at: Pt): void
  /** the mouse rests on a token (its id and the point of the page), or left it (null) */
  onHover?(id: string | null, at: Pt): void
  colorOf(userId: string): number
}
export type Tool = 'select' | 'ruler' | 'wall' | 'erase' | 'draw' | 'reveal' | 'conceal' | 'forget' | 'region' | 'pin' | 'light' | 'align'
/** How the GM marks an area to show or to put the fog back over: a box, corners clicked one by one, a brush, or the room clicked. */
export type FogShape = 'rect' | 'poly' | 'brush' | 'room'

const textures = new Map<string, Promise<Texture | null>>()
/** Images come from our own server behind the login cookie, so they are fetched rather than handed to the loader by address. */
function loadTexture(url: string) {
  let p = textures.get(url)
  if (!p) {
    p = fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('missing')))).then((b) => createImageBitmap(b)).then((bmp) => Texture.from(bmp)).catch(() => null)
    textures.set(url, p)
  }
  return p
}

/** A map picture ready to draw: one texture, or for a picture too large for the graphics card, pieces of it side by side; small is the whole of it at a size the card holds (for the darkvision view). */
interface Picture { parts: { tex: Texture; at: Piece }[]; w: number; h: number; small: Texture }
const pictures = new Map<string, Promise<Picture | null>>()
function loadPicture(url: string, maxTexture: number) {
  let p = pictures.get(url)
  if (!p) {
    p = (async (): Promise<Picture | null> => {
      const r = await fetch(url)
      if (!r.ok) return null
      const bmp = await createImageBitmap(await r.blob())
      const w = bmp.width, h = bmp.height
      if (!needsPieces(w, h, maxTexture)) { const tex = Texture.from(bmp); return { parts: [{ tex, at: { x: 0, y: 0, w, h } }], w, h, small: tex } }
      const size = Math.min(4096, pieceLimit(maxTexture))
      const parts = await Promise.all(pieces(w, h, size).map(async (at) => ({ at, tex: Texture.from(await createImageBitmap(bmp, at.x, at.y, at.w, at.h)) })))
      const f = fitInside(w, h, size)
      const small = Texture.from(await createImageBitmap(bmp, { resizeWidth: f.w, resizeHeight: f.h, resizeQuality: 'medium' }))
      bmp.close()
      return { parts, w, h, small }
    })().catch(() => null)
    pictures.set(url, p)
  }
  return p
}

/** How full the bar is for each word a player may be told instead of hit points. */
const HEALTH_FILL: Record<string, number> = { Unhurt: 100, Hurt: 70, Bloodied: 40, 'Near death': 15, Down: 0 }

const videoKinds = new Map<string, Promise<boolean>>()
/** Is the map picture at this address a looping video? Asked once, from the type the server gives it. */
function isVideoUrl(url: string) {
  let p = videoKinds.get(url)
  if (!p) { p = fetch(url, { method: 'HEAD' }).then((r) => (r.headers.get('content-type') ?? '').startsWith('video/')).catch(() => false); videoKinds.set(url, p) }
  return p
}
function makeVideo(url: string): Promise<HTMLVideoElement | null> {
  return new Promise((resolve) => {
    const v = document.createElement('video')
    v.muted = true; v.loop = true; v.playsInline = true; v.autoplay = true; v.preload = 'auto'
    v.onloadeddata = () => resolve(v)
    v.onerror = () => resolve(null)
    v.src = url
    void v.play().catch(() => undefined)
  })
}

interface TokenView { box: Container; token: Token; key: string; /** the moving effects of its conditions */ fx: ConditionFx[]; invisible: boolean }
/** A spark, a puff or a mote rising from a token with a condition. */
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; kind: ConditionFx; spin: number }
/** The inside of a spell area, moving: its pattern drifts and its edge breathes. */
interface Template { tile: TilingSprite; edge: Graphics; ring: Graphics | null; el: Element; cell: number }
const PARTICLE_CAP = 500
/** How often what moves on its own is painted, in milliseconds (about 30 frames a second). */
const AMBIENT_FRAME_MS = 33
/** How many particles a second each effect gives off. */
const FX_RATE: Partial<Record<ConditionFx, number>> = { embers: 14, haze: 5, haste: 9, fear: 5, charm: 4, sleep: 1.1, holy: 6 }

const HIT_PAD = 4
/** Tokens further than this many cells away jump rather than slide (a token sent across the map). */
const GLIDE_CELLS = 15

/** The person asked their system for less movement on screen. */
const lessMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Hit points and temporary hit points together, to see what a change did; null when they are not known. */
function hpTotal(t: Token | undefined): number | null {
  const hp = t?.data?.hp as { value?: number; max?: number; temp?: number } | undefined
  return hp && typeof hp.value === 'number' ? hp.value + (hp.temp ?? 0) : null
}

/** A number (or a word) rising off a token after damage or healing, and a flash round it on a hit. */
interface Floater { id: string; label: Text; born: number; flash: Graphics | null; r: number }

export class TableEngine {
  private app = new Application()
  private ready = false
  private gone = false
  private world = new Container()
  private bg = new Container()
  private gridG = new Graphics()
  private tokenLayer = new Container()
  /** The tokens the player looks through: never cut by the sight mask that the other tokens are cut to. */
  private ownLayer = new Container()
  private overlay = new Container()
  private scene: Scene | null = null
  private views = new Map<string, TokenView>()
  private selected = new Set<string>()
  private tokens = new Map<string, Token>()
  private fitted = ''
  private tool: Tool = 'select'
  private pings: { g: Graphics; born: number }[] = []
  private others = new Container()
  private ruleG = new Graphics()
  /** the tokens each person has targeted, drawn as rings in their colour; one's own show how far away they are */
  private targetLayer = new Container()
  private targets: { user: string; ids: string[] }[] = []
  private ruleLabel = new Text({ text: '', style: { fontSize: 14, fill: 0xffffff, fontFamily: 'sans-serif', stroke: { color: 0x000000, width: 3 } } })
  private marquee = new Graphics()
  private wallG = new Graphics()
  private triggerG = new Graphics()
  /** A colour over the whole scene (candle light, dusk), under the fog. */
  private ambientG = new Graphics()
  /** Rain or snow over the screen (not the map), drawn while the scene has any. */
  private weatherG = new Graphics()
  private weather: Weather = 'none'
  private drops: { x: number; y: number; v: number; s: number }[] = []
  /** banks of fog drifting over the screen, the glare of lightning, and the dark corners of a dark scene */
  private banks = [new TilingSprite({ texture: bankTexture() }), new TilingSprite({ texture: bankTexture() })]
  private glare = new Graphics()
  private vignette = new Sprite(vignetteTexture())
  private vignetteMask = new Graphics()
  private overMap = new Container()
  /** snow that has settled on the ground, thicker the longer it snows */
  private settled = new TilingSprite({ texture: snowTexture() })
  private snowSince = 0
  private nextBolt = 0
  private boltAt = -1e9
  private lights: Light[] = []
  /** sparks and puffs over tokens with conditions */
  private fxG = new Graphics()
  private particles: Particle[] = []
  private templates: Template[] = []
  /** clouds of fog and darkness that turn slowly, in the GM's view */
  private spinners: { node: Container; speed: number }[] = []
  private lastFrame = performance.now()
  private stone = (() => { const f = new ColorMatrixFilter(); f.desaturate(); f.tint(0xb9b2a6, true); return f })()
  private triggers: { x: number; y: number; radius: number; fired: boolean; shape?: Pt[] | null; quiet?: boolean; terrain?: boolean }[] = []
  /** difficult terrain from regions, counted in the cost of a walk like terrain drawings */
  private regionTerrain: TerrainArea[] = []
  /** where no weather falls: one outline for the rain and snow over the screen, one for the snow settled on the map */
  private quietFall = new Graphics()
  private quietSettled = new Graphics()
  private drawLayer = new Container()
  private tileBg = new Container()
  private tileOver = new Container()
  private tileGm = new Container()
  private tileSel = new Graphics()
  private tiles: Tile[] = []
  private tileBoxes = new Map<string, Container>()
  private selectedTile: string | null = null
  private drawStyle: { kind: DrawKind; color: string; width: number; fill: string } = { kind: 'free', color: '#ff5252', width: 4, fill: '' }
  private drawings: Drawing[] = []
  private stroke: Pt[] = []
  private strokeG = new Graphics()
  private wallPreview = new Graphics()
  private walls: Wall[] = []
  private wallKind: Wall['kind'] = 'wall'
  private wallShape: 'line' | 'rect' | 'select' = 'line'
  private wallSel = new Set<string>()
  private pins: Pin[] = []
  private pinLayer = new Container()
  private pinViews = new Map<string, Container>()
  /** the drawing or pin being edited in the panel, outlined on the map */
  private picked: { kind: 'draw' | 'pin'; id: string } | null = null
  private pickG = new Graphics()
  /** corners of a polygon being drawn, one click each */
  private polyPts: Pt[] = []
  private reveals: Rect[] = []
  private revealG = new Graphics()
  private wallPoly: Pt[] = []
  private lastClick = { t: 0, x: 0, y: 0 }
  private fogShape: FogShape = 'rect'
  /** across the brush, in cells */
  private brushCells = 2
  private fogPoly: Pt[] = []
  private brushPts: Pt[] = []
  private fog!: FogLayer
  private turnId: string | null = null
  private me = { id: '', gm: true, canDoors: false }
  /** walls stop dragged tokens (the GM passes by holding Ctrl) */
  private wallsBlock = true
  /** The GM looking through the eyes of players or tokens: fog, darkness, secret doors and hidden tokens work as they do for them. */
  private preview: { users: string[]; tokens: string[] } | null = null
  private explored: string | null = null
  /** Does this person see everything? False for players, and for a GM who is previewing. */
  private get gmView() { return this.me.gm && !this.preview }
  /** The GM sees the scene's light, softened, unless they switched that off. */
  private gmLight = true
  private get fogMode() { return this.gmView ? (this.gmLight ? 'gm' as const : 'off' as const) : 'player' as const }
  setGmLight(on: boolean) { this.gmLight = on; if (this.ready) this.fog.configure(this.scene, this.fogMode) }
  private shared = false
  private isViewer(t: Token) { const p = this.preview; return t.data?.sharedSight === true || (p ? p.tokens.includes(t.id) || t.owners.some((o) => p.users.includes(o)) : this.shared ? t.owners.length > 0 : t.owners.includes(this.me.id)) }
  private drag: null | { kind: 'pan' | 'tokens' | 'ruler' | 'marquee' | 'draw' | 'tile' | 'wallend' | 'wallrect' | 'wallsel' | 'revealrect' | 'alignrect' | 'drawmove' | 'pinmove' | 'brush'; /** the drawing being moved */ drawing?: Drawing; /** the pin being moved */ pin?: Pin; start: Pt; screen: Pt; origins?: Map<string, Pt>; lead?: string; /** how far dragged tokens are from where they started, and how far they were when last sent */ off?: Pt; sentOff?: Pt; moved: boolean; sent: number; /** wall ends that move together, and where they went */ ends?: { id: string; end: 1 | 2 }[]; to?: Pt; /** the mouse button that began it */ button?: number } = null
  private pointers = new Map<number, Pt>()
  private pinch: null | { dist: number; scale: number } = null
  private longPress: number | undefined
  private lastCursor = 0
  private raf = 0
  private needFit = false
  private activeUntil = 0
  /** tokens on their way from where they were to where the server put them */
  private glides = new Map<string, { fx: number; fy: number; tx: number; ty: number; start: number; dur: number }>()
  private floaters: Floater[] = []
  private floatLayer = new Container()
  /** the token under the mouse, for the hover card */
  private hoverId: string | null = null
  /** what a token at 0 hit points looks like at this table */
  private downed = { fade: true, under: true }
  private grey = (() => { const f = new ColorMatrixFilter(); f.desaturate(); return f })()

  constructor(private host: HTMLElement, private hooks: Hooks) {}

  async init() {
    const bg = getComputedStyle(this.host).getPropertyValue('--bg-side').trim() || '#17181b'
    await this.app.init({ resizeTo: this.host, background: new Color(bg).toNumber(), antialias: true, autoDensity: true, resolution: window.devicePixelRatio || 1 })
    if (this.gone) { this.app.destroy(true, { children: true }); return }
    this.ready = true
    this.host.appendChild(this.app.canvas)
    this.app.canvas.style.touchAction = 'none'
    // for a screen reader the map is one picture with words; what is on it is in the panels
    this.app.canvas.setAttribute('role', 'img')
    if (this.words) this.app.canvas.setAttribute('aria-label', this.words)
    this.fog = new FogLayer(this.app)
    this.fog.setDetail(this.perf.light); this.fog.still = this.still
    this.fog.onExplored = (png) => { if (!this.preview) this.hooks.onExplored(png) }
    // which tokens show is decided again once the fog is drawn: before that it still has the sight from before the change
    this.fog.onDrawn = () => { if (this.ready && !this.gmView && !(this.drag?.kind === 'tokens' && this.drag.moved)) this.applyTokenVisibility(); this.poke(); }
    // the outlines of places with no weather ride with the map; as masks they are never drawn themselves
    this.world.addChild(this.quietFall, this.quietSettled)
    this.world.addChild(this.bg, this.fog.nightView, this.settled, this.gridG, this.tileBg, this.drawLayer, this.tokenLayer, this.ownLayer, this.fxG, this.floatLayer, this.tileOver, this.tileGm, this.ambientG, this.fog.view, this.revealG, this.pinLayer, this.wallG, this.triggerG, this.others, this.targetLayer, this.ruleG, this.ruleLabel, this.overlay, this.wallPreview, this.strokeG, this.tileSel, this.marquee, this.pickG)
    this.ruleLabel.visible = false
    // dark corners and fog banks lie over the map only, not over the empty space around it
    this.overMap.addChild(this.vignette, ...this.banks)
    this.overMap.mask = this.vignetteMask
    this.app.stage.addChild(this.world, this.vignetteMask, this.overMap, this.weatherG, this.glare)
    for (const n of [this.weatherG, this.vignette, this.glare, this.settled, this.fxG, this.floatLayer, ...this.banks]) n.eventMode = 'none'
    this.weatherG.visible = false
    this.vignette.tint = 0x000000
    this.vignette.visible = false
    this.glare.blendMode = 'add'
    this.settled.visible = false
    this.settled.alpha = 0
    this.banks.forEach((b, i) => { b.visible = false; b.tileScale.set(i ? 2.2 : 3.4); b.alpha = i ? 0.3 : 0.4 })
    const c = this.app.canvas
    c.addEventListener('pointerdown', this.down)
    c.addEventListener('pointermove', this.move)
    c.addEventListener('pointerup', this.up)
    c.addEventListener('pointercancel', this.up)
    c.addEventListener('pointerleave', () => this.setHover(null, { x: 0, y: 0 }))
    c.addEventListener('wheel', this.wheel, { passive: false })
    c.addEventListener('contextmenu', (e) => e.preventDefault())
    // the picture is painted only while something is happening, so an idle table costs nothing
    this.app.ticker.stop()
    window.addEventListener('resize', this.poke)
    this.raf = requestAnimationFrame(this.loop)
    if (this.scene) this.setScene(this.scene)
    this.drawWalls()
    this.setTokens([...this.tokens.values()])
  }

  destroy() {
    this.gone = true
    this.videoEl?.pause(); this.videoEl = null
    clearTimeout(this.longPress)
    if (!this.ready) return
    cancelAnimationFrame(this.raf)
    window.removeEventListener('resize', this.poke)
    this.fog.destroy()
    this.app.destroy(true, { children: true })
  }

  // ---------- what to show ----------

  setScene(scene: Scene | null) { this.poke();
    const changed = this.scene?.id !== scene?.id || this.scene?.bg !== scene?.bg
    this.scene = scene
    if (!this.ready) return
    this.drawGrid()
    if (changed) this.drawBackground()
    if (scene && this.fitted !== scene.id) { this.fitted = scene.id; this.needFit = true; this.fit() }
    for (const v of this.views.values()) this.layout(v)
    this.fog.configure(scene, this.fogMode)
    this.setWeather(scene?.weather ?? 'none')
    // the ambient colour grades the scene: it colours the light rather than laying a sheet of colour over the map
    this.ambientG.clear()
    this.ambientG.blendMode = 'multiply'
    if (scene?.ambient) this.ambientG.rect(0, 0, scene.width, scene.height).fill({ color: mix(0xffffff, Number.parseInt(scene.ambient.slice(1), 16) || 0xffffff, 0.42) })
    if (scene) { this.settled.width = scene.width; this.settled.height = scene.height }
    for (const v of this.views.values()) this.placeShadow(v)
    this.refreshVision()
  }

  /** The hour of the day when the scene's darkness follows it (for the colour of the sky and where the sun casts shadows), or null. */
  setDaylight(hour: number | null) {
    this.poke()
    this.fog?.setHour(hour)
  }

  private async drawBackground() {
    const scene = this.scene
    this.bg.removeChildren().forEach((c) => c.destroy())
    if (!scene) return
    const base = new Graphics().rect(0, 0, scene.width, scene.height).fill({ color: 0x20222a })
    this.bg.addChild(base)
    this.fog.setNightPicture(null)
    if (!scene.bg) return
    this.videoEl?.pause(); this.videoEl = null
    const video = (await isVideoUrl(scene.bg)) ? await makeVideo(scene.bg) : null
    const pic = video ? null : await loadPicture(scene.bg, this.maxTexture())
    this.poke()
    if ((!video && !pic) || this.scene?.id !== scene.id || this.scene.bg !== scene.bg || this.gone) { video?.pause(); return }
    if (video) {
      this.videoEl = video
      if (this.perf.light) video.pause()
      const tex = Texture.from(video)
      const sprite = new Sprite(tex)
      sprite.width = scene.width
      sprite.height = scene.height
      this.bg.addChild(sprite)
      this.fog.setNightPicture(tex)
      return
    }
    // the picture is stretched over the scene; a large one is drawn in pieces, each where it belongs
    const kx = scene.width / pic!.w, ky = scene.height / pic!.h
    for (const { tex, at } of pic!.parts) {
      const sprite = new Sprite(tex)
      sprite.position.set(at.x * kx, at.y * ky)
      sprite.width = at.w * kx
      sprite.height = at.h * ky
      this.bg.addChild(sprite)
    }
    this.fog.setNightPicture(pic!.small)
  }

  /** The largest texture this graphics card takes, in pixels a side. */
  private maxTexture(): number {
    const r = this.app.renderer as unknown as { gl?: WebGLRenderingContext; gpu?: { device?: { limits?: { maxTextureDimension2D?: number } } } }
    const n = r.gl ? Number(r.gl.getParameter(r.gl.MAX_TEXTURE_SIZE)) : r.gpu?.device?.limits?.maxTextureDimension2D
    return n && Number.isFinite(n) ? n : 4096
  }

  private drawGrid() {
    const g = this.gridG
    g.clear()
    const s = this.scene
    if (!s || s.grid === 'none') return
    const w = s.width, h = s.height
    const gridColor = Number.parseInt((s.gridColor ?? '#ffffff').slice(1), 16) || 0xffffff, gridAlpha = s.gridOpacity ?? 0.28
    const paint = () => { g.stroke({ width: 1, color: 0x000000, alpha: 0.35, pixelLine: true }) }
    if (s.grid === 'square') {
      const o = gridOrigin(s)
      const lines = () => {
        for (let x = o.x; x <= w; x += s.gridSize) g.moveTo(x, 0).lineTo(x, h)
        for (let y = o.y; y <= h; y += s.gridSize) g.moveTo(0, y).lineTo(w, y)
      }
      lines()
      paint()
      lines()
      g.stroke({ width: 1, color: gridColor, alpha: gridAlpha, pixelLine: true })
      return
    }
    const centres = hexCentres(w, h, s)
    for (const pass of [{ width: 1, color: 0x000000, alpha: 0.35, pixelLine: true }, { width: 1, color: gridColor, alpha: gridAlpha, pixelLine: true }]) {
      for (const c of centres) {
        const pts = hexCorners(c, s)
        g.moveTo(pts[0].x, pts[0].y)
        for (let i = 1; i < 6; i++) g.lineTo(pts[i].x, pts[i].y)
        g.closePath()
      }
      g.stroke(pass)
    }
  }

  setTokens(list: Token[]) { this.poke();
    const old = this.tokens
    this.tokens = new Map(list.map((t) => [t.id, t]))
    if (!this.ready) return
    for (const [id, v] of this.views) if (!this.tokens.has(id)) { v.box.destroy({ children: true }); this.views.delete(id); this.glides.delete(id); if (this.hoverId === id) this.setHover(null, { x: 0, y: 0 }) }
    for (const t of list) this.upsert(t, old.get(t.id))
    this.sortLayer()
    if (this.targets.length) this.drawTargets()
    this.refreshVision()
  }

  upsert(t: Token, prev: Token | undefined = this.tokens.get(t.id)) { this.poke();
    this.tokens.set(t.id, t)
    if (!this.ready) return
    const key = [t.image, t.color, t.name, t.size, t.hidden, t.locked, JSON.stringify(t.data.hp ?? t.data.health ?? null), (t.data.conditions ?? []).join(','), JSON.stringify([t.data.shape, t.data.border, t.data.tint, t.data.flip, t.data.nameplate, t.data.elevation, t.data.aura, t.data.auras, t.data.bars, isLightSource(t), isLightSource(t) ? [t.data.light, t.data.obscure] : null])].join('|')
    let v = this.views.get(t.id)
    const fresh = !v
    if (!v || v.key !== key) {
      // a token drawn again (its looks changed) stays where it was on screen, so a slide carries on from there
      const at = v ? { x: v.box.x, y: v.box.y } : null
      v?.box.destroy({ children: true })
      v = { box: new Container(), token: t, key, fx: [], invisible: false }
      if (at) v.box.position.set(at.x, at.y)
      this.views.set(t.id, v)
      this.layerOf(t).addChild(v.box)
      this.build(v)
    }
    v.token = t
    if (!this.gmView && this.tokens.size) this.refreshVision()
    // a token the person is dragging is theirs to place; the server's older position must not pull it back
    if (!(this.drag?.kind === 'tokens' && this.drag.origins?.has(t.id))) this.layout(v, fresh)
    if (prev && !fresh) this.floatChange(v, prev, t)
    // the card of a token that walked away from under the mouse goes with it
    if (this.hoverId === t.id && prev && (prev.x !== t.x || prev.y !== t.y)) this.setHover(null, { x: 0, y: 0 })
  }

  /** Damage or healing rises off the token as a number, and a hit flashes round it; a word a player is told instead rises in its place. */
  private floatChange(v: TokenView, prev: Token, t: Token) {
    if (isLightSource(t)) return
    const before = hpTotal(prev), after = hpTotal(t)
    let text = '', color = 0xffffff, hit = false
    if (before != null && after != null && before !== after) {
      const d = after - before
      const valueSame = (prev.data.hp?.value ?? 0) === (t.data.hp?.value ?? 0)
      text = d > 0 ? `+${d}` : String(d)
      color = d < 0 ? 0xff5252 : valueSame ? 0x5dade2 : 0x66bb6a
      hit = d < 0
    } else if (typeof t.data.health === 'string' && typeof prev.data.health === 'string' && t.data.health !== prev.data.health) {
      text = t.data.health
      const worse = (HEALTH_FILL[t.data.health] ?? 0) < (HEALTH_FILL[prev.data.health] ?? 0)
      color = worse ? 0xffb300 : 0x66bb6a
      hit = worse
    }
    if (!text) return
    const r = this.px(t) / 2
    const label = new Text({ text, style: { fontSize: Math.max(16, r * 0.62), fill: color, fontFamily: 'sans-serif', fontWeight: '800', stroke: { color: 0x000000, width: Math.max(4, r * 0.1) } } })
    label.anchor.set(0.5, 1)
    const flash = hit ? new Graphics() : null
    this.floatLayer.addChild(...(flash ? [flash] : []), label)
    // a token hit many times at once shows the numbers one above the other, not on top of each other
    const stacked = this.floaters.filter((f) => f.id === t.id && performance.now() - f.born < 400).length
    this.floaters.push({ id: t.id, label, born: performance.now() + stacked * 150, flash, r })
    this.placeFloaters(performance.now())
  }

  private placeFloaters(now: number) {
    const still = lessMotion()
    this.floaters = this.floaters.filter((f) => {
      const v = this.views.get(f.id)
      const u = (now - f.born) / 1400
      if (!v || u >= 1 || v.box.destroyed) { f.label.destroy(); f.flash?.destroy(); return false }
      const shown = u >= 0 && v.box.visible
      f.label.visible = shown
      if (f.flash) f.flash.visible = shown
      if (!shown) return true
      const rise = still ? 0 : f.r * 1.1 * (1 - (1 - u) ** 2)
      // never smaller than about 18 pixels on screen, however far out the map is zoomed
      f.label.scale.set(Math.max(1, 18 / (f.label.style.fontSize as number) / this.world.scale.x))
      f.label.position.set(v.box.x, v.box.y - f.r - 4 - rise)
      f.label.alpha = u < 0.55 ? 1 : 1 - (u - 0.55) / 0.45
      if (f.flash) {
        f.flash.clear()
        const w = u * 3.5
        if (w < 1) f.flash.circle(v.box.x, v.box.y, f.r + 3 + (still ? 0 : w * f.r * 0.35)).stroke({ width: Math.max(3, f.r * 0.12), color: 0xff3b30, alpha: 0.85 * (1 - w) })
      }
      return true
    })
  }

  /** What a token at 0 hit points looks like here: faded, and under the living. */
  setDowned(d: { fade: boolean; under: boolean }) {
    if (d.fade === this.downed.fade && d.under === this.downed.under) return
    this.poke()
    this.downed = d
    if (!this.ready) return
    for (const v of this.views.values()) this.layout(v, true)
    this.sortLayer()
  }

  /** At 0 hit points, as far as this person is told (the numbers, or the word Down). */
  private isDown(t: Token) {
    if (isLightSource(t)) return false
    const hp = t.data.hp as { value?: number; max?: number } | undefined
    if (hp && (hp.max ?? 0) > 0) return (hp.value ?? 0) <= 0
    return t.data.health === 'Down'
  }

  /** Front to back is by z, with the fallen under the living when the table wants them there. */
  private depth(t: Token) { return t.z + (this.downed.under && this.isDown(t) ? -10000 : 0) }

  private sortLayer() {
    const order = [...this.views.values()].sort((a, b) => this.depth(a.token) - this.depth(b.token))
    const next = new Map<Container, number>()
    for (const v of order) {
      const p = v.box.parent
      if (!p) continue
      const i = next.get(p) ?? 0
      p.setChildIndex(v.box, i)
      next.set(p, i + 1)
    }
  }

  private px(t: Token) { return this.scene ? tokenPixels(t.size, this.scene) : 70 * t.size }

  /** The outline of a token: round, square with soft corners, or a hexagon. */
  private shapePath(g: Graphics, r: number, shape: string) {
    if (shape === 'square') return g.roundRect(-r, -r, r * 2, r * 2, r * 0.18)
    if (shape === 'hex') return g.poly(Array.from({ length: 6 }, (_, i) => { const a = (Math.PI / 3) * i - Math.PI / 2; return [Math.cos(a) * r, Math.sin(a) * r] }).flat())
    return g.circle(0, 0, r)
  }

  private build(v: TokenView) {
    const t = v.token
    if (isLightSource(t)) return this.buildLight(v)
    const d = this.px(t)
    const r = d / 2
    const shape = (t.data.shape as string) ?? 'round'
    const border = typeof t.data.border === 'string' ? new Color(t.data.border).toNumber() : null
    const conditions = (t.data.conditions ?? []) as string[]
    v.fx = [...new Set(conditions.map(conditionFx).filter((x): x is ConditionFx => !!x))]
    v.invisible = conditions.some((c) => /invisib/i.test(c))
    const stone = conditions.some((c) => /petrif/i.test(c))
    // a soft shadow under the token, cast away from the nearest light
    const shadow = new Sprite(blobTexture())
    shadow.anchor.set(0.5)
    shadow.tint = 0x000000
    shadow.label = 'shadow'
    v.box.addChild(shadow)
    // auras, measured from the token's edge; one the GM keeps to themselves is only an outline
    const old = t.data.aura as { radius?: number; color?: string } | undefined
    const auras: { radius: number; color: string; gm?: boolean }[] = [...(old?.radius && old.color ? [{ radius: old.radius, color: old.color }] : []), ...((t.data.auras as { radius: number; color: string; gm?: boolean }[] | undefined) ?? [])]
    if (this.scene) for (const aura of [...auras].sort((a, b) => b.radius - a.radius)) {
      const ar = (aura.radius / this.scene.dist) * this.scene.gridSize + r
      const col = new Color(aura.color).toNumber()
      const a = new Graphics().circle(0, 0, ar).fill({ color: col, alpha: aura.gm ? 0.05 : 0.14 }).stroke({ width: 2, color: col, alpha: aura.gm ? 0.4 : 0.55 })
      a.label = 'aura'
      v.box.addChild(a)
    }
    const ring = this.shapePath(new Graphics(), r, shape).fill({ color: new Color(t.color || '#6b7280').toNumber() }).stroke({ width: 3, color: border ?? 0x000000, alpha: border != null ? 1 : 0.55 })
    if (stone) ring.filters = [this.stone]
    v.box.addChild(ring)
    if (!t.image) {
      const initial = new Text({ text: (t.name || '?').trim().slice(0, 2).toUpperCase(), style: { fontSize: Math.max(12, r * 0.8), fill: 0xffffff, fontFamily: 'sans-serif', fontWeight: '700' } })
      initial.anchor.set(0.5)
      v.box.addChild(initial)
    } else {
      loadTexture(t.image).then((tex) => {
        this.poke()
        if (!tex || v.box.destroyed) return
        const sprite = new Sprite(tex)
        sprite.anchor.set(0.5)
        const scale = d / Math.min(tex.width, tex.height)
        sprite.scale.set(t.data.flip ? -scale : scale, scale)
        if (typeof t.data.tint === 'string') sprite.tint = new Color(t.data.tint).toNumber()
        if (stone) sprite.filters = [this.stone]
        const mask = this.shapePath(new Graphics(), r - 1.5, shape).fill({ color: 0xffffff })
        v.box.addChild(mask, sprite)
        sprite.mask = mask
        v.box.addChild(this.shapePath(new Graphics(), r, shape).stroke({ width: 3, color: border ?? 0x000000, alpha: border != null ? 1 : 0.55 }))
        this.drawSelection(v)
      })
    }
    // a player told only how hurt a creature looks sees a bar that says as much, not the numbers
    const hp = (t.data.hp as { value?: number; max?: number; temp?: number } | undefined) ?? (typeof t.data.health === 'string' && t.data.health in HEALTH_FILL ? { value: HEALTH_FILL[t.data.health], max: 100 } : undefined)
    const hasBar = !!hp && (hp.max ?? 0) > 0
    if (hasBar) {
      const w = d * 0.9, ratio = Math.max(0, Math.min(1, (hp!.value ?? 0) / hp!.max!))
      const bar = new Graphics().roundRect(-w / 2, r + 2, w, 7, 3).fill({ color: 0x000000, alpha: 0.7 })
      if (ratio > 0) bar.roundRect(-w / 2 + 1, r + 3, (w - 2) * ratio, 5, 2).fill({ color: ratio > 0.5 ? 0x4caf50 : ratio > 0.25 ? 0xf1c40f : 0xe74c3c })
      if ((hp!.temp ?? 0) > 0) bar.roundRect(-w / 2 + 1, r + 3, Math.min(w - 2, (w - 2) * ((hp!.temp ?? 0) / hp!.max!)), 2, 1).fill({ color: 0x5dade2 })
      bar.label = 'hp'
      v.box.addChild(bar)
      if ((hp!.value ?? 0) <= 0) {
        const x = new Text({ text: '✕', style: { fontSize: r * 1.1, fill: 0xffffff, fontFamily: 'sans-serif', fontWeight: '700', stroke: { color: 0x000000, width: 4 } } })
        x.anchor.set(0.5)
        x.alpha = 0.85
        x.label = 'down'
        v.box.addChild(x)
      }
    }
    // extra bars (mana, ammunition, a clock): up to three, under the hit points
    const bars = (t.data.bars ?? []) as { name: string; value: number; max: number; color: string }[]
    const barTop = r + 2 + (hasBar ? 9 : 0)
    bars.slice(0, 3).forEach((b, i) => {
      const w = d * 0.9, ratio = b.max > 0 ? Math.max(0, Math.min(1, b.value / b.max)) : 0
      const g = new Graphics().roundRect(-w / 2, barTop + i * 9, w, 7, 3).fill({ color: 0x000000, alpha: 0.7 })
      if (ratio > 0) g.roundRect(-w / 2 + 1, barTop + i * 9 + 1, (w - 2) * ratio, 5, 2).fill({ color: new Color(b.color).toNumber() })
      g.label = 'bar'
      v.box.addChild(g)
    })
    if (typeof t.data.elevation === 'number' && t.data.elevation !== 0) {
      const e = new Text({ text: `${t.data.elevation > 0 ? '↑' : '↓'}${Math.abs(t.data.elevation)}`, style: { fontSize: 11, fill: 0xffffff, fontFamily: 'sans-serif', fontWeight: '700', stroke: { color: 0x000000, width: 3 } } })
      e.anchor.set(0.5)
      e.position.set(r * 0.75, -r * 0.8)
      e.label = 'cond'
      v.box.addChild(e)
    }
    conditions.slice(0, 5).forEach((c, i) => {
      const pip = new Graphics().circle(0.6, 1.2, 8.5).fill({ color: 0x000000, alpha: 0.35 }).circle(0, 0, 8).fill({ color: pipColor(c) }).stroke({ width: 1.5, color: 0x000000, alpha: 0.7 }).circle(-2.2, -2.6, 3.2).fill({ color: 0xffffff, alpha: 0.22 })
      const letter = new Text({ text: c.slice(0, 1).toUpperCase(), style: { fontSize: 11, fill: 0xffffff, fontFamily: 'sans-serif', fontWeight: '700' } })
      letter.anchor.set(0.5)
      pip.addChild(letter)
      pip.position.set(-r + 6 + i * 14, -r - 4)
      pip.label = 'cond'
      v.box.addChild(pip)
    })
    const label = new Text({ text: t.name, style: { fontSize: this.perf.large ? 19 : 13, fill: 0xffffff, fontFamily: 'sans-serif', fontWeight: this.perf.large ? '600' : 'normal', stroke: { color: 0x000000, width: this.perf.large ? 5 : 4 } } })
    label.anchor.set(0.5, 0)
    label.y = r + (hasBar ? 11 : 2) + Math.min(3, bars.length) * 9
    label.visible = !!t.name && t.data.nameplate !== false
    label.label = 'name'
    v.box.addChild(label)
    v.box.eventMode = 'none'
    this.placeShadow(v)
    this.drawSelection(v)
  }

  /** Where a token's shadow falls: away from the nearest light that reaches it in a dark scene, else a little down and right, as from a high sun. */
  private placeShadow(v: TokenView) {
    const sh = v.box.getChildByLabel('shadow') as Sprite | null
    if (!sh || !this.scene) return
    const t = v.token, r = this.px(t) / 2
    const dark = darknessOf(this.scene)
    let dx = 0.14, dy = 0.22, len = 1.05, alpha = 0.34
    if (dark > 0.3) {
      let best: { d: number; reach: number; x: number; y: number } | null = null
      for (const l of this.lights) {
        if (l.obscure) continue
        const reach = (Math.max(l.dim ?? 0, l.bright ?? 0) / this.scene.dist) * this.scene.gridSize
        const d = Math.hypot(t.x - l.x, t.y - l.y)
        // a light the token carries itself casts no shadow of it
        if (d > r * 0.6 && d < reach && (!best || d / reach < best.d / best.reach)) best = { d, reach, x: l.x, y: l.y }
      }
      if (best) {
        const near = 1 - best.d / best.reach
        dx = ((t.x - best.x) / best.d) * (0.2 + 0.25 * near); dy = ((t.y - best.y) / best.d) * (0.2 + 0.25 * near)
        len = 1.1 + 0.5 * near
        alpha = 0.25 + 0.35 * near
      } else { dx = 0; dy = 0.05; len = 1; alpha = 0.18 }
    }
    sh.position.set(dx * r, dy * r)
    sh.rotation = Math.atan2(dy, dx)
    sh.width = r * 2.3 * len
    sh.height = r * 2.05
    sh.alpha = alpha
  }

  /** A light source is not a creature: the GM sees a small lamp in the light's colour and a ring where its light ends. */
  /** A placed cloud of fog or magical darkness: for the GM the area it covers, and a marker in the middle to pick it by. */
  private buildArea(v: TokenView) {
    const t = v.token
    const o = t.data.obscure as { kind?: string; radius?: number; off?: boolean }
    const fog = o.kind === 'fog', off = !!o.off || !((o.radius ?? 0) > 0)
    const col = fog ? 0xc4cad1 : 0x141018
    const s = this.scene
    if (s && !off) {
      // the cloud itself, two layers turning against each other, and a thin ring where it ends
      const radius = ((o.radius ?? 0) / s.dist) * s.gridSize
      const area = new Container()
      for (const layer of [0, 1] as const) {
        const sp = new Sprite(cloudTexture(fog ? 'fog' : 'darkness', layer))
        sp.anchor.set(0.5)
        sp.width = sp.height = radius * 2 * (layer ? 1.06 : 1.16)
        sp.alpha = fog ? (layer ? 0.45 : 0.6) : (layer ? 0.55 : 0.7)
        area.addChild(sp)
        this.spinners.push({ node: sp, speed: (layer ? -1 : 1) / (layer ? 26 : 41) })
      }
      area.addChild(new Graphics().circle(0, 0, radius).stroke({ width: 1.5, color: fog ? 0xe3e7ec : 0x8a6fb0, alpha: 0.55 }))
      area.label = 'aura'
      v.box.addChild(area)
    }
    const mark = new Graphics().circle(0, 0, 13).fill({ color: off ? 0x55524c : col }).stroke({ width: 2.5, color: fog ? 0x1b1a17 : 0x8a6fb0, alpha: 0.85 })
    if (fog) mark.moveTo(-7, -3).lineTo(7, -3).moveTo(-8, 2).lineTo(6, 2).moveTo(-5, 7).lineTo(5, 7).stroke({ width: 2, color: 0x1b1a17, alpha: 0.7 })
    else mark.circle(3, -2, 7).fill({ color: 0x8a6fb0, alpha: 0.9 }).circle(5, -4, 6).fill({ color: off ? 0x55524c : col })
    mark.label = 'lamp'
    v.box.addChild(mark)
    v.box.eventMode = 'none'
    this.drawSelection(v)
  }

  private buildLight(v: TokenView) {
    const t = v.token
    if (t.data.obscure) return this.buildArea(v)
    const l = (t.data.light ?? {}) as { bright?: number; dim?: number; color?: string; off?: boolean }
    const col = /^#[0-9a-fA-F]{3,8}$/.test(l.color ?? '') ? new Color(l.color!).toNumber() : 0xffd27a
    const off = !!l.off || !((l.bright ?? 0) > 0 || (l.dim ?? 0) > 0)
    const s = this.scene
    if (s && !off) {
      const unit = (n: number) => (n / s.dist) * s.gridSize
      const reach = new Graphics()
      if ((l.dim ?? 0) > 0) reach.circle(0, 0, unit(Math.max(l.dim ?? 0, l.bright ?? 0))).stroke({ width: 1.5, color: col, alpha: 0.35 })
      if ((l.bright ?? 0) > 0) reach.circle(0, 0, unit(l.bright ?? 0)).stroke({ width: 1.5, color: col, alpha: 0.6 })
      reach.label = 'aura'
      v.box.addChild(reach)
    }
    const r = 13
    const lamp = new Graphics()
    if (!off) lamp.circle(0, 0, r + 6).fill({ color: col, alpha: 0.25 })
    lamp.circle(0, 0, r).fill({ color: off ? 0x55524c : col }).stroke({ width: 2.5, color: 0x1b1a17, alpha: 0.85 })
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI / 4) * i
      lamp.moveTo(Math.cos(a) * 5, Math.sin(a) * 5).lineTo(Math.cos(a) * 9, Math.sin(a) * 9)
    }
    lamp.stroke({ width: 2, color: 0x1b1a17, alpha: off ? 0.5 : 0.8 })
    lamp.label = 'lamp'
    v.box.addChild(lamp)
    v.box.eventMode = 'none'
    this.drawSelection(v)
  }

  private drawSelection(v: TokenView) {
    v.box.getChildByLabel('sel')?.destroy()
    v.box.getChildByLabel('turn')?.destroy()
    const r = isLightSource(v.token) ? 14 : this.px(v.token) / 2
    if (this.turnId === v.token.id) {
      const t = new Graphics().circle(0, 0, r + 9).stroke({ width: 4, color: 0x4fc3f7 }).circle(0, 0, r + 14).stroke({ width: 2, color: 0x4fc3f7, alpha: 0.5 })
      t.label = 'turn'
      v.box.addChild(t)
    }
    if (!this.selected.has(v.token.id)) return
    const g = new Graphics().circle(0, 0, r + 4).stroke({ width: 3, color: 0xffd23f })
    g.label = 'sel'
    v.box.addChild(g)
  }

  /** A roof (an overhead tile) fades away over the tokens of the person looking, so they can see what is inside. The GM's own view keeps it. */
  private updateRoofs() {
    if (!this.ready) return
    const viewers = this.gmView ? [] : [...this.tokens.values()].filter((t) => this.isViewer(t))
    for (const t of this.tiles) {
      if (t.layer !== 'overhead') continue
      const box = this.tileBoxes.get(t.id)
      if (!box) continue
      const a = (t.rotation * Math.PI) / 180, cos = Math.cos(-a), sin = Math.sin(-a)
      const under = viewers.some((v) => {
        const dx = v.x - t.x, dy = v.y - t.y
        return Math.abs(dx * cos - dy * sin) <= t.w / 2 && Math.abs(dx * sin + dy * cos) <= t.h / 2
      })
      box.alpha = under ? 0.12 : t.hidden ? 0.5 : 1
    }
  }

  /** Slides are for people who did not ask for less motion and whose machine is not on lighter drawing. */
  private get motion() { return !this.perf.light && !lessMotion() }
  /** Nothing moves by itself: lighter drawing, or a person who asked their system for less motion (weather, drifting fog, flickering lights, effects). */
  private get still() { return this.perf.light || lessMotion() }

  private layout(v: TokenView, fresh = false) {
    const t = v.token
    // a token moved by someone else slides to where it went, so the table can follow the move
    const d = Math.hypot(t.x - v.box.x, t.y - v.box.y), cell = this.scene?.gridSize ?? 70
    if (!fresh && this.motion && d > 0.5 && d < cell * GLIDE_CELLS) {
      const g = this.glides.get(t.id)
      if (!g || g.tx !== t.x || g.ty !== t.y) this.glides.set(t.id, { fx: v.box.x, fy: v.box.y, tx: t.x, ty: t.y, start: performance.now(), dur: Math.min(420, 90 + (d / cell) * 70) })
    } else if (!this.glides.has(t.id) || d <= 0.5 || !this.motion || d >= cell * GLIDE_CELLS) {
      this.glides.delete(t.id)
      v.box.position.set(t.x, t.y)
    }
    queueMicrotask(() => this.updateRoofs())
    v.box.rotation = 0
    const down = this.downed.fade && this.isDown(t)
    v.box.alpha = t.hidden && !isLightSource(t) ? 0.45 : v.invisible ? 0.5 : down ? 0.6 : 1
    v.box.filters = down ? [this.grey] : null
    // the picture turns with the token; the name stays upright
    for (const c of v.box.children) if (!['name', 'sel', 'hp', 'down', 'cond', 'turn', 'aura', 'bar', 'shadow'].includes(c.label)) c.rotation = (t.rotation * Math.PI) / 180
    this.placeShadow(v)
  }

  /** The token whose turn it is gets a blue ring. */
  setTurn(id: string | null) { this.poke();
    this.turnId = id
    if (this.ready) for (const v of this.views.values()) this.drawSelection(v)
  }

  setSelected(ids: string[]) { this.poke();
    this.selected = new Set(ids)
    if (this.ready) for (const v of this.views.values()) this.drawSelection(v)
    if (this.ready) this.drawTargets()
  }

  setTargets(list: { user: string; ids: string[] }[]) { this.poke();
    this.targets = list.filter((x) => x.ids.length)
    if (this.ready) this.drawTargets()
  }

  /** The token under a point of the page, for the keyboard shortcut that targets what the pointer is on. */
  tokenAtClient(x: number, y: number): Token | null {
    return this.hit(this.worldAtClient(x, y))
  }

  /** Rings round targeted tokens; one's own targets are labelled with the distance from one's selected (or own) token. */
  private drawTargets() {
    this.targetLayer.removeChildren().forEach((c) => c.destroy({ children: true }))
    if (!this.targets.length) return
    const at = (id: string) => { const v = this.views.get(id); return v ? { x: v.box.x, y: v.box.y, t: v.token } : null }
    // measured from a selected token that is not itself one's target, or else one's own token
    const mine = new Set(this.targets.find((x) => x.user === this.me.id)?.ids ?? [])
    const fromId = [...this.selected].find((id) => this.views.has(id) && !mine.has(id)) ?? [...this.tokens.values()].find((t) => t.owners.includes(this.me.id) && this.views.has(t.id))?.id
    const ring = new Map<string, number>()
    for (const entry of this.targets) {
      const color = this.hooks.colorOf(entry.user)
      for (const id of entry.ids) {
        const p = at(id)
        if (!p) continue
        const n = ring.get(id) ?? 0
        ring.set(id, n + 1)
        // sized from the token, so the ring reads the same on a map of small cells or large ones
        const half = this.px(p.t) / 2
        const r = half * (1.2 + n * 0.14), tick = half * 0.16, width = Math.max(2, half * 0.06)
        const g = new Graphics().circle(p.x, p.y, r).stroke({ width, color, alpha: 0.95 })
        for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) g.moveTo(p.x + Math.cos(a) * (r - tick), p.y + Math.sin(a) * (r - tick)).lineTo(p.x + Math.cos(a) * (r + tick), p.y + Math.sin(a) * (r + tick))
        g.stroke({ width: width * 1.3, color })
        this.targetLayer.addChild(g)
        if (entry.user !== this.me.id || !fromId || fromId === id || !this.scene) continue
        const from = at(fromId)!
        const label = new Text({ text: formatDistance(tokenDistance({ x: from.x, y: from.y, data: from.t.data }, { x: p.x, y: p.y, data: p.t.data }, this.scene), this.scene.unit), style: { fontSize: Math.max(13, half * 0.36), fill: 0xffffff, fontFamily: 'sans-serif', fontWeight: '700', stroke: { color, width: Math.max(4, half * 0.1) } } })
        label.anchor.set(0.5, 1)
        label.position.set(p.x, p.y - r - tick)
        this.targetLayer.addChild(label)
      }
    }
  }

  /** Who is looking: the GM sees everything, a player sees what their own tokens see. */
  setViewer(me: { id: string; gm: boolean; spectator: boolean; canDoors: boolean; shared?: boolean; wallsBlock?: boolean }) { this.poke();
    this.shared = !!me.shared
    this.wallsBlock = me.wallsBlock !== false
    this.me = { id: me.id, gm: me.gm || me.spectator, canDoors: me.canDoors || me.gm }
    if (!this.ready) return
    this.fog.configure(this.scene, this.fogMode)
    this.drawWalls()
    this.refreshVision()
  }

  /** Looks at the scene as these players (by account) or these tokens would. Null goes back to the GM's own view. What they explored is not kept. */
  setPreview(spec: { users: string[]; tokens: string[] } | null) { this.poke();
    const was = !!this.preview
    this.preview = spec && (spec.users.length || spec.tokens.length) ? spec : null
    if (!this.ready) return
    this.fog.configure(this.scene, this.fogMode)
    if (this.preview) void this.fog.loadExplored(null)
    else if (was) void this.fog.loadExplored(this.explored, this.forgets)
    this.drawWalls()
    this.refreshVision()
  }

  /** The places that set something off, drawn for the GM only. */
  /** Falling rain or snow in front of the map. */
  private fall(now: number, dt: number) {
    const w = this.host.clientWidth, h = this.host.clientHeight
    const g = this.weatherG
    g.clear()
    if (!w || !h) return
    const storm = this.weather === 'storm', wet = this.weather === 'rain' || storm, snow = this.weather === 'snow'
    if (wet || snow) {
      if (!this.drops.length) this.drops = Array.from({ length: storm ? 260 : wet ? 160 : 110 }, () => ({ x: Math.random() * w, y: Math.random() * h, v: wet ? (storm ? 18 : 14) + Math.random() * 8 : 1 + Math.random() * 2.2, s: 0.6 + Math.random() }))
      const slant = storm ? 7 : 3
      // in a dark scene, rain and snow catch the light of the lamps they fall through
      const glints = this.lights.length > 0 && !!this.scene && darknessOf(this.scene) > 0.2
      const sc = this.world.scale.x
      // the plain drops go into one path drawn at once; only the few that catch a lamp's light are drawn one by one, in its colour
      const lit: { d: { x: number; y: number; s: number }; c: number }[] = []
      for (const d of this.drops) {
        const c = glints ? this.glint({ x: (d.x - this.world.x) / sc, y: (d.y - this.world.y) / sc }) : null
        if (c != null) lit.push({ d: { ...d }, c })
        else if (wet) g.moveTo(d.x, d.y).lineTo(d.x - slant * d.s, d.y + 14 * d.s)
        else g.circle(d.x, d.y, 1.4 * d.s)
        if (wet) { d.x -= slant * d.s * 0.5; d.y += d.v }
        else { d.y += d.v; d.x += Math.sin((d.y + d.v * 40) / 40) * 0.7 }
        if (d.y > h + 10 || d.x < -10) { d.y = -10; d.x = Math.random() * (w + 40) }
      }
      if (wet) g.stroke({ width: 1, color: 0xbcd4ff, alpha: 0.42 })
      else g.fill({ color: 0xffffff, alpha: 0.8 })
      for (const { d, c } of lit) {
        if (wet) g.moveTo(d.x, d.y).lineTo(d.x - slant * d.s, d.y + 14 * d.s).stroke({ width: 1.6, color: mix(0xffffff, c, 0.5), alpha: 0.9 })
        else g.circle(d.x, d.y, 1.8 * d.s).fill({ color: mix(0xffffff, c, 0.4), alpha: 0.95 })
      }
    }
    // snow settles on the ground over two minutes
    if (snow && this.settled.visible) this.settled.alpha = Math.min(0.32, ((now - this.snowSince) / 120000) * 0.32)
    if (this.weather === 'fog') {
      this.banks.forEach((b, i) => { b.width = w; b.height = h; b.tilePosition.x -= dt * (i ? 14 : 8); b.tilePosition.y += dt * (i ? 2 : -1.5) })
    }
    // lightning: a flash, a short dark, a second flash, then it fades; the light map lights up what the eye reaches
    if (storm) {
      if (!this.nextBolt) this.nextBolt = now + 4000 + Math.random() * 8000
      if (now >= this.nextBolt) { this.boltAt = now; this.nextBolt = now + 6000 + Math.random() * 12000 }
    }
    const t = (now - this.boltAt) / 1000
    const f = t < 0 || t > 1.4 ? 0 : t < 0.07 ? 1 : t < 0.15 ? 0.25 : t < 0.24 ? 0.9 : 0.9 * Math.exp(-(t - 0.24) * 4)
    this.glare.clear()
    if (f > 0.01) this.glare.rect(0, 0, w, h).fill({ color: 0xdfe8ff, alpha: 0.22 * f })
    if (this.fog && (f > 0.01 || this.fog.flash > 0)) { this.fog.flash = f > 0.01 ? f : 0; this.fog.animate(now, true) }
  }

  /** The colour of the lamp light at a point of the map, when the person looking can see it there. */
  private glint(p: Pt): number | null {
    const c = this.fog.litAt(p)
    if (c == null) return null
    return this.gmView || this.fog.isVisible(p) ? c : null
  }

  /** Rain, a storm, snow, fog or clear weather over this scene. */
  setWeather(kind: Weather) {
    this.poke()
    if (kind !== this.weather) { this.drops = []; if (kind === 'snow') this.snowSince = performance.now(); this.nextBolt = 0 }
    this.weather = kind
    const on = kind !== 'none' && !this.still
    this.weatherG.visible = on
    this.settled.visible = kind === 'snow'
    if (kind !== 'snow') this.settled.alpha = 0
    else if (this.still) this.settled.alpha = 0.2
    for (const b of this.banks) b.visible = kind === 'fog' && !this.still
    if (!on) { this.weatherG.clear(); this.glare.clear(); if (this.fog && this.fog.flash) { this.fog.flash = 0; this.fog.animate(performance.now(), true) } }
  }

  setTriggers(list: TableEngine['triggers']) { this.poke(); this.triggers = list; this.drawTriggers() }

  /** What the regions of the scene make of the ground: difficult terrain, and places where no weather falls. */
  setRegions(r: { terrain: TerrainArea[]; quiet: TerrainArea[] }) {
    this.poke()
    this.regionTerrain = r.terrain
    for (const g of [this.quietFall, this.quietSettled]) {
      g.clear()
      for (const a of r.quiet) this.areaPath(g, a).fill({ color: 0xffffff })
    }
    const on = r.quiet.length > 0
    if (on) { this.weatherG.setMask({ mask: this.quietFall, inverse: true }); this.settled.setMask({ mask: this.quietSettled, inverse: true }) }
    else { this.weatherG.mask = null; this.settled.mask = null }
  }
  private areaPath(g: Graphics, a: TerrainArea) {
    const [p, q] = [a.points[0], a.points[a.points.length - 1]]
    if (a.kind === 'ellipse') return g.ellipse((p.x + q.x) / 2, (p.y + q.y) / 2, Math.abs(q.x - p.x) / 2, Math.abs(q.y - p.y) / 2)
    if (a.kind === 'rect') return g.rect(Math.min(p.x, q.x), Math.min(p.y, q.y), Math.abs(q.x - p.x), Math.abs(q.y - p.y))
    return g.poly(a.points.flatMap((x) => [x.x, x.y]))
  }

  private drawTriggers() {
    const g = this.triggerG
    g.clear()
    if (!this.ready || !this.me.gm || !this.scene) return
    const k = 1 / this.world.scale.x
    for (const t of this.triggers) {
      // orange for a region where something happens, brown for one that is only terrain, blue-grey for one that only keeps the weather out
      const color = t.terrain && !t.quiet ? 0xc9a66b : t.quiet && !t.terrain ? 0x8fa3b8 : 0xe08a2e
      if (t.shape && t.shape.length > 2) g.poly(t.shape.flatMap((p) => [p.x, p.y]))
      else g.circle(t.x, t.y, t.radius * this.scene.gridSize)
      g.fill({ color, alpha: t.fired ? 0.05 : 0.12 }).stroke({ width: 2 * k, color, alpha: t.fired ? 0.3 : 0.8 })
    }
  }

  setWalls(walls: Wall[]) { this.walls = walls; if (this.ready) { this.poke(); this.fog.setWalls(walls); this.drawWalls() } }
  setLights(lights: Light[]) {
    this.poke()
    this.lights = lights
    if (!this.ready) return
    this.fog.setLights(lights)
    for (const v of this.views.values()) this.placeShadow(v)
  }
  private forgets: Rect[] = []
  setExplored(png: string | null, forgets: Rect[] = []) { this.poke(); this.explored = png; this.forgets = forgets; if (this.ready && !this.preview) void this.fog.loadExplored(png, forgets) }
  /** The GM put the fog back over an area: what was explored there is forgotten. */
  forgetExplored(areas: Rect[]) { this.poke(); this.forgets = [...this.forgets, ...areas]; if (this.ready && !this.preview) this.fog.forget(areas) }
  setWallKind(kind: Wall['kind']) { this.wallKind = kind }
  /** Walls drawn as lines one after another, or as a rectangle in one drag. */
  setWallShape(shape: 'line' | 'rect' | 'select') { this.wallShape = shape; if (shape !== 'select' && this.wallSel.size) { this.wallSel.clear(); this.drawWalls() } }
  setWallSelection(ids: string[]) { this.wallSel = new Set(ids); this.drawWalls() }
  /** Notes pinned to the scene. A pin with a page opens it when clicked; one that leads to a scene is ringed. */
  setPins(list: Pin[]) {
    this.poke()
    this.pins = list
    this.pinLayer.removeChildren().forEach((c) => c.destroy({ children: true }))
    this.pinViews.clear()
    for (const p of list) {
      const box = new Container()
      box.position.set(p.x, p.y)
      box.scale.set(1 / this.world.scale.x)
      const dot = new Graphics().circle(0, -10, 8).fill({ color: p.gmOnly ? 0xb36bff : 0xe0572e }).stroke({ width: 2, color: 0x000000, alpha: 0.7 })
      dot.poly([-5, -4, 0, 6, 5, -4]).fill({ color: p.gmOnly ? 0xb36bff : 0xe0572e })
      // a pin that leads to another scene wears a ring (only the GM is told where pins lead)
      if (p.goesTo) dot.circle(0, -10, 12).stroke({ width: 2, color: 0xffffff, alpha: 0.9 })
      const t = new Text({ text: p.label, style: { fontSize: 12, fill: 0xffffff, fontFamily: 'sans-serif', fontWeight: '700', stroke: { color: 0x000000, width: 3 } } })
      t.position.set(12, -18)
      box.addChild(dot, t)
      this.pinLayer.addChild(box)
      this.pinViews.set(p.id, box)
    }
    this.drawPicked()
  }

  /** Outlines the drawing or pin being edited in the panel. */
  setPicked(p: { kind: 'draw' | 'pin'; id: string } | null) { this.poke(); this.picked = p; this.drawPicked() }
  private drawPicked() {
    const g = this.pickG.clear()
    const p = this.picked
    if (!p) return
    const k = 1 / this.world.scale.x
    if (p.kind === 'pin') {
      const pin = this.pins.find((x) => x.id === p.id)
      if (pin) g.circle(pin.x, pin.y - 10 * k, 14 * k).stroke({ width: 2 * k, color: 0x29b6f6 })
      return
    }
    const d = this.drawings.find((x) => x.id === p.id)
    if (!d) return
    const a = d.points[0], b = d.points[d.points.length - 1]
    const r = d.kind === 'blast' ? Math.hypot(b.x - a.x, b.y - a.y) : d.kind === 'cone' || d.kind === 'cube' ? Math.hypot(b.x - a.x, b.y - a.y) / 2 : 0
    const xs = d.points.map((q) => q.x), ys = d.points.map((q) => q.y)
    const pad = 8 * k + r
    const x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad
    const w = Math.max(...xs) + pad - x0 + (d.kind === 'text' ? 120 : 0), h = Math.max(...ys) + pad - y0 + (d.kind === 'text' ? 20 : 0)
    g.rect(x0, y0, w, h).stroke({ width: 2 * k, color: 0x29b6f6, alpha: 0.9 })
  }

  private nearPin(p: Pt): Pin | null {
    const reach = 14 / this.world.scale.x
    return [...this.pins].reverse().find((x) => Math.hypot(x.x - p.x, x.y - 10 / this.world.scale.x - p.y) <= reach) ?? null
  }

  /** Areas the GM showed the players, drawn for the GM as green outlines. */
  setReveals(list: Rect[]) { this.poke(); this.reveals = list; this.fog.setReveals(list); this.drawReveals() }
  private drawReveals() {
    const g = this.revealG
    g.clear()
    if (!this.ready || !this.me.gm || this.preview) return
    const k = 1 / this.world.scale.x
    for (const r of this.reveals) {
      if (r.shape?.kind === 'brush') {
        // a brush stroke shows as one band, not the many pieces it is filled with
        const p = r.shape.points
        g.moveTo(p[0].x, p[0].y)
        for (const q of p.slice(1)) g.lineTo(q.x, q.y)
        if (p.length === 1) g.lineTo(p[0].x + 0.01, p[0].y)
        g.stroke({ width: r.shape.r * 2, color: 0x4caf50, alpha: 0.1, cap: 'round', join: 'round' })
        continue
      }
      for (const poly of revealPolys(r)) g.poly(poly.flatMap((q) => [q.x, q.y])).fill({ color: 0x4caf50, alpha: 0.08 }).stroke({ width: 2 * k, color: 0x4caf50, alpha: r.shape?.kind === 'cells' ? 0.35 : 0.7 })
    }
  }
  /** The stroke of the brush while it is being dragged. */
  private drawBrush() {
    const p = this.brushPts
    if (!p.length) return
    const g = this.wallPreview.clear()
    g.moveTo(p[0].x, p[0].y)
    for (const q of p.slice(1)) g.lineTo(q.x, q.y)
    if (p.length === 1) g.lineTo(p[0].x + 0.01, p[0].y)
    g.stroke({ width: this.brushRadius() * 2, color: this.fogColour(), alpha: 0.3, cap: 'round', join: 'round' })
  }
  setTiles(list: Tile[]) {
    this.poke()
    this.tiles = list
    if (!this.ready) return
    for (const c of [this.tileBg, this.tileOver, this.tileGm]) c.removeChildren().forEach((x) => x.destroy({ children: true }))
    this.tileBoxes.clear()
    for (const t of list) {
      const box = new Container()
      box.position.set(t.x, t.y)
      box.rotation = (t.rotation * Math.PI) / 180
      box.alpha = t.layer === 'gm' || t.hidden ? 0.5 : 1
      const sprite = new Sprite()
      sprite.anchor.set(0.5)
      box.addChild(sprite)
      loadTexture(t.image).then((tex) => {
        if (!tex || box.destroyed) return
        sprite.texture = tex
        sprite.width = t.w
        sprite.height = t.h
        if (t.flip) sprite.scale.x = -Math.abs(sprite.scale.x)
        this.poke()
      })
      ;(t.layer === 'overhead' ? this.tileOver : t.layer === 'gm' ? this.tileGm : this.tileBg).addChild(box)
      this.tileBoxes.set(t.id, box)
    }
    this.drawTileSel()
    this.updateRoofs()
  }

  setSelectedTile(id: string | null) { this.poke(); this.selectedTile = id; this.drawTileSel() }

  private drawTileSel() {
    this.tileSel.clear()
    const t = this.tiles.find((x) => x.id === this.selectedTile)
    if (!t || !this.ready) return
    this.tileSel.position.set(t.x, t.y)
    this.tileSel.rotation = (t.rotation * Math.PI) / 180
    this.tileSel.rect(-t.w / 2, -t.h / 2, t.w, t.h).stroke({ width: 3 / this.world.scale.x, color: 0xffd23f })
  }

  /** The tile under a point (only the GM works with tiles). */
  private hitTile(p: Pt): Tile | null {
    for (const t of [...this.tiles].reverse()) {
      const rot = (-t.rotation * Math.PI) / 180
      const dx = p.x - t.x, dy = p.y - t.y
      const lx = dx * Math.cos(rot) - dy * Math.sin(rot), ly = dx * Math.sin(rot) + dy * Math.cos(rot)
      if (Math.abs(lx) <= t.w / 2 && Math.abs(ly) <= t.h / 2) return t
    }
    return null
  }

  /** A spell area is a whole number of cells long, so what it covers can be counted. */
  private areaEnd(a: Pt, b: Pt): Pt {
    const s = this.scene
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    if (!s || len === 0) return b
    const cells = Math.max(1, Math.round(len / s.gridSize))
    return { x: a.x + ((b.x - a.x) / len) * cells * s.gridSize, y: a.y + ((b.y - a.y) / len) * cells * s.gridSize }
  }

  /** Cone, ray, burst and cube as the 5e rules draw them from the origin to the far end. */
  private area(kind: DrawKind, a: Pt, b: Pt, color: number): Container {
    const box = new Container()
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
    const ang = Math.atan2(b.y - a.y, b.x - a.x)
    const px = -Math.sin(ang), py = Math.cos(ang)
    const s = this.scene
    let corners: number[] | null = null
    if (kind === 'cone') {
      const half = Math.atan(0.5), R = len / Math.cos(half)
      corners = [a.x, a.y, a.x + R * Math.cos(ang - half), a.y + R * Math.sin(ang - half), a.x + R * Math.cos(ang + half), a.y + R * Math.sin(ang + half)]
    } else if (kind !== 'blast') {
      // a ray is one cell wide, a cube as wide as it is long, with the origin in the middle of one face
      const half = (kind === 'beam' ? (s?.gridSize ?? 70) : len) / 2
      corners = [a.x + px * half, a.y + py * half, b.x + px * half, b.y + py * half, b.x - px * half, b.y - py * half, a.x - px * half, a.y - py * half]
    }
    const outline = (g: Graphics) => (corners ? g.poly(corners) : g.circle(a.x, a.y, len))
    const k = 1 / this.world.scale.x
    // the area is filled with what the spell looks like (fire, frost, acid, runes, lightning), from its colour
    const el = elementOf(color)
    const xs = corners ? corners.filter((_, i) => i % 2 === 0) : [a.x - len, a.x + len]
    const ys = corners ? corners.filter((_, i) => i % 2 === 1) : [a.y - len, a.y + len]
    const x0 = Math.min(...xs), y0 = Math.min(...ys)
    const cell = s?.gridSize ?? 70
    const tile = new TilingSprite({ texture: patternTexture(el), width: Math.max(...xs) - x0, height: Math.max(...ys) - y0 })
    tile.position.set(x0, y0)
    tile.tint = mix(0xffffff, color, 0.85)
    tile.alpha = 0.6
    tile.tileScale.set(cell / 96)
    const mask = outline(new Graphics()).fill({ color: 0xffffff })
    tile.mask = mask
    const under = outline(new Graphics()).fill({ color, alpha: 0.2 })
    const edge = outline(new Graphics()).stroke({ width: 7 * k, color, alpha: 0.25 }).stroke({ width: 2 * k, color: mix(color, 0xffffff, 0.35), alpha: 0.95 })
    box.addChild(under, mask, tile, edge)
    let ring: Graphics | null = null
    if (kind === 'blast' && el === 'arcane') {
      // a circle of runes turning around the middle of an arcane burst
      ring = new Graphics()
      ring.position.set(a.x, a.y)
      ring.circle(0, 0, len * 0.86).stroke({ width: 1.5 * k, color: 0xffffff, alpha: 0.6 }).circle(0, 0, len * 0.7).stroke({ width: 1 * k, color: 0xffffff, alpha: 0.45 })
      const marks = Math.max(8, Math.round(len / 14))
      for (let i = 0; i < marks; i++) {
        const t = (i / marks) * Math.PI * 2, rr = len * 0.78, sz = Math.min(9, len * 0.05)
        const cx = Math.cos(t) * rr, cy = Math.sin(t) * rr
        if (i % 3 === 0) ring.moveTo(cx - sz, cy).lineTo(cx + sz, cy).moveTo(cx, cy - sz).lineTo(cx, cy + sz)
        else if (i % 3 === 1) ring.poly([cx, cy - sz, cx + sz * 0.87, cy + sz * 0.5, cx - sz * 0.87, cy + sz * 0.5])
        else ring.circle(cx, cy, sz * 0.6)
      }
      ring.stroke({ width: 1.3 * k, color: 0xffffff, alpha: 0.75 })
      ring.tint = mix(0xffffff, color, 0.5)
      box.addChild(ring)
    }
    this.templates.push({ tile, edge, ring, el, cell })
    // the grid squares the area covers, as the rules count them (the middle of the square inside)
    if (s && s.grid === 'square') {
      const cells = new Graphics()
      const o = gridOrigin(s)
      const x0 = Math.floor((Math.min(a.x, b.x) - len - o.x) / s.gridSize), x1 = Math.ceil((Math.max(a.x, b.x) + len - o.x) / s.gridSize)
      const y0 = Math.floor((Math.min(a.y, b.y) - len - o.y) / s.gridSize), y1 = Math.ceil((Math.max(a.y, b.y) + len - o.y) / s.gridSize)
      for (let cx = x0; cx < x1; cx++) for (let cy = y0; cy < y1; cy++) {
        const left = o.x + cx * s.gridSize, top = o.y + cy * s.gridSize
        if (inTemplate(kind as 'cone', a, b, { x: left + s.gridSize / 2, y: top + s.gridSize / 2 }, s.gridSize)) cells.rect(left, top, s.gridSize, s.gridSize)
      }
      cells.fill({ color, alpha: 0.1 }).stroke({ width: 1 / this.world.scale.x, color, alpha: 0.45 })
      box.addChild(cells)
    }
    if (s) {
      const label = new Text({ text: formatDistance((len / s.gridSize) * s.dist, s.unit), style: { fontSize: 14, fill: 0xffffff, fontFamily: 'sans-serif', stroke: { color: 0x000000, width: 3 } } })
      label.scale.set(1 / this.world.scale.x)
      label.position.set(b.x + 8 / this.world.scale.x, b.y - 22 / this.world.scale.x)
      box.addChild(label)
    }
    return box
  }

  setDrawStyle(style: { kind: DrawKind; color: string; width: number; fill: string }) { this.poke(); this.drawStyle = style }

  setDrawings(list: Drawing[]) { this.poke();
    this.drawings = list
    if (!this.ready) return
    this.drawLayer.removeChildren().forEach((c) => c.destroy({ children: true }))
    for (const d of list) {
      this.drawLayer.addChild(this.shape(d.kind, d.points, d.color, d.width, d.fill, d.text, d.gmOnly ? 0.6 : 1))
      if (d.terrain) this.drawLayer.addChild(this.terrainLabel(d))
    }
    this.drawPicked()
  }

  /** "Difficult terrain" written in the middle of an area marked as such. */
  private terrainLabel(d: Drawing): Container {
    const xs = d.points.map((p) => p.x), ys = d.points.map((p) => p.y)
    const t = new Text({ text: 'Difficult terrain', style: { fontSize: 13, fill: 0xffffff, fontFamily: 'sans-serif', fontWeight: '600', stroke: { color: 0x000000, width: 3 } } })
    t.anchor.set(0.5)
    t.alpha = 0.75
    t.position.set((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2)
    return t
  }

  /** What walking from a to b costs in the scene's units, difficult terrain counted twice. */
  private walkCost(a: Pt, b: Pt): number {
    const g = this.scene!
    const base = measure([a, b], g).distance
    const areas: TerrainArea[] = [...this.drawings.filter((d) => d.terrain), ...this.regionTerrain]
    if (!areas.length) return base
    const steps = g.grid === 'square' && g.diagonal !== 'manhattan' ? measure([a, b], { ...g, diagonal: '5-5-5' }).cells : measure([a, b], g).cells
    return base + terrainExtra(a, b, Math.round(steps), g.grid === 'none', g.gridSize, areas) * g.dist
  }

  /** One drawing as a picture. */
  private shape(kind: DrawKind, pts: Pt[], color: string, width: number, fill: string, text = '', alpha = 1): Container {
    const box = new Container()
    box.alpha = alpha
    const c = new Color(color).toNumber()
    if (kind === 'cone' || kind === 'beam' || kind === 'blast' || kind === 'cube') { box.addChild(this.area(kind, pts[0], pts[pts.length - 1], c)); return box }
    if (kind === 'text') {
      const t = new Text({ text, style: { fontSize: 14 + width * 3, fill: c, fontFamily: 'sans-serif', fontWeight: '700', stroke: { color: 0x000000, width: 4 } } })
      t.position.set(pts[0].x, pts[0].y)
      box.addChild(t)
      return box
    }
    const a = pts[0], b = pts[pts.length - 1]
    const trace = (g: Graphics) => {
      if (kind === 'free') {
        g.moveTo(a.x, a.y)
        // a hand-drawn line is smoothed: it curves through the middle of each step instead of turning sharp corners
        for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(pts[i].x, pts[i].y, (pts[i].x + pts[i + 1].x) / 2, (pts[i].y + pts[i + 1].y) / 2)
        if (pts.length > 1) g.lineTo(b.x, b.y)
      } else if (kind === 'line') g.moveTo(a.x, a.y).lineTo(b.x, b.y)
      else if (kind === 'arrow') {
        g.moveTo(a.x, a.y).lineTo(b.x, b.y)
        const ang = Math.atan2(b.y - a.y, b.x - a.x), head = 10 + width * 2
        g.moveTo(b.x, b.y).lineTo(b.x - head * Math.cos(ang - 0.45), b.y - head * Math.sin(ang - 0.45)).moveTo(b.x, b.y).lineTo(b.x - head * Math.cos(ang + 0.45), b.y - head * Math.sin(ang + 0.45))
      } else if (kind === 'polygon') {
        g.moveTo(a.x, a.y)
        for (const p of pts.slice(1)) g.lineTo(p.x, p.y)
        if (pts.length > 2) g.closePath()
      }
      else if (kind === 'rect') g.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y))
      else g.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2)
      return g
    }
    if (kind === 'free' && pts.length === 1) {
      box.addChild(new Graphics().circle(a.x + 1, a.y + 1.5, width / 2).fill({ color: 0x000000, alpha: 0.3 }).circle(a.x, a.y, width / 2).fill({ color: c }))
      return box
    }
    // a soft shadow under the line, so it sits on the map like ink rather than floating over it
    const shade = trace(new Graphics()).stroke({ width: width + 2, color: 0x000000, alpha: 0.28, cap: 'round', join: 'round' })
    shade.position.set(1, 1.5)
    const g = trace(new Graphics())
    if (fill && (kind === 'rect' || kind === 'ellipse' || (kind === 'polygon' && pts.length > 2))) g.fill({ color: new Color(fill.slice(0, 7)).toNumber(), alpha: fill.length === 9 ? Number.parseInt(fill.slice(7), 16) / 255 : 0.35 })
    g.stroke({ width, color: c, cap: 'round', join: 'round' })
    box.addChild(shade, g)
    return box
  }

  /** The drawing under a point, for the eraser. */
  private nearDrawing(p: Pt): Drawing | null {
    const reach = 10 / this.world.scale.x
    const dist = (a: Pt, b: Pt) => {
      const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy
      const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0
      return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
    }
    for (const d of [...this.drawings].reverse()) {
      const a = d.points[0], b = d.points[d.points.length - 1]
      let near = false
      if (d.kind === 'text') near = Math.abs(p.x - a.x - 40) < 60 + reach && Math.abs(p.y - a.y - 10) < 20 + reach
      else if (d.kind === 'free') near = d.points.length === 1 ? Math.hypot(p.x - a.x, p.y - a.y) <= reach : d.points.some((q, i) => i > 0 && dist(d.points[i - 1], q) <= reach)
      else if (d.kind === 'blast') near = Math.hypot(p.x - a.x, p.y - a.y) <= Math.hypot(b.x - a.x, b.y - a.y)
      else if (d.kind === 'line' || d.kind === 'beam' || d.kind === 'cone' || d.kind === 'cube') near = dist(a, b) <= Math.max(reach, this.scene ? this.scene.gridSize / 2 : reach)
      else if (d.kind === 'rect') {
        const [x0, x1, y0, y1] = [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.y, b.y), Math.max(a.y, b.y)]
        near = d.fill ? p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1 : [[{ x: x0, y: y0 }, { x: x1, y: y0 }], [{ x: x1, y: y0 }, { x: x1, y: y1 }], [{ x: x1, y: y1 }, { x: x0, y: y1 }], [{ x: x0, y: y1 }, { x: x0, y: y0 }]].some(([s, e]) => dist(s, e) <= reach)
      } else {
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, rx = Math.abs(b.x - a.x) / 2 || 1, ry = Math.abs(b.y - a.y) / 2 || 1
        const k = Math.hypot((p.x - cx) / rx, (p.y - cy) / ry)
        near = d.fill ? k <= 1 : Math.abs(k - 1) * Math.min(rx, ry) <= reach
      }
      if (near) return d
    }
    return null
  }

  /** Tokens that give their owner sight, and who is hidden by the dark. */
  private refreshVision() {
    this.updateRoofs()
    // what a token sees changes when it is put down, not on its way there: tokens that come and go meanwhile keep the view from before the drag
    if (this.drag?.kind === 'tokens' && this.drag.moved) { this.visionPending = true; this.applyTokenVisibility(); return }
    this.syncTokenMask()
    if (!this.ready || this.gmView) {
      for (const v of this.views.values()) v.box.visible = true
      return
    }
    const mine = [...this.tokens.values()].filter((t) => this.isViewer(t))
    this.fog.setViewers(mine.map((t) => {
      const vis = (t.data.vision ?? {}) as { sight?: number | null; dark?: number; blind?: number; true?: number }
      return { id: t.id, x: t.x, y: t.y, sight: vis.sight ?? null, dark: Math.max(vis.dark ?? 0, vis.blind ?? 0, vis.true ?? 0), blind: vis.blind ?? 0, truesight: vis.true ?? 0, z: heightOf(t) }
    }))
    window.setTimeout(() => this.applyTokenVisibility(), 40)
  }

  /** In a player's view the other tokens are cut to what is seen and lit, so the part of one behind a corner or in the dark is not drawn. */
  private masking() { return this.ready && !this.gmView && this.fog.masksTokens }
  private layerOf(t: Token) { return this.masking() && this.isViewer(t) ? this.ownLayer : this.tokenLayer }

  private syncTokenMask() {
    const mask = this.fog.sightMask
    if (this.masking()) {
      if (mask.parent !== this.world) this.world.addChildAt(mask, this.world.getChildIndex(this.tokenLayer))
      this.tokenLayer.mask = mask
    } else {
      this.tokenLayer.mask = null
      mask.removeFromParent()
    }
    let moved = false
    for (const v of this.views.values()) { const to = this.layerOf(v.token); if (v.box.parent !== to) { to.addChild(v.box); moved = true } }
    if (moved) this.sortLayer()
  }

  private applyTokenVisibility() {
    if (this.gmView) return
    // a hidden token is the GM's secret, even from the GM looking through a player's eyes
    for (const v of this.views.values()) v.box.visible = !(this.preview && v.token.hidden) && (this.isViewer(v.token) || this.fog.isTokenVisible(v.token))
  }

  /** Draws the polygon so far, with its next side following the pointer. */
  private previewPolygon(to: Pt) {
    this.strokeG.removeChildren().forEach((c) => c.destroy({ children: true }))
    if (this.polyPts.length) this.strokeG.addChild(this.shape('polygon', [...this.polyPts, to], this.drawStyle.color, this.drawStyle.width, this.drawStyle.fill, '', 0.8))
  }

  /** Closes the polygon being drawn and sends it (Enter or a double click). */
  finishPolygon() {
    const pts = this.polyPts
    this.polyPts = []
    this.strokeG.removeChildren().forEach((c) => c.destroy({ children: true }))
    if (pts.length >= 3) this.hooks.onDraw({ ...this.drawStyle, points: pts })
  }

  /** How areas are marked with the show and forget tools, and how wide the brush is in cells. */
  setFogShape(shape: FogShape, cells: number) { this.fogShape = shape; this.brushCells = cells; this.fogPoly = []; this.wallPreview.clear() }
  private brushRadius() { return ((this.scene?.gridSize ?? 100) * this.brushCells) / 2 }
  private fogArea(area: Reveal) { if (this.tool === 'region') { if (area.shape?.kind === 'poly') this.hooks.onRegionShape?.(area.shape.points); return } if (this.tool === 'forget') this.hooks.onForget(area); else this.hooks.onReveal(area) }
  private fogColour() { return this.tool === 'forget' ? 0x8e7cc3 : this.tool === 'region' ? 0xe08a2e : 0x4caf50 }
  /** Ends the shape being clicked out for the fog and sends it. */
  finishFogPoly() { this.poke()
    const p = this.fogPoly.slice(0, 600)
    this.fogPoly = []
    this.wallPreview.clear()
    if (p.length < 3) return
    const xs = p.map((q) => q.x), ys = p.map((q) => q.y)
    const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y
    if (w > 4 && h > 4) this.fogArea({ x, y, w, h, shape: { kind: 'poly', points: p } })
  }
  private drawFogPoly(to: Pt | null) {
    const p = to ? [...this.fogPoly, to] : this.fogPoly
    const k = 1 / this.world.scale.x
    const g = this.wallPreview.clear()
    if (!p.length) return
    g.moveTo(p[0].x, p[0].y)
    for (const q of p.slice(1)) g.lineTo(q.x, q.y)
    if (p.length > 2) g.closePath().fill({ color: this.fogColour(), alpha: 0.12 })
    g.stroke({ width: 2 * k, color: this.fogColour(), alpha: 0.9 })
    for (const q of this.fogPoly) g.circle(q.x, q.y, 4 * k).fill({ color: this.fogColour() })
  }
  /** The room round a point, from the walls: shown or forgotten in one click. */
  private fogRoom(at: Pt) {
    const s = this.scene
    if (!s) return
    const rects = roomAt(at, this.walls, { size: s.gridSize, x: s.gridX ?? 0, y: s.gridY ?? 0, width: s.width, height: s.height })
    if (!rects || !rects.length) { this.hooks.onNotice?.('The walls do not close this room in. Close the gaps with walls or doors, or mark the area with a shape.'); return }
    for (let i = 0; i < rects.length; i += 3000) {
      const part = rects.slice(i, i + 3000)
      const x = Math.min(...part.map((r) => r[0])), y = Math.min(...part.map((r) => r[1]))
      const w = Math.max(...part.map((r) => r[0] + r[2])) - x, h = Math.max(...part.map((r) => r[1] + r[3])) - y
      this.fogArea({ x, y, w, h, shape: { kind: 'cells', rects: part } })
    }
  }
  private finishBrush() {
    const r = this.brushRadius()
    const pts = simplify(this.brushPts, r / 5)
    this.brushPts = []
    this.wallPreview.clear()
    // a long stroke goes as several areas that overlap by a point
    for (let i = 0; i < pts.length; i += 599) {
      const part = pts.slice(i, i + 600)
      if (!part.length || (i && part.length < 2)) break
      const xs = part.map((q) => q.x), ys = part.map((q) => q.y)
      const x = Math.min(...xs) - r, y = Math.min(...ys) - r
      this.fogArea({ x, y, w: Math.max(...xs) + r - x, h: Math.max(...ys) + r - y, shape: { kind: 'brush', r, points: part } })
    }
  }

  /** Ends the wall being drawn and sends it. */
  finishWalls() { this.poke();
    const p = this.wallPoly
    this.wallPoly = []
    this.wallPreview.clear()
    if (p.length < 2) return
    this.hooks.onWallAdd(p.slice(1).map((q, i) => ({ x1: p[i].x, y1: p[i].y, x2: q.x, y2: q.y, kind: this.wallKind })))
  }

  /** The corners of a ruler that is being carried around corners (Shift). */
  private rulerBase: Pt[] = []

  private snapWall(p: Pt): Pt {
    const k = this.world.scale.x
    const reach = 12 / k
    let best: Pt | null = null, bd = reach
    for (const w of this.walls) for (const e of [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }]) {
      const d = Math.hypot(e.x - p.x, e.y - p.y)
      if (d < bd) { bd = d; best = e }
    }
    if (best) return best
    const s = this.scene
    if (s && s.grid === 'square') return snapHalf(p, s)
    return { x: Math.round(p.x), y: Math.round(p.y) }
  }

  private nearWall(p: Pt, only?: (w: Wall) => boolean): Wall | null {
    const reach = 10 / this.world.scale.x
    let best: Wall | null = null, bd = reach
    for (const w of this.walls) {
      if (only && !only(w)) continue
      const dx = w.x2 - w.x1, dy = w.y2 - w.y1
      const len2 = dx * dx + dy * dy
      const t = len2 ? Math.max(0, Math.min(1, ((p.x - w.x1) * dx + (p.y - w.y1) * dy) / len2)) : 0
      const d = Math.hypot(p.x - (w.x1 + t * dx), p.y - (w.y1 + t * dy))
      if (d < bd) { bd = d; best = w }
    }
    return best
  }

  private drawWalls() {
    const g = this.wallG
    g.clear()
    if (!this.ready) return
    const k = 1 / this.world.scale.x
    const editing = this.tool === 'wall' || this.tool === 'erase'
    if (this.tool === 'wall' && this.wallSel.size) for (const w of this.walls) if (this.wallSel.has(w.id)) g.moveTo(w.x1, w.y1).lineTo(w.x2, w.y2).stroke({ width: 11 * k, color: 0x29b6f6, alpha: 0.55 })
    for (const w of this.walls) {
      const door = w.kind === 'door' || w.kind === 'secret'
      // players see doors (so they can use them) and nothing else
      if (!this.gmView && !door) continue
      const color = w.kind === 'wall' ? 0xf5f0e6 : w.kind === 'door' ? (w.locked ? 0xc0392b : 0xe08a2e) : w.kind === 'secret' ? 0xb36bff : w.kind === 'oneway' ? 0x5dd39e : w.kind === 'terrain' ? 0xc9a66b : 0x6cc7ff
      g.moveTo(w.x1, w.y1).lineTo(w.x2, w.y2).stroke({ width: (door ? 5 : w.top ? 2 : 3) * k, color, alpha: w.open ? 0.35 : w.top ? 0.7 : 0.95 })
      const mx = (w.x1 + w.x2) / 2, my = (w.y1 + w.y2) / 2
      // a low wall shows small bars across it, like a fence
      if (w.top) { const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, nx = -(w.y2 - w.y1) / len, ny = (w.x2 - w.x1) / len, s = 5 * k; for (let d = 0; d <= len; d += 14 * k) { const px = w.x1 + ((w.x2 - w.x1) * d) / len, py = w.y1 + ((w.y2 - w.y1) * d) / len; g.moveTo(px - nx * s, py - ny * s).lineTo(px + nx * s, py + ny * s) } g.stroke({ width: 1.5 * k, color, alpha: 0.7 }) }
      if (w.kind === 'oneway') {
        // an arrow to the side that can see through
        const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, nx = (w.y2 - w.y1) / len, ny = -(w.x2 - w.x1) / len, s = 9 * k
        g.moveTo(mx, my).lineTo(mx + nx * s * 1.6, my + ny * s * 1.6).stroke({ width: 2 * k, color })
        g.poly([mx + nx * s * 2.2, my + ny * s * 2.2, mx + nx * s * 1.3 - ny * s * 0.6, my + ny * s * 1.3 + nx * s * 0.6, mx + nx * s * 1.3 + ny * s * 0.6, my + ny * s * 1.3 - nx * s * 0.6]).fill({ color })
      }
      if (door && w.locked) g.roundRect(mx - 4 * k, my - 4 * k, 8 * k, 8 * k, 2 * k).fill({ color: 0xffffff }).stroke({ width: 1.5 * k, color: 0x7a1f14 })
      if (editing && this.me.gm) { g.circle(w.x1, w.y1, 4 * k).fill({ color }); g.circle(w.x2, w.y2, 4 * k).fill({ color }) }
    }
  }

  setTool(tool: Tool) { this.poke(); this.tool = tool; this.rulerBase = []; this.polyPts = []; this.fogPoly = []; this.brushPts = []; this.strokeG.removeChildren().forEach((c) => c.destroy({ children: true })); this.wallPoly = []; this.wallPreview.clear(); this.drawWalls(); if (this.ready) this.app.canvas.style.cursor = tool === 'ruler' ? 'crosshair' : '' }

  setOthers(cursors: Record<string, Cursor>, rulers: Record<string, Ruler>) { this.poke();
    if (!this.ready) return
    this.others.removeChildren().forEach((c) => c.destroy({ children: true }))
    for (const c of Object.values(cursors)) {
      if (Date.now() - c.at > 6000) continue
      const col = this.hooks.colorOf(c.user)
      const arrow = new Graphics().poly([0, 0, 0, 18, 5, 14, 9, 22, 12, 20, 8, 12, 14, 12]).fill({ color: col }).stroke({ width: 1, color: 0x000000 })
      arrow.position.set(c.x, c.y)
      const name = new Text({ text: c.name, style: { fontSize: 12, fill: 0xffffff, fontFamily: 'sans-serif', stroke: { color: col, width: 4 } } })
      name.position.set(c.x + 14, c.y + 20)
      this.others.addChild(arrow, name)
    }
    for (const r of Object.values(rulers)) this.drawRuler(r.points, this.hooks.colorOf(r.user), this.others, r.name)
  }

  ping(p: Pt, userId: string) { this.poke();
    const g = new Graphics()
    g.position.set(p.x, p.y)
    g.label = String(this.hooks.colorOf(userId))
    this.overlay.addChild(g)
    this.pings.push({ g, born: performance.now() })
  }

  // ---------- camera ----------

  fit() { this.poke();
    const s = this.scene
    if (!s || !this.ready) return
    // the view may not have its size yet (a tab that is still opening): try again on the next frame
    if (!this.host.clientWidth || !this.host.clientHeight) { this.needFit = true; return }
    this.needFit = false
    const w = this.host.clientWidth, h = this.host.clientHeight
    const k = Math.min(w / s.width, h / s.height) * 0.95
    this.world.scale.set(k)
    this.world.position.set((w - s.width * k) / 2, (h - s.height * k) / 2)
  }

  centre(): Pt {
    return this.toWorld({ x: (this.host.clientWidth || 0) / 2, y: (this.host.clientHeight || 0) / 2 })
  }

  /** The part of the scene on screen, as a rectangle in scene coordinates. */
  getView(): { x: number; y: number; w: number; h: number } {
    const a = this.toWorld({ x: 0, y: 0 }), b = this.toWorld({ x: this.host.clientWidth || 0, y: this.host.clientHeight || 0 })
    return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }
  }

  /** Shows this rectangle of the scene, as large as it fits. */
  setView(v: { x: number; y: number; w: number; h: number }) { this.poke();
    const W = this.host.clientWidth, H = this.host.clientHeight
    if (!this.ready || !W || !H || v.w <= 0 || v.h <= 0) return
    const k = Math.min(4, Math.max(0.05, Math.min(W / v.w, H / v.h)))
    this.world.scale.set(k)
    this.world.position.set(W / 2 - (v.x + v.w / 2) * k, H / 2 - (v.y + v.h / 2) * k)
  }

  centreOn(p: Pt) { this.poke();
    const k = this.world.scale.x
    this.world.position.set((this.host.clientWidth || 0) / 2 - p.x * k, (this.host.clientHeight || 0) / 2 - p.y * k)
  }

  zoomBy(f: number, at: Pt = { x: (this.host.clientWidth || 0) / 2, y: (this.host.clientHeight || 0) / 2 }) { this.poke();
    const before = this.toWorld(at)
    const k = Math.min(4, Math.max(0.05, this.world.scale.x * f))
    this.world.scale.set(k)
    this.world.position.set(at.x - before.x * k, at.y - before.y * k)
  }

  /** The point of the scene under a point of the page (for things dropped on the map). */
  worldAtClient(x: number, y: number): Pt {
    const r = this.app.canvas.getBoundingClientRect()
    return this.toWorld({ x: x - r.left, y: y - r.top })
  }

  private toWorld(screen: Pt): Pt {
    const k = this.world.scale.x
    return { x: (screen.x - this.world.x) / k, y: (screen.y - this.world.y) / k }
  }

  private local(e: PointerEvent | WheelEvent): Pt {
    const r = this.app.canvas.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  // ---------- pointer ----------

  private hit(p: Pt): Token | null {
    const order = [...this.views.values()].sort((a, b) => this.depth(b.token) - this.depth(a.token))
    for (const v of order) {
      const t = v.token
      if (Math.hypot(p.x - t.x, p.y - t.y) <= this.px(t) / 2 + HIT_PAD) return t
    }
    return null
  }

  private wheel = (e: WheelEvent) => {
    this.poke()
    e.preventDefault()
    this.zoomBy(Math.pow(1.0015, -e.deltaY), this.local(e))
  }

  private setHover(id: string | null, at: Pt) {
    if (id === this.hoverId && !id) return
    this.hoverId = id
    this.hooks.onHover?.(id, at)
  }

  private down = (e: PointerEvent) => {
    this.poke()
    this.setHover(null, { x: e.clientX, y: e.clientY })
    const screen = this.local(e)
    this.app.canvas.setPointerCapture(e.pointerId)
    this.pointers.set(e.pointerId, screen)
    if (this.pointers.size === 2) {
      // a second finger turns the gesture into pan and zoom
      clearTimeout(this.longPress)
      this.drag = null
      const [a, b] = [...this.pointers.values()]
      this.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), scale: this.world.scale.x }
      return
    }
    const world = this.toWorld(screen)
    if ((e.ctrlKey || e.metaKey) && this.me.gm && !this.preview) {
      // Ctrl-click on a door locks it or unlocks it
      const door = this.nearWall(world, (w) => w.kind === 'door' || w.kind === 'secret')
      if (door) { this.hooks.onDoorLock(door.id, !door.locked); return }
    }
    if (e.altKey && e.shiftKey && this.me.gm) { this.hooks.onPing(world); this.hooks.onPull(world); return }
    if (e.altKey) return this.hooks.onPing(world)
    const pan = e.button === 1 || e.button === 2
    if (!pan && this.me.gm && this.tool === 'wall' && this.wallShape === 'select') {
      // a click picks a wall (Shift adds or takes away), a drag on empty ground picks every wall inside the box
      const w = this.nearWall(world)
      if (w) {
        const next = new Set(e.shiftKey ? this.wallSel : [])
        if (e.shiftKey && next.has(w.id)) next.delete(w.id); else next.add(w.id)
        this.wallSel = next
        this.drawWalls()
        this.hooks.onWallSelect?.([...next], world)
      } else this.drag = { kind: 'wallsel', start: world, screen, moved: false, sent: 0, button: e.shiftKey ? 1 : 0 }
      return
    }
    if (!pan && this.me.gm && this.tool === 'wall' && this.wallShape === 'rect') {
      const start = this.snapWall(world)
      this.drag = { kind: 'wallrect', start, screen, moved: false, sent: 0 }
      return
    }
    if (!pan && this.me.gm && (this.tool === 'reveal' || this.tool === 'forget' || this.tool === 'region')) {
      // a region is always clicked out corner by corner
      const shape = this.tool === 'region' ? 'poly' : this.fogShape
      if (shape === 'rect') this.drag = { kind: 'revealrect', start: world, screen, moved: false, sent: 0 }
      else if (shape === 'brush') { this.brushPts = [world]; this.drag = { kind: 'brush', start: world, screen, moved: false, sent: 0 }; this.drawBrush() }
      else if (shape === 'room') this.fogRoom(world)
      else {
        const now = performance.now()
        const again = now - this.lastClick.t < 350 && Math.hypot(world.x - this.lastClick.x, world.y - this.lastClick.y) < 4 / this.world.scale.x
        this.lastClick = { t: now, x: world.x, y: world.y }
        const first = this.fogPoly[0]
        if (again || (first && this.fogPoly.length > 2 && Math.hypot(world.x - first.x, world.y - first.y) < 10 / this.world.scale.x)) { this.finishFogPoly(); return }
        this.fogPoly.push(world)
        this.drawFogPoly(null)
      }
      return
    }
    if (!pan && this.me.gm && this.tool === 'align') { this.drag = { kind: 'alignrect', start: world, screen, moved: false, sent: 0 }; return }
    if (!pan && this.me.gm && this.tool === 'conceal') {
      const r = [...this.reveals].reverse().find((x) => inReveal(x, world))
      if (r?.id) this.hooks.onUnreveal(r.id)
      return
    }
    if (!pan && this.me.gm && this.tool === 'wall' && !this.wallPoly.length) {
      // grabbing the end of a wall moves it, and every other wall that ends at the same point moves with it
      const reach = 10 / this.world.scale.x
      let hit: Pt | null = null, bd = reach
      for (const w of this.walls) for (const e of [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }]) {
        const d = Math.hypot(e.x - world.x, e.y - world.y)
        if (d < bd) { bd = d; hit = e }
      }
      if (hit) {
        const ends: { id: string; end: 1 | 2 }[] = []
        for (const w of this.walls) {
          if (Math.hypot(w.x1 - hit.x, w.y1 - hit.y) < 0.5) ends.push({ id: w.id, end: 1 })
          if (Math.hypot(w.x2 - hit.x, w.y2 - hit.y) < 0.5) ends.push({ id: w.id, end: 2 })
        }
        this.drag = { kind: 'wallend', start: hit, screen, moved: false, sent: 0, ends }
        return
      }
    }
    if (!pan && this.me.gm && this.tool === 'wall') {
      const pt = this.snapWall(world)
      const now = performance.now()
      const again = now - this.lastClick.t < 350 && Math.hypot(pt.x - this.lastClick.x, pt.y - this.lastClick.y) < 2
      this.lastClick = { t: now, x: pt.x, y: pt.y }
      if (again) { this.finishWalls(); return }
      this.wallPoly.push(pt)
      return
    }
    if (!pan && this.tool === 'erase' && this.me.gm) { const pin = this.nearPin(world); if (pin) { this.hooks.onPinDelete(pin.id); return } }
    if (!pan && this.tool === 'erase') {
      const d = this.nearDrawing(world)
      if (d) { this.hooks.onDrawErase(d.id); return }
      const w = this.me.gm ? this.nearWall(world) : null
      if (w) this.hooks.onWallErase(w.id)
      return
    }
    if (!pan && this.me.gm && this.tool === 'pin') { this.hooks.onPinPlace(world); return }
    if (!pan && this.me.gm && this.tool === 'light' && !this.hit(world)) { this.hooks.onLightPlace(world); return }
    if (!pan && this.tool === 'draw' && this.drawStyle.kind === 'polygon') {
      const now = performance.now()
      const again = now - this.lastClick.t < 350 && Math.hypot(world.x - this.lastClick.x, world.y - this.lastClick.y) < 6 / this.world.scale.x
      this.lastClick = { t: now, x: world.x, y: world.y }
      if (again) { this.finishPolygon(); return }
      this.polyPts.push(world)
      this.previewPolygon(world)
      return
    }
    if (!pan && this.tool === 'draw') {
      if (this.drawStyle.kind === 'text') { this.hooks.onText(world, () => {}); return }
      this.stroke = [world]
      this.drag = { kind: 'draw', start: world, screen, moved: false, sent: 0 }
      return
    }
    const tok = pan ? null : this.hit(world)
    if (!tok && !pan && this.tool === 'select') {
      const pin = this.nearPin(world)
      // the GM drags a pin somewhere else, or clicks it to edit it; players open its page
      if (pin && this.me.gm && !this.preview) { this.drag = { kind: 'pinmove', pin, start: world, screen, moved: false, sent: 0 }; return }
      if (pin) { this.hooks.onPin(pin); return }
      // a drawing of your own (or any, for the GM) can be dragged somewhere else, or clicked to change it
      const dr = this.nearDrawing(world)
      if (dr && (this.me.gm || dr.userId === this.me.id)) { this.drag = { kind: 'drawmove', drawing: dr, start: world, screen, moved: false, sent: 0 }; return }
    }
    if (!tok && !pan && this.me.canDoors) {
      const door = this.nearWall(world, (w) => w.kind === 'door' || (w.kind === 'secret' && this.me.gm))
      if (door) { this.hooks.onDoor(door.id); return }
    }
    if (this.tool === 'ruler' && !pan) {
      // holding Shift keeps the measured part and carries on from where it ended, around corners
      const from = e.shiftKey && this.rulerBase.length ? this.rulerBase[this.rulerBase.length - 1] : this.scene ? snapPoint(world, this.scene) : world
      if (!(e.shiftKey && this.rulerBase.length)) this.rulerBase = [from]
      this.drag = { kind: 'ruler', start: from, screen, moved: false, sent: 0 }
      return
    }
    if (tok && e.pointerType === 'touch') {
      // holding a finger still on a token opens its menu
      const at = { x: e.clientX, y: e.clientY }
      this.longPress = window.setTimeout(() => { if (!this.drag?.moved) { this.drag = null; this.hooks.onTokenMenu(tok.id, at) } }, 600)
    }
    if (tok) {
      const next = new Set(this.selected)
      if (e.shiftKey) { if (next.has(tok.id)) next.delete(tok.id); else next.add(tok.id) } else if (!next.has(tok.id)) { next.clear(); next.add(tok.id) }
      this.hooks.onSelect([...next])
      this.setSelected([...next])
      const movable = [...next].map((id) => this.tokens.get(id)!).filter((t) => t && this.hooks.canMove(t))
      if (movable.length && next.has(tok.id) && this.hooks.canMove(tok)) {
        this.drag = { kind: 'tokens', start: world, screen, origins: new Map(movable.map((t) => [t.id, { x: t.x, y: t.y }])), lead: tok.id, moved: false, sent: 0 }
      }
      return
    }
    if (!tok && !pan && this.me.gm && this.tool === 'select') {
      const tile = this.hitTile(world)
      if (tile) {
        this.hooks.onTileSelect(tile.id)
        this.setSelectedTile(tile.id)
        if (!tile.locked) this.drag = { kind: 'tile', start: world, screen, origins: new Map([[tile.id, { x: tile.x, y: tile.y }]]), lead: tile.id, moved: false, sent: 0 }
        return
      }
      if (this.selectedTile) { this.hooks.onTileSelect(null); this.setSelectedTile(null) }
    }
    if (e.shiftKey && !pan) {
      this.drag = { kind: 'marquee', start: world, screen, moved: false, sent: 0 }
      return
    }
    if (!pan && this.selected.size) { this.hooks.onSelect([]); this.setSelected([]) }
    if (!pan && this.picked) { this.hooks.onDrawSelect(null); this.hooks.onPinSelect(null) }
    this.drag = { kind: 'pan', start: world, screen, moved: false, sent: 0, button: e.button }
    // holding still on empty ground pings, for touch screens
    if (e.pointerType === 'touch') this.longPress = window.setTimeout(() => { if (this.drag && !this.drag.moved) { this.drag = null; this.hooks.onPing(world) } }, 600)
  }

  private move = (e: PointerEvent) => {
    this.poke()
    const screen = this.local(e)
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, screen)
    if (this.pinch && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      const k = Math.min(4, Math.max(0.05, this.pinch.scale * (dist / this.pinch.dist)))
      const before = this.toWorld(mid)
      this.world.scale.set(k)
      this.world.position.set(mid.x - before.x * k, mid.y - before.y * k)
      return
    }
    const world = this.toWorld(screen)
    const now = performance.now()
    if ((this.tool === 'reveal' || this.tool === 'forget' || this.tool === 'region') && this.fogPoly.length) this.drawFogPoly(world)
    if (this.tool === 'wall' && this.wallPoly.length) {
      const last = this.wallPoly[this.wallPoly.length - 1], to = this.snapWall(world)
      this.wallPreview.clear().moveTo(last.x, last.y).lineTo(to.x, to.y).stroke({ width: 3 / this.world.scale.x, color: 0xffd23f, alpha: 0.9 })
    }
    if (now - this.lastCursor > 60 && e.pointerType === 'mouse') {
      this.lastCursor = now
      this.hooks.onCursor(world)
      const over = this.drag ? null : this.hit(world)
      this.setHover(over && this.views.get(over.id)?.box.visible && !isLightSource(over) ? over.id : null, { x: e.clientX, y: e.clientY })
    }
    const d = this.drag
    if (!d) return
    if (Math.hypot(screen.x - d.screen.x, screen.y - d.screen.y) > 4) { d.moved = true; clearTimeout(this.longPress) }
    if (!d.moved) return
    switch (d.kind) {
      case 'pan':
        this.world.position.set(screen.x - d.start.x * this.world.scale.x, screen.y - d.start.y * this.world.scale.y)
        break
      case 'tokens': {
        const lead = this.tokens.get(d.lead!)!
        const o = d.origins!.get(d.lead!)!
        let target = this.scene ? snap({ x: o.x + world.x - d.start.x, y: o.y + world.y - d.start.y }, lead.size, this.scene) : { x: o.x + world.x - d.start.x, y: o.y + world.y - d.start.y }
        if (this.scene && this.wallsBlock && !(this.me.gm && (e.ctrlKey || e.metaKey))) target = this.walkTo(d, target, lead.size, now)
        const dx = target.x - o.x, dy = target.y - o.y
        d.off = { x: dx, y: dy }
        for (const [id, origin] of d.origins!) this.views.get(id)?.box.position.set(origin.x + dx, origin.y + dy)
        if (this.targets.length) this.drawTargets()
        const path = [o, target]
        if (d.origins!.size === 1 && this.scene) {
          const left = this.hooks.moveLeft(lead)
          const cost = this.walkCost(o, target)
          // green while the walk is within what is left, yellow up to a dash, red beyond
          const colour = left == null ? 0xffd23f : cost <= left ? 0x4caf50 : cost <= left * 2 ? 0xf1c40f : 0xe74c3c
          this.drawRuler(path, colour, null, undefined, left == null ? undefined : ` of ${formatDistance(left, this.scene.unit)} left`, cost)
        }
        if (now - d.sent > 70) { d.sent = now; d.sentOff = d.off; this.flushMove(d, false); this.hooks.onRuler(path) }
        break
      }
      case 'ruler': {
        const path = [...this.rulerBase.slice(0, -1), d.start, this.scene ? snapPoint(world, this.scene) : world]
        this.drawRuler(path, 0xffd23f, null)
        if (now - d.sent > 70) { d.sent = now; this.hooks.onRuler(path) }
        break
      }
      case 'drawmove': {
        const dr = d.drawing!
        const off = { x: world.x - d.start.x, y: world.y - d.start.y }
        this.strokeG.removeChildren().forEach((c) => c.destroy({ children: true }))
        this.strokeG.addChild(this.shape(dr.kind, dr.points.map((p) => ({ x: p.x + off.x, y: p.y + off.y })), dr.color, dr.width, dr.fill, dr.text, 0.7))
        break
      }
      case 'wallrect':
      case 'wallsel':
      case 'alignrect':
      case 'revealrect': {
        const to = d.kind === 'wallrect' ? this.snapWall(world) : world
        const k = 1 / this.world.scale.x
        this.wallPreview.clear().rect(Math.min(d.start.x, to.x), Math.min(d.start.y, to.y), Math.abs(to.x - d.start.x), Math.abs(to.y - d.start.y)).stroke({ width: 3 * k, color: d.kind === 'wallrect' ? 0xffd23f : d.kind === 'alignrect' || d.kind === 'wallsel' ? 0x29b6f6 : this.fogColour(), alpha: 0.9 })
        break
      }
      case 'brush': {
        const last = this.brushPts[this.brushPts.length - 1]
        if (Math.hypot(world.x - last.x, world.y - last.y) > this.brushRadius() / 4) { this.brushPts.push(world); this.drawBrush() }
        break
      }
      case 'pinmove': {
        const v = this.pinViews.get(d.pin!.id)
        if (v) v.position.set(d.pin!.x + world.x - d.start.x, d.pin!.y + world.y - d.start.y)
        break
      }
      case 'wallend': {
        // snap to the grid or to another wall's end, but not to the ends being moved
        const moving = new Set(d.ends!.map((e) => e.id))
        const keep = this.walls
        this.walls = this.walls.filter((w) => !moving.has(w.id))
        const to = this.snapWall(world)
        this.walls = keep
        d.to = to
        this.walls = this.walls.map((w) => {
          const a = d.ends!.find((e) => e.id === w.id && e.end === 1), b = d.ends!.find((e) => e.id === w.id && e.end === 2)
          return a || b ? { ...w, ...(a ? { x1: to.x, y1: to.y } : {}), ...(b ? { x2: to.x, y2: to.y } : {}) } : w
        })
        this.drawWalls()
        break
      }
      case 'tile': {
        const o = d.origins!.get(d.lead!)!
        const at = { x: o.x + world.x - d.start.x, y: o.y + world.y - d.start.y }
        const { x: nx, y: ny } = this.scene ? snapHalf(at, this.scene) : { x: Math.round(at.x), y: Math.round(at.y) }
        this.tileBoxes.get(d.lead!)?.position.set(nx, ny)
        this.tileSel.position.set(nx, ny)
        break
      }
      case 'draw': {
        const last = this.stroke[this.stroke.length - 1]
        if (this.drawStyle.kind === 'free') { if (Math.hypot(world.x - last.x, world.y - last.y) > 3 / this.world.scale.x && this.stroke.length < 590) this.stroke.push(world) }
        else this.stroke = [d.start, ['cone', 'beam', 'blast', 'cube'].includes(this.drawStyle.kind) ? this.areaEnd(d.start, world) : world]
        this.strokeG.removeChildren().forEach((c) => c.destroy({ children: true }))
        this.strokeG.addChild(this.shape(this.drawStyle.kind, this.stroke, this.drawStyle.color, this.drawStyle.width, this.drawStyle.fill, '', 0.8))
        break
      }
      case 'marquee': {
        this.marquee.clear().rect(Math.min(d.start.x, world.x), Math.min(d.start.y, world.y), Math.abs(world.x - d.start.x), Math.abs(world.y - d.start.y)).fill({ color: 0xffd23f, alpha: 0.12 }).stroke({ width: 1 / this.world.scale.x, color: 0xffd23f })
        break
      }
    }
  }

  /**
   * Where the lead of a drag may go on its way to `target` without walking through a wall, and the rest of the
   * selection with it. Steps are taken from where the tokens are now, so a token can be walked around a corner;
   * the server checks each step it is sent, so the corner is sent before the token goes round it.
   */
  private walkTo(d: NonNullable<TableEngine['drag']>, target: Pt, size: number, now: number): Pt {
    const o = d.origins!.get(d.lead!)!, off = d.off ?? { x: 0, y: 0 }, sentOff = d.sentOff ?? { x: 0, y: 0 }
    const at = { x: o.x + off.x, y: o.y + off.y }
    // a token higher up than a wall flies over it
    const wallsFor = (id: string) => { const h = heightOf(this.views.get(id)?.token ?? { data: {} }); return h ? this.walls.filter((w) => !overWall(w, h)) : this.walls }
    const to = reach(at, target, size, wallsFor(d.lead!), this.scene!)
    let nx = to.x - o.x, ny = to.y - o.y
    const moves = (id: string, from: Pt, a: Pt, b: Pt) => blockedPath({ x: from.x + a.x, y: from.y + a.y }, { x: from.x + b.x, y: from.y + b.y }, wallsFor(id))
    if ([...d.origins!].some(([id, p]) => id !== d.lead && moves(id, p, off, { x: nx, y: ny }))) { nx = off.x; ny = off.y }
    if ([...d.origins!].some(([id, p]) => moves(id, p, sentOff, { x: nx, y: ny }))) { d.sent = now; d.sentOff = off; this.flushMove(d, false) }
    return { x: o.x + nx, y: o.y + ny }
  }

  /** What a person's own last drags moved, newest last, so Ctrl+Z can put them back. */
  private undo: { id: string; x: number; y: number }[][] = []

  /** Puts the tokens of the last move back where they were. Returns false when there is nothing to undo. */
  /** whether a move of one's own tokens can still be taken back */
  canUndoMove() { return this.undo.length > 0 }

  undoMove(): boolean {
    const last = this.undo.pop()
    if (!last) return false
    const back = last.filter((m) => this.hooks.canMove(this.tokens.get(m.id)!))
    if (back.length) this.hooks.onMove(back)
    return back.length > 0
  }

  private flushMove(d: NonNullable<TableEngine['drag']>, final: boolean) {
    const moves: { id: string; x: number; y: number }[] = []
    for (const id of d.origins!.keys()) {
      const v = this.views.get(id)
      if (v) moves.push({ id, x: v.box.x, y: v.box.y })
    }
    if (moves.length) this.hooks.onMove(moves)
    if (final) for (const m of moves) { const t = this.tokens.get(m.id); if (t) this.tokens.set(m.id, { ...t, x: m.x, y: m.y }) }
  }

  private up = (e: PointerEvent) => {
    this.poke()
    this.pointers.delete(e.pointerId)
    clearTimeout(this.longPress)
    if (this.pointers.size < 2) this.pinch = null
    const d = this.drag
    if (!d) return
    if (d.kind === 'pan' && d.button === 2 && !d.moved) {
      // a right-click that did not move the view opens the menu of the token under it
      const tok = this.hit(this.toWorld(this.local(e)))
      if (tok) this.hooks.onTokenMenu(tok.id, { x: e.clientX, y: e.clientY })
    }
    if (d.kind === 'tokens' && d.moved) {
      this.undo.push([...d.origins!].map(([id, o]) => ({ id, x: o.x, y: o.y })))
      if (this.undo.length > 30) this.undo.shift()
      this.flushMove(d, true)
    }
    if (d.kind === 'ruler' && d.moved && e.shiftKey) {
      // keep what was measured on screen and wait for the next leg
      const end = this.scene ? snapPoint(this.toWorld(this.local(e)), this.scene) : this.toWorld(this.local(e))
      this.rulerBase = [...this.rulerBase, end]
    } else if (d.kind === 'tokens' || d.kind === 'ruler') { if (d.kind === 'ruler') this.rulerBase = []; this.ruleG.clear(); this.ruleLabel.visible = false; if (d.moved) this.hooks.onRuler(null) }
    if (d.kind === 'drawmove') {
      this.strokeG.removeChildren().forEach((c) => c.destroy({ children: true }))
      if (d.moved) { const w = this.toWorld(this.local(e)); this.hooks.onDrawMove(d.drawing!.id, w.x - d.start.x, w.y - d.start.y) }
      else this.hooks.onDrawSelect(d.drawing!.id)
    }
    if (d.kind === 'pinmove') {
      if (d.moved) { const w = this.toWorld(this.local(e)); this.hooks.onPinMove(d.pin!.id, Math.round(d.pin!.x + w.x - d.start.x), Math.round(d.pin!.y + w.y - d.start.y)) }
      else this.hooks.onPinSelect(d.pin!.id)
    }
    if (d.kind === 'alignrect') {
      this.wallPreview.clear()
      const w = this.toWorld(this.local(e))
      const r = { x: Math.min(d.start.x, w.x), y: Math.min(d.start.y, w.y), w: Math.abs(w.x - d.start.x), h: Math.abs(w.y - d.start.y) }
      if (d.moved && r.w > 4 && r.h > 4) this.hooks.onAlign(r)
    }
    if (d.kind === 'wallsel') {
      this.wallPreview.clear()
      const w = this.toWorld(this.local(e))
      const [x0, x1, y0, y1] = [Math.min(d.start.x, w.x), Math.max(d.start.x, w.x), Math.min(d.start.y, w.y), Math.max(d.start.y, w.y)]
      const inside = (x: number, y: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1
      const next = new Set(d.button ? this.wallSel : [])
      if (d.moved) for (const wl of this.walls) if (inside(wl.x1, wl.y1) && inside(wl.x2, wl.y2)) next.add(wl.id)
      this.wallSel = next
      this.drawWalls()
      this.hooks.onWallSelect?.([...next], null)
    }
    if ((d.kind === 'wallrect' || d.kind === 'revealrect')) {
      this.wallPreview.clear()
      const w = this.toWorld(this.local(e))
      const to = d.kind === 'wallrect' ? this.snapWall(w) : w
      const [x0, x1, y0, y1] = [Math.min(d.start.x, to.x), Math.max(d.start.x, to.x), Math.min(d.start.y, to.y), Math.max(d.start.y, to.y)]
      if (d.moved && x1 - x0 > 4 && y1 - y0 > 4) {
        if (d.kind === 'wallrect') this.hooks.onWallAdd([{ x1: x0, y1: y0, x2: x1, y2: y0, kind: this.wallKind }, { x1: x1, y1: y0, x2: x1, y2: y1, kind: this.wallKind }, { x1: x1, y1: y1, x2: x0, y2: y1, kind: this.wallKind }, { x1: x0, y1: y1, x2: x0, y2: y0, kind: this.wallKind }])
        else this.fogArea({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
      }
    }
    if (d.kind === 'brush') this.finishBrush()
    // a click on the end of a wall, without dragging, starts a new wall from that point as before
    if (d.kind === 'wallend' && !d.moved) this.wallPoly.push(d.start)
    if (d.kind === 'wallend' && d.moved && d.to) {
      const to = d.to
      this.hooks.onWallMove(d.ends!.map((e) => ({ id: e.id, patch: e.end === 1 ? { x1: to.x, y1: to.y } : { x2: to.x, y2: to.y } })))
    }
    if (d.kind === 'tile' && d.moved) {
      const box = this.tileBoxes.get(d.lead!)
      if (box) { const t = this.tiles.find((x) => x.id === d.lead); if (t) { t.x = box.x; t.y = box.y }; this.hooks.onTileMove(d.lead!, box.x, box.y) }
    }
    if (d.kind === 'draw') {
      this.strokeG.removeChildren().forEach((c) => c.destroy({ children: true }))
      const pts = d.moved || this.drawStyle.kind === 'free' ? this.stroke : []
      if (pts.length) this.hooks.onDraw({ ...this.drawStyle, points: pts.length === 1 && this.drawStyle.kind !== 'free' ? [] : pts })
      this.stroke = []
    }
    if (d.kind === 'marquee') {
      const w = this.toWorld(this.local(e))
      const [x0, x1] = [Math.min(d.start.x, w.x), Math.max(d.start.x, w.x)]
      const [y0, y1] = [Math.min(d.start.y, w.y), Math.max(d.start.y, w.y)]
      const ids = [...this.tokens.values()].filter((t) => t.x >= x0 && t.x <= x1 && t.y >= y0 && t.y <= y1).map((t) => t.id)
      this.marquee.clear()
      this.hooks.onSelect(ids)
      this.setSelected(ids)
    }
    this.drag = null
    if (this.visionPending) { this.visionPending = false; this.refreshVision() }
  }

  // ---------- drawing the overlays ----------

  private drawRuler(points: Pt[], color: number, into: Container | null, who?: string, suffix = '', cost?: number) {
    const scene = this.scene
    if (!scene || points.length < 2) return
    const g = into ? new Graphics() : this.ruleG
    if (!into) g.clear()
    g.moveTo(points[0].x, points[0].y)
    for (const p of points.slice(1)) g.lineTo(p.x, p.y)
    g.stroke({ width: 3 / this.world.scale.x, color, alpha: 0.9 })
    for (const p of points) g.circle(p.x, p.y, 5 / this.world.scale.x).fill({ color })
    const m = measure(points, scene)
    const text = `${who ? `${who}: ` : ''}${formatDistance(cost ?? m.distance, scene.unit)}${cost !== undefined && cost > m.distance ? ' (difficult terrain)' : ''}${suffix}`
    const last = points[points.length - 1]
    const label = into ? new Text({ text, style: { fontSize: 14, fill: 0xffffff, fontFamily: 'sans-serif', stroke: { color: 0x000000, width: 3 } } }) : this.ruleLabel
    label.text = text
    label.scale.set(1 / this.world.scale.x)
    label.position.set(last.x + 10 / this.world.scale.x, last.y - 24 / this.world.scale.x)
    label.visible = true
    if (into) into.addChild(g, label)
  }

  /** Keeps painting for a moment: called whenever anything on screen may have changed. */
  private poke = () => { this.activeUntil = performance.now() + 600 }

  /** Settings for a slow machine, and the numbers that show how it is doing. */
  private perf: { light: boolean; large?: boolean } = { light: false }
  /** the looping video behind the map, when the map is one */
  private videoEl: HTMLVideoElement | null = null
  private visionPending = false
  private frames = 0
  private frameFrom = performance.now()
  private fps = 0
  setPerformance(p: { light: boolean; large?: boolean }) {
    const bigger = !!p.large !== !!this.perf.large
    this.perf = p
    if (!this.fog) return
    this.fog.setDetail(p.light)
    this.fog.still = this.still
    if (bigger) for (const v of this.views.values()) this.build(v)
    if (this.videoEl) { if (p.light) this.videoEl.pause(); else void this.videoEl.play().catch(() => undefined) }
    this.setWeather(this.weather)
    if (this.still) { this.particles = []; this.fxG.clear() }
    this.poke()
  }
  private words = ''
  /** What a screen reader says the map is. */
  describe(text: string) {
    this.words = text
    if (this.ready) this.app.canvas.setAttribute('aria-label', text)
  }
  /** Frames drawn per second over the last second, and how long the last redraw of the fog took. */
  getStats() { return { fps: this.fps, fogMs: this.fog.lastMs } }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop)
    this.frames++
    { const t = performance.now(); if (t - this.frameFrom >= 1000) { this.fps = Math.round((this.frames * 1000) / (t - this.frameFrom)); this.frames = 0; this.frameFrom = t } }
    const now = performance.now()
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000)
    this.lastFrame = now
    if (this.needFit && this.host.clientWidth) this.fit()
    if (this.pings.length) { this.tick(); this.poke() }
    if (this.glides.size) { this.glide(now); this.poke() }
    if (this.floaters.length) { this.placeFloaters(now); this.poke() }
    // what moves on its own (weather, a map video, flickering light, effects) is painted at most 30 times a second,
    // so a table nobody is touching does not keep a slow machine at full load; dragging and pings still paint every frame
    let ambient = false
    if (this.weather !== 'none' && !this.still) { this.fall(now, dt); ambient = true }
    if (this.videoEl && !this.perf.light) ambient = true
    if (this.fog.animated) { this.fog.animate(now); ambient = true }
    if (!this.still && this.effects(now, dt)) ambient = true
    this.frameVignette()
    if (now > this.activeUntil && !(ambient && now - this.lastRender >= AMBIENT_FRAME_MS)) return
    this.lastRender = now
    this.app.render()
  }
  private lastRender = 0

  /** Dark corners in a dark scene, a storm or fog, so the eye goes to the middle. */
  private frameVignette() {
    const s = this.scene
    const dark = s ? darknessOf(s) : 0
    const sc = this.world.scale.x
    this.vignetteMask.clear()
    if (s) this.vignetteMask.rect(this.world.x, this.world.y, s.width * sc, s.height * sc).fill({ color: 0xffffff })
    const strength = Math.max(dark > 0.05 ? 0.25 + 0.45 * dark : 0, this.weather === 'storm' || this.weather === 'fog' ? 0.4 : 0)
    this.vignette.visible = strength > 0
    if (!strength) return
    this.vignette.alpha = strength
    this.vignette.width = this.host.clientWidth * 1.25
    this.vignette.height = this.host.clientHeight * 1.25
    this.vignette.position.set(-this.host.clientWidth * 0.125, -this.host.clientHeight * 0.125)
  }

  /** Moves everything that lives on its own: clouds turning, spell areas shimmering, and what conditions give off. True when anything moved. */
  private effects(now: number, dt: number): boolean {
    let moved = false
    this.spinners = this.spinners.filter((s) => !s.node.destroyed)
    for (const s of this.spinners) { s.node.rotation += s.speed * dt; moved = true }
    this.templates = this.templates.filter((t) => !t.tile.destroyed)
    for (const t of this.templates) {
      const p = t.tile.tilePosition, c = t.cell
      if (t.el === 'fire') { p.y -= dt * c * 0.45; p.x += Math.sin(now / 900) * dt * c * 0.08 }
      else if (t.el === 'acid') { p.y -= dt * c * 0.1; p.x += Math.sin(now / 1300) * dt * c * 0.12 }
      else if (t.el === 'frost') { p.x += dt * c * 0.05; p.y += dt * c * 0.03 }
      else if (t.el === 'arcane') { p.x += dt * c * 0.12; p.y += dt * c * 0.12 }
      else if (t.el === 'storm') { if (Math.random() < dt * 9) { p.x = Math.random() * 128; p.y = Math.random() * 128 } }
      else { p.x += dt * c * 0.06 }
      t.tile.alpha = 0.62 + 0.12 * Math.sin(now / (t.el === 'storm' ? 90 : 520))
      t.edge.alpha = 0.75 + 0.25 * Math.sin(now / 480)
      if (t.ring) t.ring.rotation += dt * 0.35
      moved = true
    }
    if (this.particleTick(now, dt)) moved = true
    return moved
  }

  /** Sparks, puffs and motes rising from tokens with conditions: burning, poisoned, hasted, frightened, charmed, stunned, asleep, concentrating, blessed. */
  private particleTick(now: number, dt: number): boolean {
    const g = this.fxG
    g.clear()
    let any = this.particles.length > 0
    const k = 1 / this.world.scale.x
    for (const v of this.views.values()) {
      if ((!v.fx.length && !v.invisible) || !v.box.visible || v.box.destroyed) continue
      any = true
      const t = v.box.position, r = this.px(v.token) / 2
      if (v.invisible) v.box.alpha = 0.42 + 0.1 * Math.sin(now / 260 + t.x)
      for (const kind of v.fx) {
        const rate = FX_RATE[kind]
        if (rate && this.particles.length < PARTICLE_CAP) {
          let n = rate * dt * Math.max(0.6, r / 35)
          while (n > 0) {
            if (n < 1 && Math.random() > n) break
            n -= 1
            const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r * 0.85
            const up = kind === 'haste' ? 0 : -(r * (kind === 'sleep' ? 0.5 : kind === 'haze' ? 0.35 : 0.9))
            this.particles.push({
              x: t.x + Math.cos(a) * d, y: t.y + Math.sin(a) * d * (kind === 'sleep' ? 0.3 : 1) - (kind === 'sleep' ? r * 0.6 : 0),
              vx: kind === 'haste' ? 0 : (Math.random() - 0.5) * r * 0.3, vy: kind === 'haste' ? r * 2.2 : up * (0.6 + Math.random() * 0.8),
              life: 0, max: kind === 'haste' ? 0.35 : kind === 'haze' ? 2.2 : kind === 'sleep' ? 2.4 : 1.1 + Math.random() * 0.8,
              size: kind === 'haze' ? r * (0.18 + Math.random() * 0.15) : kind === 'sleep' ? r * 0.16 : r * (0.04 + Math.random() * 0.05),
              kind, spin: Math.random() * Math.PI * 2,
            })
          }
        }
        // effects that stay with the token instead of rising off it
        if (kind === 'stun') {
          for (let i = 0; i < 3; i++) {
            const a = now / 450 + (i * Math.PI * 2) / 3
            g.star(t.x + Math.cos(a) * r * 0.62, t.y - r * 1.3 + Math.sin(a) * r * 0.16, 5, r * 0.11, r * 0.05, a).fill({ color: 0xffe066, alpha: 0.95 }).stroke({ width: 1 * k, color: 0x5a4300, alpha: 0.7 })
          }
        } else if (kind === 'focus') {
          const spin = now / 1600
          for (let i = 0; i < 8; i++) {
            const a0 = spin + (i * Math.PI) / 4
            g.moveTo(t.x + Math.cos(a0) * (r + 6 * k), t.y + Math.sin(a0) * (r + 6 * k)).arc(t.x, t.y, r + 6 * k, a0, a0 + Math.PI / 7)
          }
          g.stroke({ width: 2 * k, color: 0x9ad0ff, alpha: 0.55 + 0.2 * Math.sin(now / 400) })
        }
      }
    }
    // move and draw the particles
    const keep: Particle[] = []
    for (const p of this.particles) {
      p.life += dt
      if (p.life >= p.max) continue
      keep.push(p)
      p.x += p.vx * dt; p.y += p.vy * dt
      const u = p.life / p.max, fade = u < 0.15 ? u / 0.15 : 1 - (u - 0.15) / 0.85
      if (p.kind === 'embers') {
        p.vx += Math.sin(now / 200 + p.spin) * dt * 20
        g.circle(p.x, p.y, p.size * (1 - u * 0.5)).fill({ color: u < 0.4 ? 0xffd27a : u < 0.7 ? 0xff8a3d : 0xd9411e, alpha: fade })
      } else if (p.kind === 'haze') g.circle(p.x, p.y, p.size * (1 + u)).fill({ color: 0x7ccf5a, alpha: 0.2 * fade })
      else if (p.kind === 'haste') g.moveTo(p.x, p.y).lineTo(p.x, p.y - p.size * 8).stroke({ width: 1.5 * k, color: 0x8ff0ff, alpha: 0.7 * fade })
      else if (p.kind === 'fear') { p.vx += Math.sin(now / 300 + p.spin) * dt * 30; g.circle(p.x, p.y, p.size * 2.5).fill({ color: 0x3a1f4f, alpha: 0.35 * fade }) }
      else if (p.kind === 'charm') g.star(p.x, p.y, 4, p.size * 2.4, p.size * 0.8, p.spin + u * 2).fill({ color: 0xff8fc8, alpha: fade })
      else if (p.kind === 'holy') g.circle(p.x, p.y, p.size * 1.2).fill({ color: 0xffe9a3, alpha: 0.9 * fade })
      else if (p.kind === 'sleep') {
        const s = p.size * (0.6 + u)
        g.moveTo(p.x - s / 2, p.y - s / 2).lineTo(p.x + s / 2, p.y - s / 2).lineTo(p.x - s / 2, p.y + s / 2).lineTo(p.x + s / 2, p.y + s / 2).stroke({ width: 2 * k, color: 0xcfe1ff, alpha: fade })
      }
    }
    this.particles = keep
    return any
  }

  /** Moves sliding tokens a step along their way, easing in at the end. */
  private glide(now: number) {
    for (const [id, g] of this.glides) {
      const v = this.views.get(id)
      const u = Math.min(1, (now - g.start) / g.dur)
      if (!v || v.box.destroyed) { this.glides.delete(id); continue }
      const k = 1 - (1 - u) ** 3
      v.box.position.set(g.fx + (g.tx - g.fx) * k, g.fy + (g.ty - g.fy) * k)
      if (u >= 1) { this.glides.delete(id); this.placeShadow(v) }
    }
    if (this.targets.length) this.drawTargets()
  }

  private tick = () => {
    const now = performance.now()
    for (let i = this.pings.length - 1; i >= 0; i--) {
      const p = this.pings[i]
      const t = (now - p.born) / 1600
      if (t >= 1) { p.g.destroy(); this.pings.splice(i, 1); continue }
      const k = 1 / this.world.scale.x
      p.g.clear()
      for (const phase of [0, 0.25]) {
        const u = Math.max(0, t - phase)
        if (u <= 0) continue
        p.g.circle(0, 0, (14 + 70 * u) * k).stroke({ width: 4 * k, color: Number(p.g.label), alpha: 1 - u })
      }
    }
  }
}

function snapPoint(p: Pt, scene: Scene): Pt {
  return snap(p, 1, scene)
}

/** One colour per condition name, so the same condition looks the same everywhere. */
function pipColor(name: string) {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360
  return new Color(`hsl(${h} 60% 42%)`).toNumber()
}
