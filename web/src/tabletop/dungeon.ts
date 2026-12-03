import { BUILT_IN_LIBRARY, FUNCTIONS, type AssetLibrary, type ContentGroup, type DressFn, type MapAsset } from './assets'
import { asPicture, DX, DY, Furnisher, shuffle, type Dir, type Step } from './dress'
import { newId, objectLight, THEMES, type DocLabel, type DocLight, type DocObject, type DocOpening, type MapDoc, type MapLook, type OpeningKind, type ThemeId } from './mapdoc'

// A dungeon made by itself, the way a person would draw one:
// - Rooms: exactly as many as asked for (smaller when the map is crowded; it says so when they cannot fit).
// - Corridors: every room is joined to the rest, with a few extra corridors making loops.
// - Doors: one door where each corridor meets a room, in the middle of a wall and never at a corner.
// - Roles: each room has a role that fits the kind of dungeon: the entrance, the boss's room furthest in, the vault in a dead end.
// - Numbers: the rooms are numbered from the entrance outward.
// - Dressing: each room is furnished for its role from the asset libraries the GM picks, as much as they like and only with the content they
//   allow (dress.ts). An imported pack's barrel is placed the same way as a drawn one.
// The layout comes from the seed alone, so the same seed with other dressing keeps the same rooms. The result is an ordinary map.

export type Intensity = 'bare' | 'sparse' | 'normal' | 'lavish'
export const INTENSITIES: { id: Intensity; name: string }[] = [
  { id: 'bare', name: 'Bare: rooms, doors and numbers only' }, { id: 'sparse', name: 'Sparse: what each room needs' },
  { id: 'normal', name: 'Furnished' }, { id: 'lavish', name: 'Lavish: full rooms' },
]
export type RoomNumbers = 'gm' | 'picture' | 'none'

interface Role {
  name: string
  minArea?: number
  steps: Step[]
  /** the material of its floor when floors match the rooms */
  floor?: string
  /** terrain painted in it: water in a pool, rubble where the ceiling came down, blood in a den */
  terrain?: 'pool' | 'rubble' | 'cistern' | 'blood' | 'puddles'
  /** no light of its own */
  dark?: boolean
  /** the door into it */
  door?: OpeningKind
}

