import { BLOCKING_FNS, classify, FLOOR_FNS, LIGHT_FNS, TOP_FNS, USUAL, type DressFn, type MapAsset } from './assets'

// Imported asset packs: folders of pictures a GM already owns (Forgotten Adventures, Tom Cartos, Kenney and the like). A pack is read where it
// lies, and every picture is described from its folders and its file name: what it is for in a room, its size in cells, which pictures are
// variants of one thing (Barrel_A1, Barrel_A2), and which side of the picture is its back. Whole folders can be corrected by hand, and the
// corrections are kept with the pack. This file is shared by the server (which indexes a pack) and the browser (which shows and uses it).

/** One picture of a pack, as the server found it. */
export interface PackFile {
  /** path inside the pack, with forward slashes */
  p: string
  /** size in pixels, when the name does not say the size in cells */
  pw?: number; ph?: number
}

export type Facing = 0 | 90 | 180 | 270

/** A correction of a folder and everything in it, made on the review screen. */
export interface FolderFix {
  /** what the things in it are for; an empty list means "not for furnishing" */
  fns?: DressFn[]
  /** leave the folder out of the palette and the generator */
  skip?: boolean
  /** which side of its pictures is the back (the side against a wall), clockwise from the top */
  facing?: Facing
}

export interface PackSettings {
  /** pixels per grid cell of the pack's pictures */
  ppc: number
  folders: Record<string, FolderFix>
}

/** Pictures that are variants of one thing. */
export interface PackGroup {
  key: string
  folder: string
  name: string
  /** paths of its pictures */
  variants: string[]
  /** size in cells as drawn (picture orientation) */
  w: number; h: number
  fns: DressFn[]
  /** read from the folders and names (false: a folder fix said it) */
  guessed: boolean
  skip: boolean
  facing: Facing
  /** broken, fallen, burnt: kept for the palette, not used for furnishing */
  worn: boolean
  lit: boolean
}

// ---- reading a path ----

/** Words that say what a thing is made of or its colour, never what it is ("Altar_Stone_Earthy" is an altar, not a rock). */
const LOOKS = new Set(('wood wooden stone metal iron steel gold golden silver bronze brass copper cloth fabric leather glass marble granite slate sandstone ' +
  'earthy redrock volcanic ashen dark light red walnut white black gray grey blue green purple orange yellow brown tan pink teal cyan magenta peachy ' +
  'offwhite beige cream ivory crimson violet rusty mossy painted plain fancy rough simple ornate old new small large big tall short long wide round square ' +
  'hexadecagon octagon circle rectangle corner straight left right top bottom front back side end half full filled empty open closed pattern patterned ' +
  'shadow shadowless').split(' '))

/** Variant codes and numbers that only tell pictures of one thing apart: A, A1, 01, B2. */
const CODE = /^([A-Z]\d*|\d+|[A-Z]{1,2}\d+|v\d+)$/

/** A folder name is one of these words or phrases, whole. */
const seg = (src: string) => new RegExp(`^(${src})$`)

/** Folders that are not things to put in a room: tiling paths, textures, wall and building pieces, small things for tables, effects. */
const NOT_THINGS = seg('paths?|wall paths|textures?|texture overlays|templates|shadow paths|misc paths|animations|elevation|ridge and slope paths|walls and curbs|walls|roofs|' +
  'modular|beams and supports|mechanical parts|platforms|bridges|shelters|tarps|tarp addons|vehicles|aesthetics|floor breaks|basin parts|fences|railings and fences|doors|windows|' +
  'clutter|kitchenware|glassware|clothing|vanity|writing implements|paper goods|games and toys|baby accessories|canes and umbrellas|food|adventuring gear|magic items|holidays|' +
  'pet accessories|radiators|mail and post boxes|office|plaques|signs and boards|mannequins|clothing rails and hangers|musical instruments|covered furniture|nursery|bathroom|' +
  'adornments|room dividers|arranged clutter|lightning|smoke|spore clouds|magic|blast marks|fire|effects|siege weapons|cannons|cannon ammo|law enforcement|farming tools|' +
  'gardning tools|gardening tools|tools|accessories|fireplace accessories|parts|mounts|addons|inserts|box inserts|box stickers|stickers|handheld|edges|rolled|blankets|' +
  'chimneys|aqueducts|aqueduct fills|pods|curtains|window curtains|tassels and fringes|snuffers|candle snuffers|smelting|tangs|lace spools|tailoring|paths and stamps|flesh|' +
  'intestines|modular corpses|modular|humanoid bones|body parts|outdoor torch addons|lids|drawers|table runners|fancy runners|runners|mirrors|arranged decor|holiday|' +
  'medical tools|herbs|bunting flags|palisades|smithing tools|benchtop tools|interfaces')
