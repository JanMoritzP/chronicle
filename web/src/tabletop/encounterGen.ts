import { pf2eCreatureXp, rate, xpOfCr, type Difficulty, type RuleSystem } from './encounter'

// The encounter generator: a fight for the party, of the difficulty asked for, from the creatures the GM has (the world's own pages and the
// libraries: Open5e and homebrew). A preset says what kind of foes (bandits, undead, a cult…), a shape how they come (one big foe, a leader with
// followers, a mixed group, a horde). Pure logic, shared by the encounter panel and, later, the dungeon generator.

/** A creature the generator may use. */
export interface Candidate {
  /** a page id, or "lib:" and a library key */
  id: string
  name: string
  /** challenge rating (5e); null when unknown */
  cr: number | null
  xp: number
  /** Pathfinder 2e level, when known */
  level?: number | null
  /** creature type, lower case ("humanoid") */
  type: string
  size?: string
  /** it fights from afar (a world page's sheet says so); otherwise its name tells (dungeonFoes.ts) */
  ranged?: boolean
  /** where it is from: "world" or a library source key */
  source: string
}

export type Shape = 'any' | 'solo' | 'leader' | 'group' | 'horde'
export const SHAPES: { id: Shape; name: string; hint: string }[] = [
  { id: 'any', name: 'Any way', hint: 'whatever fits best' },
  { id: 'solo', name: 'One big foe', hint: 'a single creature that is the whole fight' },
  { id: 'leader', name: 'A leader and followers', hint: 'one stronger creature and weaker ones around it' },
  { id: 'group', name: 'A mixed group', hint: 'two or three kinds of creature of about the same strength' },
  { id: 'horde', name: 'A horde', hint: 'many weak creatures' },
]

export interface Preset {
  id: string; name: string; hint: string
  /** creature types that belong (lower case) */
  types?: string[]
  /** words in a creature's name that make it belong */
  words?: string[]
  /** words that keep a creature out even when its type fits */
  not?: string[]
  /** how its fights usually come, the first most often */
  shapes?: Shape[]
}