const ROLES = {
  entrance: { name: 'Entrance', steps: [{ fn: 'exit', place: 'corner', n: [1, 1], need: true, alt: 'hatch' }, { fn: 'light-wall', place: 'wall', n: [1, 2] }, { fn: 'storage', place: 'cluster', n: [0, 2] }, { fn: 'banner', place: 'wall', n: [0, 1] }] },
  guard: { name: 'Guard room', steps: [{ fn: 'table', place: 'centre', n: [1, 1], need: true }, { fn: 'seat', place: 'around', n: [2, 4] }, { fn: 'weapons', place: 'wall', n: [0, 1] }, { fn: 'light-wall', place: 'wall', n: [1, 2] }, { fn: 'storage', place: 'cluster', n: [0, 2] }] },
  barracks: { name: 'Barracks', minArea: 20, floor: 'c', steps: [{ fn: 'bed', place: 'wall', n: [3, 6], need: true, alt: 'bedroll' }, { fn: 'cabinet', place: 'wall', n: [0, 2] }, { fn: 'table', place: 'centre', n: [0, 1] }, { fn: 'seat', place: 'around', n: [0, 3] }, { fn: 'weapons', place: 'wall', n: [0, 1] }, { fn: 'light-wall', place: 'wall', n: [1, 2] }] },
  armory: { name: 'Armory', steps: [{ fn: 'weapons', place: 'wall', n: [2, 4], need: true }, { fn: 'shelf', place: 'wall', n: [0, 2] }, { fn: 'storage', place: 'cluster', n: [1, 3] }, { fn: 'workstation', place: 'wall', n: [0, 1] }, { fn: 'light-wall', place: 'wall', n: [1, 1] }] },
  storeroom: { name: 'Storeroom', dark: true, steps: [{ fn: 'storage', place: 'cluster', n: [4, 9], need: true }, { fn: 'shelf', place: 'wall', n: [1, 3] }, { fn: 'chest', place: 'wall', n: [0, 1], chance: 0.3 }, { fn: 'web', place: 'corner', n: [0, 2] }, { fn: 'debris', place: 'free', n: [0, 1] }] },
  kitchen: { name: 'Kitchen', floor: 'b', steps: [{ fn: 'hearth', place: 'focus', n: [1, 1], need: true, alt: 'fire' }, { fn: 'table', place: 'centre', n: [1, 1] }, { fn: 'seat', place: 'around', n: [0, 2] }, { fn: 'cooking', place: 'free', n: [0, 1] }, { fn: 'shelf', place: 'wall', n: [1, 2] }, { fn: 'storage', place: 'cluster', n: [2, 4] }] },
  hall: { name: 'Feast hall', minArea: 30, floor: 'c', steps: [{ fn: 'long-table', place: 'centre', n: [1, 2], need: true, alt: 'table' }, { fn: 'seat', place: 'around', n: [4, 10], alt: 'bench' }, { fn: 'hearth', place: 'focus', n: [0, 1] }, { fn: 'banner', place: 'wall', n: [2, 4] }, { fn: 'light-hang', place: 'centre', n: [0, 1] }, { fn: 'light-wall', place: 'wall', n: [1, 3] }] },
  shrine: { name: 'Shrine', floor: 'h', steps: [{ fn: 'altar', place: 'focus', n: [1, 1], need: true }, { fn: 'candles', place: 'flank', n: [2, 2], alt: 'light-stand' }, { fn: 'statue', place: 'corner', n: [0, 2] }, { fn: 'pews', place: 'rows', n: [0, 3], alt: 'bench' }, { fn: 'runner', place: 'walkway', n: [0, 1] }, { fn: 'banner', place: 'wall', n: [0, 2] }] },
  temple: { name: 'Temple', minArea: 30, floor: 'h', steps: [{ fn: 'altar', place: 'focus', n: [1, 1], need: true }, { fn: 'light-stand', place: 'flank', n: [2, 2] }, { fn: 'column', place: 'pillars', n: [1, 1] }, { fn: 'pews', place: 'rows', n: [2, 6], alt: 'bench' }, { fn: 'statue', place: 'corner', n: [1, 2] }, { fn: 'runner', place: 'walkway', n: [1, 1] }] },
  tomb: { name: 'Tomb', dark: true, steps: [{ fn: 'tomb', place: 'rows', n: [2, 6], need: true }, { fn: 'statue', place: 'focus', n: [0, 1] }, { fn: 'candles', place: 'corner', n: [0, 2] }, { fn: 'remains', place: 'free', n: [1, 3] }, { fn: 'web', place: 'corner', n: [1, 2] }] },
  ossuary: { name: 'Ossuary', dark: true, steps: [{ fn: 'remains', place: 'free', n: [4, 8], need: true }, { fn: 'tomb', place: 'wall', n: [0, 1] }, { fn: 'candles', place: 'corner', n: [0, 1] }, { fn: 'web', place: 'corner', n: [0, 2] }] },
  library: { name: 'Library', floor: 'c', steps: [{ fn: 'bookcase', place: 'wall', n: [3, 6], need: true, alt: 'shelf' }, { fn: 'table', place: 'centre', n: [0, 1] }, { fn: 'seat', place: 'around', n: [0, 2] }, { fn: 'rug', place: 'under', n: [0, 1] }, { fn: 'desk', place: 'wall', n: [0, 1] }, { fn: 'lectern', place: 'free', n: [0, 1] }, { fn: 'candles', place: 'free', n: [0, 2] }] },
  laboratory: { name: 'Laboratory', steps: [{ fn: 'alchemy', place: 'centre', n: [1, 2], need: true }, { fn: 'workstation', place: 'wall', n: [1, 2] }, { fn: 'shelf', place: 'wall', n: [1, 3] }, { fn: 'bookcase', place: 'wall', n: [0, 1] }, { fn: 'crystal', place: 'free', n: [0, 2] }, { fn: 'storage', place: 'cluster', n: [1, 3] }] },
  summoning: { name: 'Summoning chamber', floor: 'h', steps: [{ fn: 'ritual', place: 'centre', n: [1, 1], need: true }, { fn: 'candles', place: 'ring', n: [4, 6], alt: 'light-stand' }, { fn: 'altar', place: 'focus', n: [0, 1] }, { fn: 'remains', place: 'free', n: [0, 2] }, { fn: 'gore', place: 'free', n: [0, 1] }, { fn: 'crystal', place: 'corner', n: [0, 2] }] },
  prison: { name: 'Cells', steps: [{ fn: 'cage', place: 'free', n: [1, 3], need: true, alt: 'restraint' }, { fn: 'restraint', place: 'wall', n: [1, 4] }, { fn: 'remains', place: 'free', n: [0, 2] }, { fn: 'drain', place: 'free', n: [0, 1] }, { fn: 'light-wall', place: 'wall', n: [1, 1] }, { fn: 'gore', place: 'free', n: [0, 1] }] },
  torture: { name: 'Torture chamber', steps: [{ fn: 'torture', place: 'centre', n: [1, 1], need: true, alt: 'restraint' }, { fn: 'restraint', place: 'wall', n: [1, 3] }, { fn: 'gore', place: 'free', n: [1, 2] }, { fn: 'cage', place: 'free', n: [0, 1] }, { fn: 'light-stand', place: 'corner', n: [1, 1] }, { fn: 'table', place: 'wall', n: [0, 1] }] },
  treasury: { name: 'Vault', door: 'door', steps: [{ fn: 'chest', place: 'wall', n: [2, 4], need: true }, { fn: 'hoard', place: 'free', n: [1, 4] }, { fn: 'statue', place: 'corner', n: [0, 2] }, { fn: 'light-stand', place: 'corner', n: [0, 2] }] },
  throne: { name: 'Throne room', minArea: 30, floor: 'm', door: 'door', steps: [{ fn: 'throne', place: 'focus', n: [1, 1], need: true }, { fn: 'light-stand', place: 'flank', n: [2, 2] }, { fn: 'column', place: 'pillars', n: [1, 1] }, { fn: 'runner', place: 'walkway', n: [1, 1] }, { fn: 'banner', place: 'wall', n: [2, 4] }, { fn: 'hoard', place: 'free', n: [0, 2] }] },
  forge: { name: 'Forge', steps: [{ fn: 'smithy', place: 'focus', n: [1, 2], need: true }, { fn: 'workstation', place: 'wall', n: [1, 1] }, { fn: 'storage', place: 'cluster', n: [1, 3] }, { fn: 'weapons', place: 'wall', n: [0, 1] }] },
  quarters: { name: 'Private quarters', floor: 'c', steps: [{ fn: 'bed', place: 'wall', n: [1, 1], need: true, alt: 'bedroll' }, { fn: 'cabinet', place: 'wall', n: [0, 1] }, { fn: 'desk', place: 'wall', n: [0, 1] }, { fn: 'seat', place: 'around', n: [0, 1] }, { fn: 'chest', place: 'wall', n: [0, 1] }, { fn: 'rug', place: 'under', n: [0, 1] }, { fn: 'hearth', place: 'focus', n: [0, 1] }, { fn: 'candles', place: 'free', n: [0, 1] }] },
  den: { name: 'Lair', dark: true, floor: 'd', terrain: 'blood', steps: [{ fn: 'remains', place: 'free', n: [2, 5], need: true }, { fn: 'hoard', place: 'free', n: [0, 2] }, { fn: 'debris', place: 'free', n: [0, 2] }, { fn: 'gore', place: 'free', n: [0, 2] }] },
  cavern: { name: 'Cavern', dark: true, floor: 'j', terrain: 'puddles', steps: [{ fn: 'rock', place: 'free', n: [2, 5] }, { fn: 'fungus', place: 'free', n: [1, 3] }, { fn: 'puddle', place: 'free', n: [0, 2] }, { fn: 'crystal', place: 'free', n: [0, 2] }] },
  grove: { name: 'Fungus grove', dark: true, floor: 'l', steps: [{ fn: 'fungus', place: 'free', n: [4, 8], need: true }, { fn: 'puddle', place: 'free', n: [0, 2] }, { fn: 'rock', place: 'free', n: [0, 2] }, { fn: 'crystal', place: 'free', n: [0, 1] }] },
  pool: { name: 'Underground pool', dark: true, floor: 'j', terrain: 'pool', steps: [{ fn: 'rock', place: 'free', n: [1, 3] }, { fn: 'fungus', place: 'free', n: [0, 2] }, { fn: 'puddle', place: 'free', n: [0, 1] }] },
  cistern: { name: 'Cistern', dark: true, terrain: 'cistern', steps: [{ fn: 'column', place: 'pillars', n: [0, 1] }, { fn: 'drain', place: 'free', n: [1, 2] }, { fn: 'debris', place: 'free', n: [0, 1] }] },
  collapsed: { name: 'Collapsed room', dark: true, terrain: 'rubble', steps: [{ fn: 'debris', place: 'free', n: [3, 6], need: true }, { fn: 'remains', place: 'free', n: [0, 1] }, { fn: 'web', place: 'corner', n: [1, 2] }] },
  common: { name: 'Common room', steps: [{ fn: 'table', place: 'centre', n: [1, 3], need: true }, { fn: 'seat', place: 'around', n: [3, 8] }, { fn: 'counter', place: 'wall', n: [0, 1] }, { fn: 'storage', place: 'cluster', n: [1, 3] }, { fn: 'hearth', place: 'focus', n: [0, 1], alt: 'fire' }, { fn: 'bedroll', place: 'wall', n: [0, 2] }, { fn: 'light-stand', place: 'free', n: [0, 2] }] },
  sleeping: { name: 'Sleeping room', steps: [{ fn: 'bedroll', place: 'wall', n: [3, 6], need: true, alt: 'bed' }, { fn: 'storage', place: 'cluster', n: [1, 2] }, { fn: 'chest', place: 'wall', n: [0, 1] }, { fn: 'light-stand', place: 'free', n: [0, 1] }] },
  loot: { name: 'Loot room', dark: true, steps: [{ fn: 'chest', place: 'wall', n: [1, 3], need: true }, { fn: 'hoard', place: 'free', n: [1, 3] }, { fn: 'storage', place: 'cluster', n: [2, 5] }] },
  smuggler: { name: "Smugglers' den", steps: [{ fn: 'storage', place: 'cluster', n: [3, 6], need: true }, { fn: 'table', place: 'centre', n: [1, 1] }, { fn: 'seat', place: 'around', n: [2, 3] }, { fn: 'chest', place: 'wall', n: [0, 1] }, { fn: 'light-stand', place: 'free', n: [1, 1] }] },
  well: { name: 'Well room', steps: [{ fn: 'water-feature', place: 'centre', n: [1, 1], need: true }, { fn: 'storage', place: 'cluster', n: [1, 3] }, { fn: 'light-wall', place: 'wall', n: [1, 1] }, { fn: 'puddle', place: 'free', n: [0, 2] }] },
  study: { name: 'Study', floor: 'c', steps: [{ fn: 'desk', place: 'focus', n: [1, 1], need: true, alt: 'table' }, { fn: 'seat', place: 'around', n: [1, 1] }, { fn: 'bookcase', place: 'wall', n: [1, 3] }, { fn: 'chest', place: 'wall', n: [0, 1] }, { fn: 'rug', place: 'under', n: [0, 1] }, { fn: 'candles', place: 'free', n: [1, 1], alt: 'light-stand' }] },
  workshop: { name: 'Workshop', steps: [{ fn: 'workstation', place: 'wall', n: [1, 3], need: true }, { fn: 'shelf', place: 'wall', n: [1, 2] }, { fn: 'storage', place: 'cluster', n: [2, 4] }, { fn: 'table', place: 'centre', n: [0, 1] }, { fn: 'light-wall', place: 'wall', n: [1, 2] }] },
  menagerie: { name: 'Menagerie', dark: true, floor: 'd', steps: [{ fn: 'cage', place: 'wall', n: [2, 4], need: true, alt: 'restraint' }, { fn: 'remains', place: 'free', n: [1, 3] }, { fn: 'storage', place: 'cluster', n: [0, 2] }, { fn: 'gore', place: 'free', n: [0, 1] }, { fn: 'drain', place: 'free', n: [0, 1] }] },
  empty: { name: 'Empty room', dark: true, steps: [{ fn: 'debris', place: 'free', n: [0, 2] }, { fn: 'web', place: 'corner', n: [0, 2] }, { fn: 'remains', place: 'free', n: [0, 1] }] },
} satisfies Record<string, Role>
export type RoleId = keyof typeof ROLES
export const roleName = (r: RoleId) => ROLES[r].name

