import { CATALOG, type CatalogItem } from './mapObjects'

// What the dungeon generator dresses rooms with. Every asset, whichever library it comes from, is described by what it is for in a room
// (its functions: a seat, a wall light, a tomb), so a recipe like "a table in the middle with seats around it" works the same with the
// built-in drawings, the world's own pictures or an imported asset pack. The built-in drawings say their functions outright; anything else
// is read from its name and tags by classify(), the same words a person would search for.

/** What an asset is for. A recipe asks for a function; any asset with that function can fill it. */
export const FUNCTIONS = {
  table: { name: 'table', group: 'furniture' },
  'long-table': { name: 'long table', group: 'furniture' },
  seat: { name: 'seat', group: 'furniture' },
  bench: { name: 'bench', group: 'furniture' },
  bed: { name: 'bed', group: 'furniture' },
  bedroll: { name: 'bedroll', group: 'furniture' },
  desk: { name: 'desk', group: 'furniture' },
  bookcase: { name: 'bookcase', group: 'furniture' },
  cabinet: { name: 'wardrobe or cabinet', group: 'furniture' },
  throne: { name: 'throne', group: 'furniture' },
  counter: { name: 'counter', group: 'furniture' },
  workstation: { name: 'workbench', group: 'furniture' },
  smithy: { name: 'forge or anvil', group: 'furniture' },
  weapons: { name: 'weapon rack', group: 'furniture' },
  shelf: { name: 'storage shelf', group: 'furniture' },
  storage: { name: 'barrel, crate or sack', group: 'furniture' },
  banner: { name: 'banner or tapestry', group: 'furniture' },
  rug: { name: 'rug', group: 'furniture' },
  runner: { name: 'carpet runner', group: 'furniture' },
  cooking: { name: 'cooking pot', group: 'furniture' },
  chest: { name: 'chest', group: 'treasure' },
  hoard: { name: 'coins or gems', group: 'treasure' },
  'light-wall': { name: 'wall torch', group: 'lights' },
  'light-stand': { name: 'brazier, candles or lamp', group: 'lights' },
  candles: { name: 'candles', group: 'lights' },
  'light-hang': { name: 'chandelier', group: 'lights' },
  hearth: { name: 'fireplace', group: 'lights' },
  fire: { name: 'fire pit', group: 'lights' },
  altar: { name: 'altar', group: 'faith' },
  statue: { name: 'statue', group: 'faith' },
  tomb: { name: 'tomb or coffin', group: 'faith' },
  pews: { name: 'pews', group: 'faith' },
  ritual: { name: 'magic circle', group: 'faith' },
  crystal: { name: 'crystal', group: 'faith' },
  lectern: { name: 'lectern', group: 'faith' },
  alchemy: { name: 'cauldron or alchemy', group: 'faith' },
  remains: { name: 'bones', group: 'grim' },
  gore: { name: 'blood', group: 'grim' },
  cage: { name: 'cage', group: 'grim' },
  restraint: { name: 'chains', group: 'grim' },
  torture: { name: 'torture device', group: 'grim' },
  debris: { name: 'rubble', group: 'decay' },
  web: { name: 'cobweb', group: 'decay' },
  fungus: { name: 'mushrooms', group: 'decay' },
  puddle: { name: 'puddle', group: 'decay' },
  rock: { name: 'rocks', group: 'decay' },
  vegetation: { name: 'plants', group: 'decay' },
  drain: { name: 'drain grate', group: 'decay' },
  exit: { name: 'stairs or ladder', group: 'structure' },
  hatch: { name: 'trapdoor', group: 'structure' },
  column: { name: 'pillar', group: 'structure' },
  'water-feature': { name: 'well or fountain', group: 'structure' },
  tree: { name: 'tree', group: 'decay' },
  tent: { name: 'tent', group: 'furniture' },
  cart: { name: 'cart', group: 'furniture' },
  hay: { name: 'hay', group: 'furniture' },
  trough: { name: 'trough', group: 'furniture' },
} as const satisfies Record<string, { name: string; group: ContentGroup | 'structure' }>
export type DressFn = keyof typeof FUNCTIONS

