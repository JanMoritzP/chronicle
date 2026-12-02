// The objects the map editor draws by itself: what each is called, where it is filed, the words it is found by, its size in cells, which layer
// it lies on, whether it stops walking and sight on the table (blocks) and whether it gives light (glow). The pictures are in mapRender.ts.

export interface CatalogItem {
  id: string
  name: string
  category: Category
  tags: string[]
  /** size in cells */
  w: number; h: number
  /** floor: under everything else (rugs, circles); top: over tokens' heads in the picture (trees, chandeliers) */
  layer?: 'floor' | 'top'
  blocks?: boolean
  /** drawn and walled as a round thing */
  round?: boolean
  glow?: { radius: number; color: string }
}

export const CATEGORIES = ['Furniture', 'Storage', 'Lighting', 'Religious and arcane', 'Dungeon dressing', 'Structure', 'Nature', 'Camp and travel', 'Floor coverings'] as const
export type Category = (typeof CATEGORIES)[number]

const FIRE = '#ffb15c', CANDLE = '#ffd9a0'

export const CATALOG: CatalogItem[] = [
  // furniture
  { id: 'table', name: 'Table', category: 'Furniture', tags: ['tavern', 'dining', 'wood', 'kitchen'], w: 2, h: 1 },
  { id: 'round-table', name: 'Round table', category: 'Furniture', tags: ['tavern', 'dining', 'wood'], w: 1.6, h: 1.6, round: true },
  { id: 'long-table', name: 'Long table', category: 'Furniture', tags: ['feast', 'hall', 'dining', 'barracks', 'wood'], w: 4, h: 1.2 },
  { id: 'chair', name: 'Chair', category: 'Furniture', tags: ['seat', 'wood', 'tavern'], w: 0.6, h: 0.6 },
  { id: 'bench', name: 'Bench', category: 'Furniture', tags: ['seat', 'wood', 'tavern', 'church'], w: 2, h: 0.5 },
  { id: 'stool', name: 'Stool', category: 'Furniture', tags: ['seat', 'tavern', 'bar'], w: 0.5, h: 0.5, round: true },
  { id: 'bed', name: 'Bed', category: 'Furniture', tags: ['bedroom', 'inn', 'sleep'], w: 1, h: 2 },
  { id: 'bunk', name: 'Bedroll', category: 'Furniture', tags: ['barracks', 'camp', 'sleep'], w: 0.8, h: 1.8 },
  { id: 'desk', name: 'Desk', category: 'Furniture', tags: ['study', 'office', 'library', 'wizard'], w: 1.6, h: 0.9 },
  { id: 'bookshelf', name: 'Bookshelf', category: 'Furniture', tags: ['library', 'study', 'wizard', 'books'], w: 2, h: 0.6 },
  { id: 'wardrobe', name: 'Wardrobe', category: 'Furniture', tags: ['bedroom', 'clothes', 'wood'], w: 1.4, h: 0.7 },
  { id: 'throne', name: 'Throne', category: 'Furniture', tags: ['king', 'boss', 'hall', 'royal'], w: 1.2, h: 1.2 },
  { id: 'counter', name: 'Bar counter', category: 'Furniture', tags: ['tavern', 'shop', 'inn'], w: 4, h: 0.8 },
  { id: 'workbench', name: 'Workbench', category: 'Furniture', tags: ['workshop', 'smith', 'craft', 'alchemy'], w: 2, h: 0.9 },
  // storage
  { id: 'chest', name: 'Chest', category: 'Storage', tags: ['treasure', 'loot', 'wood'], w: 1, h: 0.7 },
  { id: 'barrel', name: 'Barrel', category: 'Storage', tags: ['cellar', 'tavern', 'storage', 'ale'], w: 0.8, h: 0.8, round: true },
  { id: 'crate', name: 'Crate', category: 'Storage', tags: ['cellar', 'storage', 'warehouse', 'cargo'], w: 0.9, h: 0.9 },
  { id: 'sack', name: 'Sack', category: 'Storage', tags: ['storage', 'grain', 'cargo'], w: 0.7, h: 0.6 },
  { id: 'weapon-rack', name: 'Weapon rack', category: 'Storage', tags: ['armory', 'barracks', 'guard', 'weapons'], w: 2, h: 0.5 },
  { id: 'shelf', name: 'Storage shelf', category: 'Storage', tags: ['pantry', 'cellar', 'shop', 'storage'], w: 2, h: 0.5 },
  { id: 'coins', name: 'Pile of coins', category: 'Storage', tags: ['treasure', 'loot', 'gold', 'hoard'], w: 1, h: 1, layer: 'floor' },
  // lighting
  { id: 'torch', name: 'Wall torch', category: 'Lighting', tags: ['light', 'fire', 'sconce'], w: 0.4, h: 0.4, glow: { radius: 4, color: FIRE } },
  { id: 'brazier', name: 'Brazier', category: 'Lighting', tags: ['light', 'fire', 'temple', 'hall'], w: 0.8, h: 0.8, round: true, glow: { radius: 4, color: FIRE } },
  { id: 'candles', name: 'Candelabra', category: 'Lighting', tags: ['light', 'candle', 'church', 'ritual'], w: 0.6, h: 0.6, glow: { radius: 2, color: CANDLE } },
  { id: 'chandelier', name: 'Chandelier', category: 'Lighting', tags: ['light', 'candle', 'hall', 'manor'], w: 2, h: 2, layer: 'top', glow: { radius: 6, color: CANDLE } },
  { id: 'lantern', name: 'Lantern', category: 'Lighting', tags: ['light', 'camp', 'street'], w: 0.5, h: 0.5, glow: { radius: 3, color: CANDLE } },
  { id: 'fire-pit', name: 'Fire pit', category: 'Lighting', tags: ['fire', 'camp', 'hearth', 'light'], w: 1.4, h: 1.4, round: true, glow: { radius: 5, color: FIRE } },
  { id: 'fireplace', name: 'Fireplace', category: 'Lighting', tags: ['fire', 'hearth', 'tavern', 'manor'], w: 2, h: 0.9, glow: { radius: 5, color: FIRE } },
  // religious and arcane
  { id: 'altar', name: 'Altar', category: 'Religious and arcane', tags: ['temple', 'shrine', 'ritual', 'church'], w: 2, h: 1 },
  { id: 'statue', name: 'Statue', category: 'Religious and arcane', tags: ['temple', 'hall', 'guardian', 'stone'], w: 1, h: 1, blocks: true },
  { id: 'sarcophagus', name: 'Sarcophagus', category: 'Religious and arcane', tags: ['crypt', 'tomb', 'undead', 'stone'], w: 1.1, h: 2.2 },
  { id: 'coffin', name: 'Coffin', category: 'Religious and arcane', tags: ['crypt', 'tomb', 'undead', 'vampire', 'wood'], w: 0.9, h: 2 },
  { id: 'magic-circle', name: 'Magic circle', category: 'Religious and arcane', tags: ['ritual', 'summoning', 'wizard', 'cult', 'arcane'], w: 3, h: 3, layer: 'floor', glow: { radius: 2, color: '#b48cff' } },
  { id: 'crystal', name: 'Glowing crystal', category: 'Religious and arcane', tags: ['arcane', 'cave', 'magic', 'light'], w: 0.8, h: 0.8, glow: { radius: 3, color: '#8fd3ff' } },
  { id: 'lectern', name: 'Lectern', category: 'Religious and arcane', tags: ['church', 'library', 'book', 'wizard'], w: 0.7, h: 0.6 },
  { id: 'cauldron', name: 'Cauldron', category: 'Religious and arcane', tags: ['witch', 'alchemy', 'kitchen', 'potion'], w: 1, h: 1, round: true, glow: { radius: 2, color: '#9be07a' } },
  { id: 'pews', name: 'Pews', category: 'Religious and arcane', tags: ['church', 'temple', 'seat'], w: 3, h: 0.7 },
  // dungeon dressing
  { id: 'bones', name: 'Bones', category: 'Dungeon dressing', tags: ['skeleton', 'dead', 'lair', 'crypt'], w: 1, h: 1, layer: 'floor' },
  { id: 'skull-pile', name: 'Pile of skulls', category: 'Dungeon dressing', tags: ['dead', 'lair', 'ogre', 'cult'], w: 1.2, h: 1.2 },
  { id: 'rubble', name: 'Rubble pile', category: 'Dungeon dressing', tags: ['ruin', 'collapse', 'stone', 'cave'], w: 1.5, h: 1.2 },
  { id: 'cage', name: 'Cage', category: 'Dungeon dressing', tags: ['prison', 'captive', 'slaver', 'kennel'], w: 1.5, h: 1.5 },
  { id: 'manacles', name: 'Manacles', category: 'Dungeon dressing', tags: ['prison', 'torture', 'captive', 'chains'], w: 0.8, h: 0.5 },
  { id: 'rack', name: 'Torture rack', category: 'Dungeon dressing', tags: ['torture', 'prison', 'interrogation'], w: 1, h: 2 },
  { id: 'trapdoor', name: 'Trapdoor', category: 'Dungeon dressing', tags: ['secret', 'exit', 'cellar', 'trap'], w: 1, h: 1, layer: 'floor' },
  { id: 'pressure-plate', name: 'Pressure plate', category: 'Dungeon dressing', tags: ['trap', 'gm'], w: 1, h: 1, layer: 'floor' },
  { id: 'spikes', name: 'Spike trap', category: 'Dungeon dressing', tags: ['trap', 'pit'], w: 1, h: 1, layer: 'floor' },
  { id: 'web', name: 'Spider web', category: 'Dungeon dressing', tags: ['spider', 'lair', 'cave', 'corner'], w: 1.5, h: 1.5, layer: 'top' },
  { id: 'anvil', name: 'Anvil', category: 'Dungeon dressing', tags: ['smith', 'forge', 'workshop', 'dwarf'], w: 0.9, h: 0.5 },
  { id: 'forge', name: 'Forge', category: 'Dungeon dressing', tags: ['smith', 'fire', 'workshop', 'dwarf'], w: 2, h: 1.2, glow: { radius: 3, color: '#ff8a3c' } },
  // structure
  { id: 'pillar', name: 'Pillar', category: 'Structure', tags: ['column', 'hall', 'temple', 'stone'], w: 1, h: 1, round: true, blocks: true },
  { id: 'broken-pillar', name: 'Broken pillar', category: 'Structure', tags: ['column', 'ruin', 'stone'], w: 1, h: 1, round: true },
  { id: 'stairs', name: 'Stairs', category: 'Structure', tags: ['up', 'down', 'exit', 'level'], w: 2, h: 2 },
  { id: 'spiral-stairs', name: 'Spiral stairs', category: 'Structure', tags: ['tower', 'up', 'down', 'exit', 'level'], w: 2, h: 2, round: true },
  { id: 'ladder', name: 'Ladder', category: 'Structure', tags: ['up', 'down', 'exit', 'wood'], w: 0.7, h: 1.6 },
  { id: 'well', name: 'Well', category: 'Structure', tags: ['water', 'village', 'courtyard'], w: 1.5, h: 1.5, round: true, blocks: true },
  { id: 'fountain', name: 'Fountain', category: 'Structure', tags: ['water', 'courtyard', 'garden', 'town'], w: 2.5, h: 2.5, round: true, blocks: true },
  { id: 'bridge', name: 'Wooden bridge', category: 'Structure', tags: ['river', 'crossing', 'wood'], w: 2, h: 4, layer: 'floor' },
  { id: 'banner', name: 'Banner', category: 'Structure', tags: ['wall', 'hall', 'heraldry', 'faction'], w: 1, h: 0.3 },
  // nature
  { id: 'tree', name: 'Tree', category: 'Nature', tags: ['forest', 'outdoor', 'canopy'], w: 3, h: 3, layer: 'top', round: true },
  { id: 'pine', name: 'Pine tree', category: 'Nature', tags: ['forest', 'outdoor', 'mountain'], w: 2.4, h: 2.4, layer: 'top', round: true },
  { id: 'bush', name: 'Bush', category: 'Nature', tags: ['forest', 'outdoor', 'cover', 'garden'], w: 1.4, h: 1.4, round: true },
  { id: 'rock', name: 'Rock', category: 'Nature', tags: ['stone', 'outdoor', 'cave', 'cover'], w: 1, h: 0.8 },
  { id: 'boulder', name: 'Boulder', category: 'Nature', tags: ['stone', 'outdoor', 'cave', 'cover'], w: 2, h: 1.8, round: true, blocks: true },
  { id: 'stump', name: 'Tree stump', category: 'Nature', tags: ['forest', 'outdoor', 'wood'], w: 1, h: 1, round: true },
  { id: 'log', name: 'Fallen log', category: 'Nature', tags: ['forest', 'outdoor', 'cover', 'wood'], w: 3, h: 0.7 },
  { id: 'mushrooms', name: 'Mushrooms', category: 'Nature', tags: ['cave', 'underdark', 'forest', 'fungus'], w: 1, h: 1, layer: 'floor' },
  { id: 'stalagmite', name: 'Stalagmite', category: 'Nature', tags: ['cave', 'underdark', 'stone'], w: 0.9, h: 0.9, round: true, blocks: true },
  { id: 'flowers', name: 'Flowers', category: 'Nature', tags: ['garden', 'outdoor', 'meadow'], w: 1, h: 1, layer: 'floor' },
  // camp and travel
  { id: 'tent', name: 'Tent', category: 'Camp and travel', tags: ['camp', 'bandit', 'military', 'outdoor'], w: 3, h: 3, blocks: true },
  { id: 'campfire', name: 'Campfire', category: 'Camp and travel', tags: ['camp', 'fire', 'outdoor', 'light'], w: 1, h: 1, round: true, glow: { radius: 5, color: FIRE } },
  { id: 'cart', name: 'Cart', category: 'Camp and travel', tags: ['travel', 'merchant', 'road', 'wagon'], w: 2, h: 3 },
  { id: 'hay', name: 'Hay bale', category: 'Camp and travel', tags: ['farm', 'stable', 'barn'], w: 1.4, h: 0.9 },
  { id: 'trough', name: 'Trough', category: 'Camp and travel', tags: ['stable', 'farm', 'water'], w: 2, h: 0.7 },
  { id: 'boat', name: 'Rowing boat', category: 'Camp and travel', tags: ['river', 'water', 'dock', 'travel'], w: 1.4, h: 3.2 },
  // floor coverings
  { id: 'rug', name: 'Rug', category: 'Floor coverings', tags: ['carpet', 'manor', 'tavern', 'decoration'], w: 3, h: 2, layer: 'floor' },
  { id: 'round-rug', name: 'Round rug', category: 'Floor coverings', tags: ['carpet', 'manor', 'decoration'], w: 2.5, h: 2.5, layer: 'floor', round: true },
  { id: 'runner', name: 'Carpet runner', category: 'Floor coverings', tags: ['carpet', 'hall', 'throne', 'church'], w: 1.2, h: 5, layer: 'floor' },
  { id: 'blood', name: 'Blood pool', category: 'Floor coverings', tags: ['gore', 'murder', 'lair'], w: 1.2, h: 1, layer: 'floor' },
  { id: 'puddle', name: 'Puddle', category: 'Floor coverings', tags: ['water', 'sewer', 'cave', 'wet'], w: 1.5, h: 1.1, layer: 'floor' },
  { id: 'grate', name: 'Drain grate', category: 'Floor coverings', tags: ['sewer', 'prison', 'drain'], w: 1, h: 1, layer: 'floor' },
]

