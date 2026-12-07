import { BUILT_IN_LIBRARY, FUNCTIONS, type AssetLibrary, type ContentGroup, type DressFn, type MapAsset } from './assets'
import { asPicture, DX, DY, Furnisher, shuffle, type Dir, type Step } from './dress'
import { MAX_SIDE, newId, objectLight, THEMES, type DocLabel, type DocLight, type DocObject, type DocOpening, type MapDoc, type MapLook, type OpeningKind, type ThemeId } from './mapdoc'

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
  terrain?: 'pool' | 'rubble' | 'cistern' | 'blood' | 'puddles' | 'lava' | 'pit' | 'web' | 'ice' | 'brush' | 'flooded'
  /** no light of its own */
  dark?: boolean
  /** the door into it */
  door?: OpeningKind
  /** laid out round its middle line, from the way in to what it faces, in pairs either side (dress.ts) */
  formal?: boolean
}

const ROLES = {
  entrance: { name: 'Entrance', steps: [{ fn: 'exit', place: 'corner', n: [1, 1], need: true, alt: 'hatch' }, { fn: 'light-wall', place: 'wall', n: [1, 2] }, { fn: 'storage', place: 'cluster', n: [0, 2] }, { fn: 'banner', place: 'wall', n: [0, 1] }] },
  guard: { name: 'Guard room', steps: [{ fn: 'table', place: 'centre', n: [1, 1], need: true }, { fn: 'seat', place: 'around', n: [2, 4] }, { fn: 'weapons', place: 'wall', n: [0, 1] }, { fn: 'light-wall', place: 'wall', n: [1, 2] }, { fn: 'storage', place: 'cluster', n: [0, 2] }] },
  barracks: { name: 'Barracks', minArea: 20, floor: 'c', steps: [{ fn: 'bed', place: 'wall', n: [3, 6], need: true, alt: 'bedroll' }, { fn: 'chest', place: 'foot', of: 'bed', n: [0, 4] }, { fn: 'cabinet', place: 'wall', n: [0, 2] }, { fn: 'table', place: 'centre', n: [0, 1] }, { fn: 'seat', place: 'around', n: [0, 3] }, { fn: 'weapons', place: 'wall', n: [0, 1] }, { fn: 'light-wall', place: 'wall', n: [1, 2] }] },
  armory: { name: 'Armory', steps: [{ fn: 'weapons', place: 'wall', n: [2, 4], need: true }, { fn: 'shelf', place: 'wall', n: [0, 2] }, { fn: 'storage', place: 'cluster', n: [1, 3] }, { fn: 'workstation', place: 'wall', n: [0, 1] }, { fn: 'light-wall', place: 'wall', n: [1, 1] }] },
  storeroom: { name: 'Storeroom', dark: true, steps: [{ fn: 'storage', place: 'cluster', n: [4, 9], need: true }, { fn: 'shelf', place: 'wall', n: [1, 3] }, { fn: 'chest', place: 'wall', n: [0, 1], chance: 0.3 }, { fn: 'web', place: 'corner', n: [0, 2] }, { fn: 'debris', place: 'free', n: [0, 1] }] },
  kitchen: { name: 'Kitchen', floor: 'b', steps: [{ fn: 'hearth', place: 'focus', n: [1, 1], need: true, alt: 'fire' }, { fn: 'table', place: 'centre', n: [1, 1] }, { fn: 'seat', place: 'around', n: [0, 2] }, { fn: 'cooking', place: 'free', n: [0, 1] }, { fn: 'shelf', place: 'wall', n: [1, 2] }, { fn: 'storage', place: 'cluster', n: [2, 4] }] },
  hall: { name: 'Feast hall', formal: true, minArea: 30, floor: 'c', steps: [{ fn: 'long-table', place: 'centre', n: [1, 2], need: true, alt: 'table' }, { fn: 'seat', place: 'around', n: [4, 10], alt: 'bench' }, { fn: 'hearth', place: 'focus', n: [0, 1] }, { fn: 'banner', place: 'wall', n: [2, 4] }, { fn: 'light-hang', place: 'centre', n: [0, 1] }, { fn: 'light-wall', place: 'wall', n: [1, 3] }] },
  shrine: { name: 'Shrine', formal: true, floor: 'h', steps: [{ fn: 'altar', place: 'focus', n: [1, 1], need: true }, { fn: 'candles', place: 'flank', n: [2, 2], alt: 'light-stand' }, { fn: 'statue', place: 'corner', n: [0, 2] }, { fn: 'pews', place: 'rows', n: [0, 3], alt: 'bench' }, { fn: 'runner', place: 'walkway', n: [0, 1] }, { fn: 'banner', place: 'wall', n: [0, 2] }] },
  temple: { name: 'Temple', formal: true, minArea: 30, floor: 'h', steps: [{ fn: 'altar', place: 'focus', n: [1, 1], need: true }, { fn: 'light-stand', place: 'flank', n: [2, 2] }, { fn: 'pews', place: 'rows', n: [2, 6], alt: 'bench' }, { fn: 'column', place: 'pillars', n: [1, 1] }, { fn: 'statue', place: 'corner', n: [1, 2] }, { fn: 'runner', place: 'walkway', n: [1, 1] }] },
  tomb: { name: 'Tomb', formal: true, dark: true, steps: [{ fn: 'tomb', place: 'rows', n: [2, 6], need: true }, { fn: 'statue', place: 'focus', n: [0, 1] }, { fn: 'candles', place: 'corner', n: [0, 2] }, { fn: 'remains', place: 'free', n: [1, 3] }, { fn: 'web', place: 'corner', n: [1, 2] }] },
  ossuary: { name: 'Ossuary', dark: true, steps: [{ fn: 'remains', place: 'free', n: [4, 8], need: true }, { fn: 'tomb', place: 'wall', n: [0, 1] }, { fn: 'candles', place: 'corner', n: [0, 1] }, { fn: 'web', place: 'corner', n: [0, 2] }] },
  library: { name: 'Library', floor: 'c', steps: [{ fn: 'bookcase', place: 'wall', n: [3, 6], need: true, alt: 'shelf' }, { fn: 'table', place: 'centre', n: [0, 1] }, { fn: 'seat', place: 'around', n: [0, 2] }, { fn: 'rug', place: 'under', n: [0, 1] }, { fn: 'desk', place: 'wall', n: [0, 1] }, { fn: 'lectern', place: 'free', n: [0, 1] }, { fn: 'candles', place: 'free', n: [0, 2] }] },
  laboratory: { name: 'Laboratory', steps: [{ fn: 'alchemy', place: 'centre', n: [1, 2], need: true }, { fn: 'workstation', place: 'wall', n: [1, 2] }, { fn: 'shelf', place: 'wall', n: [1, 3] }, { fn: 'bookcase', place: 'wall', n: [0, 1] }, { fn: 'crystal', place: 'free', n: [0, 2] }, { fn: 'storage', place: 'cluster', n: [1, 3] }] },
  summoning: { name: 'Summoning chamber', formal: true, floor: 'h', steps: [{ fn: 'ritual', place: 'centre', n: [1, 1], need: true }, { fn: 'candles', place: 'ring', n: [4, 6], alt: 'light-stand' }, { fn: 'altar', place: 'focus', n: [0, 1] }, { fn: 'remains', place: 'free', n: [0, 2] }, { fn: 'gore', place: 'free', n: [0, 1] }, { fn: 'crystal', place: 'corner', n: [0, 2] }] },
  prison: { name: 'Cells', steps: [{ fn: 'cage', place: 'free', n: [1, 3], need: true, alt: 'restraint' }, { fn: 'restraint', place: 'wall', n: [1, 4] }, { fn: 'remains', place: 'free', n: [0, 2] }, { fn: 'drain', place: 'free', n: [0, 1] }, { fn: 'light-wall', place: 'wall', n: [1, 1] }, { fn: 'gore', place: 'free', n: [0, 1] }] },
  torture: { name: 'Torture chamber', steps: [{ fn: 'torture', place: 'centre', n: [1, 1], need: true, alt: 'restraint' }, { fn: 'restraint', place: 'wall', n: [1, 3] }, { fn: 'gore', place: 'free', n: [1, 2] }, { fn: 'cage', place: 'free', n: [0, 1] }, { fn: 'light-stand', place: 'corner', n: [1, 1] }, { fn: 'table', place: 'wall', n: [0, 1] }] },
  treasury: { name: 'Vault', door: 'door', steps: [{ fn: 'chest', place: 'wall', n: [2, 4], need: true }, { fn: 'hoard', place: 'free', n: [1, 4] }, { fn: 'statue', place: 'corner', n: [0, 2] }, { fn: 'light-stand', place: 'corner', n: [0, 2] }] },
  throne: { name: 'Throne room', formal: true, minArea: 30, floor: 'm', door: 'door', steps: [{ fn: 'throne', place: 'focus', n: [1, 1], need: true }, { fn: 'light-stand', place: 'flank', n: [2, 2] }, { fn: 'column', place: 'pillars', n: [1, 1] }, { fn: 'runner', place: 'walkway', n: [1, 1] }, { fn: 'banner', place: 'wall', n: [2, 4] }, { fn: 'hoard', place: 'free', n: [0, 2] }] },
  forge: { name: 'Forge', steps: [{ fn: 'smithy', place: 'focus', n: [1, 2], need: true }, { fn: 'workstation', place: 'wall', n: [1, 1] }, { fn: 'storage', place: 'cluster', n: [1, 3] }, { fn: 'weapons', place: 'wall', n: [0, 1] }] },
  quarters: { name: 'Private quarters', floor: 'c', steps: [{ fn: 'bed', place: 'wall', n: [1, 1], need: true, alt: 'bedroll' }, { fn: 'chest', place: 'foot', of: 'bed', n: [0, 1] }, { fn: 'cabinet', place: 'beside', of: 'bed', n: [0, 1] }, { fn: 'desk', place: 'wall', n: [0, 1] }, { fn: 'seat', place: 'around', n: [0, 1] }, { fn: 'rug', place: 'under', n: [0, 1] }, { fn: 'hearth', place: 'focus', n: [0, 1] }, { fn: 'candles', place: 'free', n: [0, 1] }] },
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
  // ---- phase 6: more kinds of room ----
  gatehouse: { name: 'Gatehouse', door: 'portcullis', steps: [{ fn: 'exit', place: 'corner', n: [1, 1], need: true, alt: 'hatch' }, { fn: 'weapons', place: 'wall', n: [1, 2] }, { fn: 'table', place: 'centre', n: [0, 1] }, { fn: 'seat', place: 'around', n: [0, 2] }, { fn: 'light-wall', place: 'wall', n: [1, 2] }, { fn: 'banner', place: 'wall', n: [0, 2] }] },
  foyer: { name: 'Foyer', formal: true, floor: 'm', steps: [{ fn: 'exit', place: 'corner', n: [1, 1], need: true, alt: 'hatch' }, { fn: 'runner', place: 'walkway', n: [1, 1] }, { fn: 'statue', place: 'flank', n: [0, 2] }, { fn: 'light-hang', place: 'centre', n: [0, 1] }, { fn: 'banner', place: 'wall', n: [1, 2] }, { fn: 'seat', place: 'wall', n: [0, 2], alt: 'bench' }] },
  gallery: { name: 'Statue gallery', formal: true, floor: 'h', steps: [{ fn: 'statue', place: 'rows', n: [3, 6], need: true }, { fn: 'column', place: 'pillars', n: [0, 1] }, { fn: 'runner', place: 'walkway', n: [0, 1] }, { fn: 'banner', place: 'wall', n: [1, 3] }, { fn: 'light-stand', place: 'corner', n: [0, 2] }] },
  ballroom: { name: 'Ballroom', formal: true, minArea: 36, floor: 'm', steps: [{ fn: 'light-hang', place: 'centre', n: [1, 2], need: true, alt: 'light-stand' }, { fn: 'column', place: 'pillars', n: [1, 1] }, { fn: 'seat', place: 'wall', n: [3, 6], alt: 'bench' }, { fn: 'banner', place: 'wall', n: [2, 4] }, { fn: 'rug', place: 'under', n: [0, 1] }] },
  dining: { name: 'Dining room', formal: true, floor: 'c', steps: [{ fn: 'long-table', place: 'centre', n: [1, 1], need: true, alt: 'table' }, { fn: 'seat', place: 'around', n: [4, 8] }, { fn: 'hearth', place: 'focus', n: [0, 1] }, { fn: 'light-hang', place: 'centre', n: [0, 1] }, { fn: 'cabinet', place: 'wall', n: [0, 2] }, { fn: 'rug', place: 'under', n: [0, 1] }] },
  bedroom: { name: 'Bedchamber', floor: 'i', steps: [{ fn: 'bed', place: 'wall', n: [1, 1], need: true }, { fn: 'chest', place: 'foot', of: 'bed', n: [0, 1] }, { fn: 'cabinet', place: 'beside', of: 'bed', n: [1, 2] }, { fn: 'rug', place: 'under', n: [0, 1] }, { fn: 'desk', place: 'wall', n: [0, 1] }, { fn: 'seat', place: 'around', n: [0, 1] }, { fn: 'hearth', place: 'focus', n: [0, 1] }, { fn: 'candles', place: 'free', n: [0, 2] }] },
  servants: { name: "Servants' quarters", floor: 'c', steps: [{ fn: 'bed', place: 'wall', n: [2, 4], need: true, alt: 'bedroll' }, { fn: 'cabinet', place: 'beside', of: 'bed', n: [0, 2] }, { fn: 'table', place: 'centre', n: [0, 1] }, { fn: 'seat', place: 'around', n: [0, 2] }, { fn: 'storage', place: 'cluster', n: [0, 2] }] },
  brewery: { name: 'Brewery', floor: 'c', steps: [{ fn: 'storage', place: 'cluster', n: [4, 8], need: true }, { fn: 'cooking', place: 'focus', n: [1, 2], alt: 'alchemy' }, { fn: 'workstation', place: 'wall', n: [0, 1] }, { fn: 'counter', place: 'wall', n: [0, 1] }, { fn: 'shelf', place: 'wall', n: [0, 2] }, { fn: 'light-wall', place: 'wall', n: [1, 1] }] },
  mine: { name: 'Mine gallery', dark: true, floor: 'j', terrain: 'rubble', steps: [{ fn: 'rock', place: 'free', n: [2, 4], need: true }, { fn: 'cart', place: 'free', n: [0, 1] }, { fn: 'debris', place: 'free', n: [1, 2] }, { fn: 'storage', place: 'cluster', n: [0, 2] }, { fn: 'light-wall', place: 'wall', n: [0, 2] }, { fn: 'crystal', place: 'free', n: [0, 1] }] },
  depot: { name: 'Ore depot', floor: 'd', steps: [{ fn: 'cart', place: 'free', n: [1, 2], need: true, alt: 'storage' }, { fn: 'storage', place: 'cluster', n: [2, 5] }, { fn: 'rock', place: 'free', n: [1, 3] }, { fn: 'workstation', place: 'wall', n: [0, 1] }, { fn: 'light-stand', place: 'corner', n: [1, 1] }] },
  shaft: { name: 'Mine shaft', dark: true, floor: 'j', terrain: 'pit', steps: [{ fn: 'exit', place: 'corner', n: [1, 1], need: true, alt: 'hatch' }, { fn: 'rock', place: 'free', n: [1, 2] }, { fn: 'storage', place: 'cluster', n: [0, 2] }, { fn: 'light-stand', place: 'corner', n: [0, 1] }] },
  yard: { name: 'Exercise yard', floor: 'g', steps: [{ fn: 'drain', place: 'centre', n: [1, 1], need: true, alt: 'debris' }, { fn: 'restraint', place: 'wall', n: [0, 2] }, { fn: 'bench', place: 'wall', n: [0, 2] }, { fn: 'puddle', place: 'free', n: [0, 2] }] },
  warden: { name: "Warden's office", floor: 'c', steps: [{ fn: 'desk', place: 'focus', n: [1, 1], need: true, alt: 'table' }, { fn: 'seat', place: 'around', n: [1, 2] }, { fn: 'cabinet', place: 'wall', n: [1, 2] }, { fn: 'chest', place: 'wall', n: [0, 1] }, { fn: 'weapons', place: 'wall', n: [0, 1] }, { fn: 'light-wall', place: 'wall', n: [1, 1] }] },
  mess: { name: 'Mess hall', minArea: 24, floor: 'c', steps: [{ fn: 'long-table', place: 'centre', n: [1, 2], need: true, alt: 'table' }, { fn: 'bench', place: 'around', n: [2, 6], alt: 'seat' }, { fn: 'counter', place: 'wall', n: [0, 1] }, { fn: 'cooking', place: 'free', n: [0, 1] }, { fn: 'storage', place: 'cluster', n: [1, 2] }, { fn: 'light-wall', place: 'wall', n: [1, 2] }] },
  antechamber: { name: 'Antechamber', formal: true, floor: 'h', door: 'door', steps: [{ fn: 'statue', place: 'flank', n: [2, 2], need: true }, { fn: 'light-stand', place: 'corner', n: [1, 2] }, { fn: 'runner', place: 'walkway', n: [0, 1] }, { fn: 'column', place: 'pillars', n: [0, 1] }, { fn: 'remains', place: 'free', n: [0, 1] }] },
  burial: { name: 'Burial chamber', formal: true, dark: true, floor: 'h', door: 'door', steps: [{ fn: 'tomb', place: 'focus', n: [1, 1], need: true }, { fn: 'statue', place: 'flank', n: [0, 2] }, { fn: 'hoard', place: 'free', n: [1, 3] }, { fn: 'candles', place: 'corner', n: [0, 2] }, { fn: 'chest', place: 'wall', n: [0, 2] }, { fn: 'web', place: 'corner', n: [0, 2] }] },
  offerings: { name: 'Hall of offerings', formal: true, floor: 'h', steps: [{ fn: 'altar', place: 'focus', n: [1, 1], need: true }, { fn: 'hoard', place: 'free', n: [1, 3] }, { fn: 'candles', place: 'flank', n: [1, 2], alt: 'light-stand' }, { fn: 'statue', place: 'corner', n: [0, 2] }, { fn: 'chest', place: 'wall', n: [0, 1] }] },
  traphall: { name: 'Trapped hall', dark: true, terrain: 'pit', steps: [{ fn: 'column', place: 'pillars', n: [1, 1], need: true, alt: 'statue' }, { fn: 'statue', place: 'wall', n: [0, 2] }, { fn: 'remains', place: 'free', n: [1, 3] }, { fn: 'debris', place: 'free', n: [0, 2] }, { fn: 'web', place: 'corner', n: [0, 2] }] },
  observatory: { name: 'Observatory', formal: true, floor: 'h', steps: [{ fn: 'crystal', place: 'centre', n: [1, 1], need: true, alt: 'ritual' }, { fn: 'desk', place: 'wall', n: [1, 1] }, { fn: 'lectern', place: 'free', n: [0, 1] }, { fn: 'bookcase', place: 'wall', n: [1, 2] }, { fn: 'candles', place: 'free', n: [0, 2] }, { fn: 'rug', place: 'under', n: [0, 1] }] },
  scriptorium: { name: 'Scriptorium', formal: true, floor: 'c', steps: [{ fn: 'desk', place: 'rows', n: [2, 4], need: true, alt: 'table' }, { fn: 'seat', place: 'around', n: [1, 3] }, { fn: 'bookcase', place: 'wall', n: [1, 3] }, { fn: 'lectern', place: 'focus', n: [0, 1] }, { fn: 'candles', place: 'free', n: [1, 2] }] },
  dock: { name: 'Hidden dock', dark: true, floor: 'c', terrain: 'pool', steps: [{ fn: 'storage', place: 'cluster', n: [3, 6], need: true }, { fn: 'cart', place: 'free', n: [0, 1] }, { fn: 'chest', place: 'wall', n: [0, 1] }, { fn: 'light-stand', place: 'corner', n: [1, 1] }, { fn: 'restraint', place: 'wall', n: [0, 1] }] },
  hoardroom: { name: 'Hoard chamber', minArea: 30, dark: true, floor: 'j', steps: [{ fn: 'hoard', place: 'free', n: [4, 9], need: true }, { fn: 'chest', place: 'free', n: [1, 3] }, { fn: 'remains', place: 'free', n: [1, 3] }, { fn: 'statue', place: 'corner', n: [0, 1] }, { fn: 'rock', place: 'free', n: [0, 2] }] },
  bonefield: { name: 'Field of bones', dark: true, floor: 'd', terrain: 'blood', steps: [{ fn: 'remains', place: 'free', n: [5, 10], need: true }, { fn: 'rock', place: 'free', n: [0, 2] }, { fn: 'gore', place: 'free', n: [0, 2] }, { fn: 'debris', place: 'free', n: [0, 2] }] },
  lavacave: { name: 'Lava cave', floor: 'j', terrain: 'lava', steps: [{ fn: 'rock', place: 'free', n: [2, 4], need: true }, { fn: 'crystal', place: 'free', n: [0, 2] }, { fn: 'remains', place: 'free', n: [0, 1] }, { fn: 'debris', place: 'free', n: [0, 2] }] },
  webhall: { name: 'Webbed hall', dark: true, terrain: 'web', steps: [{ fn: 'web', place: 'corner', n: [3, 6], need: true }, { fn: 'remains', place: 'free', n: [1, 3] }, { fn: 'restraint', place: 'free', n: [0, 2] }, { fn: 'debris', place: 'free', n: [0, 1] }] },
  slavepens: { name: 'Slave pens', dark: true, floor: 'd', steps: [{ fn: 'cage', place: 'wall', n: [2, 4], need: true, alt: 'restraint' }, { fn: 'restraint', place: 'wall', n: [1, 3] }, { fn: 'bedroll', place: 'free', n: [0, 3] }, { fn: 'drain', place: 'free', n: [0, 1] }, { fn: 'remains', place: 'free', n: [0, 2] }] },
  midden: { name: 'Midden', dark: true, floor: 'd', terrain: 'rubble', steps: [{ fn: 'debris', place: 'free', n: [3, 6], need: true }, { fn: 'remains', place: 'free', n: [1, 3] }, { fn: 'storage', place: 'cluster', n: [0, 2] }, { fn: 'gore', place: 'free', n: [0, 1] }, { fn: 'puddle', place: 'free', n: [0, 1] }] },
  court: { name: 'Overgrown court', floor: 'l', terrain: 'brush', steps: [{ fn: 'statue', place: 'centre', n: [0, 1], alt: 'water-feature' }, { fn: 'tree', place: 'corner', n: [0, 2] }, { fn: 'rock', place: 'free', n: [1, 2] }, { fn: 'vegetation', place: 'free', n: [3, 6], need: true }, { fn: 'debris', place: 'free', n: [1, 2] }] },
  greathall: { name: 'Great hall', formal: true, minArea: 40, floor: 'c', steps: [{ fn: 'long-table', place: 'centre', n: [1, 2], need: true, alt: 'table' }, { fn: 'bench', place: 'around', n: [4, 8], alt: 'seat' }, { fn: 'hearth', place: 'focus', n: [1, 1], alt: 'fire' }, { fn: 'column', place: 'pillars', n: [1, 1] }, { fn: 'banner', place: 'wall', n: [2, 4] }, { fn: 'light-wall', place: 'wall', n: [2, 4] }] },
  kennel: { name: 'Kennels', dark: true, floor: 'd', steps: [{ fn: 'cage', place: 'wall', n: [2, 4], need: true, alt: 'restraint' }, { fn: 'hay', place: 'free', n: [1, 2] }, { fn: 'trough', place: 'wall', n: [0, 1] }, { fn: 'remains', place: 'free', n: [1, 2] }] },
  frozenhall: { name: 'Frozen hall', dark: true, floor: 'k', terrain: 'ice', steps: [{ fn: 'statue', place: 'free', n: [1, 3], need: true, alt: 'rock' }, { fn: 'crystal', place: 'free', n: [1, 3] }, { fn: 'remains', place: 'free', n: [0, 2] }, { fn: 'rock', place: 'free', n: [0, 2] }] },
  flooded: { name: 'Flooded chamber', dark: true, terrain: 'flooded', steps: [{ fn: 'debris', place: 'free', n: [1, 3], need: true }, { fn: 'column', place: 'pillars', n: [0, 1] }, { fn: 'statue', place: 'corner', n: [0, 1] }, { fn: 'remains', place: 'free', n: [0, 1] }] },
  broodpool: { name: 'Brine pool', minArea: 24, dark: true, floor: 'l', terrain: 'pool', steps: [{ fn: 'crystal', place: 'ring', n: [3, 5], need: true, alt: 'candles' }, { fn: 'remains', place: 'free', n: [1, 3] }, { fn: 'restraint', place: 'wall', n: [0, 2] }, { fn: 'fungus', place: 'free', n: [0, 2] }] },
  elemforge: { name: 'Elemental forge', terrain: 'lava', steps: [{ fn: 'smithy', place: 'focus', n: [1, 2], need: true }, { fn: 'fire', place: 'free', n: [1, 2] }, { fn: 'workstation', place: 'wall', n: [1, 2] }, { fn: 'crystal', place: 'free', n: [0, 2] }, { fn: 'storage', place: 'cluster', n: [0, 2] }] },
  stable: { name: 'Stables', floor: 'd', steps: [{ fn: 'hay', place: 'free', n: [2, 4], need: true }, { fn: 'trough', place: 'wall', n: [1, 2] }, { fn: 'cart', place: 'free', n: [0, 1] }, { fn: 'storage', place: 'cluster', n: [0, 2] }, { fn: 'light-wall', place: 'wall', n: [0, 1] }] },
  trophy: { name: 'Trophy hall', formal: true, floor: 'c', steps: [{ fn: 'weapons', place: 'wall', n: [2, 4], need: true }, { fn: 'banner', place: 'wall', n: [1, 3] }, { fn: 'statue', place: 'corner', n: [0, 2] }, { fn: 'remains', place: 'wall', n: [1, 2] }, { fn: 'rug', place: 'under', n: [0, 1] }, { fn: 'light-stand', place: 'flank', n: [0, 2] }] },
  baths: { name: 'Baths', floor: 'b', terrain: 'pool', steps: [{ fn: 'column', place: 'pillars', n: [0, 1] }, { fn: 'bench', place: 'wall', n: [1, 3], need: true, alt: 'seat' }, { fn: 'statue', place: 'corner', n: [0, 2] }, { fn: 'light-stand', place: 'corner', n: [1, 2] }] },
  garden: { name: 'Indoor garden', floor: 'e', steps: [{ fn: 'water-feature', place: 'centre', n: [0, 1] }, { fn: 'tree', place: 'corner', n: [0, 2] }, { fn: 'bench', place: 'wall', n: [0, 2] }, { fn: 'statue', place: 'wall', n: [0, 1] }, { fn: 'vegetation', place: 'free', n: [3, 6], need: true }] },
  warroom: { name: 'War room', floor: 'c', steps: [{ fn: 'table', place: 'centre', n: [1, 1], need: true }, { fn: 'seat', place: 'around', n: [2, 6] }, { fn: 'banner', place: 'wall', n: [1, 3] }, { fn: 'desk', place: 'wall', n: [0, 1] }, { fn: 'weapons', place: 'wall', n: [0, 1] }, { fn: 'light-hang', place: 'centre', n: [0, 1] }] },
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
  gatehouse: ['gate, portcullis, entry, barbican, way in', 'a portcullis, weapon racks, a table for the guards'],
  foyer: ['entry hall, vestibule, lobby, way in, palace', 'a carpet runner, statues, a chandelier'],
  gallery: ['statues, sculpture, hall of heroes, museum', 'statues in rows, banners, pillars'],
  ballroom: ['dance, party, palace, grand hall, court', 'chandeliers, pillars, seats along the walls'],
  dining: ['dinner, banquet, meal, eat, noble', 'a long table with chairs, a fireplace'],
  bedroom: ['bedchamber, noble, lord, lady, sleep, suite', 'a fine bed, wardrobes, a rug'],
  servants: ['staff, maids, servants, workers, dorm', 'plain beds, a table'],
  brewery: ['beer, ale, brew, distillery, barrels, dwarf', 'barrels, vats, a counter'],
  mine: ['mining, ore, tunnel, dig, quarry, dwarf', 'rocks, rubble, a mine cart'],
  depot: ['ore, carts, mine, loading, store', 'mine carts, crates and ore'],
  shaft: ['mine shaft, pit, well, lift, ladder, down', 'a deep pit with a ladder'],
  yard: ['courtyard, prison, exercise, open', 'a drain, chains on the walls'],
  warden: ['jailer, office, prison, captain, keys', 'a desk, cabinets, a chest'],
  mess: ['canteen, refectory, soldiers, eat, prison', 'long tables with benches, a counter'],
  antechamber: ['tomb, entry, waiting, guardians, pyramid', 'two guardian statues, braziers'],
  burial: ['sarcophagus, king, pharaoh, tomb, grave, pyramid', 'a great sarcophagus, treasure'],
  offerings: ['gifts, tribute, treasure, altar, tomb', 'an altar heaped with offerings'],
  traphall: ['traps, gauntlet, pit, danger, corridor', 'pillars, bones of those who failed, a pit'],
  observatory: ['stars, astronomy, tower, telescope, wizard', 'a great crystal, desks and books'],
  scriptorium: ['writing, scribes, monks, copying, books', 'desks in rows, bookcases'],
  dock: ['harbour, boats, smugglers, pier, sea, water', 'water, crates and barrels'],
  hoardroom: ['dragon, treasure, gold, hoard, lair', 'mountains of coins and gems'],
  bonefield: ['bones, carcasses, feeding, dragon, beast', 'bones everywhere, blood'],
  lavacave: ['lava, magma, fire, volcano, heat', 'a lava flow, rocks'],
  webhall: ['spiders, webs, cocoons, drider, nest', 'webs everywhere, cocooned bones'],
  slavepens: ['slaves, captives, pens, prisoners, cells', 'cages and chains'],
  midden: ['rubbish, refuse, junk, dump, filth', 'heaps of rubbish and bones'],
  court: ['courtyard, overgrown, ruins, plants, garden, open', 'undergrowth, trees, a broken statue'],
  greathall: ['mead hall, giants, dwarves, feast, chief, jarl', 'long tables, a great hearth, pillars'],
  kennel: ['dogs, wolves, beasts, hounds, pens', 'cages, hay and a trough'],
  frozenhall: ['ice, frozen, cold, frost, statues', 'ice underfoot, frozen statues, crystals'],
  flooded: ['water, flood, sunken, drowned, swamp', 'water everywhere, rubble'],
  broodpool: ['brine, pool, brain, aberration, hive, spawning', 'a pool ringed with crystals'],
  elemforge: ['fire, forge, lava, elemental, giant, smith', 'forges over a lava channel'],
  stable: ['horses, stalls, mounts, hay, barn', 'hay, troughs, a cart'],
  trophy: ['trophies, hunt, heads, weapons, victory', 'weapons and banners on the walls'],
  baths: ['bathhouse, pool, water, spa, roman', 'a pool, benches, pillars'],
  garden: ['plants, greenhouse, flowers, conservatory, trees', 'plants, trees and a fountain'],
  warroom: ['strategy, maps, council, generals, planning', 'a table with chairs, banners'],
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

/** How the rooms lie: scattered and joined by corridors; round a great room in the middle; one after another like beads on a string; in rows
 * and columns along straight passages; or mirrored either side of a middle line, the way palaces and royal tombs are built. */
export type Layout = 'scatter' | 'hub' | 'chain' | 'grid' | 'mirror'
export const LAYOUTS: Record<Layout, string> = {
  scatter: 'Rooms scattered and joined by corridors', hub: 'Rooms round a great room in the middle', chain: 'Rooms one after another, deeper and deeper',
  grid: 'Rooms in rows along straight passages', mirror: 'Rooms mirrored either side of a middle line',
}

interface Kind {
  name: string
  /** what it is like, for choosing it */
  hint: string
  /** the look it is drawn in when the map's own look is an outdoor one */
  theme: ThemeId
  entrance: RoleId; boss: RoleId; bossName?: string; vault: RoleId
  /** the rooms the rest are drawn from by chance, and how often */
  pool: Partial<Record<RoleId, number>>
  shape?: 'cave'
  /** how the doors are: caves have none */
  doors?: 'none'
  layout?: Layout
  /** the great room in the middle of a hub */
  hub?: RoleId
  /** how many rooms are round (0 to 1) */
  round?: number
  /** bigger rooms (above 1) or smaller ones (below 1) */
  big?: number
  /** corridors two cells wide */
  wide?: boolean
  /** how many rooms it has by default, from and to */
  rooms: [number, number]
  /** rooms of its own it has by default, each from and to */
  musts?: Partial<Record<RoleId, [number, number]>>
  /** how many corridors make loops by default */
  loops?: number
}

export const DUNGEON_KINDS = {
  classic: { name: 'Classic dungeon', hint: 'guard rooms, cells and storerooms round a throne room', theme: 'stone', entrance: 'entrance', boss: 'throne', vault: 'treasury', rooms: [6, 10], musts: { guard: [1, 2] }, pool: { guard: 3, barracks: 2, storeroom: 3, armory: 2, prison: 2, shrine: 1, kitchen: 1, library: 1, torture: 1, quarters: 1, collapsed: 1, empty: 1, warroom: 1, trophy: 1 } },
  fortress: { name: 'Fortress or keep', hint: 'a gatehouse, barracks and a great hall, wide passages', theme: 'castle', entrance: 'gatehouse', boss: 'throne', vault: 'treasury', wide: true, rooms: [8, 12], musts: { barracks: [1, 2], guard: [1, 2] }, pool: { guard: 3, barracks: 3, armory: 2, kitchen: 1, hall: 2, forge: 1, storeroom: 2, prison: 1, quarters: 1, shrine: 1, stable: 1, warroom: 1, mess: 1 } },
  crypt: { name: 'Crypt', hint: 'tombs one after another, deeper and deeper', theme: 'crypt', layout: 'chain', entrance: 'entrance', boss: 'tomb', bossName: 'Great tomb', vault: 'treasury', loops: 0.15, rooms: [5, 9], musts: { tomb: [2, 3] }, pool: { tomb: 4, ossuary: 2, shrine: 2, collapsed: 1, empty: 1, storeroom: 1, summoning: 1, traphall: 1, webhall: 1 } },
  temple: { name: 'Temple', hint: 'built in mirror image round the temple itself', theme: 'temple', layout: 'mirror', round: 0.25, entrance: 'entrance', boss: 'temple', vault: 'treasury', rooms: [5, 9], musts: { shrine: [1, 2] }, pool: { shrine: 3, quarters: 2, library: 2, kitchen: 1, storeroom: 1, summoning: 1, tomb: 1, hall: 1, scriptorium: 1, garden: 1, gallery: 1 } },
  wizard: { name: "Wizard's lair", hint: 'libraries and laboratories round a ritual chamber', theme: 'stone', entrance: 'entrance', boss: 'summoning', bossName: 'Ritual chamber', vault: 'treasury', rooms: [5, 8], musts: { laboratory: [1, 2], library: [1, 1] }, pool: { library: 3, laboratory: 3, quarters: 1, storeroom: 2, guard: 1, prison: 1, shrine: 1, study: 1, menagerie: 1 } },
  bandit: { name: 'Bandit hideout', hint: 'a common room, bunks and the loot', theme: 'wood', entrance: 'entrance', boss: 'quarters', bossName: "Leader's quarters", vault: 'loot', rooms: [5, 8], musts: { sleeping: [1, 2] }, pool: { common: 3, sleeping: 3, storeroom: 2, prison: 1, kitchen: 1, guard: 1, stable: 1 } },
  cave: { name: 'Cave lair', hint: 'natural caverns with a pool, no doors', theme: 'cave', entrance: 'cavern', boss: 'den', bossName: "The beast's lair", vault: 'loot', shape: 'cave', doors: 'none', rooms: [5, 8], musts: { cavern: [2, 3], pool: [1, 1] }, pool: { cavern: 4, grove: 2, pool: 2, den: 1, collapsed: 1, ossuary: 1, bonefield: 1 } },
  sewer: { name: 'Sewers', hint: 'cisterns along straight tunnels in a grid', theme: 'sewer', layout: 'grid', entrance: 'entrance', boss: 'smuggler', bossName: "Smugglers' hold", vault: 'loot', rooms: [6, 10], musts: { cistern: [2, 3] }, pool: { cistern: 3, storeroom: 1, smuggler: 1, collapsed: 2, den: 1, empty: 2, pool: 1, flooded: 1, midden: 1 } },
  // ---- phase 6: more kinds ----
  dwarven: { name: 'Dwarven hold', hint: 'halls round a great hall, forges and a brewery, wide passages', theme: 'castle', layout: 'hub', hub: 'greathall', wide: true, big: 1.1, entrance: 'gatehouse', boss: 'throne', bossName: "The thane's throne", vault: 'treasury', rooms: [8, 12], musts: { forge: [1, 2], brewery: [1, 1] }, pool: { forge: 2, brewery: 1, mine: 1, armory: 2, barracks: 2, storeroom: 2, shrine: 1, kitchen: 1, trophy: 1, depot: 1 } },
  mine: { name: 'Mine', hint: 'tunnels deeper and deeper into the rock, ore carts and a shaft', theme: 'cave', layout: 'chain', shape: 'cave', doors: 'none', big: 0.85, loops: 0.15, entrance: 'shaft', boss: 'den', bossName: 'What woke in the deep', vault: 'depot', rooms: [6, 10], musts: { mine: [2, 4] }, pool: { mine: 4, depot: 1, collapsed: 2, cavern: 1, storeroom: 1, warden: 1, lavacave: 1 } },
  prison: { name: 'Prison', hint: 'cell blocks in rows along straight passages', theme: 'stone', layout: 'grid', entrance: 'gatehouse', boss: 'warden', bossName: "Warden's office", vault: 'treasury', rooms: [8, 12], musts: { prison: [2, 4], guard: [1, 2] }, pool: { prison: 4, guard: 2, torture: 1, mess: 1, yard: 1, kitchen: 1, storeroom: 1, kennel: 1 } },
  palace: { name: 'Palace or manor', hint: 'built in mirror image: a foyer, a ballroom, bedchambers', theme: 'castle', layout: 'mirror', wide: true, entrance: 'foyer', boss: 'throne', vault: 'treasury', rooms: [8, 12], musts: { bedroom: [1, 2], dining: [1, 1] }, pool: { ballroom: 1, dining: 1, bedroom: 2, study: 1, library: 1, gallery: 1, kitchen: 1, servants: 1, garden: 1, baths: 1, warroom: 1 } },
  royaltomb: { name: 'Royal tomb', hint: 'a pyramid in mirror image: traps, offerings, the king at the heart', theme: 'temple', layout: 'mirror', entrance: 'antechamber', boss: 'burial', bossName: 'Burial chamber of the king', vault: 'offerings', loops: 0.1, rooms: [6, 10], musts: { traphall: [1, 2] }, pool: { traphall: 2, tomb: 2, ossuary: 1, gallery: 1, shrine: 1, offerings: 1, webhall: 1 } },
  tower: { name: "Mage's tower", hint: 'round rooms round a scriptorium: an observatory, laboratories', theme: 'stone', layout: 'hub', hub: 'scriptorium', round: 0.85, entrance: 'entrance', boss: 'observatory', bossName: "The archmage's observatory", vault: 'treasury', rooms: [6, 9], musts: { laboratory: [1, 2], library: [1, 1] }, pool: { library: 2, laboratory: 2, study: 1, menagerie: 1, summoning: 1, bedroom: 1, storeroom: 1, garden: 1 } },
  smugglers: { name: "Smugglers' cove", hint: 'sea caves with a hidden dock, contraband everywhere', theme: 'cave', shape: 'cave', doors: 'none', entrance: 'cavern', boss: 'smuggler', bossName: "The captain's den", vault: 'loot', rooms: [5, 8], musts: { dock: [1, 1] }, pool: { dock: 1, storeroom: 2, sleeping: 1, common: 1, cavern: 2, pool: 1, flooded: 1 } },
  dragon: { name: "Dragon's lair", hint: 'a few huge caverns, bones, lava and the hoard', theme: 'cave', shape: 'cave', doors: 'none', big: 1.5, loops: 0.2, entrance: 'cavern', boss: 'hoardroom', bossName: "The dragon's hoard", vault: 'loot', rooms: [3, 5], musts: { bonefield: [1, 1] }, pool: { bonefield: 2, lavacave: 1, cavern: 2, pool: 1, collapsed: 1 } },
  warren: { name: 'Goblin warren', hint: 'many small holes joined every which way', theme: 'cave', shape: 'cave', doors: 'none', big: 0.7, loops: 0.6, entrance: 'cavern', boss: 'den', bossName: "The chief's hole", vault: 'loot', rooms: [8, 14], musts: { sleeping: [2, 3] }, pool: { sleeping: 3, midden: 2, kennel: 1, kitchen: 1, common: 1, slavepens: 1, cavern: 1, storeroom: 1 } },
  ruins: { name: 'Ancient ruins', hint: 'overgrown courts and fallen rooms, half open to the sky', theme: 'stone', round: 0.2, entrance: 'court', boss: 'temple', bossName: 'The ruined sanctuary', vault: 'treasury', rooms: [6, 10], musts: { collapsed: [2, 3], court: [1, 2] }, pool: { court: 2, collapsed: 3, gallery: 1, shrine: 1, empty: 2, library: 1, garden: 1, webhall: 1 } },
  frost: { name: "Frost giant's hall", hint: 'huge icy halls round a mead hall, kennels and trophies', theme: 'ice', layout: 'hub', hub: 'greathall', wide: true, big: 1.3, entrance: 'entrance', boss: 'throne', bossName: "The jarl's throne", vault: 'treasury', rooms: [5, 8], musts: { frozenhall: [1, 2] }, pool: { frozenhall: 2, kennel: 1, armory: 1, trophy: 1, storeroom: 1, kitchen: 1, barracks: 1 } },
  sunken: { name: 'Sunken temple', hint: 'a flooded temple in mirror image, the altar drowned', theme: 'temple', layout: 'mirror', entrance: 'entrance', boss: 'temple', bossName: 'The drowned altar', vault: 'treasury', rooms: [5, 9], musts: { flooded: [2, 3] }, pool: { flooded: 3, shrine: 2, gallery: 1, tomb: 1, baths: 1, collapsed: 1 } },
  forge: { name: 'Fire forge', hint: 'forges over lava round an elemental forge', theme: 'stone', layout: 'hub', hub: 'elemforge', wide: true, entrance: 'gatehouse', boss: 'throne', bossName: 'Throne of the forge lord', vault: 'treasury', rooms: [6, 9], musts: { lavacave: [1, 2] }, pool: { lavacave: 2, forge: 2, armory: 1, storeroom: 1, barracks: 1, depot: 1 } },
  hive: { name: 'Aberrant colony', hint: 'round chambers, slave pens and a brine pool', theme: 'stone', round: 0.6, entrance: 'entrance', boss: 'broodpool', vault: 'loot', rooms: [6, 9], musts: { slavepens: [1, 2] }, pool: { slavepens: 2, laboratory: 1, study: 1, cavern: 1, library: 1, webhall: 1, storeroom: 1 } },
} satisfies Record<string, Kind>
export type DungeonKind = keyof typeof DUNGEON_KINDS

export interface DungeonOptions {
  seed: number
  /** how many rooms: exactly, or from and to (the seed chooses) */
  rooms: number | [number, number]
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
  required?: RequiredRoom[]
  /** floors and walls from an asset pack, matched to the kind of dungeon (see packLooks.ts); without one the theme's own are drawn */
  look?: MapLook
  /** make the map as big as the rooms need (fitSize) instead of the size given */
  fit?: boolean
}

/** A map size that suits this many rooms of this kind: rooms of a good size to furnish and to fight in, about a quarter of the map, a
 * little wider than high. */
export function fitSize(kind: DungeonKind, rooms: number): { cols: number; rows: number } {
  const k: Kind = DUNGEON_KINDS[kind] ?? DUNGEON_KINDS.classic
  const big = k.big ?? 1
  // rooms about 6.5 cells across times the kind's own bigness (5.5 to 12, caverns a quarter more as they fill less of their box); placeRooms scales its rooms by bigness again, hence the division
  const side = (Math.min(12, Math.max(5.5, 6.5 * big)) * (k.shape === 'cave' ? 1.25 : 1)) / (1.074 * big)
  const area = ((Math.max(1, rooms) * side * side) / 0.26) * (k.wide ? 1.15 : 1) * (k.layout === 'chain' ? 1.4 : k.layout === 'grid' || k.layout === 'mirror' ? 1.12 : 1)
  const h = Math.sqrt(area * 0.75), w = area / h
  const fit = (n: number) => Math.max(16, Math.min(MAX_SIDE, Math.round(n) + 4))
  return { cols: fit(w), rows: fit(h) }
}

export const DEFAULT_CONTENT: Record<ContentGroup, boolean> = { furniture: true, lights: true, treasure: true, faith: true, grim: true, decay: true, traps: true, floors: true }

export function defaultOptions(seed = 1): DungeonOptions {
  return { seed, rooms: 8, kind: 'classic', intensity: 'normal', content: { ...DEFAULT_CONTENT }, libraries: [BUILT_IN_LIBRARY], numbers: 'gm', loops: 0.3, theme: 'stone' }
}

/** A kind of dungeon the GM saved: the kind it is built on and the settings of the Dungeon tab (stored on the server, see routes/dungeonpresets.ts). */
export interface DungeonPreset {
  kind: string
  rooms: [number, number]
  loops: number
  required: { role: string; min: number; max: number }[]
  intensity?: string
  content?: Record<string, boolean>
  fights?: string
  foePreset?: string
}

/** A built-in kind's own settings: its rooms from and to, the rooms of its own, its loops. */
export function kindDefaults(kind: DungeonKind): { rooms: [number, number]; loops: number; required: { role: RoleId; min: number; max: number }[] } {
  const k: Kind = DUNGEON_KINDS[kind]
  return {
    rooms: [...k.rooms],
    loops: k.loops ?? 0.3,
    required: Object.entries(k.musts ?? {}).map(([role, [min, max]]) => ({ role: role as RoleId, min, max })),
  }
}

/** A room the dungeon must have: exactly `count` times, or from `min` to `max` times (the seed chooses). */
export interface RequiredRoom { role: RoleId; count?: number; min?: number; max?: number }

/** The number of rooms and of each room it must have, chosen from their ranges by the seed: the same seed, the same numbers. */
export function resolveCounts(opts: Pick<DungeonOptions, 'seed' | 'rooms' | 'required'>) {
  const pick = rng(opts.seed ^ 0x7a9e5)
  const span = (a: number, b: number) => { const lo = Math.min(a, b), hi = Math.max(a, b); return lo + Math.floor(pick() * (hi - lo + 1)) }
  const rooms = Array.isArray(opts.rooms) ? span(opts.rooms[0], opts.rooms[1]) : opts.rooms
  const required = (opts.required ?? []).map((r) => {
    const lo = r.min ?? r.count ?? 0, hi = r.max ?? r.count ?? lo
    return { role: r.role, count: span(lo, hi) }
  })
  return { rooms, required }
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

type Box = { x: number; y: number; w: number; h: number }
const apart = (a: Box, b: Box) => !(a.x < b.x + b.w + 2 && a.x + a.w + 2 > b.x && a.y < b.y + b.h + 2 && a.y + a.h + 2 > b.y)
/** The usual size of a room for this many on this map. */
const avgSize = (cols: number, rows: number, n: number, big: number) => Math.sqrt((Math.max(1, (cols - 4) * (rows - 4)) * 0.3) / n) * big

/** Rooms that keep two cells apart (so a wall and a corridor fit between), as many as asked for, smaller when they do not fit. Rooms already
 * placed (`pre`) stay where they are. */
function placeRooms(rnd: () => number, cols: number, rows: number, n: number, big = 1, pre: Box[] = []) {
  let best: Box[] = pre.slice()
  for (const scale of [1, 0.85, 0.72, 0.6, 0.5, 0.42, 0.36]) {
    const avg = avgSize(cols, rows, n, big) * scale
    const lo = Math.max(3, Math.round(avg * 0.65)), hi = Math.min(Math.round(16 * Math.max(1, big)), Math.max(lo, Math.round(avg * 1.35)))
    const out: Box[] = pre.slice()
    for (let t = 0; t < n * 120 && out.length < n; t++) {
      const w = lo + Math.floor(rnd() * (hi - lo + 1))
      const h = Math.max(lo, Math.min(hi, Math.round(w * (0.6 + rnd() * 0.8))))
      if (w + 4 > cols || h + 4 > rows) continue
      const b = { x: 2 + Math.floor(rnd() * (cols - w - 3)), y: 2 + Math.floor(rnd() * (rows - h - 3)), w, h }
      if (out.some((o) => !apart(b, o))) continue
      out.push(b)
    }
    if (out.length > best.length) best = out
    if (best.length >= n) break
  }
  return best
}

/** What a layout says beyond its boxes: which room is the way in, which the boss's, the great room of a hub, the corridors it prefers (a
 * tree first, then loops), and rooms that mirror each other. */
interface Plan { boxes: Box[]; entrance?: number; boss?: number; hub?: number; tree?: [number, number][]; loops?: [number, number][]; twin?: Map<number, number> }

/** A great room in the middle and the rest round it. */
function hubPlan(rnd: () => number, cols: number, rows: number, n: number, big: number): Plan {
  const avg = avgSize(cols, rows, n, big)
  const w = Math.max(6, Math.min(cols - 10, Math.round(avg * 1.8))), h = Math.max(5, Math.min(rows - 10, Math.round(w * (0.6 + rnd() * 0.25))))
  if (w + 6 > cols || h + 6 > rows) return { boxes: placeRooms(rnd, cols, rows, n, big) }
  const hub = { x: Math.round((cols - w) / 2 + (rnd() - 0.5) * cols * 0.08), y: Math.round((rows - h) / 2 + (rnd() - 0.5) * rows * 0.08), w, h }
  hub.x = Math.max(2, Math.min(cols - w - 2, hub.x)); hub.y = Math.max(2, Math.min(rows - h - 2, hub.y))
  return { boxes: placeRooms(rnd, cols, rows, n, big * 0.9, [hub]), hub: 0 }
}

/** Rooms one after another like beads on a string, now and then a branch; the first is the way in. */
function chainPlan(rnd: () => number, cols: number, rows: number, n: number, big: number): Plan {
  let best: Plan = { boxes: [] }
  for (const scale of [1, 0.85, 0.72, 0.6, 0.5]) {
    const avg = avgSize(cols, rows, n, big) * scale
    const lo = Math.max(3, Math.round(avg * 0.6)), hi = Math.max(lo, Math.min(14, Math.round(avg * 1.2)))
    const size = () => { const w = lo + Math.floor(rnd() * (hi - lo + 1)); return { w, h: Math.max(lo, Math.min(hi, Math.round(w * (0.6 + rnd() * 0.8)))) } }
    const out: Box[] = [], tree: [number, number][] = []
    // the first room near an edge, the string heading into the map
    const s0 = size()
    const side = Math.floor(rnd() * 4)
    const first = side === 0 ? { x: 2 + Math.floor(rnd() * Math.max(1, cols - s0.w - 4)), y: 2, ...s0 } : side === 2 ? { x: 2 + Math.floor(rnd() * Math.max(1, cols - s0.w - 4)), y: rows - s0.h - 2, ...s0 }
      : side === 3 ? { x: 2, y: 2 + Math.floor(rnd() * Math.max(1, rows - s0.h - 4)), ...s0 } : { x: cols - s0.w - 2, y: 2 + Math.floor(rnd() * Math.max(1, rows - s0.h - 4)), ...s0 }
    if (first.x < 2 || first.y < 2 || first.x + first.w + 2 > cols || first.y + first.h + 2 > rows) continue
    out.push(first)
    let angle = Math.atan2(rows / 2 - (first.y + first.h / 2), cols / 2 - (first.x + first.w / 2))
    let from = 0
    for (let t = 0; t < n * 80 && out.length < n; t++) {
      const prev = out[from], s = size()
      const a = angle + (rnd() - 0.5) * 1.8
      const d = Math.max(prev.w, prev.h) / 2 + Math.max(s.w, s.h) / 2 + 2 + rnd() * 3
      const cx = prev.x + prev.w / 2 + Math.cos(a) * d, cy = prev.y + prev.h / 2 + Math.sin(a) * d
      const b = { x: Math.round(cx - s.w / 2), y: Math.round(cy - s.h / 2), ...s }
      const ok = b.x >= 2 && b.y >= 2 && b.x + b.w + 2 <= cols && b.y + b.h + 2 <= rows && out.every((o) => apart(b, o))
      if (ok) { out.push(b); tree.push([from, out.length - 1]); from = out.length - 1; angle = a; continue }
      // stuck: turn, and after a while go on from an earlier room (a branch)
      if (t % 8 === 7) { angle += Math.PI / 2 * (rnd() < 0.5 ? 1 : -1); if (rnd() < 0.5) from = Math.floor(rnd() * out.length) }
    }
    // the boss at the far end of the string: the room the most rooms deep
    const depth = [0]
    for (const [a, b] of tree) depth[b] = depth[a] + 1
    const far = depth.reduce((m, d, i) => (d >= depth[m] ? i : m), 0)
    if (out.length > best.boxes.length) best = { boxes: out, tree, entrance: 0, boss: far > 0 ? far : undefined }
    if (best.boxes.length >= n) break
  }
  // rooms that did not fit on the string go anywhere they fit
  if (best.boxes.length < n) best.boxes = placeRooms(rnd, cols, rows, n, big, best.boxes)
  return best
}

/** Rooms in rows and columns, one to a block, joined along straight passages. */
function gridPlan(rnd: () => number, cols: number, rows: number, n: number, big: number): Plan {
  for (let s = Math.max(7, Math.round(avgSize(cols, rows, n, big) + 3)); s >= 6; s--) {
    const gx = Math.floor((cols - 2) / s), gy = Math.floor((rows - 2) / s)
    if (gx * gy < n) continue
    const ox = Math.floor((cols - gx * s) / 2), oy = Math.floor((rows - gy * s) / 2)
    // a blob of blocks grown from one, so every block has a neighbour
    const start = Math.floor(rnd() * gx * gy), chosen = [start], seen = new Set([start])
    const tree: [number, number][] = []
    const near = (k: number) => { const x = k % gx, y = Math.floor(k / gx); return [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].filter(([a, b]) => a >= 0 && b >= 0 && a < gx && b < gy).map(([a, b]) => b * gx + a) }
    while (chosen.length < n) {
      const edge: [number, number][] = []
      for (const k of chosen) for (const m of near(k)) if (!seen.has(m)) edge.push([k, m])
      if (!edge.length) break
      const [k, m] = edge[Math.floor(rnd() * edge.length)]
      seen.add(m); chosen.push(m); tree.push([chosen.indexOf(k), chosen.length - 1])
    }
    if (chosen.length < n) continue
    // every room a little smaller than its block and in its middle, so the passages between them run straight
    const inner = s - 3
    const boxes = chosen.map((k) => {
      const w = Math.max(3, inner - Math.floor(rnd() * 3)), h = Math.max(3, inner - Math.floor(rnd() * 3))
      const bx = ox + (k % gx) * s, by = oy + Math.floor(k / gx) * s
      return { x: bx + 1 + Math.floor((s - 2 - w) / 2), y: by + 1 + Math.floor((s - 2 - h) / 2), w, h }
    })
    if (boxes.some((b) => b.x < 2 || b.y < 2 || b.x + b.w + 2 > cols || b.y + b.h + 2 > rows)) continue
    const loops: [number, number][] = []
    for (let i = 0; i < chosen.length; i++) for (const m of near(chosen[i])) { const j = chosen.indexOf(m); if (j > i && !tree.some(([a, b]) => (a === i && b === j) || (a === j && b === i))) loops.push([i, j]) }
    return { boxes, tree, loops }
  }
  return { boxes: placeRooms(rnd, cols, rows, n, big) }
}

/** Rooms mirrored either side of a middle line: the way in at the bottom of the line, the boss's room at its top, pairs either side. */
function mirrorPlan(rnd: () => number, cols: number, rows: number, n: number, big: number): Plan {
  const axisCount = n >= 3 ? (n % 2 ? 3 : 2) : n
  const pairs = (n - axisCount) / 2
  for (const scale of [1, 0.85, 0.72, 0.6, 0.5, 0.42]) {
    const avg = avgSize(cols, rows, n, big) * scale
    const lo = Math.max(3, Math.round(avg * 0.65)), hi = Math.max(lo, Math.min(16, Math.round(avg * 1.3)))
    // the middle line, from the bottom: the way in, (a middle room,) the boss's room; each as wide as keeps it centred exactly
    const centred = (w: number) => (cols - w) % 2 ? w + 1 : w
    const axis: Box[] = []
    const heights = Array.from({ length: axisCount }, (_, i) => (i === axisCount - 1 ? Math.min(hi + 2, Math.round(hi * 1.15)) : lo + Math.floor(rnd() * (hi - lo + 1))))
    const total = heights.reduce((a, b) => a + b, 0) + (axisCount - 1) * 3
    if (total + 4 > rows) continue
    let y = rows - 2 - Math.floor((rows - 4 - total) * (0.15 + rnd() * 0.2)) // a little up from the bottom
    for (let i = 0; i < axisCount; i++) {
      const h = heights[i], w = Math.min(cols - 8, centred(i === axisCount - 1 ? Math.round(hi * 1.3) : lo + Math.floor(rnd() * (hi - lo + 1))))
      y -= h
      axis.push({ x: (cols - w) / 2, y, w, h })
      y -= 3
    }
    if (axis.some((b) => b.y < 2 || b.w < 3 || !Number.isInteger(b.x))) continue
    // pairs on the left, mirrored to the right, never touching their twin or the middle line's rooms
    const boxes: Box[] = [...axis], twin = new Map<number, number>()
    for (let t = 0; t < pairs * 150 && (boxes.length - axisCount) / 2 < pairs; t++) {
      const w = lo + Math.floor(rnd() * (hi - lo + 1)), h = Math.max(lo, Math.min(hi, Math.round(w * (0.6 + rnd() * 0.8))))
      const x = 2 + Math.floor(rnd() * Math.max(1, cols / 2 - w - 3)), yy = 2 + Math.floor(rnd() * Math.max(1, rows - h - 3))
      const b = { x, y: yy, w, h }, m = { x: cols - x - w, y: yy, w, h }
      if (2 * x + 2 * w + 2 > cols || yy + h + 2 > rows || !apart(b, m) || boxes.some((o) => !apart(b, o) || !apart(m, o))) continue
      boxes.push(b, m); twin.set(boxes.length - 2, boxes.length - 1); twin.set(boxes.length - 1, boxes.length - 2)
    }
    if ((boxes.length - axisCount) / 2 < pairs) continue
    // the middle line is walked straight up
    const tree: [number, number][] = axis.slice(1).map((_, i) => [i, i + 1])
    return { boxes, entrance: 0, boss: axisCount - 1, tree, twin }
  }
  return { boxes: placeRooms(rnd, cols, rows, n, big) }
}

type RoomShape = 'rect' | 'round' | 'cave' | 'chamfer' | 'notch' | 'cross'

/** The cells of a room, inside its box: a rectangle, an ellipse, a rectangle with its corners cut off, an L, a cross, or for caves an uneven
 * cavern grown the way rock erodes (a few rounds of "a cell is open when most of its neighbours are"). */
function roomCells(rnd: () => number, r: { x: number; y: number; w: number; h: number }, shape: RoomShape, cols: number) {
  const inEllipse = (x: number, y: number, k: number) => ((x + 0.5 - (r.x + r.w / 2)) / ((r.w / 2) * k)) ** 2 + ((y + 0.5 - (r.y + r.h / 2)) / ((r.h / 2) * k)) ** 2 <= 1.0001
  const out: number[] = []
  if (shape === 'cave') {
    const { w, h } = r
    let on = new Uint8Array(w * h)
    // an outline that bulges and pinches: its reach in each direction from a few random waves
    const waves = Array.from({ length: 3 }, (_, k) => ({ f: k + 2, ph: rnd() * Math.PI * 2, a: 0.08 + rnd() * 0.1 }))
    const reach = (t: number) => 0.86 + waves.reduce((s, v) => s + Math.sin(t * v.f + v.ph) * v.a, 0)
    // a small cavern would be worn away to nothing: its middle is kept whole further out
    const core = Math.min(w, h) < 7 ? 0.85 : 0.6
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w / 2) / (w / 2), dy = (y + 0.5 - h / 2) / (h / 2), d = Math.hypot(dx, dy) / Math.min(1.08, Math.max(0.6, reach(Math.atan2(dy, dx))))
      on[y * w + x] = d <= 1 && (d < core || rnd() < 0.7) ? 1 : 0
    }
    for (let k = 0; k < 3; k++) {
      const next = new Uint8Array(w * h)
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let n = 0
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && x + dx >= 0 && y + dy >= 0 && x + dx < w && y + dy < h) n += on[(y + dy) * w + x + dx]
        next[y * w + x] = n >= 5 || (on[y * w + x] && n >= 3) ? 1 : 0
      }
      on = next
    }
    // the biggest open part, so the cavern is one piece
    const seen = new Uint8Array(w * h)
    let best: number[] = []
    for (let s = 0; s < w * h; s++) {
      if (!on[s] || seen[s]) continue
      const part = [s], q = [s]
      seen[s] = 1
      while (q.length) {
        const c = q.pop()!, x = c % w, y = Math.floor(c / w)
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
          const n = ny * w + nx
          if (nx >= 0 && ny >= 0 && nx < w && ny < h && on[n] && !seen[n]) { seen[n] = 1; part.push(n); q.push(n) }
        }
      }
      if (part.length > best.length) best = part
    }
    if (best.length >= w * h * 0.35) return best.map((c) => (r.y + Math.floor(c / w)) * cols + r.x + (c % w)).sort((a, b) => a - b)
    shape = 'round'
  }
  const cut = Math.max(1, Math.round(Math.min(r.w, r.h) * 0.22))
  // an L: one corner taken away, a third to a half of each side
  const corner = Math.floor(rnd() * 4), nw = Math.round(r.w * (0.35 + rnd() * 0.15)), nh = Math.round(r.h * (0.35 + rnd() * 0.15))
  const arm = { w: Math.max(1, Math.round(r.w * 0.28)), h: Math.max(1, Math.round(r.h * 0.28)) }
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
    const ex = Math.min(x - r.x, r.x + r.w - 1 - x), ey = Math.min(y - r.y, r.y + r.h - 1 - y)
    const right = x - r.x >= r.w - nw, bottom = y - r.y >= r.h - nh, left = x - r.x < nw, top = y - r.y < nh
    const on = shape === 'round' ? inEllipse(x, y, 1)
      : shape === 'chamfer' ? ex + ey >= cut
      : shape === 'cross' ? ex >= arm.w || ey >= arm.h
      : shape === 'notch' ? !([top && left, top && right, bottom && right, bottom && left][corner])
      : true
    if (on) out.push(y * cols + x)
  }
  return out
}