/** What a GM can switch on and off in a generated dungeon. Structure (stairs, pillars) comes with the rooms themselves. */
export const CONTENT_GROUPS = [
  { id: 'furniture', name: 'Furniture', hint: 'tables, beds, shelves, barrels, rugs' },
  { id: 'lights', name: 'Light sources', hint: 'torches, braziers, candles, fireplaces' },
  { id: 'treasure', name: 'Treasure', hint: 'chests and hoards' },
  { id: 'faith', name: 'Religious and arcane', hint: 'altars, statues, tombs, magic circles' },
  { id: 'grim', name: 'Remains, blood and torture', hint: 'bones, bloodstains, cages, chains' },
  { id: 'decay', name: 'Ruin and nature', hint: 'rubble, cobwebs, mushrooms, puddles, rubble and water underfoot' },
  { id: 'traps', name: 'Traps (GM notes only)', hint: 'marked with notes only the GM sees, never in the picture' },
  { id: 'floors', name: 'Floors to match the room', hint: 'marble in a shrine, planks in a library, earth in a den' },
] as const
export type ContentGroup = (typeof CONTENT_GROUPS)[number]['id']

/** Something a room can be dressed with, from one library. */
export interface MapAsset {
  /** unique across libraries */
  key: string
  library: string
  name: string
  /** a catalog kind, or "image" with the picture's address */
  kind: string
  image?: string
  /** size in cells, the long side across (w) and the depth (h); its back is the top edge */
  w: number; h: number
  fns: DressFn[]
  tags: string[]
  layer?: 'floor' | 'object' | 'top'
  blocks?: boolean
  /** gives light */
  glow?: boolean
  /** other pictures of the same thing (an asset pack's A1, A2…), one is picked for each placed object */
  variants?: string[]
  /** which side of the picture is its back, clockwise from the top; w and h are always as if the back were at the top */
  facing?: number
}

export interface AssetLibrary { id: string; name: string; note?: string; assets: MapAsset[] }

// ---- the built-in drawings ----

const BUILT_IN_FNS: Record<string, DressFn[]> = {
  table: ['table'], 'round-table': ['table'], 'long-table': ['long-table'], chair: ['seat'], bench: ['bench'], stool: ['seat'], bed: ['bed'], bunk: ['bedroll'],
  desk: ['desk'], bookshelf: ['bookcase'], wardrobe: ['cabinet'], throne: ['throne'], counter: ['counter'], workbench: ['workstation'],
  chest: ['chest'], barrel: ['storage'], crate: ['storage'], sack: ['storage'], 'weapon-rack': ['weapons'], shelf: ['shelf'], coins: ['hoard'],
  torch: ['light-wall'], brazier: ['light-stand'], candles: ['light-stand', 'candles'], chandelier: ['light-hang'], lantern: ['light-stand'], 'fire-pit': ['fire'], fireplace: ['hearth'],
  altar: ['altar'], statue: ['statue'], sarcophagus: ['tomb'], coffin: ['tomb'], 'magic-circle': ['ritual'], crystal: ['crystal'], lectern: ['lectern'], cauldron: ['alchemy', 'cooking'], pews: ['pews'],
  bones: ['remains'], 'skull-pile': ['remains'], rubble: ['debris'], cage: ['cage'], manacles: ['restraint'], rack: ['torture'], trapdoor: ['hatch'], web: ['web'],
  anvil: ['smithy'], forge: ['smithy'], pillar: ['column'], 'broken-pillar': ['debris'], stairs: ['exit'], 'spiral-stairs': ['exit'], ladder: ['exit'], well: ['water-feature'], fountain: ['water-feature'],
  banner: ['banner'], tree: ['tree'], pine: ['tree'], bush: ['vegetation'], rock: ['rock'], boulder: ['rock'], stump: ['vegetation'], log: ['debris'], mushrooms: ['fungus'], stalagmite: ['rock'], flowers: ['vegetation'],
  tent: ['tent'], campfire: ['fire'], cart: ['cart'], hay: ['hay'], trough: ['trough'],
  rug: ['rug'], 'round-rug': ['rug'], runner: ['runner'], blood: ['gore'], puddle: ['puddle'], grate: ['drain'],
}

