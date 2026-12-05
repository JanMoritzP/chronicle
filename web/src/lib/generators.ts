/**
 * Things a GM needs on the spot: a name, a person met on the road, an inn, a shop, a rumour, some loot. Every list is the app's
 * own; nothing comes from a book. Each generator gives plain fields, so the result can be copied or made into a page.
 */

const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)]
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Name styles: syllables that sound alike, joined into a first name, and a family name to go with it. */
export const NAME_STYLES = {
  common: { label: 'Common', a: ['al', 'bel', 'cor', 'dan', 'el', 'fen', 'gar', 'hal', 'jor', 'ker', 'lan', 'mar', 'ned', 'or', 'per', 'ros', 'tam', 'wil'], b: ['a', 'an', 'en', 'ia', 'ic', 'in', 'is', 'o', 'on', 'or', 'win', 'wyn', 'ric', 'ley', 'ard', 'eth'], family: ['Ashford', 'Barrow', 'Cole', 'Dunmore', 'Fairweather', 'Greaves', 'Hale', 'Kettle', 'Lark', 'Millward', 'Pike', 'Reed', 'Stone', 'Thatcher', 'Vale', 'Wick'] },
  elven: { label: 'Elven', a: ['ae', 'cael', 'el', 'fae', 'gal', 'ith', 'lae', 'lir', 'mel', 'nae', 'syl', 'tha', 'vae', 'yl'], b: ['adriel', 'anor', 'aris', 'eth', 'iel', 'ion', 'ira', 'ith', 'oril', 'ua', 'ynn', 'wen'], family: ['Amberleaf', 'Dawnwhisper', 'Moonbrook', 'Silverfrond', 'Starglade', 'Thornsong', 'Willowmere', 'Windrunner'] },
  dwarven: { label: 'Dwarven', a: ['bal', 'bor', 'dur', 'gim', 'grun', 'har', 'kaz', 'mor', 'thor', 'tor', 'ul', 'vor'], b: ['ak', 'din', 'dra', 'grim', 'in', 'li', 'na', 'ric', 'rik', 'ula', 'unn', 'vi'], family: ['Anvilborn', 'Coppervein', 'Deepdelver', 'Flintbeard', 'Hammerfall', 'Ironfist', 'Stonehelm', 'Underhill'] },
  halfling: { label: 'Halfling', a: ['bil', 'cal', 'dod', 'fen', 'lil', 'mer', 'nob', 'pip', 'rob', 'sam', 'tob', 'wil'], b: ['bo', 'by', 'die', 'do', 'kin', 'la', 'lie', 'ly', 'na', 'ry', 'wise'], family: ['Applebrook', 'Brambles', 'Goodbarrel', 'Greenbottle', 'Hilltopple', 'Puddlefoot', 'Tealeaf', 'Underbough'] },
  orcish: { label: 'Orcish', a: ['br', 'dr', 'gor', 'gr', 'kr', 'mug', 'og', 'ruk', 'sh', 'th', 'ug', 'zug'], b: ['ash', 'ak', 'gul', 'ka', 'mak', 'nar', 'ok', 'osh', 'ra', 'uk', 'umsh'], family: ['Bonecrusher', 'Bloodtusk', 'Ironhide', 'Redfang', 'Skullsplitter', 'Stormjaw'] },
  infernal: { label: 'Infernal', a: ['ak', 'am', 'bar', 'dam', 'ka', 'lev', 'mal', 'mor', 'ny', 'ske', 'zar'], b: ['akos', 'aia', 'ekar', 'ias', 'ira', 'mon', 'oth', 'ylla', 'yth'], family: ['Ash', 'Cinder', 'Hollow', 'Lament', 'Torment', 'Vesper'] },
} as const
export type NameStyle = keyof typeof NAME_STYLES

export function makeName(style: NameStyle = 'common', family = true): string {
  const s = NAME_STYLES[style]
  const first = cap(pick(s.a) + pick(s.b) + (Math.random() < 0.2 ? pick(s.b) : ''))
  return family ? `${first} ${pick(s.family)}` : first
}