const BY_ID = new Map(CATALOG.map((c) => [c.id, c]))
export const catalogItem = (id: string) => BY_ID.get(id)

/** Searches the catalog: every word must be in the name, the category or a tag. */
export function searchCatalog(q: string, category?: Category | ''): CatalogItem[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  return CATALOG.filter((c) => (!category || c.category === category) && words.every((w) => c.name.toLowerCase().includes(w) || c.category.toLowerCase().includes(w) || c.tags.some((t) => t.startsWith(w))))
}

/** The props of the first map editor (whole cells, quarter turns), as catalog objects at the size they were drawn. */
export const OLD_PROPS = {
  table: { kind: 'table', w: 0.75, h: 0.46 }, pillar: { kind: 'pillar', w: 0.68, h: 0.68 }, chest: { kind: 'chest', w: 0.64, h: 0.42 },
  altar: { kind: 'altar', w: 0.6, h: 0.36 }, statue: { kind: 'statue', w: 0.64, h: 0.64 }, bed: { kind: 'bed', w: 0.46, h: 0.8 },
  barrel: { kind: 'barrel', w: 0.68, h: 0.68 }, stairs: { kind: 'stairs', w: 0.8, h: 0.9 }, rug: { kind: 'rug', w: 0.86, h: 0.86, layer: 'floor' as const },
  fire: { kind: 'fire-pit', w: 0.68, h: 0.68 },
} as const