/** Kept even inside a folder that is not things. */
const STILL_THINGS = seg('treasure|manholes|webs|cobwebs|spiderwebs')

/** Folder names that say what their pictures are for. The deepest folder that says something wins. */
const FOLDER_FNS: [RegExp, DressFn[]][] = ([
  ['treasure|jewelry|coins|gems|treasure piles', ['hoard']],
  ['torches and sconces|interior wall lights|wall lights|sconces', ['light-wall']],
  ['outdoor torch|outdoor torches|braziers|lamps|lanterns|candelabras|lamp posts|street lamps', ['light-stand']],
  ['candles|candle holders', ['light-stand', 'candles']],
  ['chandeliers', ['light-hang']],
  ['campfires and firepits|campfires|firepits|pyres|funeral pyres', ['fire']],
  ['coals and firewood|firewood|wood debris burnt', ['debris']],
  ['fireplaces|fireplaces corner|arranged fireplaces', ['hearth']],
  ['sarcophagi|coffins|graves|tombstones|burial and graves|tombs', ['tomb']],
  ['altars', ['altar']],
  ['statues|busts|statuary', ['statue']],
  ['book stands|lecterns', ['lectern']],
  ['bookshelves|bookcases|modular bookcase|modular bookshelf', ['bookcase']],
  ['scrollshelves|shelves|storage shelves', ['shelf']],
  ['cupboards and wardrobes|display cases|wardrobes|cabinets|dressers', ['cabinet']],
  ['bedrolls|sleeping bags|bedrolls and sleeping bags', ['bedroll']],
  ['bedding|beds|single beds|double beds|bunk beds|hay bedding', ['bed']],
  ['desks|school desks', ['desk']],
  ['bars and counters|counters', ['counter']],
  ['torture tables|torture chairs|torture devices|restraints and torture', ['torture']],
  ['restraints and chains|chains|shackles', ['restraint']],
  ['cages', ['cage']],
  ['thrones', ['throne']],
  ['pews', ['pews']],
  ['benches', ['bench']],
  ['seating|chairs|stools|couches|armchairs', ['seat']],
  ['tables|square tables|round tables|long tables|misc tables|corner tables|arranged tables with chairs', ['table']],
  ['rugs and carpets|rugs|carpets|circle|circle large|rectangle huge|rectangle medium|rectangle small', ['rug']],
  ['wall hangings|banners|flags and banners|banners ripped|tapestries|framed paintings', ['banner']],
  ['weapon racks|armor stands|armour stands|weapon stands|weapons standing', ['weapons']],
  ['weapons|swords|longswords|shortswords|greatswords|staves|wands|polearms|axes|bows|crossbows|maces|daggers|hammers|spears|armor|armour|chest and arms|shields|special', ['weapons']],
  ['targets and dummies|archery targets|training dummies', ['workstation']],
  ['barricades', ['debris']],
  ['storage|barrels|crates|boxes and crates|sacks|pottery|amphoras|vases|baskets', ['storage']],
  ['anvils|forges|bellows|smithing', ['smithy']],
  ['cooking appliances|outdoor cooking|bbqs|spits|cooking pots', ['cooking']],
  ['orreries', ['crystal']],
  ['crystals', ['crystal']],
  ['rubble|rubble pieces|rubble piles', ['debris']],
  ['webs|cobwebs|spiderwebs', ['web']],
  ['puddles', ['puddle']],
  ['blood|splatter|blood pools|pools', ['gore']],
  ['corpses|bones|skeletons|beast skeletons|remains|gore', ['remains']],
  ['mushrooms|fungi|fungus', ['fungus']],
  ['rocks|boulders|stones|stalagmites|rock formations', ['rock']],
  ['trees|palm trees|dead trees|trunks', ['tree']],
  ['bushes|shrubs|plants|flowers|ferns|vines|grass|long grass|flora|crops|natural decor|plant pots|exotic plants|reeds', ['vegetation']],
  ['stairs and ladders|stairs|ladders|stairs stone|stairs wood|library ladders', ['exit']],
  ['manholes|trapdoors|hatches|grates', ['hatch']],
  ['columns|pillars', ['column']],
  ['wells|fountains|water structures', ['water-feature']],
  ['tents', ['tent']],
  ['carts|wagons', ['cart']],
] as [string, DressFn[]][]).map(([s, f]) => [seg(s), f])

