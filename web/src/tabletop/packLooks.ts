import type { MapLook, MaterialId } from './mapdoc'
import { packUrl, type PackFile } from './packs'

// The floors and walls of an imported asset pack. Packs made for Dungeondraft and the like bring tiling floor textures (stone tiles, planks,
// marble, cave rock…) and wall strips that repeat along a wall, sorted by setting (Core, Underdark, a drow or dwarven settlement…). Here they
// are found and read: which material a texture is, which setting it belongs to, how many cells it covers. A look is one texture for each
// material and one wall; for each kind of dungeon a look is proposed from words (a crypt gets slate, a cave Underdark rock), and the GM can
// choose otherwise. Shared by the server (which lists them) and the browser (which draws them).

/** A tiling floor picture of a pack. */
export interface PackFloor { key: string; pack: string; name: string; setting: string; material: MaterialId; path: string; /** cells one picture covers */ cells: number }
/** A wall strip of a pack: long, repeating along its length, the wall in the middle of its height. */
export interface PackWall { key: string; pack: string; name: string; setting: string; path: string; /** cells of the strip's length and height */ cells: number; thick: number; /** a rough edge (a cliff or ridge) rather than a built wall */ rough: boolean }
/** What the GM chose for a kind of dungeon: a floor (by key) for any material, a wall (by key; "" for Chronicle's own). Keys start with the
 * pack's id, so one look can take its floors from one pack and its walls from another. */
export interface LookChoice { floors?: Partial<Record<MaterialId, string>>; wall?: string }

const spaced = (s: string) => s.replace(/^[!_]+/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-]+/g, ' ').toLowerCase().trim()
const CODE = /^([A-Z]\d*|\d+|[A-Z]{1,2}\d+|v\d+|[A-Z]\d*[a-z]?\d*)$/

/** Folders of textures that are not floors: roofs, grates, crops, overlays, liquids. */
const NOT_FLOOR = /^(roofs?|grates|crops|hay|glass|misc|overlays?|.* overlays?|liquids|water|lava|acid|metal|metal overlay frames|flesh|gore|feces|bones|biological|alien|space|coral|botanical garden|mycelial|spider web|ivy vines)$/

/** Which material a texture is, from its folders and its name; null when it is no floor of ours. */
export function floorMaterial(segs: string[], name: string): MaterialId | null {
  const f = segs.join('/'), n = name.toLowerCase()
  if (segs.some((s) => NOT_FLOOR.test(s))) return null
  if (/cobble/.test(n) || /cobble/.test(f)) return 'cobbles'
  if (/marble/.test(f) || /marble/.test(n)) return 'marble'
  if (/brick/.test(f) || /brick/.test(n)) return 'bricks'
  if (/rug|carpet/.test(f)) return 'carpet'
  if (/wood|plank|shack floor/.test(f) || /plank|wood/.test(n)) return 'planks'
  if (/patterned|diagonal|checker/.test(f) || /checker/.test(n)) return 'checker'
  if (/square tiles|stone tiles|hexagonal|tiles/.test(f) && !/rock tiles/.test(n)) return 'tiles'
  if (/stone floors?|flagstone|flat stone|rectangular/.test(f + ' ' + n)) return 'flagstone'
  if (/moss/.test(f + ' ' + n)) return 'moss'
  if (/rock|cave|stone/.test(f) || /cave floor|rock/.test(n)) return 'rock'
  if (/dirt|mud|gravel|earth/.test(f + ' ' + n)) return 'dirt'
  if (/grass|forest|meadow/.test(f)) return 'grass'
  if (/sand|desert|beach/.test(f + ' ' + n)) return 'sand'
  if (/ice|snow|frost/.test(f + ' ' + n)) return 'ice'
  return null
}

/** The setting a picture belongs to, from the first folders of the pack: "Core", "Underdark", "Underdark, drow". A pack that is not sorted by
 * setting (its first folders are textures, walls, furniture) has none: "". */
const KIND_FOLDER = /^(textures?|walls?( and curbs)?|wall paths|structures?|building|furniture|elevation|terrain|floors?|tiles?)$/
function settingOf(segs: string[]): string {
  const top = segs[0] ?? ''
  if (segs.length < 2 || KIND_FOLDER.test(top) || top === 'assets') return ''
  const base = top.replace(/ settlements?$/, '').replace(/^core$/, 'core')
  const next = segs[1] ?? ''
  const name = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
  if (/settlement$/.test(next) && !/^base /.test(next)) return `${name(base)}, ${next.replace(/ settlement$/, '').replace(new RegExp(`^${base} `), '')}`
  return name(base)
}