/** Other words a GM might search for a kind of room by, and what is in it. */
const ROOM_WORDS: Record<RoleId, [string, string]> = {
  entrance: ['entry, stairs, way in, gate', 'stairs or a ladder down, a torch'],
  guard: ['guards, guard post, watch, sentry', 'a table with seats, weapons'],
  barracks: ['soldiers, dormitory, bunks, sleeping', 'rows of beds, wardrobes, a table'],
  armory: ['armoury, arsenal, weapons', 'weapon racks, shelves, crates'],
  storeroom: ['storage, pantry, cellar, supplies, larder', 'barrels, crates and shelves'],
  kitchen: ['cook, food, scullery, galley', 'a hearth, a table, shelves'],
  hall: ['feast, banquet, dining, mess hall, great hall', 'long tables with seats, banners, a hearth'],
  shrine: ['chapel, altar, prayer, holy', 'an altar with candles, pews, a statue'],
  temple: ['nave, church, cathedral, worship, god', 'an altar, pillars, pews in rows'],
  tomb: ['crypt, burial, grave, sarcophagus, mausoleum', 'tombs in rows, bones, cobwebs'],
  ossuary: ['bones, skulls, charnel, catacomb', 'piles of bones and skulls'],
  library: ['books, archive, scriptorium, records', 'bookcases along the walls, a reading table'],
  laboratory: ['lab, alchemy, alchemist, potions', 'cauldrons, workbenches, shelves, crystals'],
  summoning: ['ritual, magic circle, cult, arcane, conjuring', 'a magic circle in a ring of candles'],
  prison: ['cells, jail, captives, dungeon, gaol', 'cages and chains'],
  torture: ['interrogation, torment, rack', 'a torture device, chains, blood'],
  treasury: ['vault, treasure, hoard, riches, gold', 'chests and piles of coins'],
  throne: ['king, queen, court, audience, ruler, boss', 'a throne, pillars, a runner, banners'],
  forge: ['smithy, blacksmith, anvil, foundry', 'a forge and anvil, a workbench'],
  quarters: ['bedroom, chamber, leader, captain, private', 'a bed, a wardrobe, a desk'],
  den: ['lair, nest, beast, monster', 'bones, blood, a hoard'],
  cavern: ['cave, grotto, natural', 'rocks, mushrooms, puddles'],
  grove: ['fungus, mushrooms, underdark, garden', 'mushrooms everywhere'],
  pool: ['water, lake, spring, underground pool', 'a pool of water, rocks'],
  cistern: ['water, reservoir, sewer, tank', 'water with a walkway round it'],
  collapsed: ['ruin, rubble, cave-in, broken', 'rubble underfoot, cobwebs'],
  common: ['tavern, inn, gathering, hideout, bar', 'tables and seats, a counter, a fire'],
  sleeping: ['bedrolls, camp, dorm, rest', 'bedrolls along the walls'],
  loot: ['stash, plunder, spoils, smuggled', 'chests, coins and crates'],
  smuggler: ['smugglers, contraband, hideout', 'crates, a table with seats'],
  well: ['water, fountain, cistern', 'a well in the middle, buckets'],
  study: ['office, scholar, wizard, writing', 'a desk, bookcases, candles'],
  workshop: ['craft, tools, carpenter, artisan, engineer', 'workbenches, shelves, crates'],
  menagerie: ['zoo, kennel, beasts, animals, pens', 'cages, bones'],
  empty: ['abandoned, nothing, bare', 'little or nothing'],
}

/** Every kind of room, for choosing the rooms a dungeon must have. */
export const ROOM_TYPES = (Object.keys(ROLES) as RoleId[]).map((id) => ({ id, name: ROLES[id].name, words: ROOM_WORDS[id][0], hint: ROOM_WORDS[id][1] }))

/** The kinds of room whose name, other words or contents match what was typed. */
/** What each kind of room is furnished with: the things it must have, and all it may have. For telling how well a library covers the rooms. */
export const ROOM_NEEDS = (Object.keys(ROLES) as RoleId[]).map((id) => {
  const steps = (ROLES[id] as Role).steps
  return { id, name: ROLES[id].name, must: [...new Set(steps.filter((st) => st.need).map((st) => st.fn))], all: [...new Set(steps.map((st) => st.fn))] }
})

export function searchRooms(q: string) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  return ROOM_TYPES.filter((r) => words.every((w) => `${r.name} ${r.words} ${r.hint}`.toLowerCase().includes(w)))
}

interface Kind {
  name: string
  /** the look it is drawn in when the map's own look is an outdoor one */
  theme: ThemeId
  entrance: RoleId; boss: RoleId; bossName?: string; vault: RoleId
  pool: Partial<Record<RoleId, number>>
  shape?: 'cave'
  /** how the doors are: caves have none */
  doors?: 'none'
}