const fromCatalog = (c: CatalogItem): MapAsset => ({
  key: `chronicle:${c.id}`, library: 'chronicle', name: c.name, kind: c.id, w: c.w, h: c.h, fns: BUILT_IN_FNS[c.id] ?? [], tags: c.tags,
  layer: c.layer, blocks: c.blocks, glow: !!c.glow,
})

export const BUILT_IN_LIBRARY: AssetLibrary = {
  id: 'chronicle', name: 'Chronicle drawings', note: 'the objects drawn by the map editor itself',
  assets: CATALOG.map(fromCatalog).filter((a) => a.fns.length),
}

// ---- reading what something is from its name and tags ----

/** Words (singular, lower case) and phrases that say what an asset is for. A phrase wins over its words ("weapon rack" is not a torture rack). */
const PHRASES: [RegExp, DressFn[]][] = [
  [/weapon ?rack|armou?r ?stand|sword ?rack/, ['weapons']],
  [/torture ?rack|iron ?maiden|torture/, ['torture']],
  [/book ?(shelf|shelves|case)/, ['bookcase']],
  [/long ?table|banquet ?table|feast ?table/, ['long-table']],
  [/fire ?place/, ['hearth']],
  [/fire ?pit|camp ?fire|bon ?fire/, ['fire']],
  [/magic ?circle|summoning|pentagram|rune ?circle|ritual ?circle/, ['ritual']],
  [/trap ?door/, ['hatch']],
  [/sleeping ?bag|bed ?roll/, ['bedroll']],
  [/spider ?web|cob ?web/, ['web']],
  [/carpet ?runner/, ['runner']],
  [/drain|grate/, ['drain']],
]
const WORDS: Record<string, DressFn[]> = {
  table: ['table'], desk: ['desk'], chair: ['seat'], stool: ['seat'], seat: ['seat'], armchair: ['seat'], bench: ['bench'],
  bed: ['bed'], cot: ['bed'], bunk: ['bed'], bedroll: ['bedroll'], hammock: ['bedroll'],
  bookshelf: ['bookcase'], bookcase: ['bookcase'], book: ['bookcase'], scroll: ['bookcase'],
  wardrobe: ['cabinet'], cabinet: ['cabinet'], cupboard: ['cabinet'], dresser: ['cabinet'], closet: ['cabinet'],
  throne: ['throne'], counter: ['counter'], bar: ['counter'], workbench: ['workstation'], loom: ['workstation'], workshop: ['workstation'],
  anvil: ['smithy'], forge: ['smithy'], bellow: ['smithy'], smithy: ['smithy'],
  weapon: ['weapons'], sword: ['weapons'], spear: ['weapons'], armor: ['weapons'], armour: ['weapons'], shield: ['weapons'],
  shelf: ['shelf'], shelve: ['shelf'], shelves: ['shelf'], rack: ['shelf'],
  barrel: ['storage'], cask: ['storage'], keg: ['storage'], crate: ['storage'], box: ['storage'], sack: ['storage'], bag: ['storage'], basket: ['storage'],
  jar: ['storage'], urn: ['storage'], amphora: ['storage'], pot: ['storage'], pottery: ['storage'], supplies: ['storage'], supply: ['storage'],
  chest: ['chest'], strongbox: ['chest'], coffer: ['chest'], trunk: ['chest'],
  coin: ['hoard'], gold: ['hoard'], treasure: ['hoard'], hoard: ['hoard'], gem: ['hoard'], jewel: ['hoard'], loot: ['hoard'],
  torch: ['light-wall'], sconce: ['light-wall'],
  brazier: ['light-stand'], candle: ['light-stand', 'candles'], candelabra: ['light-stand', 'candles'], candelabrum: ['light-stand', 'candles'], lantern: ['light-stand'], lamp: ['light-stand'],
  chandelier: ['light-hang'], hearth: ['hearth'], fireplace: ['hearth'], campfire: ['fire'], firepit: ['fire'], fire: ['fire'],
  altar: ['altar'], shrine: ['altar'], statue: ['statue'], idol: ['statue'], bust: ['statue'], gargoyle: ['statue'], sculpture: ['statue'],
  sarcophagus: ['tomb'], coffin: ['tomb'], tomb: ['tomb'], grave: ['tomb'], casket: ['tomb'], crypt: ['tomb'],
  pew: ['pews'], rune: ['ritual'], crystal: ['crystal'], orb: ['crystal'], lectern: ['lectern'], podium: ['lectern'],
  cauldron: ['alchemy', 'cooking'], alembic: ['alchemy'], alchemy: ['alchemy'], potion: ['alchemy'], flask: ['alchemy'],
  bone: ['remains'], skeleton: ['remains'], skull: ['remains'], corpse: ['remains'], body: ['remains'], carcass: ['remains'], remains: ['remains'],
  blood: ['gore'], gore: ['gore'], bloodstain: ['gore'],
  cage: ['cage'], manacle: ['restraint'], shackle: ['restraint'], chain: ['restraint'], stock: ['restraint'], pillory: ['restraint'], gallows: ['torture'],
  rubble: ['debris'], debris: ['debris'], ruin: ['debris'], broken: ['debris'], collapsed: ['debris'], log: ['debris'],
  web: ['web'], cobweb: ['web'], mushroom: ['fungus'], fungus: ['fungus'], fungi: ['fungus'], toadstool: ['fungus'],
  puddle: ['puddle'], rock: ['rock'], boulder: ['rock'], stone: ['rock'], stalagmite: ['rock'], stalactite: ['rock'],
  bush: ['vegetation'], shrub: ['vegetation'], plant: ['vegetation'], flower: ['vegetation'], fern: ['vegetation'], vine: ['vegetation'], stump: ['vegetation'],
  tree: ['tree'], pine: ['tree'], oak: ['tree'],
  stair: ['exit'], stairs: ['exit'], staircase: ['exit'], ladder: ['exit'], trapdoor: ['hatch'], hatch: ['hatch'],
  pillar: ['column'], column: ['column'], well: ['water-feature'], fountain: ['water-feature'],
  banner: ['banner'], tapestry: ['banner'], flag: ['banner'], rug: ['rug'], carpet: ['rug'], mat: ['rug'],
  tent: ['tent'], cart: ['cart'], wagon: ['cart'], hay: ['hay'], haystack: ['hay'], trough: ['trough'],
}