/** Kinds of foe. A creature belongs when its type is one of the preset's types or its name has one of its words. */
export const PRESETS: Preset[] = [
  { id: 'any', name: 'Anything', hint: 'any creature that fits the difficulty' },
  { id: 'bandits', name: 'Bandits and outlaws', hint: 'bandits, thugs, scouts, a captain', words: ['bandit', 'thug', 'brigand', 'outlaw', 'highwayman', 'scout', 'spy', 'assassin', 'pirate', 'buccaneer', 'mercenary', 'veteran', 'tough', 'raider', 'smuggler', 'archer', 'berserker'], shapes: ['leader', 'group', 'horde'] },
  { id: 'soldiers', name: 'Guards and soldiers', hint: 'guards, knights, mages, priests', words: ['guard', 'soldier', 'knight', 'veteran', 'captain', 'archer', 'mage', 'priest', 'acolyte', 'noble', 'gladiator', 'warrior', 'champion', 'warlord'], shapes: ['group', 'leader'] },
  { id: 'goblinoids', name: 'Goblins, orcs and kin', hint: 'goblins, hobgoblins, bugbears, orcs, gnolls, kobolds, worgs', words: ['goblin', 'hobgoblin', 'bugbear', 'orc', 'orog', 'gnoll', 'kobold', 'worg', 'ogre', 'ogrillon', 'half-ogre'], shapes: ['leader', 'horde', 'group'] },
  { id: 'undead', name: 'Undead', hint: 'skeletons, zombies, ghouls, wights, ghosts', types: ['undead'], words: ['skeleton', 'zombie', 'ghoul', 'ghast', 'wight', 'wraith', 'mummy', 'vampire', 'lich', 'specter', 'spectre', 'ghost', 'banshee', 'revenant', 'shadow', 'necromancer'], shapes: ['leader', 'horde', 'group', 'solo'] },
  { id: 'cult', name: 'Cultists and fiends', hint: 'cultists, fanatics, imps, demons and devils', types: ['fiend'], words: ['cult', 'fanatic', 'acolyte', 'priest', 'imp', 'quasit', 'demon', 'devil', 'warlock', 'hell hound', 'nightmare'], shapes: ['leader', 'group', 'horde'] },
  { id: 'beasts', name: 'Beasts of the wild', hint: 'wolves, bears, boars, big cats, giant animals', types: ['beast'], not: ['swarm'], shapes: ['group', 'horde', 'solo'] },
  { id: 'vermin', name: 'Vermin and swarms', hint: 'rats, bats, spiders, insects and their swarms', words: ['rat', 'bat', 'spider', 'centipede', 'scorpion', 'beetle', 'wasp', 'swarm', 'stirge', 'insect', 'crawler', 'ettercap'], shapes: ['horde', 'group'] },
  { id: 'cave', name: 'Cave dwellers', hint: 'oozes, spiders, troglodytes, grimlocks, things that lurk in the dark', types: ['ooze'], words: ['ooze', 'jelly', 'pudding', 'troglodyte', 'grimlock', 'darkmantle', 'piercer', 'roper', 'hook horror', 'carrion crawler', 'spider', 'cave', 'bat', 'kobold', 'rust monster', 'cloaker'], shapes: ['group', 'solo', 'horde'] },
  { id: 'underdark', name: 'The Underdark', hint: 'drow, duergar, mind flayers, quaggoths, myconids', words: ['drow', 'duergar', 'mind flayer', 'quaggoth', 'umber hulk', 'myconid', 'svirfneblin', 'deep gnome', 'grell', 'beholder', 'spectator', 'intellect devourer', 'kuo-toa', 'hook horror', 'drider'], shapes: ['leader', 'group'] },
  { id: 'aberrations', name: 'Aberrations', hint: 'things from beyond: beholders, aboleths, gibbering mouthers', types: ['aberration'], shapes: ['solo', 'leader', 'group'] },
  { id: 'dragons', name: 'Dragons and their servants', hint: 'dragons, wyrmlings, drakes, kobolds, wyverns', types: ['dragon'], words: ['dragon', 'wyrmling', 'drake', 'wyvern', 'kobold', 'dragonborn', 'pseudodragon'], shapes: ['solo', 'leader'] },
  { id: 'giants', name: 'Giants, ogres and trolls', hint: 'giants, ogres, trolls, ettins', types: ['giant'], words: ['ogre', 'troll', 'ettin', 'giant', 'cyclops', 'fomorian'], not: ['giant rat', 'giant spider', 'giant bat', 'giant centipede', 'giant wasp', 'giant frog', 'giant lizard', 'giant badger', 'giant boar', 'giant eagle', 'giant elk', 'giant goat', 'giant hyena', 'giant octopus', 'giant owl', 'giant poisonous snake', 'giant scorpion', 'giant sea horse', 'giant shark', 'giant toad', 'giant vulture', 'giant weasel', 'giant wolf spider', 'giant ape', 'giant constrictor snake', 'giant crab', 'giant crocodile', 'giant fire beetle'], shapes: ['solo', 'group', 'leader'] },
  { id: 'fey', name: 'The fey', hint: 'sprites, pixies, dryads, satyrs, hags', types: ['fey'], words: ['hag', 'sprite', 'pixie', 'dryad', 'satyr', 'redcap', 'quickling', 'blink dog', 'will-o'], shapes: ['group', 'leader'] },
  { id: 'elementals', name: 'Elementals', hint: 'elementals, mephits, salamanders, azers', types: ['elemental'], words: ['mephit', 'elemental', 'salamander', 'azer', 'magmin', 'gargoyle', 'galeb duhr', 'xorn'], shapes: ['group', 'solo', 'horde'] },
  { id: 'constructs', name: "Guardians of a wizard's lair", hint: 'golems, animated objects, homunculi, a mage', types: ['construct'], words: ['golem', 'animated', 'homunculus', 'shield guardian', 'helmed horror', 'mage', 'apprentice', 'archmage', 'gargoyle', 'flying sword', 'rug of smothering', 'imp'], shapes: ['group', 'leader', 'solo'] },
  { id: 'swamp', name: 'Swamp and marsh', hint: 'lizardfolk, bullywugs, crocodiles, hags, trolls', words: ['lizardfolk', 'bullywug', 'crocodile', 'hag', 'troll', 'will-o', 'black dragon', 'shambling mound', 'frog', 'toad', 'snake', 'stirge', 'swamp'], shapes: ['group', 'leader', 'horde'] },
  { id: 'sea', name: 'Sea and shore', hint: 'sahuagin, merfolk, sharks, pirates, kuo-toa', words: ['sahuagin', 'merfolk', 'merrow', 'shark', 'kuo-toa', 'sea', 'octopus', 'crab', 'pirate', 'water elemental', 'plesiosaurus', 'reef', 'killer whale', 'quipper'], shapes: ['group', 'leader', 'horde'] },
]