/** The stretch of floor a room's label goes on: the longest run of cells on its top row, or the row below when that is much longer. */
function labelRun(cells: number[], cols: number): { y: number; x0: number; x1: number } {
  const longest = (y: number) => {
    const xs = cells.filter((c) => Math.floor(c / cols) === y).map((c) => c % cols).sort((a, b) => a - b)
    let best = { y, x0: xs[0] ?? 0, x1: xs[0] ?? 0 }, s = xs[0]
    for (let k = 1; k <= xs.length; k++) {
      if (k < xs.length && xs[k] === xs[k - 1] + 1) continue
      if (xs[k - 1] - s > best.x1 - best.x0) best = { y, x0: s, x1: xs[k - 1] }
      s = xs[k]
    }
    return best
  }
  const top = Math.floor(Math.min(...cells) / cols)
  const a = longest(top), b = longest(top + 1)
  return b.x1 - b.x0 >= (a.x1 - a.x0 + 1) * 2 ? b : a
}

/** Whether two labels would be drawn over each other (about 0.55 of the size a letter, as dungeonFoes.ts reckons too). */
export function labelsOverlap(a: Pick<DocLabel, 'x' | 'y' | 'text' | 'size'>, b: Pick<DocLabel, 'x' | 'y' | 'text' | 'size'>) {
  const w = (l: typeof a) => (l.text.length * l.size * 0.55) / 2
  return Math.abs(a.x - b.x) < w(a) + w(b) + 0.2 && Math.abs(a.y - b.y) < (a.size + b.size) / 2 + 0.15
}

