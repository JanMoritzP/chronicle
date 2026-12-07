import { BlurFilter, ColorMatrixFilter, Container, Graphics, RenderTexture, Sprite, Texture, type Application, type MeshSimple } from 'pixi.js'
import { footprintPoints } from './footprint'
import type { Pt } from './grid'
import type { Scene } from './state'
import { coneOf, pointInPolygon, sightWithAreas, visibility, type Obscure, type Seg } from './visibility'
import { cloudTexture, colorNum, fan, flatTexture, glowTexture, lightTexture, mix, phaseOf, quad, shaftTexture, skyLight, stretchFan, wave } from './fx'
import { revealPolys, type Reveal } from './reveal'

// Fog of war and light. A player sees what their own tokens can see (walls block sight) and that is also lit (by the sky, a light source,
// or the token's darkvision). What they have seen stays on the map, dimmed.
// Light is gathered in a light map: the sky's colour everywhere, and every lamp adding its own light, strongest in the middle and fading
// to the end of its dim light, cut off by walls. The map is multiplied by it, so a red torch beside a blue lantern makes the floor between
// them purple, and the edges of shadows are soft. Lights also glow, and shine in beams through windows and open doors.
// Darkvision turns the map grey and cool where nothing else lights it. Over all this lies the fog: black where nothing was seen, dimmed
// where something was seen before.
// The GM sees the light of a scene too, but softer and without fog, so lights can be placed and checked while the map is built.

/** How much of the darkness the GM sees: enough to see where the light falls, not so much that the map cannot be worked on. */
const GM_DARKNESS = 0.6
/** How dark the scene is: nothing while its lighting is off. */
export const darknessOf = (s: Pick<Scene, 'darkness' | 'lighting'>) => (s.lighting === false ? 0 : s.darkness)

export interface Wall { id: string; x1: number; y1: number; x2: number; y2: number; kind: 'wall' | 'door' | 'secret' | 'window' | 'oneway' | 'terrain'; open: boolean; locked?: boolean; /** how high, in the scene's unit; none: up to the ceiling */ top?: number }
/** Is a token at this height above the wall (and so sees and flies over it)? */
export const overWall = (w: Pick<Wall, 'top'>, height: number) => !!w.top && height >= w.top
/** An area the GM showed the players (or put the fog back over): a box, with its shape when it is not that box. */
export type Rect = Reveal
export interface Light { id: string; x: number; y: number; bright?: number; dim?: number; color?: string; animation?: 'flicker' | 'pulse'; /** degrees across, 360 or none is a full circle */ angle?: number; /** where a cone points, degrees clockwise from the top */ dir?: number; /** not a light but a cloud of fog or magical darkness, radius in the scene's unit */ obscure?: ObscureArea }
export interface ObscureArea { kind: 'darkness' | 'fog'; radius: number; off?: boolean }
/** `dark` is the farthest the token sees in the dark by any sense; blindsight and truesight also see into fog and magical darkness. */
export interface Viewer { id: string; x: number; y: number; sight: number | null; dark: number; blind?: number; truesight?: number; /** how high the token is, in the scene's unit */ z?: number }

/** The fog and darkness areas among the lights, in pixels (the server has the same rule in server/src/sight.ts). */
export function obscuresOf(lights: Light[], px: (units: number) => number): Obscure[] {
  return lights.flatMap((l) => (l.obscure && !l.obscure.off && l.obscure.radius > 0 ? [{ x: l.x, y: l.y, r: px(l.obscure.radius), kind: l.obscure.kind === 'fog' ? 'fog' as const : 'darkness' as const }] : []))
}

const MAX_SIDE = 768
const SAVE_EVERY_MS = 4000
/** How the places a player saw before, but does not see now, are coloured: cool and a little faded, like a memory. */
const MEMORY = 0xc9cfda