const SPECIES: [string, NameStyle][] = [['Human', 'common'], ['Human', 'common'], ['Human', 'common'], ['Elf', 'elven'], ['Half-elf', 'elven'], ['Dwarf', 'dwarven'], ['Halfling', 'halfling'], ['Gnome', 'halfling'], ['Half-orc', 'orcish'], ['Tiefling', 'infernal'], ['Dragonborn', 'orcish']]
const JOBS = ['innkeeper', 'blacksmith', 'fisher', 'farmer', 'priest', 'guard', 'smuggler', 'merchant', 'scribe', 'herbalist', 'sailor', 'hunter', 'baker', 'beggar', 'noble', 'minstrel', 'miner', 'cartographer', 'tax collector', 'gravedigger', 'ferryman', 'apothecary', 'courier', 'sellsword']
const LOOKS = ['a scar across one cheek', 'ink-stained fingers', 'a missing front tooth', 'very tidy clothes', 'a wide-brimmed hat they never take off', 'a limp', 'bright red hair', 'a booming laugh', 'a nervous twitch', 'tattooed forearms', 'a hood pulled low', 'rings on every finger', 'mud up to the knees', 'a carved walking stick', 'eyes of two colours']
const MANNERS = ['talks too fast', 'whispers everything', 'answers questions with questions', 'is overly polite', 'swears constantly', 'hums while thinking', 'quotes old sayings', 'never makes eye contact', 'laughs at their own jokes', 'counts things out loud', 'calls everyone "friend"', 'is suspicious of strangers']
const WANTS = ['to pay off a debt', 'to find a missing sibling', 'revenge on a former partner', 'to leave town for good', 'to be taken seriously', 'a quiet life', 'to sell a stolen heirloom', 'to protect a secret', 'to win back a lost love', 'to be paid, always', 'to see the sea once', 'proof that the old stories are true']
const SECRETS = ['works for the thieves guild', 'saw something at the old mill', 'is not who they claim to be', 'owes money to dangerous people', 'hides a fugitive in the cellar', 'can do a little magic', 'stole from the temple', 'is a spy for a rival lord', 'knows where a body is buried', 'has no secrets at all, sadly']

export interface Npc { name: string; species: string; job: string; look: string; manner: string; wants: string; secret: string }
export function makeNpc(): Npc {
  const [species, style] = pick(SPECIES)
  return { name: makeName(style), species, job: pick(JOBS), look: pick(LOOKS), manner: pick(MANNERS), wants: pick(WANTS), secret: pick(SECRETS) }
}

const INN_A = ['Gilded', 'Prancing', 'Rusty', 'Sleeping', 'Drunken', 'Laughing', 'Crooked', 'Silver', 'Salty', 'Wandering', 'Broken', 'Golden', 'Howling', 'Lucky', 'Weary', 'Red']
const INN_B = ['Goose', 'Stag', 'Anchor', 'Lantern', 'Dragon', 'Barrel', 'Mermaid', 'Hound', 'Kettle', 'Crown', 'Boar', 'Owl', 'Wheel', 'Fiddle', 'Toad', 'Gull']
const INN_DETAIL = ['the stew has not changed in years', 'a bard plays the same three songs', 'the cellar floods at high tide', 'a regular sits in the same corner every night', 'the owner collects odd hats', 'rooms are cheap, the beds are not soft', 'a notice board full of odd jobs', 'card games run until dawn', 'a ghost is said to knock at midnight', 'the ale is brewed out back']
export function makeTavern() {
  const name = Math.random() < 0.75 ? `The ${pick(INN_A)} ${pick(INN_B)}` : `The ${pick(INN_B)} and ${pick(INN_B)}`
  return { name, owner: `${makeName()} (${pick(['cheerful', 'grumpy', 'nosy', 'quiet', 'shrewd', 'tired'])})`, detail: pick(INN_DETAIL) }
}