/** Ways of placing that fill a room by its size; the rest (a throne at the far wall, candles either side of it) are one of a kind. */
const SPREAD = new Set<string>(['wall', 'free', 'cluster', 'rows', 'around'])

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
  const counts = resolveCounts(opts)
  const theme = THEMES[opts.theme]?.outdoor || !THEMES[opts.theme] ? kind.theme : opts.theme
  const notes: string[] = []
  // rooms asked for by kind: the entrance, the boss's room, the vault and the great room of a hub count towards them
  const required = new Map<RoleId, number>()
  for (const r of counts.required) if (r.role in ROLES && r.count >= 0) required.set(r.role, Math.min(20, (required.get(r.role) ?? 0) + Math.round(r.count)))
  const fixedRoles = [kind.entrance, kind.boss, kind.vault, ...(kind.layout === 'hub' && kind.hub ? [kind.hub] : [])]
  const fixedRooms = [kind.entrance, kind.boss, ...[kind.vault, ...(kind.layout === 'hub' && kind.hub ? [kind.hub] : [])].filter((r) => required.get(r) !== 0)].length
  const extra = [...required].reduce((s, [r, c]) => s + Math.max(0, c - fixedRoles.filter((f) => f === r).length), 0)
  const asked = Math.max(1, Math.min(40, Math.round(counts.rooms)))
  const want = Math.min(40, extra ? Math.max(asked, fixedRooms + extra) : asked)
  // more than the seed chose but within what the GM allowed is no news; beyond it, it is
  const most = Math.max(...(Array.isArray(opts.rooms) ? opts.rooms : [opts.rooms]).map((v) => Math.round(v)))
  if (want > most) notes.push(`${want} rooms instead of ${most}, to fit the rooms it must have.`)
  if (opts.fit) ({ cols, rows } = fitSize(opts.kind, want))
  const N = cols * rows
  const mir = (c: number) => Math.floor(c / cols) * cols + (cols - 1 - (c % cols))
  const cave = kind.shape === 'cave' || THEMES[theme].rough

  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= cols || y >= rows ? -1 : y * cols + x)
  const border = (c: number) => { const x = c % cols, y = Math.floor(c / cols); return x <= 0 || y <= 0 || x >= cols - 1 || y >= rows - 1 }
  // a layout, tried again from the same seed when a room did not fit or could not be reached
  const attempt = (k: number) => {
    const rnd = rng(opts.seed + k * 0x9e3779b9)
    // rooms, laid out the kind's way; twins of a mirrored layout take the same shape
    const big = kind.big ?? 1
    const plan: Plan = kind.layout === 'hub' ? hubPlan(rnd, cols, rows, want, big) : kind.layout === 'chain' ? chainPlan(rnd, cols, rows, want, big)
      : kind.layout === 'grid' ? gridPlan(rnd, cols, rows, want, big) : kind.layout === 'mirror' ? mirrorPlan(rnd, cols, rows, want, big) : { boxes: placeRooms(rnd, cols, rows, want, big) }
    const boxes = plan.boxes
    const roundChance = kind.round ?? 0.1
    // a mirrored layout is mirrored cell for cell: twins, the rooms on the middle line, the corridors and the doors
    const mirrored = !!plan.twin
    const shapeOf = (b: Box, i: number): RoomShape => {
      if (cave) return 'cave'
      const m = Math.min(b.w, b.h)
      if (m >= 5 && rnd() < roundChance) return 'round'
      // the great room of a hub stays whole; an L on the middle line would not be mirrored
      if (i === plan.hub) return 'rect'
      const t = rnd()
      if (m >= 6 && t < 0.16) return 'chamfer'
      if (m >= 8 && t < 0.24) return 'cross'
      if (m >= 6 && t < 0.36 && kind.layout !== 'grid' && !(mirrored && !plan.twin!.has(i))) return 'notch'
      return 'rect'
    }
    const rooms: LRoom[] = []
    boxes.forEach((b, i) => {
      const t = plan.twin?.get(i)
      let cells: number[]
      if (t !== undefined && t < i) cells = rooms[t].cells.map(mir).sort((p, q) => p - q)
      else {
        cells = roomCells(rnd, b, shapeOf(b, i), cols)
        if (cells.length < 6) cells = roomCells(rnd, b, 'rect', cols)
        if (mirrored && t === undefined) cells = [...new Set([...cells, ...cells.map(mir)])].sort((p, q) => p - q)
      }
      const cx = cells.reduce((s, c) => s + (c % cols) + 0.5, 0) / cells.length, cy = cells.reduce((s, c) => s + Math.floor(c / cols) + 0.5, 0) / cells.length
      rooms.push({ ...b, cells, cx, cy })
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

    // which rooms to join: the layout's own corridors first (a string, the blocks of a grid, the middle line), then the shortest tree (to a
    // hub before anything else), and a few more for loops
    const dist = (a: LRoom, b: LRoom) => Math.hypot(a.cx - b.cx, a.cy - b.cy)
    // in a mirrored layout only the left half and the middle line are joined; the right half is their mirror image
    const canon = rooms.map((_, i) => !mirrored || !plan.twin!.has(i) || boxes[i].x < boxes[plan.twin!.get(i)!].x)
    const ids0 = rooms.map((_, i) => i).filter((i) => canon[i])
    const edges: [number, number, boolean][] = []
    if (ids0.length > 1) {
      const set = rooms.map((_, i) => i)
      const top = (i: number): number => (set[i] === i ? i : (set[i] = top(set[i])))
      const add = (a: number, b: number) => { if (a < rooms.length && b < rooms.length && canon[a] && canon[b] && top(a) !== top(b)) { set[top(a)] = top(b); edges.push([a, b, false]) } }
      for (const [a, b] of plan.tree ?? []) add(a, b)
      const weight = (a: number, b: number) => dist(rooms[a], rooms[b]) * (plan.hub !== undefined && (a === plan.hub || b === plan.hub) ? 0.6 : 1)
      const pairs: [number, number, number][] = []
      for (const a of ids0) for (const b of ids0) if (a < b) pairs.push([a, b, weight(a, b)])
      pairs.sort((p, q) => p[2] - q[2])
      for (const [a, b] of pairs) add(a, b)
      const has = (a: number, b: number) => edges.some(([p, q]) => (p === a && q === b) || (p === b && q === a))
      let extra = 0
      const cap = Math.ceil(ids0.length * opts.loops * 0.7)
      if (plan.loops) {
        for (const [a, b] of plan.loops) if (a < rooms.length && b < rooms.length && canon[a] && canon[b] && !has(a, b) && rnd() < opts.loops * 0.6 && extra < cap) { edges.push([a, b, true]); extra++ }
      } else for (const a of ids0) {
        const near = ids0.filter((b) => b !== a).sort((p, q) => dist(rooms[a], rooms[p]) - dist(rooms[a], rooms[q])).slice(0, 3)
        for (const b of near) if (!has(a, b) && rnd() < opts.loops * 0.6 && extra < cap) { edges.push([a, b, true]); extra++ }
      }
    }

    // corridors, found one by one so they share their way where they can. Caves follow a smooth noise, so their tunnels wind.
    const corridor = new Uint8Array(N)
    const noise = new Float32Array(N).map(() => rnd() * 0.35)
    if (cave) {
      const gw = Math.ceil(cols / 5) + 2, coarse = Float32Array.from({ length: gw * (Math.ceil(rows / 5) + 2) }, () => rnd())
      for (let c = 0; c < N; c++) {
        const fx = (c % cols) / 5, fy = Math.floor(c / cols) / 5, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy
        const v = (a: number, b: number) => coarse[b * gw + a]
        const top = v(ix, iy) * (1 - tx) + v(ix + 1, iy) * tx, bottom = v(ix, iy + 1) * (1 - tx) + v(ix + 1, iy + 1) * tx
        noise[c] += (top * (1 - ty) + bottom * ty) * 2.4
      }
    }
    const turnCost = cave ? 0.5 : 2
    // the right half is never walked in a mirrored layout: the middle column (of an odd width) is the last
    const lastX = mirrored ? Math.floor((cols - 1) / 2) : cols - 1
    const usedMouth = new Map<number, number>() // mouth cell -> room
    const route = (a: number, b: number): number[] | null => {
      // between two rooms on the middle line the passage keeps to the middle, so with its mirror image it is one passage two cells wide
      const pull = mirrored && !plan.twin!.has(a) && !plan.twin!.has(b) ? (c: number) => (lastX - (c % cols)) * 1.5 : () => 0
      const S = N * 5, g = new Float32Array(S).fill(Infinity), prev = new Int32Array(S).fill(-1), heap = new Heap()
      const goal = new Uint8Array(N)
      let gx = 0, gy = 0, gn = 0
      for (let c = 0; c < N; c++) if (rim[c] === b && mouthDir[c] >= 0 && c % cols <= lastX) { goal[c] = 1; gx += c % cols; gy += Math.floor(c / cols); gn++ }
      if (!gn) return null
      gx /= gn; gy /= gn
      const h = (c: number) => (Math.abs((c % cols) - gx) + Math.abs(Math.floor(c / cols) - gy)) * 0.35
      for (let c = 0; c < N; c++) if (rim[c] === a && mouthDir[c] >= 0 && c % cols <= lastX) { const s = c * 5 + 4; g[s] = mouthCost[c] + (usedMouth.has(c) ? -1 : 0) + 2 + pull(c); heap.push(s, g[s] + h(c)) }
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
          if (n < 0 || border(n) || roomAt[n] >= 0 || n % cols > lastX) continue
          if (rim[n] !== -1) {
            // into the other room's mouth, and only walking straight in
            if (!(goal[n] && mouthDir[n] === d)) continue
          }
          let cost = 1 + noise[n] + (came !== 4 && came !== d ? turnCost : 0)
          if (corridor[n]) cost -= 0.6
          else for (let e = 0; e < 4; e++) { const m = at(x + DX[e] + DX[d], y + DY[e] + DY[d]); if (m >= 0 && corridor[m] && m !== c) { cost += 2.5; break } }
          cost += pull(n)
          if (goal[n]) cost += mouthCost[n] + (usedMouth.has(n) ? -1 : 0)
          const ns = n * 5 + d, ng = g[s] + Math.max(0.2, cost)
          if (ng < g[ns]) { g[ns] = ng; prev[ns] = s; heap.push(ns, ng + h(n)) }
        }
      }
      return null
    }

    const parent = rooms.map((_, i) => i)
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
    const links: { a: number; b: number; loop: boolean; path: number[]; mirror?: boolean }[] = []
    const lay = (a: number, b: number, loop: boolean, p: number[], mirror?: boolean) => {
      for (const c of p) corridor[c] = 1
      usedMouth.set(p[0], a); usedMouth.set(p[p.length - 1], b)
      links.push({ a, b, loop, path: p, mirror })
      parent[find(a)] = find(b)
    }
    const twinOf = (i: number) => plan.twin?.get(i) ?? i
    const join = (a: number, b: number, loop: boolean) => {
      const p = route(a, b)
      if (!p) return false
      lay(a, b, loop, p)
      if (mirrored) { const q = p.map(mir); if (q.some((c, k) => c !== p[k])) lay(twinOf(a), twinOf(b), loop, q, true) }
      return true
    }
    for (const [a, b, loop] of edges) if (!loop) join(a, b, false)
    // anything left apart is joined to its nearest room that is not
    for (let pass = 0; pass < rooms.length; pass++) {
      const groups = new Set(ids0.map((i) => find(i)))
      if (groups.size <= 1) break
      const pairs: [number, number, number][] = []
      for (const a of ids0) for (const b of ids0) if (a < b && find(a) !== find(b)) pairs.push([a, b, dist(rooms[a], rooms[b])])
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

    // passages are widened only where nothing else is: not into a room, its ring or the map's edge
    const free = (n: number) => n >= 0 && !border(n) && roomAt[n] < 0 && rim[n] === -1 && n % cols <= lastX
    const onPath = new Uint8Array(N)
    for (const l of links) if (keep[l.a]) for (const c of l.path) onPath[c] = 1
    const near4 = (c: number) => { const x = c % cols, y = Math.floor(c / cols); let k = 0; for (let d = 0; d < 4; d++) { const n = at(x + DX[d], y + DY[d]); if (n >= 0 && corridor[n]) k++ } return k }
    const near8 = (c: number) => { const x = c % cols, y = Math.floor(c / cols); let k = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const n = at(x + dx, y + dy); if ((dx || dy) && n >= 0 && corridor[n]) k++ } return k }
    const grown = links.filter((l) => keep[l.a] && !l.mirror)
    // caves: tunnels of uneven width, here and there opening out, then worn smooth
    if (cave) {
      for (const l of grown) {
        const p = l.path.slice(2, -2)
        // stretches two cells wide, to one side or the other, and now and then a little chamber
        let side = Math.floor(rnd() * 2), left = 0
        for (let k = 0; k < p.length; k++) {
          const c = p[k], x = c % cols, y = Math.floor(c / cols)
          if (left <= 0 && rnd() < 0.18) { left = 2 + Math.floor(rnd() * 5); side = Math.floor(rnd() * 2) }
          if (left-- > 0) {
            const o = p[k + 1] ?? p[k - 1] ?? c, across = o % cols !== x
            const n = across ? at(x, y + (side ? 1 : -1)) : at(x + (side ? 1 : -1), y)
            if (free(n)) corridor[n] = 1
          }
          if (rnd() < 0.05) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const n = at(x + dx, y + dy); if (free(n)) corridor[n] = 1 }
        }
      }
      for (let k = 0; k < 2; k++) for (let c = 0; c < N; c++) if (!corridor[c] && free(c) && near8(c) >= 5) corridor[c] = 1
    }
    // wide passages: two cells wide all along, each straight run widened to the same side and the corners filled
    if (kind.wide && !cave) for (const l of grown) {
      const p = l.path
      for (let k = 1; k < p.length - 1; k++) {
        const c = p[k], x = c % cols, y = Math.floor(c / cols)
        const across = p[k - 1] % cols !== x || p[k + 1] % cols !== x, along = Math.floor(p[k - 1] / cols) !== y || Math.floor(p[k + 1] / cols) !== y
        const add = [...(across ? [at(x, y + 1)] : []), ...(along ? [at(x + 1, y)] : []), ...(across && along ? [at(x + 1, y + 1)] : [])]
        for (const n of add) if (free(n)) corridor[n] = 1
      }
    }
    if (cave || kind.wide) {
      // fill the notches, then take away the stubs left where a passage could not be widened
      for (let k = 0; k < 2; k++) for (let c = 0; c < N; c++) if (!corridor[c] && free(c) && near4(c) >= 3) corridor[c] = 1
      if (!cave) for (let k = 0; k < 2; k++) for (let c = 0; c < N; c++) if (corridor[c] && !onPath[c] && near4(c) <= 1) corridor[c] = 0
    }
    if (mirrored) for (let c = 0; c < N; c++) if (corridor[c] && c % cols <= lastX) corridor[mir(c)] = 1
    return { rnd, rooms, roomAt, mouthDir, corridor, links, keep, live, dist, plan }
  }
  let lay = attempt(0)
  for (let k = 1; k < 8 && lay.live.length < want; k++) { const t = attempt(k); if (t.live.length > lay.live.length) lay = t }
  const { rnd, rooms, roomAt, mouthDir, corridor, links, keep, live, dist, plan } = lay
  const hint = (i?: number) => (i !== undefined && keep[i] ? i : undefined)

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
  const entrance = hint(plan.entrance) ?? ids.slice().sort((a, b) => edgeDist(rooms[a]) - edgeDist(rooms[b]) || (adj.get(a)!.size - adj.get(b)!.size))[0]
  role.set(entrance, kind.entrance)
  // the great room of a hub
  const hubRoom = kind.layout === 'hub' && kind.hub ? hint(plan.hub) : undefined
  if (hubRoom !== undefined && hubRoom !== entrance && kind.hub && required.get(kind.hub) !== 0) role.set(hubRoom, kind.hub)
  const fromEntrance = bfs(entrance)
  const sizes = ids.map((i) => rooms[i].cells.length).sort((a, b) => a - b), median = sizes[Math.floor(sizes.length / 2)] ?? 0
  // the boss is deep in and has room to fight in: far from the entrance, and big
  const bossScore = (i: number) => fromEntrance.get(i)! + (rooms[i].cells.length / Math.max(1, median)) * 2.5
  const planned = hint(plan.boss)
  const bossPick = planned !== undefined && !role.has(planned) ? planned : ids.filter((i) => !role.has(i)).sort((a, b) => bossScore(b) - bossScore(a))[0]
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
    // a mirrored room is what its twin is, when that is a room by chance
    const tw = plan.twin?.get(i), tr = tw !== undefined ? role.get(tw) : undefined
    if (tr && !required.has(tr) && !fixedRoles.includes(tr) && area >= ((ROLES[tr] as Role).minArea ?? 0)) { role.set(i, tr); continue }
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
  let openings: DocOpening[] = []
  const doorRnd = rng(opts.seed ^ 0x5eed)
  // a mirrored doorway is the same kind as its twin (null: an open doorway)
  const kindAt = new Map<number, OpeningKind | null>()
  for (const { i } of live) for (const d of doorsOf.get(i) ?? []) {
    if (kind.doors === 'none') continue
    const ro = ROLES[role.get(i)!] as Role
    const key = plan.twin ? Math.min(d.cell, mir(d.cell)) : d.cell
    if (!kindAt.has(key)) {
      const k: OpeningKind = d.loop && doorRnd() < 0.5 ? 'secret' : ro.door ?? (doorRnd() < 0.8 ? 'door' : 'arch')
      kindAt.set(key, k === 'arch' && doorRnd() < 0.5 ? null : k)
    }
    const k = kindAt.get(key)
    if (!k) continue
    const x = d.cell % cols, y = Math.floor(d.cell / cols)
    // the edge between the mouth and the room cell it opens into
    const o = d.dir === 0 ? { x, y, side: 'n' as const } : d.dir === 2 ? { x, y: y + 1, side: 'n' as const } : d.dir === 3 ? { x, y, side: 'w' as const } : { x: x + 1, y, side: 'w' as const }
    openings.push({ id: newId(), ...o, len: 1, kind: k })
  }
  // two doorways side by side (a passage two cells wide on the middle line) are one double door
  openings.sort((a, b) => (a.side === b.side ? (a.side === 'n' ? a.y - b.y || a.x - b.x : a.x - b.x || a.y - b.y) : a.side < b.side ? -1 : 1))
  openings = openings.reduce<DocOpening[]>((out, o) => {
    const p = out[out.length - 1]
    if (p && p.len === 1 && p.side === o.side && p.kind === o.kind && (o.side === 'n' ? p.y === o.y && p.x + 1 === o.x : p.x === o.x && p.y + 1 === o.y)) p.len = 2
    else out.push(o)
    return out
  }, [])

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
    // what fits this room: a centrepiece leaves room to walk round it, a thing by the wall fits along it
    const fitsRoom = (a: MapAsset, place: string) => {
      const m = place === 'centre' || place === 'rows' ? 2 : 0.5
      return Math.max(a.w, a.h) <= Math.max(r.w, r.h) - m && Math.min(a.w, a.h) <= Math.min(r.w, r.h) - m
    }
    // the room is furnished a few times over, and the one where most of what it asked for found a place is kept
    const furnish = (k: number) => {
      const A = rng(((opts.seed * 31 + i * 7919) ^ 0xd2e55) + k * 0x3c6ef372)
      const f = new Furnisher(shape, A, !!ro.formal)
      // one look per kind of thing in a room: all its chairs alike
      const chosen = new Map<DressFn, MapAsset>()
      const lacks: string[] = []
      let score = 0
      // the pictures to try for a thing: from packs before the plain drawings when both are chosen, those that fit the room first
      const candidates = (list: MapAsset[], place: string) => {
        const pics = list.filter((a) => a.kind === 'image')
        const pool = shuffle(pics.length && A() < 0.85 ? pics : list, A)
        return [...pool.filter((a) => fitsRoom(a, place)), ...pool.filter((a) => !fitsRoom(a, place)).sort((p, q) => p.w * p.h - q.w * q.h)].slice(0, 4)
      }
      if (intensity === 'bare') return { f, lacks, score }
      let budget = Math.max(2, Math.round(r.cells.length * cap))
      // a big room has more along its walls and on its floor than a small one of the same kind (its centrepiece stays one)
      const roomy = Math.min(3, Math.max(1, r.cells.length / 30))
      for (const step of ro.steps) {
        if (!groupOn(step.fn)) continue
        if (step.chance !== undefined && A() > step.chance * (intensity === 'lavish' ? 1.6 : 1)) continue
        let want = Math.round((step.n[0] + A() * (step.n[1] - step.n[0])) * mult * (SPREAD.has(step.place) ? roomy : 1))
        if (intensity === 'lavish' && step.n[0] === 0 && step.n[1] > 0 && A() < 0.5) want = Math.max(want, 1)
        if (intensity === 'sparse' && !step.need && A() < 0.35) want = 0
        if (step.need) want = Math.max(1, want)
        if (!step.need) want = Math.min(want, budget)
        if (want <= 0) continue
        let fn = step.fn
        if (!byFn.get(fn)?.length && step.alt && groupOn(step.alt)) fn = step.alt
        const list = byFn.get(fn)
        if (!list?.length) { lacks.push(FUNCTIONS[step.fn].name); if (step.need) score -= 6; continue }
        // a thing that does not fit is tried smaller
        let placed = 0, used: MapAsset | null = null
        for (const a of chosen.has(fn) ? [chosen.get(fn)!] : candidates(list, step.place)) {
          placed = f.place({ ...step, fn }, a, want)
          if (placed) { used = a; break }
        }
        if (!used) { if (step.need) score -= 6; continue }
        chosen.set(fn, used)
        score += Math.min(placed, want) + (step.need ? 4 : 0)
        if (FUNCTIONS[fn].group !== 'structure' && !['floor', 'top'].includes(used.layer ?? 'object')) budget -= placed
      }
      return { f, lacks, score }
    }
    let best = furnish(0)
    if (intensity !== 'bare') for (let k = 1; k < 3; k++) { const t = furnish(k); if (t.score > best.score) best = t }
    const f = best.f
    for (const l of best.lacks) missing.add(l)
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
      // a lava flow across the room, from one spot to another
      if (ro.terrain === 'lava') {
        const a = anywhere(), b = anywhere(), steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2) + 1
        for (let k = 0; k <= steps; k++) blob(a.x + ((b.x - a.x) * k) / steps, a.y + ((b.y - a.y) * k) / steps, 0.7, 'l')
      }
      if (ro.terrain === 'pit') blob(r.cx, r.cy, Math.max(0.8, Math.min(r.w, r.h) * 0.2), 'p')
      if (ro.terrain === 'web') for (let k = 0; k < 2 + Math.floor(R() * 3); k++) { const p = anywhere(); blob(p.x, p.y, 0.8 + R() * 0.7, 'x') }
      if (ro.terrain === 'ice') for (let k = 0; k < 2 + Math.floor(R() * 2); k++) { const p = anywhere(); blob(p.x, p.y, 1 + R(), 'i') }
      if (ro.terrain === 'brush') for (let k = 0; k < 3 + Math.floor(R() * 3); k++) { const p = anywhere(); blob(p.x, p.y, 0.8 + R() * 0.8, 'b') }
      if (ro.terrain === 'flooded') { for (const c of r.cells) paint(c, 'w'); if (Math.min(r.w, r.h) >= 6) blob(r.cx, r.cy, Math.min(r.w, r.h) * 0.22, 'W') }
    }
    // the room's number
    const name = i === bossPick && kind.bossName ? kind.bossName : ro.name
    if (opts.numbers !== 'none') {
      // on the room's top row, over its longest stretch of floor (the top row of a round or cut room can be one or two cells)
      const run = labelRun(r.cells, cols)
      const text = `${n} ${name}`
      labels.push(opts.numbers === 'gm'
        ? { id: newId(), x: Math.round(((run.x0 + run.x1 + 1) / 2) * 10) / 10, y: run.y + 0.5, text, size: 0.42, gm: true }
        : { id: newId(), x: run.x0 + 0.55, y: run.y + 0.5, text: String(n), size: 0.9, gm: false })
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
      // never over another label: a room's name or another trap
      let placed = 0
      for (const c of shuffle(cells.filter((c) => !used.has(c)), C)) {
        if (placed >= k) break
        const l = { id: newId(), x: (c % cols) + 0.5, y: Math.floor(c / cols) + 0.5, text: TRAPS[Math.floor(C() * TRAPS.length)], size: 0.32, gm: true }
        if (labels.some((o) => labelsOverlap(o, l))) continue
        labels.push(l); placed++
      }
      // the vault's chest, on the lowest free row of the vault
      const vault = summary.find((s) => s.role === kind.vault)
      if (vault) {
        const text = 'Trap: on the best chest', x = vault.x + vault.w / 2
        const spot = [0.6, 1.6, 2.6].map((up) => ({ id: newId(), x, y: vault.y + vault.h - up, text, size: 0.32, gm: true })).find((l) => !labels.some((o) => labelsOverlap(o, l)))
        labels.push(spot ?? { id: newId(), x, y: vault.y + vault.h - 0.6, text, size: 0.32, gm: true })
      }
    }
  }

  if (summary.length < want) notes.push(`Only ${summary.length} of ${want} rooms fit on a map of ${cols} by ${rows} cells. Make the map bigger or ask for fewer rooms.`)
  const doc: MapDoc = {
    v: 2, cols, rows, theme, floor: floor.map((r) => r.join('')), terrain: terrain.map((r) => r.join('')),
    openings, walls: [], objects: objects.slice(0, 2000), lights, labels: labels.slice(0, 300), foes: [], ...(opts.look ? { look: opts.look } : {}),
    edges: cave ? 'smooth' : 'cut',
  }
  const key = summary.sort((a, b) => a.n - b.n)
  // the room key goes with the map, for the table
  return { doc: { ...doc, rooms: key.map((r) => ({ n: r.n, name: r.name, role: r.role, cells: r.cells })) }, rooms: key, missing: [...missing].sort(), notes }
}