/** Walls that stop sight: closed doors and plain walls. Windows and open doors let it through. */
/** A terrain wall (a hill, a hedge) is seen past once but not twice. */
export const asSeg = (w: Wall): Seg => ({ x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2, ...(w.kind === 'terrain' ? { limited: true } : {}) })
export const blocksSight = (w: Wall) => w.kind === 'wall' || w.kind === 'oneway' || w.kind === 'terrain' || ((w.kind === 'door' || w.kind === 'secret') && !w.open)
/** A one-way wall can be seen through from the side its arrow points to. */
export const seesThrough = (w: Wall, p: Pt) => w.kind === 'oneway' && (w.x2 - w.x1) * (p.y - w.y1) - (w.y2 - w.y1) * (p.x - w.x1) < 0

/** One light in the light map, kept so that a moving light only has to be painted again, not worked out again. */
interface Shine { mesh: MeshSimple; uv: Float32Array; alpha: number; glow?: MeshSimple; glowUv?: Float32Array; anim?: string; phase: number }

export class FogLayer {
  readonly view = new Container()
  /** The map in darkvision's grey, shown just above the map where a player's token sees in the dark. */
  readonly nightView = new Container()
  private scene: Scene | null = null
  private enabled = false
  /** a player's view (fog, sight and light) or the GM's (light only, softened) */
  private mode: 'player' | 'gm' = 'player'
  private walls: Wall[] = []
  private lights: Light[] = []
  private viewers: Viewer[] = []
  private hour: number | null = null
  private k = 1
  /** how many pixels the fog is drawn at along the longer side: fewer is lighter on a slow machine */
  private maxSide = MAX_SIDE
  /** how long the last redraw of the fog took, in milliseconds */
  lastMs = 0
  /** On a slow machine: lights do not move, shadows are not softened and clouds stand still. */
  still = false
  /** A flash of lightning, from 0 (none) to 1, that lights everything the eye reaches for a moment. */
  flash = 0
  private lastAnim = 0
  private v?: RenderTexture
  private d?: RenderTexture
  private r?: RenderTexture
  private e?: RenderTexture
  private o?: RenderTexture
  /** the light map, and the glow of the lights */
  private L?: RenderTexture
  private G?: RenderTexture
  /** everything the player does not see right now, in the colour of memory */
  private u?: RenderTexture
  /** where darkvision shows the map in grey */
  private dv?: RenderTexture
  /** what is seen and lit right now, hard edged: the other tokens are cut to it, so the part of one behind a wall or in the dark is not drawn */
  private m?: RenderTexture
  /** the unlit part of the map, a step on the way to `m` */
  private n?: RenderTexture
  /** The mask the engine lays over the other tokens (while a player's sight is drawn). */
  readonly sightMask = new Sprite()
  private out?: Sprite
  private lightOut?: Sprite
  private glowOut?: Sprite
  private dvMask?: Sprite
  private nightPic = new Sprite()
  /** fog clouds and magical darkness, drawn over the map where the player's eye reaches them */
  private a?: RenderTexture
  private areaOut?: Sprite
  private areaMask = new Graphics()
  private areas: Obscure[] = []
  private sensed: Pt[][] = []
  private lightC = new Container()
  private glowC = new Container()
  private flashG = new Graphics()
  private shines: Shine[] = []
  private lightOn = false
  private glowStrength = 0
  private lightBlur = new BlurFilter({ strength: 2.5, quality: 2 })
  private glowBlur = new BlurFilter({ strength: 9, quality: 3 })
  private reveals: Rect[] = []
  private queued = false
  private seen: Pt[][] = []
  private lit: Pt[][] = []
  private dirtyExplored = false
  private saveTimer: number | undefined
  /** Called with the explored area as a PNG (base64) a few seconds after it changed. */
  onExplored: (png: string) => void = () => {}
  /** Called when the dark layer was redrawn, so the screen can be painted again. */
  onDrawn: () => void = () => {}

  constructor(private app: Application) {
    this.view.eventMode = 'none'
    this.nightView.eventMode = 'none'
    const grey = new ColorMatrixFilter()
    grey.desaturate()
    grey.tint(0xc4d2ec, true)
    this.nightPic.filters = [grey]
    this.nightView.addChild(this.nightPic)
    this.nightView.visible = false
  }

  private px(units: number) { return this.scene ? (units / this.scene.dist) * this.scene.gridSize : units }