/** The floors and walls of a pack. ppc is the pack's pixels per cell. */
export function packLooks(pack: string, files: PackFile[], ppc: number): { floors: PackFloor[]; walls: PackWall[] } {
  // a folder that holds the whole pack (FA_Assets) is not a setting
  const tops = new Set(files.map((f) => f.p.split('/')[0]))
  const wrapped = tops.size === 1 && files.every((f) => f.p.includes('/')) && !KIND_FOLDER.test(spaced([...tops][0]))
  const floors = new Map<string, PackFloor>(), walls = new Map<string, PackWall>()
  for (const f of files) {
    if (!f.pw || !f.ph) continue
    const parts = f.p.split('/'), file = parts.pop()!
    const segs = (wrapped ? parts.slice(1) : parts).map(spaced)
    const stem = file.replace(/\.[a-z0-9]+$/i, '')
    const tokens = stem.split(/[_\- ]+/).filter((t) => t && !CODE.test(t))
    const name = tokens.join(' ').replace(/([a-z])([A-Z])/g, '$1 $2')
    const key = `${pack}:${parts.join('/')}/${tokens.join('_')}`
    const nameWords = spaced(tokens.join(' '))
    // a wall strip: under walls, a path (a picture that repeats along a line), much longer than high
    const wallish = segs.some((s) => /^(walls and curbs|walls|wall paths|elevation|ridge and slope paths|cliffs)$/.test(s)) || /\bwall\b/.test(nameWords)
    if (wallish && /\bpath\b/.test(nameWords) && f.pw >= f.ph * 3 && !/\b(curb|fence|railing|stairs?|bridge|rug|carpet|basin|pool|overlay|top|flesh|brain|bank)\b/.test(nameWords)) {
      const wname = name.replace(/\s*\b(Path|Straight)\b/gi, '').replace(/^Wall Path /, 'Wall ').trim()
      const setting = settingOf(segs)
      // the same wall in two lengths, or in two pictures to alternate, is one wall
      if (walls.has(key) || [...walls.values()].some((w) => w.name === wname && w.setting === setting)) continue
      const rough = segs.some((s) => /elevation|ridge|cliff/.test(s)) || /\b(ridge|cliff|slope)\b/.test(nameWords)
      walls.set(key, { key, pack, name: wname, setting, path: f.p, cells: f.pw / ppc, thick: f.ph / ppc, rough })
      continue
    }
    // a floor: a square picture in a folder of textures, of a material we draw; not an overlay (drawn over a floor) and not a thing
    // with a size (a pillar, a pile of rubble) that happens to lie there. Numbered pictures of one texture (_01, _02) are one floor.
    if (!segs.some((s) => /^textures?$/.test(s)) || Math.abs(f.pw - f.ph) > f.pw * 0.02 || f.pw < ppc * 2) continue
    if (/\boverlay\b/.test(nameWords) || /_\d+x\d+$/i.test(stem)) continue
    const material = floorMaterial(segs.slice(segs.findIndex((s) => /^textures?$/.test(s)) + 1), nameWords)
    const fkey = `${pack}:${parts.join('/')}/${stem.replace(/_\d+$/, '')}`
    if (!material || floors.has(fkey)) continue
    floors.set(fkey, { key: fkey, pack, name: stem.replace(/_\d+$/, '').replace(/_/g, ' '), setting: settingOf(segs), material, path: f.p, cells: Math.round((f.pw / ppc) * 4) / 4 })
  }
  return { floors: [...floors.values()], walls: [...walls.values()] }
}

/** How each kind of dungeon likes to look: settings in order of preference, and words for its wall and floors. */
export const STYLES: Record<string, { settings: string[]; wall: string[]; floor: string[]; rough?: boolean }> = {
  classic: { settings: ['core'], wall: ['stone', 'slate'], floor: ['flat stone', 'stone', 'slate'] },
  fortress: { settings: ['mountain, dwarf', 'mountain', 'core'], wall: ['dwarven', 'stone', 'brick'], floor: ['dwarven', 'square', 'stone'] },
  crypt: { settings: ['core'], wall: ['slate', 'stone'], floor: ['slate', 'cobble', 'dark'] },
  temple: { settings: ['core'], wall: ['sandstone', 'marble', 'stone'], floor: ['marble', 'white', 'sandstone'] },
  wizard: { settings: ['core', 'astral'], wall: ['slate', 'stone'], floor: ['patterned', 'tiles', 'slate'] },
  bandit: { settings: ['woodlands', 'core'], wall: ['wood', 'log', 'plank'], floor: ['wood', 'plank', 'shack'] },
  cave: { settings: ['underdark', 'mountain', 'core'], wall: ['rock', 'cave', 'ridge', 'stone'], floor: ['cave', 'rock'], rough: true },
  sewer: { settings: ['core', 'industrial'], wall: ['brick', 'slate', 'earthy'], floor: ['brick', 'cobble', 'wet'] },
}