export const DUNGEON_KINDS = {
  classic: { name: 'Classic dungeon', theme: 'stone', entrance: 'entrance', boss: 'throne', vault: 'treasury', pool: { guard: 3, barracks: 2, storeroom: 3, armory: 2, prison: 2, shrine: 1, kitchen: 1, library: 1, torture: 1, quarters: 1, collapsed: 1, empty: 1 } },
  fortress: { name: 'Fortress or keep', theme: 'castle', entrance: 'entrance', boss: 'throne', vault: 'treasury', pool: { guard: 3, barracks: 3, armory: 2, kitchen: 1, hall: 2, forge: 1, storeroom: 2, prison: 1, quarters: 1, shrine: 1 } },
  crypt: { name: 'Crypt', theme: 'crypt', entrance: 'entrance', boss: 'tomb', bossName: 'Great tomb', vault: 'treasury', pool: { tomb: 4, ossuary: 2, shrine: 2, collapsed: 1, empty: 1, storeroom: 1, summoning: 1 } },
  temple: { name: 'Temple', theme: 'temple', entrance: 'entrance', boss: 'temple', vault: 'treasury', pool: { shrine: 3, quarters: 2, library: 2, kitchen: 1, storeroom: 1, summoning: 1, tomb: 1, hall: 1 } },
  wizard: { name: "Wizard's lair", theme: 'stone', entrance: 'entrance', boss: 'summoning', bossName: 'Ritual chamber', vault: 'treasury', pool: { library: 3, laboratory: 3, quarters: 1, storeroom: 2, guard: 1, prison: 1, shrine: 1 } },
  bandit: { name: 'Bandit hideout', theme: 'wood', entrance: 'entrance', boss: 'quarters', bossName: "Leader's quarters", vault: 'loot', pool: { common: 3, sleeping: 3, storeroom: 2, prison: 1, kitchen: 1, guard: 1 } },
  cave: { name: 'Cave lair', theme: 'cave', entrance: 'cavern', boss: 'den', bossName: "The beast's lair", vault: 'loot', shape: 'cave', doors: 'none', pool: { cavern: 4, grove: 2, pool: 2, den: 1, collapsed: 1, ossuary: 1 } },
  sewer: { name: 'Sewers', theme: 'sewer', entrance: 'entrance', boss: 'smuggler', bossName: "Smugglers' hold", vault: 'loot', pool: { cistern: 3, storeroom: 1, smuggler: 1, collapsed: 2, den: 1, empty: 2, pool: 1 } },
} satisfies Record<string, Kind>
export type DungeonKind = keyof typeof DUNGEON_KINDS

export interface DungeonOptions {
  seed: number
  rooms: number
  kind: DungeonKind
  intensity: Intensity
  content: Record<ContentGroup, boolean>
  /** where the dressing is taken from, in the GM's order */
  libraries: AssetLibrary[]
  numbers: RoomNumbers
  /** how many extra corridors make loops: 0 none (a tree), 1 many */
  loops: number
  theme: ThemeId
  /** rooms the dungeon must have, each exactly that many times (any kind of dungeon can have any room); 0 is never, except the entrance and the boss's room */
  required?: { role: RoleId; count: number }[]
  /** floors and walls from an asset pack, matched to the kind of dungeon (see packLooks.ts); without one the theme's own are drawn */
  look?: MapLook
}

export const DEFAULT_CONTENT: Record<ContentGroup, boolean> = { furniture: true, lights: true, treasure: true, faith: true, grim: true, decay: true, traps: true, floors: true }

export function defaultOptions(seed = 1): DungeonOptions {
  return { seed, rooms: 8, kind: 'classic', intensity: 'normal', content: { ...DEFAULT_CONTENT }, libraries: [BUILT_IN_LIBRARY], numbers: 'gm', loops: 0.3, theme: 'stone' }
}

export interface DungeonRoom {
  n: number; role: RoleId; name: string
  /** its box, in cells */
  x: number; y: number; w: number; h: number
  /** its cells (y * cols + x): a round or cave room does not fill its box */
  cells: number[]
  /** where corridors come in: the room cell inside each doorway and the way in (0 north, 1 east, 2 south, 3 west) */
  doors: { x: number; y: number; dir: Dir }[]
  objects: number
}

export interface DungeonResult {
  doc: MapDoc
  rooms: DungeonRoom[]
  /** what the rooms called for and no chosen library has */
  missing: string[]
  /** said to the GM when not everything could be done */
  notes: string[]
}

// ---- random numbers: one stream for the layout, others for the dressing ----

export function rng(seed: number) {
  let a = (Math.floor(seed) >>> 0) || 1
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---- the layout ----

interface LRoom { x: number; y: number; w: number; h: number; cells: number[]; cx: number; cy: number }

/** Rooms that keep two cells apart (so a wall and a corridor fit between), as many as asked for, smaller when they do not fit. */
function placeRooms(rnd: () => number, cols: number, rows: number, n: number) {
  const area = Math.max(1, (cols - 4) * (rows - 4))
  let best: { x: number; y: number; w: number; h: number }[] = []
  for (const scale of [1, 0.85, 0.72, 0.6, 0.5, 0.42, 0.36]) {
    const avg = Math.sqrt((area * 0.3) / n) * scale
    const lo = Math.max(3, Math.round(avg * 0.65)), hi = Math.min(16, Math.max(lo, Math.round(avg * 1.35)))
    const out: typeof best = []
    for (let t = 0; t < n * 120 && out.length < n; t++) {
      const w = lo + Math.floor(rnd() * (hi - lo + 1))
      const h = Math.max(lo, Math.min(hi, Math.round(w * (0.6 + rnd() * 0.8))))
      if (w + 4 > cols || h + 4 > rows) continue
      const x = 2 + Math.floor(rnd() * (cols - w - 3)), y = 2 + Math.floor(rnd() * (rows - h - 3))
      if (out.some((o) => x < o.x + o.w + 2 && x + w + 2 > o.x && y < o.y + o.h + 2 && y + h + 2 > o.y)) continue
      out.push({ x, y, w, h })
    }
    if (out.length > best.length) best = out
    if (best.length >= n) break
  }
  return best
}

/** The cells of a room: a rectangle, an ellipse, or for caves an uneven blob that stays inside its box. */
function roomCells(rnd: () => number, r: { x: number; y: number; w: number; h: number }, shape: 'rect' | 'round' | 'cave', cols: number) {
  const inEllipse = (x: number, y: number, k: number) => ((x + 0.5 - (r.x + r.w / 2)) / ((r.w / 2) * k)) ** 2 + ((y + 0.5 - (r.y + r.h / 2)) / ((r.h / 2) * k)) ** 2 <= 1.0001
  const blobs: { x: number; y: number; r: number }[] = []
  if (shape === 'cave') for (let i = 0; i < 3 + Math.floor(rnd() * 3); i++) {
    const t = rnd() * Math.PI * 2, k = rnd() * 0.6
    blobs.push({ x: r.x + r.w / 2 + Math.cos(t) * (r.w / 2) * k, y: r.y + r.h / 2 + Math.sin(t) * (r.h / 2) * k, r: 1.4 + rnd() * Math.min(r.w, r.h) * 0.35 })
  }
  const out: number[] = []
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
    const on = shape === 'rect' ? true : shape === 'round' ? inEllipse(x, y, 1) : inEllipse(x, y, 0.92) || blobs.some((b) => Math.hypot(x + 0.5 - b.x, y + 0.5 - b.y) <= b.r)
    if (on) out.push(y * cols + x)
  }
  return out
}