  configure(scene: Scene | null, mode: 'player' | 'gm' | 'off') {
    const sizeChanged = !this.scene || !scene || this.scene.id !== scene.id || this.scene.width !== scene.width || this.scene.height !== scene.height
    this.scene = scene
    this.mode = mode === 'gm' ? 'gm' : 'player'
    this.enabled = !!scene && (mode === 'player' ? scene.fog || darknessOf(scene) > 0 : mode === 'gm' && darknessOf(scene) > 0.02)
    this.view.visible = this.enabled
    if (!this.enabled) this.nightView.visible = false
    if (sizeChanged) this.rebuild()
    this.update()
  }

  /** The map picture (or video) that darkvision shows in grey. */
  setNightPicture(tex: Texture | null) {
    this.nightPic.texture = tex ?? Texture.EMPTY
    if (this.scene) { this.nightPic.width = this.scene.width; this.nightPic.height = this.scene.height }
  }

  /** The hour of the day, for the colour of the sky; null when the scene does not follow the time of day. */
  setHour(hour: number | null) { if (hour !== this.hour) { this.hour = hour; this.update() } }

  private free() {
    for (const t of [this.v, this.d, this.r, this.e, this.o, this.a, this.L, this.G, this.u, this.dv, this.m, this.n]) t?.destroy(true)
    this.v = this.d = this.r = this.e = this.o = this.a = this.L = this.G = this.u = this.dv = this.m = this.n = undefined
    this.sightMask.texture = Texture.EMPTY
    this.nightPic.mask = null
    for (const s of [this.out, this.areaOut, this.lightOut, this.glowOut, this.dvMask]) s?.destroy()
    this.out = this.areaOut = this.lightOut = this.glowOut = this.dvMask = undefined
    this.areaMask.clear()
    this.view.removeChildren()
    this.clearShines()
  }

  private rebuild() {
    this.flushSave()
    this.free()
    const s = this.scene
    if (!s) return
    this.k = Math.min(1, this.maxSide / Math.max(s.width, s.height))
    const w = Math.max(16, Math.round(s.width * this.k)), h = Math.max(16, Math.round(s.height * this.k))
    const make = () => RenderTexture.create({ width: w, height: h, resolution: 1 })
    this.v = make(); this.d = make(); this.r = make(); this.e = make(); this.o = make(); this.a = make()
    this.L = make(); this.G = make(); this.u = make(); this.dv = make(); this.m = make(); this.n = make()
    this.sightMask.texture = this.m
    this.sightMask.scale.set(1 / this.k)
    const sprite = (t: RenderTexture) => { const sp = new Sprite(t); sp.scale.set(1 / this.k); return sp }
    this.out = sprite(this.o)
    this.lightOut = sprite(this.L)
    this.lightOut.blendMode = 'multiply'
    this.glowOut = sprite(this.G)
    this.glowOut.blendMode = 'add'
    this.areaOut = sprite(this.a)
    this.areaOut.mask = this.areaMask
    this.areaOut.visible = false
    this.dvMask = sprite(this.dv)
    this.nightView.addChild(this.dvMask)
    this.nightPic.mask = this.dvMask
    this.nightPic.width = s.width; this.nightPic.height = s.height
    this.view.addChild(this.lightOut, this.glowOut, this.out, this.areaMask, this.areaOut)
  }

  setWalls(walls: Wall[]) { this.walls = walls; this.update() }
  setLights(lights: Light[]) { this.lights = lights; this.update() }
  setViewers(viewers: Viewer[]) { this.viewers = viewers; this.update() }
  /** Areas the GM showed the players: seen and lit, whatever the walls. */
  setReveals(reveals: Rect[]) { this.reveals = reveals; this.update() }
  /** Is anything moving (a flickering light, a swirling cloud)? Then the screen is painted again every frame. */
  get animated() { return this.enabled && !this.still && (this.shines.some((t) => t.anim) || (this.mode === 'player' && this.areas.length > 0)) }
  /** Is the GM's softened view of the light being drawn (no fog, nothing hidden)? */
  get gmLight() { return this.enabled && this.mode === 'gm' }
  /** Draws the fog at a lower or the normal detail (what was explored is kept, a little blurred). */
  setDetail(low: boolean) { const side = low ? MAX_SIDE / 2 : MAX_SIDE; if (side !== this.maxSide) { this.maxSide = side; if (this.scene) { this.rebuild(); this.update() } } }
  /** Paints the moving parts for this moment: the light map and the clouds. */
  animate(now: number, force = false) {
    if (!this.enabled) return
    // repainting the light map is the heaviest thing on the table: a flame does not need more than 20 new pictures a second,
    // but a flash of lightning always shows at once
    if (now - this.lastAnim < 50 && !this.flash && !force) return
    this.lastAnim = now
    this.paintLight(now)
    if (this.mode === 'player' && this.areas.length) this.paintClouds(now)
  }