const SHOPS = ['Weapons', 'Armour', 'Potions', 'Books and maps', 'General goods', 'Curios', 'Clothes', 'Herbs', 'Jewellery', 'Boats and rope']
const SHOP_NAMES = ['{n}\'s {k}', 'The {a} {k}', '{n} and Daughters', 'The {a} Shelf', 'Odds and Ends of {n}']
const SHOP_A = ['Honest', 'Little', 'Old', 'Second', 'Lucky', 'Hidden', 'Corner', 'Bent']
const SHOP_DETAIL = ['haggles hard but fairly', 'gives a discount to anyone who makes them laugh', 'has one item that is not for sale, whatever the price', 'is closing down soon', 'keeps a parrot that insults customers', 'knows every rumour in town', 'sells fakes alongside the real thing', 'only opens after dark']
export function makeShop() {
  const kind = pick(SHOPS)
  const owner = makeName(pick(Object.keys(NAME_STYLES) as NameStyle[]))
  const name = pick(SHOP_NAMES).replace('{n}', owner.split(' ')[0]).replace('{k}', kind.split(' ')[0]).replace('{a}', pick(SHOP_A))
  return { name, sells: kind, owner, detail: `The owner ${pick(SHOP_DETAIL)}.` }
}

const HOOK_WHO = ['A frightened child', 'The local priest', 'A dying soldier', 'A merchant in a hurry', 'An old friend', 'A masked stranger', 'The mayor', 'A talking raven', 'A letter with no sender', 'A rival adventurer']
const HOOK_WHAT = ['asks for help finding', 'offers good gold to retrieve', 'warns the party about', 'begs them to destroy', 'wants them to escort', 'needs proof of', 'swears they saw', 'is hunted because of']
const HOOK_OBJ = ['a stolen bell', 'a missing caravan', 'the old lighthouse', 'a cursed coin', 'a lost heir', 'a sunken shrine', 'a sealed letter', 'a beast in the marsh', 'a map drawn on skin', 'the smugglers\' cove', 'a statue that weeps', 'an empty village']
const HOOK_TWIST = ['but they are lying about why', 'and someone else is already looking', 'but it is a trap', 'and the reward is not theirs to give', 'but the thing does not want to be found', 'and time is short', 'but the town guard must not know', 'and it is linked to a party member\'s past']
export function makeHook() { return { hook: `${pick(HOOK_WHO)} ${pick(HOOK_WHAT)} ${pick(HOOK_OBJ)}, ${pick(HOOK_TWIST)}.` } }

const LOOT_SMALL = ['a silver ring', 'a pouch of copper', 'a wax-sealed letter', 'a bone die', 'a small brass key', 'a pressed flower in a locket', 'a half-eaten apple', 'a map fragment', 'a vial of murky liquid', 'a lucky rabbit foot', 'a carved wooden owl', 'a tarnished medal']
export function makeLoot(level = 1) {
  const coins = Math.max(1, Math.round((Math.random() * 20 + 5) * level))
  const n = 1 + Math.floor(Math.random() * 3)
  const items = Array.from({ length: n }, () => pick(LOOT_SMALL))
  return { coins: `${coins} gp`, items: [...new Set(items)].join(', ') }
}

export const GENERATORS = {
  name: { label: 'Name', make: () => ({ name: makeName() }) },
  npc: { label: 'Person', make: makeNpc },
  tavern: { label: 'Inn', make: makeTavern },
  shop: { label: 'Shop', make: makeShop },
  hook: { label: 'Adventure hook', make: makeHook },
  loot: { label: 'Loot', make: () => makeLoot(1) },
} as const
export type GeneratorId = keyof typeof GENERATORS

/** Field labels, in order, for showing a result. */
export const FIELD_LABELS: Record<string, string> = {
  name: 'Name', species: 'Species', job: 'Job', look: 'Looks', manner: 'Manner', wants: 'Wants', secret: 'Secret',
  owner: 'Owner', detail: 'Detail', sells: 'Sells', hook: 'Hook', coins: 'Coins', items: 'Items',
}