/** The preset that suits a kind of dungeon (dungeon.ts DUNGEON_KINDS), for the dungeon generator. */
export const PRESET_FOR_DUNGEON: Record<string, string> = {
  classic: 'goblinoids', fortress: 'soldiers', crypt: 'undead', temple: 'cult', wizard: 'constructs', bandit: 'bandits', cave: 'cave', sewer: 'vermin',
  dwarven: 'underdark', mine: 'cave', prison: 'soldiers', palace: 'soldiers', royaltomb: 'undead', tower: 'constructs', smugglers: 'bandits', dragon: 'dragons',
  warren: 'goblinoids', ruins: 'beasts', frost: 'giants', sunken: 'swamp', forge: 'elementals', hive: 'aberrations',
}

const lowerWords = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9' -]+/g, ' ')} `
/** Does a creature belong to a preset? */
export function fits(p: Preset, c: Candidate): boolean {
  if (p.id === 'any') return true
  const n = lowerWords(c.name)
  if (p.not?.some((w) => n.includes(` ${w}`))) return false
  return !!p.types?.includes(c.type.toLowerCase()) || !!p.words?.some((w) => n.includes(` ${w}`) || n.includes(`${w} `) || n.includes(`-${w}`))
}

/** The challenge rating, size and type in a library entry's subtitle: "CR 1/2 · Medium humanoid". */
export function readSub(sub: string): { cr: number | null; size?: string; type: string } {
  const m = /CR\s*(\d+)(?:\s*\/\s*(\d+))?/i.exec(sub)
  const cr = m ? (m[2] ? Number(m[1]) / Number(m[2]) : Number(m[1])) : null
  const rest = sub.split('·')[1]?.trim().toLowerCase() ?? ''
  const words = rest.split(/\s+/).filter(Boolean)
  const SIZES = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan']
  const size = words.find((w) => SIZES.includes(w))
  const type = words.filter((w) => !SIZES.includes(w)).join(' ').replace(/\s*\(.*$/, '')
  return { cr: cr != null && Number.isFinite(cr) ? cr : null, size, type }
}

export interface GenOptions {
  levels: number[]
  difficulty: Difficulty
  system: RuleSystem
  preset: string
  shape: Shape
  /** the most creatures in the fight */
  max: number
  seed: number
}

export interface GenResult {
  monsters: { c: Candidate; count: number }[]
  /** what rate() says of it */
  rated: ReturnType<typeof rate>
  shape: Shape
  notes: string[]
}

/** The difficulties a GM can ask for under a rule system, easiest first. */
export function difficulties(system: RuleSystem): { id: Difficulty; name: string }[] {
  if (system === '5e-2024') return [{ id: 'low', name: 'Low' }, { id: 'moderate', name: 'Moderate' }, { id: 'high', name: 'High' }]
  if (system === 'pf2e') return [{ id: 'low', name: 'Low' }, { id: 'moderate', name: 'Moderate' }, { id: 'severe', name: 'Severe' }, { id: 'extreme', name: 'Extreme' }]
  return [{ id: 'easy', name: 'Easy' }, { id: 'medium', name: 'Medium' }, { id: 'hard', name: 'Hard' }, { id: 'deadly', name: 'Deadly' }]
}

/** The range of the number rate() compares (adjusted XP for 2014, XP for 2024 and Pathfinder) that is this difficulty, and the middle to aim at. */
export function band(levels: number[], difficulty: Difficulty, system: RuleSystem): { lo: number; hi: number; aim: number } {
  const r = rate([], levels, system)
  let lo = 0, hi = 0
  if (r.method === '5e-2024') {
    const b = r.budget
    ;[lo, hi] = difficulty === 'low' ? [b.low * 0.6, b.low] : difficulty === 'moderate' ? [b.low + 1, b.moderate] : [b.moderate + 1, b.high]
  } else if (r.method === 'pf2e') {
    const b = r.pf2eBudget
    ;[lo, hi] = difficulty === 'low' ? [b.low, b.moderate - 1] : difficulty === 'moderate' ? [b.moderate, b.severe - 1] : difficulty === 'severe' ? [b.severe, b.extreme - 1] : [b.extreme, b.extreme * 1.25]
  } else {
    const t = r.thresholds
    ;[lo, hi] = difficulty === 'easy' ? [t.easy, t.medium - 1] : difficulty === 'medium' ? [t.medium, t.hard - 1] : difficulty === 'hard' ? [t.hard, t.deadly - 1] : [t.deadly, t.deadly * 1.5]
  }
  return { lo, hi, aim: (lo + hi) / 2 }
}

/** A small seeded random number generator, so that the same seed makes the same encounter. */
function rng(seed: number) {
  let s = seed >>> 0 || 1
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296 }
}