/** What a plain floor of each material is called, for when the kind of dungeon has no word for it. */
const PLAIN: Partial<Record<MaterialId, string[]>> = {
  tiles: ['square', 'stone tiles'], flagstone: ['flat stone', 'flagstone'], planks: ['flooring', 'floor'], marble: ['marble tiles'],
  bricks: ['brick floor'], checker: ['patterned'], cobbles: ['cobblestone'], rock: ['cave floor', 'rock ground'], dirt: ['dirt'], carpet: ['carpet'],
}
/** Words that make a picture less plain: wear, trim, a second material. A kind of dungeon that asks for one of them is not put off by it. */
const NOISE = ['metal', 'chains', 'spikes', 'ruined', 'bloody', 'wood', 'plaster', 'brick', 'dirt', 'cracked', 'damage', 'scratches', 'mossy', 'hexagonal', 'herringbone', 'rug']

const settingScore = (style: { settings: string[] }, setting: string) => {
  const s = setting.toLowerCase(), i = style.settings.findIndex((x) => s === x || s.startsWith(x))
  return i < 0 ? 0 : 10 * (style.settings.length - i)
}
const wordScore = (words: string[], name: string) => {
  const n = name.toLowerCase()
  return words.reduce((a, w, i) => a + (n.includes(w) ? words.length - i : 0), 0) - NOISE.filter((w) => n.includes(w) && !words.some((x) => x.includes(w))).length * 2
}

/** The look proposed for a kind of dungeon: the best floor of each material and the best wall, by setting first and words second. */
export function proposeLook(kind: string, floors: PackFloor[], walls: PackWall[]): LookChoice {
  const style = STYLES[kind] ?? STYLES.classic
  const out: LookChoice = { floors: {} }
  const best = <T extends { setting: string; name: string }>(list: T[], words: string[]) =>
    list.map((x, i) => ({ x, s: settingScore(style, x.setting) * 3 + wordScore(words, x.name) - i * 1e-6 })).sort((a, b) => b.s - a.s)[0]?.x
  for (const m of new Set(floors.map((f) => f.material))) {
    const f = best(floors.filter((x) => x.material === m), [...style.floor, ...(PLAIN[m] ?? [])])
    if (f) out.floors![m] = f.key
  }
  // a cave keeps rough edges: a ridge of the pack, or Chronicle's own rough wall
  const w = best(walls.filter((x) => !!style.rough === x.rough), style.wall)
  out.wall = w?.key ?? ''
  return out
}

/** The look a map is drawn with, from a pack's floors and walls and a choice (proposed, with the GM's own choices over it). */
export function resolveLook(name: string, floors: PackFloor[], walls: PackWall[], choice: LookChoice): MapLook {
  const look: MapLook = { name, floors: {} }
  for (const [m, key] of Object.entries(choice.floors ?? {}) as [MaterialId, string][]) {
    const f = floors.find((x) => x.key === key)
    if (f) look.floors[m] = { image: packUrl(f.pack, f.path), cells: f.cells }
  }
  const w = choice.wall ? walls.find((x) => x.key === choice.wall) : undefined
  if (w) look.wall = { image: packUrl(w.pack, w.path), cells: w.cells, thick: w.thick }
  return look
}

/** The look for a kind of dungeon: what the rules propose, with what the GM chose over it. */
export function lookFor(kind: string, floors: PackFloor[], walls: PackWall[], chosen?: LookChoice): LookChoice {
  const p = proposeLook(kind, floors, walls)
  const keep = <T extends { key: string }>(list: T[], key?: string) => key !== undefined && (key === '' || list.some((x) => x.key === key))
  const out: LookChoice = { floors: { ...p.floors }, wall: keep(walls, chosen?.wall) ? chosen!.wall : p.wall }
  for (const [m, key] of Object.entries(chosen?.floors ?? {}) as [MaterialId, string][]) if (keep(floors, key)) out.floors![m] = key
  return out
}