/** How big a thing of each function usually is (cells), where nothing else says. */
export const USUAL: Partial<Record<DressFn, [number, number]>> = {
  table: [2, 1], 'long-table': [4, 1.2], seat: [0.6, 0.6], bench: [2, 0.5], bed: [1, 2], bedroll: [0.8, 1.8], desk: [1.6, 0.9], bookcase: [2, 0.6], cabinet: [1.4, 0.7],
  throne: [1.2, 1.2], counter: [3, 0.8], workstation: [2, 0.9], smithy: [1.5, 1], weapons: [2, 0.5], shelf: [2, 0.5], storage: [0.8, 0.8], banner: [1, 0.3],
  rug: [3, 2], runner: [1.2, 5], cooking: [1, 1], chest: [1, 0.7], hoard: [1, 1], 'light-wall': [0.5, 0.5], 'light-stand': [0.8, 0.8], candles: [0.6, 0.6],
  'light-hang': [2, 2], hearth: [2, 0.9], fire: [1.4, 1.4], altar: [2, 1], statue: [1, 1], tomb: [1.1, 2.2], pews: [3, 0.7], ritual: [3, 3], crystal: [0.8, 0.8],
  lectern: [0.7, 0.6], alchemy: [1, 1], remains: [1, 1], gore: [1.2, 1], cage: [1.5, 1.5], restraint: [0.8, 0.5], torture: [1, 2], debris: [1.5, 1.2],
  web: [1.5, 1.5], fungus: [1, 1], puddle: [1.5, 1.1], rock: [1, 1], vegetation: [1.4, 1.4], drain: [1, 1], exit: [2, 2], hatch: [1, 1], column: [1, 1],
  'water-feature': [2, 2], tree: [3, 3], tent: [3, 3], cart: [2, 3], hay: [1.4, 0.9], trough: [2, 0.7],
}
export const FLOOR_FNS = new Set<DressFn>(['rug', 'runner', 'ritual', 'gore', 'remains', 'hoard', 'puddle', 'drain', 'hatch', 'fungus'])
export const TOP_FNS = new Set<DressFn>(['web', 'light-hang', 'tree'])
export const BLOCKING_FNS = new Set<DressFn>(['column', 'statue', 'water-feature', 'tent'])
export const LIGHT_FNS = new Set<DressFn>(['light-wall', 'light-stand', 'candles', 'light-hang', 'hearth', 'fire'])