  /** Brings back the explored area that was stored on the server, less the areas the GM put the fog back over since. */
  async loadExplored(png: string | null, forgets: Rect[] = []) {
    if (!this.e) return
    this.app.renderer.render({ container: new Container(), target: this.e, clear: true })
    if (png) {
      try {
        const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0))
        const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
        const sprite = new Sprite(Texture.from(bmp))
        sprite.width = this.e.width
        sprite.height = this.e.height
        this.app.renderer.render({ container: sprite, target: this.e, clear: false })
        sprite.destroy()
      } catch { /* a damaged picture just means nothing was explored */ }
    }
    this.dirtyExplored = false
    if (png && forgets.length) this.forget(forgets)
    else this.update()
  }

  /** Puts the fog back over areas: what was explored there is forgotten (what the tokens see now is explored again at once). */
  forget(areas: Rect[]) {
    if (!this.e || !areas.length) return
    const k = this.k
    const g = new Graphics()
    for (const poly of areas.flatMap(revealPolys)) if (poly.length > 2) g.poly(poly.flatMap((p) => [p.x * k, p.y * k])).fill({ color: 0xffffff })
    g.blendMode = 'erase'
    const c = new Container()
    c.addChild(g)
    this.app.renderer.render({ container: c, target: this.e, clear: false })
    c.destroy({ children: true })
    this.dirtyExplored = true
    this.scheduleSave()
    this.update()
  }

  reset() { void this.loadExplored(null) }

  /** Can this point be seen right now? Used to hide tokens in the dark and behind walls. */
  /** Is any part of a token in view and in light (footprint.ts)? The fog over the map covers the parts that are not. */
  /** Are the other tokens cut to what is seen (a player's view with fog or darkness)? */
  get masksTokens() { return this.enabled && this.mode === 'player' && !!this.m }

  isTokenVisible(t: { x: number; y: number; size?: number }): boolean {
    if (!this.enabled || this.mode === 'gm' || !this.scene) return true
    return footprintPoints(t, this.scene.gridSize).some((p) => this.isVisible(p))
  }

  isVisible(p: Pt): boolean {
    if (!this.enabled || this.mode === 'gm') return true
    if (!this.seen.some((poly) => pointInPolygon(p, poly))) return false
    const s = this.scene!
    return darknessOf(s) <= 0.02 || this.lit.some((poly) => pointInPolygon(p, poly))
  }

  /** The lights as the light map has them, for effects that follow the light (rain glinting, token shadows). */
  litAt(p: Pt): number | null {
    for (const l of this.lights) {
      if (l.obscure) continue
      const reach = this.px(Math.max(l.dim ?? 0, l.bright ?? 0))
      if (reach > 0 && Math.hypot(p.x - l.x, p.y - l.y) < reach) return colorNum(l.color) ?? 0xfff6e8
    }
    return null
  }

  update() {
    if (this.queued) return
    this.queued = true
    requestAnimationFrame(() => { this.queued = false; this.draw() })
  }

  private clearShines() {
    for (const c of this.lightC.removeChildren()) if (c !== this.flashG) c.destroy()
    for (const c of this.glowC.removeChildren()) c.destroy()
    this.shines = []
  }

  /** Works out the light map's parts: the sky, each light cut off by walls, darkvision, and magical darkness that swallows light. */
  private buildLight(segs: Seg[], bounds: { x: number; y: number; w: number; h: number }, darkness: number, gm: boolean) {
    this.clearShines()
    const s = this.scene!, k = this.k
    const day = darkness <= 0.02
    const shining = this.lights.filter((l) => !l.obscure && Math.max(l.dim ?? 0, l.bright ?? 0) > 0)
    this.lightOn = !day || shining.some((l) => !!l.color)
    if (!this.lightOn) return
    this.lightC.addChild(new Graphics().rect(0, 0, s.width * k, s.height * k).fill({ color: day ? 0xffffff : skyLight(darkness, this.hour) }))
    this.lightC.addChild(this.flashG)
    const passes = this.walls.filter((w) => w.kind === 'window' || ((w.kind === 'door' || w.kind === 'secret') && w.open))
    for (const l of shining) {
      const reachU = Math.max(l.dim ?? 0, l.bright ?? 0)
      const reach = this.px(reachU)
      const poly = visibility(l, segs, bounds, reach, coneOf(l))
      if (poly.length < 3) continue
      const col = colorNum(l.color) ?? 0xfff6e8
      const m = fan(l, poly, reach, k, lightTexture((l.bright ?? 0) / reachU))
      if (day) { m.tint = col; m.alpha = 0.3 }
      else { m.tint = mix(0xffffff, col, 0.85); m.alpha = 0.9; m.blendMode = 'add' }
      this.lightC.addChild(m)
      const shine: Shine = { mesh: m, uv: m.geometry.uvs.slice(), alpha: m.alpha, anim: l.animation, phase: phaseOf(l.id) }
      if (!day) {
        const glowR = Math.max(this.px(l.bright ?? 0), reach * 0.5)
        const g = fan(l, poly, glowR, k, glowTexture())
        g.tint = col
        g.blendMode = 'add'
        this.glowC.addChild(g)
        shine.glow = g
        shine.glowUv = g.geometry.uvs.slice()
        // beams of light through windows and open doors the light reaches
        for (const w of passes) {
          const mid = { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 }
          const dist = Math.hypot(mid.x - l.x, mid.y - l.y)
          if (dist < 4 || dist >= reach * 0.95 || !pointInPolygon(mid, poly)) continue
          const len = Math.min(reach - dist, s.gridSize * 3)
          const a = { x: w.x1, y: w.y1 }, b = { x: w.x2, y: w.y2 }
          const out = (p: Pt) => { const dx = p.x - l.x, dy = p.y - l.y, n = Math.hypot(dx, dy) || 1; return { x: p.x + (dx / n) * len, y: p.y + (dy / n) * len } }
          const beam = quad(a, b, out(a), out(b), k, shaftTexture())
          beam.tint = col
          beam.blendMode = 'add'
          beam.alpha = 0.6 * (1 - dist / reach)
          this.glowC.addChild(beam)
        }
      }
      this.shines.push(shine)
    }
    if (!gm && !day) {
      // darkvision adds a grey light of its own, enough to make the map out
      for (const vw of this.viewers) {
        if (!(vw.dark > 0)) continue
        const r = this.px(vw.dark)
        const poly = visibility(vw, segs, bounds, r)
        if (poly.length < 3) continue
        const m = fan(vw, poly, r, k, flatTexture())
        m.tint = 0x7d8798
        m.blendMode = 'add'
        this.lightC.addChild(m)
      }
    }
    if (this.reveals.length) {
      const g = new Graphics()
      for (const poly of this.reveals.flatMap(revealPolys)) g.poly(poly.flatMap((p) => [p.x * k, p.y * k])).fill({ color: day ? 0xffffff : mix(skyLight(darkness, null), 0xffffff, 0.6) })
      this.lightC.addChild(g)
    }
    // magical darkness swallows every light inside it
    for (const a of this.areas) {
      if (a.kind !== 'darkness') continue
      const sp = new Sprite(cloudTexture('darkness'))
      sp.anchor.set(0.5)
      sp.position.set(a.x * k, a.y * k)
      sp.width = sp.height = a.r * 2 * k * 1.12
      sp.tint = 0x000000
      this.lightC.addChild(sp)
    }
    if (!gm && this.u) this.lightC.addChild(new Sprite(this.u))
    this.glowStrength = day ? 0 : (gm ? 0.75 : 1) * (0.45 + 0.6 * darkness)
  }

  /** Paints the light map and the glow for this moment (lights that flicker or pulse change from one frame to the next). */
  private paintLight(now: number) {
    if (!this.L || !this.G || !this.lightOut || !this.glowOut) return
    this.lightOut.visible = this.lightOn
    this.glowOut.visible = this.lightOn && this.glowStrength > 0
    if (!this.lightOn) return
    for (const sh of this.shines) {
      if (!sh.anim || this.still) continue
      const w = wave(sh.anim, now, sh.phase)
      stretchFan(sh.mesh, sh.uv, w.reach)
      sh.mesh.alpha = sh.alpha * w.power
      if (sh.glow && sh.glowUv) { stretchFan(sh.glow, sh.glowUv, w.reach); sh.glow.alpha = w.power }
    }
    const s = this.scene!
    this.flashG.clear()
    if (this.flash > 0) { this.flashG.rect(0, 0, s.width * this.k, s.height * this.k).fill({ color: 0xdfe8ff, alpha: Math.min(1, this.flash) * 0.75 }); this.flashG.blendMode = 'add' }
    this.lightC.filters = this.still ? [] : [this.lightBlur]
    this.glowC.filters = this.still ? [] : [this.glowBlur]
    this.app.renderer.render({ container: this.lightC, target: this.L, clear: true, clearColor: { r: 1, g: 1, b: 1, a: 1 } })
    this.app.renderer.render({ container: this.glowC, target: this.G, clear: true, clearColor: { r: 0, g: 0, b: 0, a: 0 } })
    this.glowOut.alpha = this.glowStrength
  }

  /** Fog clouds and magical darkness where the player's eye reaches them, slowly turning; what blindsight or truesight makes out inside is left clear. */
  private paintClouds(now: number) {
    if (!this.a || !this.areaOut) return
    const k = this.k
    const clouds = new Container()
    for (const [i, a] of this.areas.entries()) {
      for (const layer of [0, 1] as const) {
        const sp = new Sprite(cloudTexture(a.kind === 'fog' ? 'fog' : 'darkness', layer))
        sp.anchor.set(0.5)
        sp.position.set(a.x * k, a.y * k)
        sp.width = sp.height = a.r * 2 * k * (layer ? 1.08 : 1.18)
        sp.rotation = this.still ? i : (layer ? -1 : 1) * (now / (layer ? 26000 : 41000)) + i
        sp.alpha = a.kind === 'fog' ? (layer ? 0.75 : 0.95) : 1
        clouds.addChild(sp)
      }
    }
    for (const poly of this.sensed) { const g = new Graphics().poly(poly.flatMap((p) => [p.x * k, p.y * k])).fill({ color: 0xffffff, alpha: 1 }); g.blendMode = 'erase'; clouds.addChild(g) }
    this.app.renderer.render({ container: clouds, target: this.a, clear: true, clearColor: { r: 0, g: 0, b: 0, a: 0 } })
    clouds.destroy({ children: true })
  }

  private draw() {
    const t0 = performance.now()
    const s = this.scene
    if (!this.enabled || !s || !this.v || !this.d || !this.r || !this.e || !this.o || !this.u || !this.dv) return
    const k = this.k
    const bounds = { x: 0, y: 0, w: s.width, h: s.height }
    const segs: Seg[] = this.walls.filter(blocksSight).map(asSeg)
    const flat = (poly: Pt[]) => poly.flatMap((p) => [p.x * k, p.y * k])
    const clear = { r: 0, g: 0, b: 0, a: 0 }
    const gm = this.mode === 'gm'
    const darkness = darknessOf(s) * (gm ? GM_DARKNESS : 1)

    // what the players' tokens see
    // fog and magical darkness stop the eye; `open` is the view without them, where the clouds themselves can be seen
    const areas = obscuresOf(this.lights, (u) => this.px(u))
    this.areas = areas
    const open: Pt[][] = []
    const sensed: Pt[][] = []
    this.seen = this.viewers.flatMap((vw) => {
      const own = this.walls.filter((w) => blocksSight(w) && !seesThrough(w, vw) && !overWall(w, vw.z ?? 0)).map(asSeg)
      const sight = vw.sight == null ? Infinity : this.px(vw.sight)
      const polys = sightWithAreas(vw, own, bounds, { sight, blind: this.px(vw.blind ?? 0), truesight: this.px(vw.truesight ?? 0) }, areas, s.gridSize)
      if (areas.length) { open.push(visibility(vw, own, bounds, sight)); sensed.push(...polys.slice(1)) }
      return polys
    })
    this.sensed = sensed
    const shown = this.reveals.flatMap(revealPolys)
    this.seen.push(...shown)
    const seenG = new Graphics()
    for (const poly of this.seen) if (poly.length > 2) seenG.poly(flat(poly)).fill({ color: 0xffffff, alpha: 1 })
    this.app.renderer.render({ container: seenG, target: this.v, clear: true, clearColor: clear })
    seenG.destroy()

    // the places not seen right now, for the light map: there it shows the colour of memory, not the light of the moment
    if (!gm) {
      const mem = new Container()
      mem.addChild(new Graphics().rect(0, 0, s.width * k, s.height * k).fill({ color: MEMORY }))
      const now = new Sprite(this.v)
      now.blendMode = 'erase'
      mem.addChild(now)
      this.app.renderer.render({ container: mem, target: this.u, clear: true, clearColor: clear })
      mem.destroy({ children: true })
    }

    // what is lit: darkness everywhere, pushed back by light and darkvision (it decides what a player has seen and which tokens show)
    this.lit = []
    const darkC = new Container()
    const dvC = new Container()
    if (darkness > 0.02 && !gm) {
      darkC.addChild(new Graphics().rect(0, 0, s.width * k, s.height * k).fill({ color: 0x000000, alpha: darkness }))
      const carve = (origin: Pt, radius: number, alpha: number, cone?: ReturnType<typeof coneOf>) => {
        const poly = visibility(origin, segs, bounds, radius, cone)
        if (poly.length < 3) return null
        this.lit.push(poly)
        const g = new Graphics().poly(flat(poly)).fill({ color: 0xffffff, alpha })
        g.blendMode = 'erase'
        darkC.addChild(g)
        return poly
      }
      for (const l of this.lights) {
        if (l.obscure) continue
        const dim = this.px(Math.max(l.dim ?? 0, l.bright ?? 0)), bright = this.px(l.bright ?? 0)
        const poly = dim > 0 ? carve(l, dim, 0.55, coneOf(l)) : null
        if (bright > 0) carve(l, bright, 0.9, coneOf(l))
        // where a light shines, darkvision is not needed and colour comes back
        if (poly) { const m = fan(l, poly, dim, k, lightTexture(bright / dim)); m.blendMode = 'erase'; dvC.addChild(m) }
      }
      for (const vw of this.viewers) {
        if (!(vw.dark > 0)) continue
        const poly = carve(vw, this.px(vw.dark), 0.85)
        if (poly) dvC.addChildAt(fan(vw, poly, this.px(vw.dark), k, flatTexture()), 0)
      }
      for (const poly of shown) { this.lit.push(poly); const g = new Graphics().poly(flat(poly)).fill({ color: 0xffffff, alpha: 0.9 }); g.blendMode = 'erase'; darkC.addChild(g) }
    }
    if (!gm) {
      this.app.renderer.render({ container: darkC, target: this.d, clear: true, clearColor: clear })
      this.app.renderer.render({ container: dvC, target: this.dv, clear: true, clearColor: clear })
    }
    const hasDv = !gm && darkness > 0.02 && this.viewers.some((vw) => vw.dark > 0)
    darkC.destroy({ children: true })
    dvC.destroy({ children: true })
    this.nightView.visible = hasDv && this.nightPic.texture !== Texture.EMPTY
    this.nightView.alpha = Math.min(1, Math.max(0, (darkness - 0.15) / 0.45))

    // the light map
    this.buildLight(segs, bounds, darkness, gm)
    this.paintLight(performance.now())

    // the GM sees the clouds as the placed areas themselves, and no fog
    if (gm) {
      if (this.out) this.out.visible = false
      if (this.areaOut) this.areaOut.visible = false
      this.lastMs = performance.now() - t0
      this.onDrawn()
      return
    }
    if (this.out) this.out.visible = true

    // seen and lit: the part of the view that is not dark, and is remembered
    const combine = new Container()
    const sv = new Sprite(this.v)
    const sd = new Sprite(this.d)
    sd.blendMode = 'erase'
    combine.addChild(sv, sd)
    this.app.renderer.render({ container: combine, target: this.r, clear: true, clearColor: clear })
    combine.destroy()

    // seen and lit, with hard edges (dim light counts as lit), for cutting the other tokens to what is seen of them
    if (this.m && this.n) {
      if (darkness > 0.02) {
        const unlit = new Container()
        unlit.addChild(new Graphics().rect(0, 0, s.width * k, s.height * k).fill({ color: 0xffffff, alpha: 1 }))
        for (const poly of this.lit) if (poly.length > 2) { const g = new Graphics().poly(flat(poly)).fill({ color: 0xffffff, alpha: 1 }); g.blendMode = 'erase'; unlit.addChild(g) }
        this.app.renderer.render({ container: unlit, target: this.n, clear: true, clearColor: clear })
        unlit.destroy({ children: true })
      } else { const none = new Container(); this.app.renderer.render({ container: none, target: this.n, clear: true, clearColor: clear }); none.destroy() }
      const cut = new Container()
      const sn = new Sprite(this.n)
      sn.blendMode = 'erase'
      cut.addChild(new Sprite(this.v), sn)
      this.app.renderer.render({ container: cut, target: this.m, clear: true, clearColor: clear })
      cut.destroy({ children: true })
    }

    const keep = new Sprite(this.r)
    this.app.renderer.render({ container: keep, target: this.e, clear: false })
    keep.destroy()
    this.dirtyExplored = true
    this.scheduleSave()

    // the fog: black everywhere, dimmed where it was seen before, clear where it is seen now (how dark it is there, the light map shows)
    const cover = new Container()
    cover.addChild(new Graphics().rect(0, 0, s.width * k, s.height * k).fill({ color: 0x000000, alpha: 0.96 }))
    const old = new Sprite(this.e)
    old.blendMode = 'erase'
    old.alpha = 0.55
    const now = new Sprite(this.v)
    now.blendMode = 'erase'
    cover.addChild(old, now)
    this.app.renderer.render({ container: cover, target: this.o, clear: true, clearColor: clear })
    cover.destroy({ children: true })

    this.areaMask.clear()
    if (areas.length && this.areaOut) {
      this.paintClouds(performance.now())
      for (const poly of [...open, ...shown]) if (poly.length > 2) this.areaMask.poly(poly.flatMap((p) => [p.x, p.y])).fill({ color: 0xffffff })
    }
    if (this.areaOut) this.areaOut.visible = areas.length > 0
    this.lastMs = performance.now() - t0
    this.onDrawn()
  }

  private scheduleSave() {
    if (this.saveTimer || this.mode === 'gm') return
    this.saveTimer = window.setTimeout(() => { this.saveTimer = undefined; this.flushSave() }, SAVE_EVERY_MS)
  }

  flushSave() {
    clearTimeout(this.saveTimer)
    this.saveTimer = undefined
    if (!this.dirtyExplored || !this.e) return
    this.dirtyExplored = false
    try {
      const canvas = this.app.renderer.extract.canvas({ target: this.e }) as HTMLCanvasElement
      const url = canvas.toDataURL('image/png')
      const png = url.slice(url.indexOf(',') + 1)
      if (png.length < 280_000) this.onExplored(png)
    } catch { /* extraction can fail while the page is closing */ }
  }

  destroy() {
    this.flushSave()
    this.free()
    this.areaMask.destroy()
    this.sightMask.destroy()
    this.flashG.destroy()
    this.lightC.destroy({ children: true })
    this.glowC.destroy({ children: true })
    this.nightView.destroy({ children: true })
    this.view.destroy()
  }
}