/** Folders whose word beats the name's ("Armor_Chest" in armour is not a chest, a statuette among treasure is treasure). */
const FOLDER_FIRST = seg('weapons|swords|longswords|shortswords|greatswords|staves|wands|polearms|axes|bows|crossbows|maces|daggers|hammers|spears|armor|armour|chest and arms|shields|treasure|jewelry|coins|gems|torture tables|torture chairs|torture devices|restraints and torture|cages|grates|puddles|blood')

/** Name words of a piece of something rather than a whole thing (a table runner, a fountain's quarter, a connector). */
const NOT_A = /\b(arranged|arrangement|drawers?|door|lid|lids|legs?|addons?|base|bases|piece|pieces|parts?|template|overlay|connector|ending|insert|sticker|mount|edge|edges|path|rolled|cut|quarter|semi|semicircle|halfcircle|fill|fills|cue|snuffer|shovel|poker|tongs?|tangs?|railing|stake top|blanket|pillow|sheet|top|valve|cork|ring|tube|pipe|spool|horn|ammo|cannonball|arrow|amulet|necklace|bangle|bracelet|earring|barbwire|garrote|thumb ?screw|whip|collar|platform|burner)\b/

/** Things a weapon picture must be to stand in for a weapon rack: a rack or a stand, not a single sword on the floor. */
const RACK = /\b(rack|racks|stand|stands|display|holder|mannequin)\b/
/** An alchemy picture must be a whole workplace, not a flask or a pipe. */
const ALCHEMY = /\b(table|cauldron|still|alembic|set|station|bench|lab|apparatus)\b/

const WORN = /\b(broken|fallen|destroyed|burnt|burned|damaged|ruined|smashed|knocked|toppled|collapsed|ash|unlit)\b/

/** The words of a path segment: "Cupboards_and_Wardrobes" is "cupboards and wardrobes". */
const spaced = (s: string) => s.replace(/^[!_]+/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-]+/g, ' ').toLowerCase().trim()