/** The creatures to choose from, once each: a world's page before the same creature in a library, the edition of the rules before the other. */
export function dedupe(cands: Candidate[], system: RuleSystem): Candidate[] {
  const rank = (c: Candidate) => (c.source === 'world' ? 0 : (system === '5e-2024') === /2024/.test(c.source) ? 1 : 2)
  const best = new Map<string, Candidate>()
  for (const c of cands) {
    const k = c.name.toLowerCase().trim()
    const had = best.get(k)
    if (!had || rank(c) < rank(had)) best.set(k, c)
  }
  return [...best.values()]
}

/** The kinds of foe a creature is, besides "anything". */
const familiesOf = (c: Candidate) => PRESETS.filter((p) => p.id !== 'any' && fits(p, c)).map((p) => p.id)
/** Of some creatures, those that go with another: of one of its kinds of foe (bandits with bandits, not with troglodytes), else of its type. */
function related(a: Candidate, list: Candidate[]): Candidate[] {
  const fam = new Set(familiesOf(a))
  const kin = list.filter((c) => familiesOf(c).some((f) => fam.has(f)))
  if (kin.length) return kin
  const same = list.filter((c) => c.type === a.type)
  return same.length ? same : fam.size ? [] : list
}

/** Makes an encounter. Returns null when no mix of the creatures fits (the notes of the caller then say why). */
export function generateEncounter(all: Candidate[], o: GenOptions): GenResult | null {
  const rand = rng(o.seed)
  const pick = <T,>(a: T[]): T => a[Math.floor(rand() * a.length)]
  const preset = PRESETS.find((p) => p.id === o.preset) ?? PRESETS[0]
  const pf = o.system === 'pf2e'
  const partyLevel = o.levels.length ? Math.round(o.levels.reduce((a, b) => a + b, 0) / o.levels.length) : 1
  // what a single creature is worth: XP, or for Pathfinder XP by its level against the party's
  const worth = (c: Candidate) => (pf ? (c.level == null ? 0 : pf2eCreatureXp(c.level, partyLevel)) : c.xp || xpOfCr(c.cr))
  const pool = all.filter((c) => fits(preset, c) && worth(c) > 0)
  if (!pool.length || !o.levels.length) return null
  const { lo, hi, aim } = band(o.levels, o.difficulty, o.system)
  const max = Math.max(1, Math.min(30, o.max))
  const measure = (ms: { c: Candidate; count: number }[]) => {
    const r = rate(ms.map((m) => ({ xp: m.c.xp || xpOfCr(m.c.cr), count: m.count, level: m.c.level ?? undefined })), o.levels, o.system)
    return { r, v: r.method === '5e' ? r.adjusted : r.total }
  }
  const shapes: Shape[] = o.shape !== 'any' ? [o.shape] : preset.shapes?.length ? preset.shapes : ['leader', 'group', 'horde', 'solo']

  let best: { ms: { c: Candidate; count: number }[]; score: number; shape: Shape; r: ReturnType<typeof rate> } | null = null
  let hits = 0
  for (let attempt = 0; attempt < 600 && hits < 40; attempt++) {
    // the preset's usual shapes come more often
    const shape = shapes[Math.min(shapes.length - 1, Math.floor(Math.pow(rand(), 1.6) * shapes.length))]
    const ms: { c: Candidate; count: number }[] = []
    // followers of a creature: weaker than it by a factor, not itself, and of its kind (see related)
    const kin = (lead: Candidate, below: number) => related(lead, pool.filter((c) => c !== lead && worth(c) <= worth(lead) / below))
    const grow = (from: number, ceiling = max) => {
      // adds one creature at a time to the followers until the fight reaches the aim
      for (let guard = 0; guard < 60; guard++) {
        const total = ms.reduce((n, m) => n + m.count, 0)
        if (total >= ceiling || measure(ms).v >= aim) break
        const m = ms[from + Math.floor(rand() * (ms.length - from))]
        if (!m) break
        m.count++
        if (measure(ms).v > hi) { m.count--; break }
      }
    }
    if (shape === 'solo') {
      const fitting = pool.filter((c) => { const v = measure([{ c, count: 1 }]).v; return v >= lo && v <= hi })
      if (!fitting.length) continue
      ms.push({ c: pick(fitting), count: 1 })
    } else if (shape === 'leader') {
      const leaders = pool.filter((c) => { const v = measure([{ c, count: 1 }]).v; return v >= aim * 0.2 && v <= aim * 0.6 })
      if (!leaders.length) continue
      const lead = pick(leaders)
      const followers = kin(lead, 2.5)
      if (!followers.length) continue
      ms.push({ c: lead, count: 1 })
      const kinds = 1 + (rand() < 0.4 && followers.length > 1 ? 1 : 0)
      for (let k = 0; k < kinds; k++) { const f = pick(followers.filter((x) => !ms.some((m) => m.c === x))); if (f) ms.push({ c: f, count: 1 }) }
      grow(1)
    } else if (shape === 'group') {
      const first = pick(pool.filter((c) => measure([{ c, count: 2 }]).v <= hi))
      if (!first) continue
      ms.push({ c: first, count: 1 })
      const others = related(first, pool.filter((c) => c !== first && worth(c) >= worth(first) / 3 && worth(c) <= worth(first) * 3))
      const kinds = 1 + (rand() < 0.45 ? 1 : 0)
      for (let k = 0; k < kinds; k++) { const f = pick(others.filter((x) => !ms.some((m) => m.c === x))); if (f) ms.push({ c: f, count: 1 }) }
      // a pack of one kind is a group too, but only as a last resort: when nothing at all fit in the first tries
      if (ms.length < 2 && (hits > 0 || attempt < 300)) continue
      grow(0)
    } else {
      // a horde: one or two kinds of weak creature, many of them
      const weak = pool.filter((c) => measure([{ c, count: 6 }]).v <= hi)
      if (!weak.length) continue
      const first = pick(weak)
      ms.push({ c: first, count: 4 })
      if (measure(ms).v > hi) continue
      if (rand() < 0.35) { const second = pick(related(first, weak.filter((c) => c !== first))); if (second) ms.push({ c: second, count: 2 }) }
      if (measure(ms).v > hi) continue
      grow(0)
      if (ms.reduce((n, m) => n + m.count, 0) < 6) continue
    }
    const total = ms.reduce((n, m) => n + m.count, 0)
    const { r, v } = measure(ms)
    if (v < lo || v > hi || total > max) continue
    hits++
    // closest to the middle of the difficulty, with few kinds of creature, and some chance so that "again" gives another fight
    const score = Math.abs(v - aim) / Math.max(1, aim) + ms.length * 0.04 + rand() * 0.15
    if (!best || score < best.score) best = { ms: ms.map((m) => ({ ...m })), score, shape, r }
  }
  if (!best) return null
  const notes: string[] = []
  if (o.shape !== 'any' && best.shape !== o.shape) notes.push(`No ${SHAPES.find((s) => s.id === o.shape)!.name.toLowerCase()} fits, so it is ${SHAPES.find((s) => s.id === best!.shape)!.name.toLowerCase()}.`)
  return { monsters: best.ms.sort((a, b) => worth(b.c) - worth(a.c)), rated: best.r, shape: best.shape, notes }
}

/** Why nothing fits, in a sentence, for when generateEncounter returns null. */
export function whyNothing(all: Candidate[], o: GenOptions): string {
  const preset = PRESETS.find((p) => p.id === o.preset) ?? PRESETS[0]
  if (!o.levels.length) return 'Say who is in the party first: their levels.'
  if (!all.length) return o.system === 'pf2e'
    ? 'There are no creatures with a Pathfinder level in this world yet.'
    : 'There are no creatures to choose from. Download the library (Library, Alt+L) or add creature pages to the world.'
  if (!all.some((c) => fits(preset, c))) return `None of the creatures to choose from are ${preset.name.toLowerCase()}. Add some, choose more sources, or another kind of foe.`
  return `No mix of ${preset.name.toLowerCase()} makes a ${o.difficulty} fight for this party. Try another difficulty, shape or kind of foe, or allow more creatures.`
}