/** A binary heap of numbers by priority (the corridor search). */
class Heap {
  private k: number[] = []; private p: number[] = []
  get size() { return this.k.length }
  push(key: number, pri: number) {
    const { k, p } = this
    let i = k.length; k.push(key); p.push(pri)
    while (i > 0) { const j = (i - 1) >> 1; if (p[j] <= pri) break; k[i] = k[j]; p[i] = p[j]; i = j }
    k[i] = key; p[i] = pri
  }
  pop(): number {
    const { k, p } = this, top = k[0], lk = k.pop()!, lp = p.pop()!
    if (k.length) {
      let i = 0
      for (;;) {
        const a = 2 * i + 1, b = a + 1
        let m = i, mp = lp
        if (a < k.length && p[a] < mp) { m = a; mp = p[a] }
        if (b < k.length && p[b] < mp) { m = b; mp = p[b] }
        if (m === i) break
        k[i] = k[m]; p[i] = p[m]; i = m
      }
      k[i] = lk; p[i] = lp
    }
    return top
  }
}

export function generateDungeon(cols: number, rows: number, opts: DungeonOptions): DungeonResult {
  const kind: Kind = DUNGEON_KINDS[opts.kind] ?? DUNGEON_KINDS.classic
  const theme = THEMES[opts.theme]?.outdoor || !THEMES[opts.theme] ? kind.theme : opts.theme
  const N = cols * rows, notes: string[] = []
  // rooms asked for by kind: the entrance, the boss's room and the vault count towards them
  const required = new Map<RoleId, number>()
  for (const r of opts.required ?? []) if (r.role in ROLES && r.count >= 0) required.set(r.role, Math.min(20, (required.get(r.role) ?? 0) + Math.round(r.count)))
  const fixedRoles = [kind.entrance, kind.boss, kind.vault]
  const extra = [...required].reduce((s, [r, c]) => s + Math.max(0, c - fixedRoles.filter((f) => f === r).length), 0)
  const asked = Math.max(1, Math.min(40, Math.round(opts.rooms)))
  const want = Math.min(40, extra ? Math.max(asked, 3 + extra) : asked)
  if (want > asked) notes.push(`${want} rooms instead of ${asked}, to fit the rooms it must have.`)
  const cave = kind.shape === 'cave' || THEMES[theme].rough

  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= cols || y >= rows ? -1 : y * cols + x)
  const border = (c: number) => { const x = c % cols, y = Math.floor(c / cols); return x <= 0 || y <= 0 || x >= cols - 1 || y >= rows - 1 }
  // a layout, tried again from the same seed when a room did not fit or could not be reached
  const attempt = (k: number) => {
    const rnd = rng(opts.seed + k * 0x9e3779b9)
    // rooms
    const boxes = placeRooms(rnd, cols, rows, want)
    const rooms: LRoom[] = boxes.map((b) => {
      const shape = cave ? 'cave' : Math.min(b.w, b.h) >= 5 && rnd() < (opts.kind === 'temple' || opts.kind === 'crypt' ? 0.25 : 0.1) ? 'round' : 'rect'
      let cells = roomCells(rnd, b, shape, cols)
      if (cells.length < 6) cells = roomCells(rnd, b, 'rect', cols)
      const cx = cells.reduce((s, c) => s + (c % cols) + 0.5, 0) / cells.length, cy = cells.reduce((s, c) => s + Math.floor(c / cols) + 0.5, 0) / cells.length
      return { ...b, cells, cx, cy }
    })
    const roomAt = new Int16Array(N).fill(-1)
    rooms.forEach((r, i) => r.cells.forEach((c) => (roomAt[c] = i)))
    // the ring of cells round each room: no corridor runs there except where it goes in (-2 where two rooms share it)
    const rim = new Int16Array(N).fill(-1)
    rooms.forEach((r, i) => r.cells.forEach((c) => {
      const x = c % cols, y = Math.floor(c / cols)
      for (let d = 0; d < 4; d++) {
        const n = at(x + DX[d], y + DY[d])
        if (n < 0 || roomAt[n] >= 0) continue
        rim[n] = rim[n] === -1 || rim[n] === i ? i : -2
      }
    }))
    // where a corridor can go into a room: a rim cell of that room alone, next to one of its cells only, with the way out straight ahead
    const mouthDir = new Int8Array(N).fill(-1) // the way from the mouth into the room
    const mouthCost = new Float32Array(N)
    for (let c = 0; c < N; c++) {
      const i = rim[c]
      if (i < 0 || border(c)) continue
      const x = c % cols, y = Math.floor(c / cols)
      let dir = -1, k = 0
      for (let d = 0; d < 4; d++) { const n = at(x + DX[d], y + DY[d]); if (n >= 0 && roomAt[n] === i) { dir = d; k++ } }
      if (k !== 1) continue
      const out = at(x - DX[dir], y - DY[dir])
      if (out < 0 || border(out) || roomAt[out] >= 0 || rim[out] !== -1) continue
      // in the middle of a wall rather than at its corner
      const inX = x + DX[dir], inY = y + DY[dir]
      let open = 0
      for (let d = 0; d < 4; d++) { const n = at(inX + DX[d], inY + DY[d]); if (n < 0 || roomAt[n] !== i) open++ }
      mouthDir[c] = dir; mouthCost[c] = open > 1 ? 4 : 0
    }

    // which rooms to join: the shortest tree, and a few more for loops
    const dist = (a: LRoom, b: LRoom) => Math.hypot(a.cx - b.cx, a.cy - b.cy)
    const edges: [number, number, boolean][] = []
    if (rooms.length > 1) {
      const inTree = new Set([0])
      while (inTree.size < rooms.length) {
        let best: [number, number] | null = null, bd = Infinity
        for (const a of inTree) for (let b = 0; b < rooms.length; b++) if (!inTree.has(b)) { const d = dist(rooms[a], rooms[b]); if (d < bd) { bd = d; best = [a, b] } }
        edges.push([best![0], best![1], false]); inTree.add(best![1])
      }
      const has = (a: number, b: number) => edges.some(([p, q]) => (p === a && q === b) || (p === b && q === a))
      let extra = 0
      for (let a = 0; a < rooms.length; a++) {
        const near = rooms.map((_, b) => b).filter((b) => b !== a).sort((p, q) => dist(rooms[a], rooms[p]) - dist(rooms[a], rooms[q])).slice(0, 3)
        for (const b of near) if (!has(a, b) && rnd() < opts.loops * 0.6 && extra < Math.ceil(rooms.length * opts.loops * 0.7)) { edges.push([a, b, true]); extra++ }
      }
    }

    // corridors, found one by one so they share their way where they can
    const corridor = new Uint8Array(N)
    const noise = new Float32Array(N).map(() => rnd() * 0.35)
    const usedMouth = new Map<number, number>() // mouth cell -> room
    const route = (a: number, b: number): number[] | null => {
      const S = N * 5, g = new Float32Array(S).fill(Infinity), prev = new Int32Array(S).fill(-1), heap = new Heap()
      const goal = new Uint8Array(N)
      let gx = 0, gy = 0, gn = 0
      for (let c = 0; c < N; c++) if (rim[c] === b && mouthDir[c] >= 0) { goal[c] = 1; gx += c % cols; gy += Math.floor(c / cols); gn++ }
      if (!gn) return null
      gx /= gn; gy /= gn
      const h = (c: number) => (Math.abs((c % cols) - gx) + Math.abs(Math.floor(c / cols) - gy)) * 0.35
      for (let c = 0; c < N; c++) if (rim[c] === a && mouthDir[c] >= 0) { const s = c * 5 + 4; g[s] = mouthCost[c] + (usedMouth.has(c) ? -1 : 0) + 2; heap.push(s, g[s] + h(c)) }
      while (heap.size) {
        const s = heap.pop(), c = Math.floor(s / 5), came = s % 5
        if (goal[c] && came !== 4) {
          const path: number[] = []
          for (let t = s; t >= 0; t = prev[t]) path.push(Math.floor(t / 5))
          return path.reverse()
        }
        const x = c % cols, y = Math.floor(c / cols)
        // out of a mouth only straight away from its room
        const dirs = came === 4 ? [(mouthDir[c] + 2) % 4] : [0, 1, 2, 3]
        for (const d of dirs) {
          const n = at(x + DX[d], y + DY[d])
          if (n < 0 || border(n) || roomAt[n] >= 0) continue
          if (rim[n] !== -1) {
            // into the other room's mouth, and only walking straight in
            if (!(goal[n] && mouthDir[n] === d)) continue
          }
          let cost = 1 + noise[n] + (came !== 4 && came !== d ? 2 : 0)
          if (corridor[n]) cost -= 0.6
          else for (let e = 0; e < 4; e++) { const m = at(x + DX[e] + DX[d], y + DY[e] + DY[d]); if (m >= 0 && corridor[m] && m !== c) { cost += 2.5; break } }
          if (goal[n]) cost += mouthCost[n] + (usedMouth.has(n) ? -1 : 0)
          const ns = n * 5 + d, ng = g[s] + Math.max(0.2, cost)
          if (ng < g[ns]) { g[ns] = ng; prev[ns] = s; heap.push(ns, ng + h(n)) }
        }
      }
      return null
    }

    const parent = rooms.map((_, i) => i)
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
    const links: { a: number; b: number; loop: boolean; path: number[] }[] = []
    const join = (a: number, b: number, loop: boolean) => {
      const p = route(a, b)
      if (!p) return false
      for (const c of p) corridor[c] = 1
      usedMouth.set(p[0], a); usedMouth.set(p[p.length - 1], b)
      links.push({ a, b, loop, path: p })
      parent[find(a)] = find(b)
      return true
    }
    for (const [a, b, loop] of edges) if (!loop) join(a, b, false)
    // anything left apart is joined to its nearest room that is not
    for (let pass = 0; pass < rooms.length; pass++) {
      const groups = new Set(rooms.map((_, i) => find(i)))
      if (groups.size <= 1) break
      const pairs: [number, number, number][] = []
      for (let a = 0; a < rooms.length; a++) for (let b = a + 1; b < rooms.length; b++) if (find(a) !== find(b)) pairs.push([a, b, dist(rooms[a], rooms[b])])
      pairs.sort((p, q) => p[2] - q[2])
      if (!pairs.some(([a, b]) => join(a, b, false))) break
    }
    for (const [a, b, loop] of edges) if (loop && find(a) === find(b)) {
      // a loop only when its corridor is not a long way round
      const p = route(a, b)
      if (p && p.length <= dist(rooms[a], rooms[b]) * 1.8 + 4) join(a, b, true)
    }
    // rooms no corridor could reach are left out
    const main = find(rooms.map((_, i) => i).sort((p, q) => rooms.filter((_, j) => find(j) === find(q)).length - rooms.filter((_, j) => find(j) === find(p)).length)[0] ?? 0)
    const keep = rooms.map((_, i) => rooms.length === 1 || find(i) === main)
    if (keep.some((k) => !k)) {
      for (const l of links) if (!keep[l.a]) for (const c of l.path) corridor[c] = 0
    }
    const live = rooms.map((r, i) => ({ r, i })).filter(({ i }) => keep[i])

    // caves: corridors wander a little wider
    if (cave) for (const l of links) if (keep[l.a]) for (const c of l.path.slice(1, -1)) {
      if (rnd() > 0.55) continue
      const x = c % cols, y = Math.floor(c / cols), d = Math.floor(rnd() * 4), n = at(x + DX[d], y + DY[d])
      if (n >= 0 && !border(n) && roomAt[n] < 0 && rim[n] === -1) corridor[n] = 1
    }
    return { rnd, rooms, roomAt, mouthDir, corridor, links, keep, live, dist }
  }
  let lay = attempt(0)
  for (let k = 1; k < 8 && lay.live.length < want; k++) { const t = attempt(k); if (t.live.length > lay.live.length) lay = t }
  const { rnd, rooms, roomAt, mouthDir, corridor, links, keep, live, dist } = lay

  // the graph of rooms and doors
  const adj = new Map<number, Set<number>>(live.map(({ i }) => [i, new Set<number>()]))
  for (const l of links) if (keep[l.a] && keep[l.b]) { adj.get(l.a)!.add(l.b); adj.get(l.b)!.add(l.a) }
  const doorsOf = new Map<number, { cell: number; dir: Dir; loop: boolean }[]>()
  for (const l of links) {
    if (!keep[l.a] || !keep[l.b]) continue
    for (const [room, cell] of [[l.a, l.path[0]], [l.b, l.path[l.path.length - 1]]] as const) {
      const list = doorsOf.get(room) ?? []
      if (!list.some((d) => d.cell === cell)) list.push({ cell, dir: mouthDir[cell] as Dir, loop: l.loop })
      doorsOf.set(room, list)
    }
  }

  // roles
  const role = new Map<number, RoleId>()
  const bfs = (from: number) => {
    const d = new Map([[from, 0]]), q = [from]
    while (q.length) { const a = q.shift()!; for (const b of adj.get(a) ?? []) if (!d.has(b)) { d.set(b, d.get(a)! + 1); q.push(b) } }
    return d
  }
  const edgeDist = (r: LRoom) => Math.min(r.x, r.y, cols - r.x - r.w, rows - r.y - r.h)
  const ids = live.map(({ i }) => i)
  const entrance = ids.slice().sort((a, b) => edgeDist(rooms[a]) - edgeDist(rooms[b]) || (adj.get(a)!.size - adj.get(b)!.size))[0]
  role.set(entrance, kind.entrance)
  const fromEntrance = bfs(entrance)
  const sizes = ids.map((i) => rooms[i].cells.length).sort((a, b) => a - b), median = sizes[Math.floor(sizes.length / 2)] ?? 0
  // the boss is deep in and has room to fight in: far from the entrance, and big
  const bossScore = (i: number) => fromEntrance.get(i)! + (rooms[i].cells.length / Math.max(1, median)) * 2.5
  const bossPick = ids.filter((i) => i !== entrance).sort((a, b) => bossScore(b) - bossScore(a))[0]
  if (bossPick !== undefined) role.set(bossPick, kind.boss)
  const rest = ids.filter((i) => !role.has(i))
  if (rest.length && required.get(kind.vault) !== 0) {
    const fromBoss = bossPick !== undefined ? bfs(bossPick) : fromEntrance
    const deadEnds = rest.filter((i) => adj.get(i)!.size === 1 && !adj.get(i)!.has(entrance))
    const vault = (deadEnds.length ? deadEnds : rest).sort((a, b) => (fromBoss.get(a) ?? 99) - (fromBoss.get(b) ?? 99))[0]
    role.set(vault, kind.vault)
  }
  // the rooms it must have: each where it fits best (the smallest room big enough, else the biggest left)
  const left = new Map(required)
  for (const r of role.values()) if (left.has(r)) left.set(r, left.get(r)! - 1)
  const todo = [...left].flatMap(([r, c]) => Array<RoleId>(Math.max(0, c)).fill(r)).sort((a, b) => ((ROLES[b] as Role).minArea ?? 0) - ((ROLES[a] as Role).minArea ?? 0))
  const unplaced: RoleId[] = []
  for (const r of todo) {
    const free = ids.filter((i) => !role.has(i)).sort((a, b) => rooms[a].cells.length - rooms[b].cells.length)
    if (!free.length) { unplaced.push(r); continue }
    const fits = free.find((i) => rooms[i].cells.length >= ((ROLES[r] as Role).minArea ?? 0)) ?? free[free.length - 1]
    role.set(fits, r)
  }
  if (unplaced.length) notes.push(`No room was left for: ${[...new Set(unplaced)].map((r) => `${ROLES[r].name} (${unplaced.filter((u) => u === r).length})`).join(', ')}.`)
  // the rest by chance from the kind's rooms, but no more of those asked for by number
  const weights: Partial<Record<RoleId, number>> = Object.fromEntries(Object.entries(kind.pool).filter(([r]) => !required.has(r as RoleId)))
  const filler = (['empty', 'storeroom', 'cavern', 'collapsed', ...Object.keys(ROLES)] as RoleId[]).find((r) => !required.has(r)) ?? 'empty'
  for (const i of shuffle(ids.filter((i) => !role.has(i)), rnd)) {
    const area = rooms[i].cells.length
    const options = (Object.entries(weights) as [RoleId, number][]).filter(([r]) => area >= ((ROLES[r] as Role).minArea ?? 0))
    const total = options.reduce((s, [, w]) => s + w, 0)
    let pick: RoleId = filler, t = rnd() * total
    for (const [r, w] of options) { t -= w; if (t <= 0) { pick = r; break } }
    role.set(i, pick)
    weights[pick] = (weights[pick] ?? 1) * 0.45
  }

  // numbers: from the entrance outward, nearer rooms in reading order first
  const order: number[] = []
  {
    const seen = new Set([entrance]), q = [entrance]
    while (q.length) {
      const a = q.shift()!; order.push(a)
      const next = [...(adj.get(a) ?? [])].filter((b) => !seen.has(b)).sort((p, q2) => rooms[p].cy - rooms[q2].cy || rooms[p].cx - rooms[q2].cx)
      for (const b of next) { seen.add(b); q.push(b) }
    }
    for (const i of ids) if (!seen.has(i)) order.push(i)
  }

  // the floor
  const floor: string[][] = Array.from({ length: rows }, () => Array(cols).fill('0'))
  const terrain: string[][] = Array.from({ length: rows }, () => Array(cols).fill('.'))
  for (let c = 0; c < N; c++) if (corridor[c]) floor[Math.floor(c / cols)][c % cols] = '1'
  for (const { r, i } of live) {
    const ro = ROLES[role.get(i)!] as Role
    const ch = opts.content.floors && ro.floor && !THEMES[theme].rough ? ro.floor : '1'
    for (const c of r.cells) floor[Math.floor(c / cols)][c % cols] = ch
  }

  // doors
  const openings: DocOpening[] = []
  const doorRnd = rng(opts.seed ^ 0x5eed)
  for (const { i } of live) for (const d of doorsOf.get(i) ?? []) {
    if (kind.doors === 'none') continue
    const ro = ROLES[role.get(i)!] as Role
    const k: OpeningKind = d.loop && doorRnd() < 0.5 ? 'secret' : ro.door ?? (doorRnd() < 0.8 ? 'door' : 'arch')
    if (k === 'arch' && doorRnd() < 0.5) continue
    const x = d.cell % cols, y = Math.floor(d.cell / cols)
    // the edge between the mouth and the room cell it opens into
    const o = d.dir === 0 ? { x, y, side: 'n' as const } : d.dir === 2 ? { x, y: y + 1, side: 'n' as const } : d.dir === 3 ? { x, y, side: 'w' as const } : { x: x + 1, y, side: 'w' as const }
    openings.push({ id: newId(), ...o, len: 1, kind: k })
  }

  // furnishing, terrain and lights, room by room
  const intensity = opts.intensity
  const objects: DocObject[] = [], lights: DocLight[] = [], labels: DocLabel[] = []
  const missing = new Set<string>()
  const libs = opts.libraries.length ? opts.libraries : []
  const byFn = new Map<DressFn, MapAsset[]>()
  for (const lib of libs) for (const a of lib.assets) for (const f of a.fns) { const l = byFn.get(f) ?? []; l.push(a); byFn.set(f, l) }
  const groupOn = (fn: DressFn) => { const g = FUNCTIONS[fn].group; return g === 'structure' ? intensity !== 'bare' : intensity !== 'bare' && opts.content[g as ContentGroup] }
  const mult = { bare: 0, sparse: 0.55, normal: 1, lavish: 1.6 }[intensity]
  const cap = { bare: 0, sparse: 0.12, normal: 0.24, lavish: 0.4 }[intensity]
  const summary: DungeonRoom[] = []

  order.forEach((i, idx) => {
    const r = rooms[i], rid = role.get(i)!, ro = ROLES[rid] as Role, n = idx + 1
    const R = rng((opts.seed * 31 + i * 7919) ^ 0xd2e55)
    const set = new Set(r.cells)
    const doors = (doorsOf.get(i) ?? []).map((d) => ({ x: (d.cell % cols) + DX[d.dir], y: Math.floor(d.cell / cols) + DY[d.dir], dir: d.dir }))
    const shape = { cols, has: (x: number, y: number) => x >= 0 && y >= 0 && x < cols && y < rows && set.has(y * cols + x), x: r.x, y: r.y, w: r.w, h: r.h, doors }
    const f = new Furnisher(shape, R)
    // one look per kind of thing in a room: all its chairs alike
    const chosen = new Map<DressFn, MapAsset>()
    const asset = (fn: DressFn) => {
      if (chosen.has(fn)) return chosen.get(fn)!
      const list = byFn.get(fn)
      if (!list?.length) return null
      // pictures from packs before the plain drawings, when both are chosen
      const pics = list.filter((a) => a.kind === 'image')
      const pool = pics.length && R() < 0.85 ? pics : list
      const a = pool[Math.floor(R() * pool.length)]
      chosen.set(fn, a)
      return a
    }
    if (intensity !== 'bare') {
      let budget = Math.max(2, Math.round(r.cells.length * cap))
      for (const step of ro.steps) {
        if (!groupOn(step.fn)) continue
        if (step.chance !== undefined && R() > step.chance * (intensity === 'lavish' ? 1.6 : 1)) continue
        let want = Math.round((step.n[0] + R() * (step.n[1] - step.n[0])) * mult)
        if (intensity === 'lavish' && step.n[0] === 0 && step.n[1] > 0 && R() < 0.5) want = Math.max(want, 1)
        if (intensity === 'sparse' && !step.need && R() < 0.35) want = 0
        if (step.need) want = Math.max(1, want)
        if (!step.need) want = Math.min(want, budget)
        if (want <= 0) continue
        let fn = step.fn, a = asset(fn)
        if (!a && step.alt && groupOn(step.alt)) { fn = step.alt; a = asset(fn) }
        if (!a) { missing.add(FUNCTIONS[step.fn].name); continue }
        const placed = f.place({ ...step, fn }, a, want)
        if (FUNCTIONS[fn].group !== 'structure' && !['floor', 'top'].includes(a.layer ?? 'object')) budget -= placed
      }
    }
    const objs = f.objects()
    // without light sources the dungeon is dark: glowing crystals and circles too
    if (!opts.content.lights) for (const o of objs) if (objectLight(o)) o.lit = false
    objects.push(...objs)
    // a lit room with nothing in it that gives light still gets a light
    if (opts.content.lights && intensity !== 'bare' && !ro.dark && !f.placed.some((p) => objectLight(p.o))) {
      lights.push({ id: newId(), x: Math.round(r.cx * 2) / 2, y: Math.round(r.cy * 2) / 2, radius: 4, color: '#ffd9a0' })
    }
    // terrain
    if (ro.terrain && intensity !== 'bare' && (ro.terrain === 'blood' ? opts.content.grim : opts.content.decay)) {
      const clear = new Set(doors.flatMap((d) => [d.y * cols + d.x, (d.y + DY[d.dir]) * cols + d.x + DX[d.dir]]))
      const paint = (c: number, ch: string) => { if (set.has(c) && !clear.has(c)) terrain[Math.floor(c / cols)][c % cols] = ch }
      const blob = (bx: number, by: number, rad: number, ch: string) => { for (const c of r.cells) if (Math.hypot((c % cols) + 0.5 - bx, Math.floor(c / cols) + 0.5 - by) <= rad) paint(c, ch) }
      const anywhere = () => { const c = r.cells[Math.floor(R() * r.cells.length)]; return { x: (c % cols) + 0.5, y: Math.floor(c / cols) + 0.5 } }
      if (ro.terrain === 'pool') { const rad = Math.min(r.w, r.h) * 0.32; blob(r.cx, r.cy, rad + 0.6, 'w'); if (rad > 1.4) blob(r.cx, r.cy, rad - 0.6, 'W') }
      if (ro.terrain === 'cistern') for (const c of r.cells) { const x = c % cols, y = Math.floor(c / cols); if (x > r.x && y > r.y && x < r.x + r.w - 1 && y < r.y + r.h - 1) paint(c, 'w') }
      if (ro.terrain === 'rubble') for (let k = 0; k < 2 + Math.floor(R() * 2); k++) { const p = anywhere(); blob(p.x, p.y, 1 + R(), 'r') }
      if (ro.terrain === 'blood' && R() < 0.7 * Math.max(mult, 0.5)) { const p = anywhere(); blob(p.x, p.y, 0.6 + R() * 0.6, 's') }
      if (ro.terrain === 'puddles' && R() < 0.4) { const p = anywhere(); blob(p.x, p.y, 0.8 + R() * 0.8, 'w') }
    }
    // the room's number
    const name = i === bossPick && kind.bossName ? kind.bossName : ro.name
    if (opts.numbers !== 'none') {
      const first = r.cells.slice().sort((a, b) => a - b)[0]
      const fx = first % cols, ly = Math.floor(first / cols) + 0.5, text = `${n} ${name}`
      // a label is centred on its point: the GM's starts at the room's first cell, about 0.38 cells a letter at this size
      labels.push(opts.numbers === 'gm'
        ? { id: newId(), x: Math.round((fx + 0.15 + text.length * 0.42 * 0.19) * 10) / 10, y: ly, text, size: 0.42, gm: true }
        : { id: newId(), x: fx + 0.55, y: ly, text: String(n), size: 0.9, gm: false })
    }
    summary.push({ n, role: rid, name, x: r.x, y: r.y, w: r.w, h: r.h, cells: r.cells.slice().sort((a, b) => a - b), doors, objects: objs.length })
  })

  // corridors: a torch now and then, cobwebs and puddles, and the traps (GM notes)
  if (intensity !== 'bare') {
    const C = rng(opts.seed ^ 0xc0441d)
    const cells: number[] = []
    for (let c = 0; c < N; c++) if (corridor[c]) cells.push(c)
    const wallSide = (c: number): Dir | -1 => {
      const x = c % cols, y = Math.floor(c / cols)
      const sides = ([0, 1, 2, 3] as Dir[]).filter((d) => { const n = at(x + DX[d], y + DY[d]); return n < 0 || (!corridor[n] && roomAt[n] < 0) })
      return sides.length ? sides[Math.floor(C() * sides.length)] : -1
    }
    const used = new Set<number>()
    const scatter = (fn: DressFn, every: number, onWall: boolean) => {
      if (!groupOn(fn)) return
      const list = byFn.get(fn)
      if (!list?.length) return
      const pics = list.filter((x) => x.kind === 'image'), pool = pics.length && C() < 0.85 ? pics : list
      const a = pool[Math.floor(C() * pool.length)]
      const k = Math.round((cells.length / every) * mult)
      for (const c of shuffle(cells, C).slice(0, k)) {
        if (used.has(c)) continue
        const x = c % cols, y = Math.floor(c / cols), s = wallSide(c)
        if (onWall && s < 0) continue
        used.add(c)
        const gap = 0.04, rot = onWall ? [0, 90, 180, 270][s] : Math.floor(C() * 24) * 15
        const ox = onWall ? (s === 3 ? gap + a.h / 2 : s === 1 ? 1 - gap - a.h / 2 : 0.5) : 0.5, oy = onWall ? (s === 0 ? gap + a.h / 2 : s === 2 ? 1 - gap - a.h / 2 : 0.5) : 0.5
        const w = Math.min(a.w, 1), h = Math.min(a.h, 1)
        const o: DocObject = { id: newId(), kind: a.kind, x: x + ox, y: y + oy, w, h, rot }
        asPicture(o, a, C)
        objects.push(o)
      }
    }
    if (!cave) scatter('light-wall', 9, true)
    scatter('web', 14, false)
    scatter('puddle', 18, false)
    scatter('remains', 24, false)
    scatter('debris', 26, false)
    if (opts.content.traps) {
      const TRAPS = ['Trap: pit (DC 13 Perception to spot)', 'Trap: poison darts', 'Trap: falling block', 'Trap: tripwire and bell', 'Trap: scything blade', 'Trap: glyph of warding']
      const k = Math.max(1, Math.round((links.length / 4) * mult))
      // not over a room's label
      const clear = (c: number) => labels.every((l) => Math.abs(l.x - ((c % cols) + 0.5)) > 3.5 || Math.abs(l.y - (Math.floor(c / cols) + 0.5)) > 1.2)
      for (const c of shuffle(cells.filter((c) => !used.has(c) && clear(c)), C).slice(0, k)) labels.push({ id: newId(), x: (c % cols) + 0.5, y: Math.floor(c / cols) + 0.5, text: TRAPS[Math.floor(C() * TRAPS.length)], size: 0.32, gm: true })
      // the vault's chest
      const vault = summary.find((s) => s.role === kind.vault)
      if (vault) labels.push({ id: newId(), x: vault.x + vault.w / 2, y: vault.y + vault.h - 0.6, text: 'Trap: on the best chest', size: 0.32, gm: true })
    }
  }

  if (summary.length < want) notes.push(`Only ${summary.length} of ${want} rooms fit on a map of ${cols} by ${rows} cells. Make the map bigger or ask for fewer rooms.`)
  const doc: MapDoc = {
    v: 2, cols, rows, theme, floor: floor.map((r) => r.join('')), terrain: terrain.map((r) => r.join('')),
    openings, walls: [], objects: objects.slice(0, 2000), lights, labels: labels.slice(0, 300), foes: [], ...(opts.look ? { look: opts.look } : {}),
  }
  return { doc, rooms: summary.sort((a, b) => a.n - b.n), missing: [...missing].sort(), notes }
}