/** A picture's name without its size, variant codes and file type. */
function baseName(file: string): { tokens: string[]; size: [number, number] | null } {
  let n = file.replace(/\.[a-z0-9]+$/i, '')
  let size: [number, number] | null = null
  const m = /[_\- ](\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/i.exec(n)
  if (m) { size = [Number(m[1]), Number(m[2])]; n = n.slice(0, m.index) }
  const tokens = n.split(/[_\- ]+/).filter((t) => t && !CODE.test(t))
  return { tokens, size }
}

/** Functions a name says so clearly that they win over the folder (a throne in "Seating" is a throne). */
const STRONG: DressFn[] = ['throne', 'altar', 'tomb', 'bookcase', 'long-table', 'hearth', 'smithy', 'cage', 'torture', 'pews', 'chest', 'statue', 'lectern', 'ritual', 'water-feature']

/** What a picture is for, read from its folders and its name. Folders that are not things give nothing. */
export function readPath(path: string): { folder: string; name: string; groupKey: string; fns: DressFn[]; size: [number, number] | null; skip: boolean; worn: boolean; lit: boolean } {
  const parts = path.split('/')
  const file = parts.pop()!
  const folder = parts.join('/')
  const { tokens, size } = baseName(file)
  const name = tokens.join(' ').replace(/([a-z])([A-Z])/g, '$1 $2') || file
  const nameWords = spaced(tokens.join(' '))
  const segs = parts.map(spaced)
  const worn = WORN.test(nameWords) || segs.some((s) => /^(broken|fallen|destroyed|burnt|unlit)$/.test(s))
  const lit = /\blit\b/.test(nameWords) || segs.includes('lit')
  // the deepest folder that is not things, unless a deeper one is kept anyway (treasure among clutter)
  let notAt = -1, keptAt = -1
  segs.forEach((s, i) => { if (NOT_THINGS.test(s)) notAt = i; if (STILL_THINGS.test(s)) keptAt = i })
  const skip = notAt >= 0 && keptAt < notAt
  let fns: DressFn[] = []
  if (!skip && !NOT_A.test(nameWords)) {
    // the name, without its words for looks, and the deepest folder that says what its things are for
    const own = classify(tokens.filter((t) => !LOOKS.has(t.toLowerCase())).join(' '))
    let byFolder: DressFn[] = [], first = false
    for (let i = segs.length - 1; i >= 0 && !byFolder.length; i--) {
      const hit = FOLDER_FNS.find(([re]) => re.test(segs[i]))
      if (hit) { byFolder = hit[1]; first = FOLDER_FIRST.test(segs[i]) }
    }
    const both = own.filter((f) => byFolder.includes(f))
    fns = both.length ? both : !own.length ? byFolder : !byFolder.length ? own : first ? byFolder : STRONG.some((f) => own.includes(f)) ? own.filter((f) => STRONG.includes(f)) : byFolder
    const all = `${segs.join(' ')} ${nameWords}`
    if (fns.includes('weapons') && !RACK.test(all)) fns = fns.filter((f) => f !== 'weapons')
    if (fns.includes('alchemy') && !ALCHEMY.test(nameWords)) fns = fns.filter((f) => f !== 'alchemy')
  }
  return { folder, name, groupKey: `${folder}/${tokens.join('_')}${size ? `_${size[0]}x${size[1]}` : ''}`, fns, size, skip, worn, lit }
}

/** The fix that applies to a folder: its own, or the nearest folder above it with one. Each part of a fix is inherited on its own. */
export function fixFor(folders: Record<string, FolderFix>, folder: string): FolderFix {
  const out: FolderFix = {}
  const parts = folder.split('/')
  for (let i = parts.length; i >= 0; i--) {
    const f = folders[parts.slice(0, i).join('/')]
    if (!f) continue
    if (out.fns === undefined && f.fns !== undefined) out.fns = f.fns
    if (out.skip === undefined && f.skip !== undefined) out.skip = f.skip
    if (out.facing === undefined && f.facing !== undefined) out.facing = f.facing
  }
  return out
}

/** Which side of a picture is its back when nothing says: torches and sconces are often drawn with the wall on the right. */
export function guessFacing(folder: string): Facing {
  const f = folder.split('/').map(spaced).join('/')
  return /torches and sconces|sconces|wall torches/.test(f) && !/outdoor torch|standing|stakes?/.test(f) ? 90 : 0
}

/** Groups a pack's pictures into things with variants, and says what each is for, with the folder fixes applied. */
export function groupPack(files: PackFile[], settings: PackSettings): PackGroup[] {
  const groups = new Map<string, PackGroup>()
  for (const f of files) {
    const r = readPath(f.p)
    let g = groups.get(r.groupKey)
    if (!g) {
      const fix = fixFor(settings.folders, r.folder)
      const size = r.size ?? (f.pw && f.ph ? [Math.max(0.25, Math.round((f.pw / settings.ppc) * 4) / 4), Math.max(0.25, Math.round((f.ph / settings.ppc) * 4) / 4)] as [number, number] : [1, 1] as [number, number])
      g = {
        key: r.groupKey, folder: r.folder, name: r.name, variants: [], w: size[0], h: size[1],
        fns: fix.fns ?? (r.fns.includes('table') && Math.max(size[0], size[1]) >= 4 ? [...r.fns, 'long-table'] : r.fns), guessed: fix.fns === undefined, skip: fix.skip ?? r.skip, facing: fix.facing ?? guessFacing(r.folder), worn: r.worn, lit: r.lit,
      }
      groups.set(r.groupKey, g)
    }
    g.variants.push(f.p)
  }
  return [...groups.values()]
}

/** The layer a thing of these functions goes on: rugs and stains under everything, webs and chandeliers above. */
export const layerOf = (fns: DressFn[]): 'floor' | 'object' | 'top' => (fns.some((f) => FLOOR_FNS.has(f)) ? 'floor' : fns.some((f) => TOP_FNS.has(f)) ? 'top' : 'object')

/** The address of a picture of a pack. Each part of the path is encoded, so names with spaces or "&" work. */
export const packUrl = (pack: string, path: string) => `/api/asset-packs/${pack}/${path.split('/').map(encodeURIComponent).join('/')}`

/** The things of a pack the dungeon generator can furnish with: what they are for, at their size, back to the wall. */
export function packAssets(pack: string, groups: PackGroup[]): MapAsset[] {
  const out: MapAsset[] = []
  for (const g of groups) {
    if (g.skip || g.worn || !g.fns.length) continue
    // the generator thinks of a thing with its back at the top: a picture drawn with its back to the side is turned for it
    const side = g.facing % 180 !== 0
    const w = side ? g.h : g.w, h = side ? g.w : g.h
    const fns = g.fns
    out.push({
      key: `${pack}:${g.key}`, library: pack, name: g.name, kind: 'image', image: packUrl(pack, g.variants[0]), variants: g.variants.map((v) => packUrl(pack, v)),
      facing: g.facing, w: w || USUAL[fns[0]]?.[0] || 1, h: h || USUAL[fns[0]]?.[1] || 1, fns, tags: g.folder.split('/').map(spaced),
      layer: layerOf(fns), blocks: fns.some((f) => BLOCKING_FNS.has(f)), glow: fns.some((f) => LIGHT_FNS.has(f)) && (g.lit || !fns.includes('light-wall')),
    })
  }
  return out
}