/** The words of a name, a file name or tags: split on anything that is not a letter, lower case, without a plural s. */
export function words(text: string): string[] {
  return text.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 1).map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
}

/** What an asset is for, read from its name and tags. Empty when nothing says. */
export function classify(name: string, tags: string[] = []): DressFn[] {
  let text = [name, ...tags].join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[_\-.]+/g, ' ')
  const out = new Set<DressFn>()
  for (const [re, fns] of PHRASES) {
    const g = new RegExp(re.source, 'g')
    if (g.test(text)) { fns.forEach((f) => out.add(f)); text = text.replace(g, ' ') }
  }
  for (const w of words(text)) (WORDS[w] ?? WORDS[`${w}s`] ?? []).forEach((f) => out.add(f))
  return [...out]
}

/** A size written in a name or tag, like "2x3" or "2 x 1.5" (cells). */
export function sizeIn(text: string): [number, number] | null {
  const m = /(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)/i.exec(text)
  if (!m) return null
  const w = Number(m[1]), h = Number(m[2])
  return w > 0 && h > 0 && w <= 20 && h <= 20 ? [w, h] : null
}

/** An asset made from a picture with a name and tags (an upload of the world, or a picture of an imported pack). Null when nothing says what it is for. */
export function pictureAsset(library: string, url: string, name: string, tags: string[], size?: [number, number]): MapAsset | null {
  const fns = classify(name, tags)
  if (!fns.length) return null
  const [w, h] = size ?? sizeIn(`${name} ${tags.join(' ')}`) ?? USUAL[fns[0]] ?? [1, 1]
  return {
    key: `${library}:${url}`, library, name: name.replace(/\.[a-z0-9]+$/i, ''), kind: 'image', image: url, w, h, fns, tags,
    layer: fns.some((f) => FLOOR_FNS.has(f)) ? 'floor' : fns.some((f) => TOP_FNS.has(f)) ? 'top' : 'object',
    blocks: fns.some((f) => BLOCKING_FNS.has(f)), glow: fns.some((f) => LIGHT_FNS.has(f)),
  }
}

/** The world's own uploaded pictures as a library: only those whose name or tags say what they are. */
export function picturesLibrary(pictures: { url: string; filename: string; tags: string[] }[]): AssetLibrary {
  return {
    id: 'pictures', name: 'Your pictures', note: 'uploads of this world whose name or tags say what they are, like "barrel" or "altar 2x1"',
    assets: pictures.map((p) => pictureAsset('pictures', p.url, p.filename, p.tags)).filter((a): a is MapAsset => !!a),
  }
}

/** How many assets of a library can fill each function (for showing what a library is good for). */
export function coverage(lib: AssetLibrary): Map<DressFn, number> {
  const m = new Map<DressFn, number>()
  for (const a of lib.assets) for (const f of a.fns) m.set(f, (m.get(f) ?? 0) + 1)
  return m
}
