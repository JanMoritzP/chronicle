// npx esbuild scripts/test-spells.ts --bundle --platform=node --outfile=<tmp>/test-spells.js && node <tmp>/test-spells.js
import { levelFromSub, newSpell, spellCounts, spellRules, spellsFromText, spellsOf } from '../web/src/lib/spells'
import { emptyCharacter, type Sheet } from '../web/src/lib/sheet'
import { editionFilter, preferEdition } from '../web/src/lib/library'

let failed = 0
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }

const ch = (classes: { name: string; level: number; subclass?: string }[], over: Partial<Sheet> = {}, ruleset: '5e' | '5e-2024' = '5e') =>
  ({ ...emptyCharacter(ruleset), abilities: { str: 10, dex: 10, con: 10, int: 16, wis: 14, cha: 12 }, classes, ...over }) as Sheet

// the 2014 rules
const [wiz] = spellRules(ch([{ name: 'Wizard', level: 5 }]))
check('a wizard prepares int modifier + level', wiz.mode === 'prepared' && wiz.spells === 8 && wiz.book, JSON.stringify(wiz))
check('a wizard of level 5 knows 4 cantrips and casts up to level 3', wiz.cantrips === 4 && wiz.maxLevel === 3)
const [cle] = spellRules(ch([{ name: 'Cleric', level: 1 }]))
check('a cleric prepares wis modifier + level, at least one', cle.mode === 'prepared' && cle.spells === 3 && cle.cantrips === 3 && !cle.book)
const [pal] = spellRules(ch([{ name: 'Paladin', level: 5 }]))
check('a paladin prepares cha modifier + half its level', pal.spells === 3 && pal.maxLevel === 2 && pal.cantrips === null)
check('a paladin of level 1 does not cast yet in 2014', spellRules(ch([{ name: 'Paladin', level: 1 }])).length === 0)
const [sor] = spellRules(ch([{ name: 'Sorcerer', level: 3 }]))
check('a sorcerer knows its spells from the table', sor.mode === 'known' && sor.spells === 4 && sor.cantrips === 4)
const [wl] = spellRules(ch([{ name: 'Warlock', level: 5 }]))
check('a warlock casts up to its pact slot level', wl.mode === 'known' && wl.maxLevel === 3 && wl.spells === 6)
check('a fighter casts nothing', spellRules(ch([{ name: 'Fighter', level: 5 }])).length === 0)
const [ek] = spellRules(ch([{ name: 'Fighter', level: 3, subclass: 'Eldritch Knight' }]))
check('an eldritch knight knows spells as a third caster', ek?.mode === 'known' && ek.spells === 3 && ek.cantrips === 2 && ek.maxLevel === 1)
check('multiclass gives one line per casting class', spellRules(ch([{ name: 'Wizard', level: 2 }, { name: 'Cleric', level: 1 }, { name: 'Fighter', level: 1 }])).map((r) => r.name).join() === 'Wizard,Cleric')

// the 2024 rules: the counts come from the class table the library brings
const table = { wizard: [{ name: 'Cantrips', at: (l: number) => (l >= 4 ? '4' : '3') }, { name: 'Prepared Spells', at: (l: number) => String(l + 3) }] }
const [w24] = spellRules(ch([{ name: 'Wizard', level: 3 }], {}, '5e-2024'), {}, table)
check('a 2024 class prepares what its table says', w24.mode === 'prepared' && w24.spells === 6 && w24.cantrips === 3, JSON.stringify(w24))
const [s24] = spellRules(ch([{ name: 'Sorcerer', level: 3 }], {}, '5e-2024'))
check('a 2024 sorcerer prepares and knows cantrips by the 2024 table', s24.mode === 'prepared' && s24.spells === 6 && s24.cantrips === 4 && s24.maxLevel === 2, JSON.stringify(s24))
const [x24] = spellRules(ch([{ name: 'Mystic', level: 3 }], {}, '5e-2024'), { mystic: { caster: 'full' } })
check('without a table a homebrew class\'s 2024 counts are unknown, not guessed', x24.spells === null && x24.maxLevel === 2)

// counting
const list = [
  { name: 'Fire Bolt', level: 0 }, { name: 'Light', level: 0 },
  { name: 'Shield', level: 1, prepared: true }, { name: 'Sleep', level: 1 }, { name: 'Fireball', level: 3, prepared: true }, { name: 'Bless', level: 1, always: true, prepared: true },
]
check('prepared casters count the prepared ones, not the always prepared', JSON.stringify(spellCounts(list, wiz)) === '{"cantrips":2,"spells":2}')
check('known casters count every spell', spellCounts(list, sor).spells === 3)
const multi = spellRules(ch([{ name: 'Wizard', level: 2 }, { name: 'Cleric', level: 1 }]))
const tagged = [{ name: 'Shield', level: 1, class: 'Wizard' }, { name: 'Bless', level: 1, class: 'cleric' }, { name: 'Light', level: 0 }]
check('with several classes a spell counts for its own class', spellsOf(tagged, 'Cleric', multi).map((s) => s.name).join() === 'Bless')
check('with one class a spell without a class is its own', spellsOf([{ name: 'Light', level: 0 }], 'Wizard', [wiz]).length === 1)

// new spells
check('a preparing class has a new spell ready', newSpell({ name: 'Bless', level: 1 }, cle, false).prepared === true)
check('a wizard adds to the spellbook unprepared', newSpell({ name: 'Shield', level: 1, key: 'spell:shield' }, wiz, false).prepared === undefined && newSpell({ name: 'Shield', level: 1, key: 'spell:shield' }, wiz, false).key === 'spell:shield')
check('a cantrip is never prepared', newSpell({ name: 'Light', level: 0 }, cle, false).prepared === undefined)
check('with several classes the class is kept', newSpell({ name: 'Bless', level: 1 }, cle, true).class === 'Cleric')

// library lines and the old text
check('levels from library lines', levelFromSub('Cantrip · Evocation') === 0 && levelFromSub('Level 3 · Evocation') === 3 && levelFromSub('CR 1 · beast') === null)
const known: Record<string, number> = { bless: 1, 'cure wounds': 1, 'magic missile': 1 }
const lookup = (n: string) => (n.toLowerCase() in known ? { level: known[n.toLowerCase()], key: `spell:${n.toLowerCase()}` } : null)
const t = spellsFromText('Cantrips (3): Sacred Flame, Guidance, Light\nPrepared: Bless, Cure Wounds, Homebrew Glow\nLevel 1 (2): Magic Missile, Shield\nAsk the GM about the relic', lookup)
check('lines with a level become entries', t.list.filter((s) => s.level === 0).length === 3 && t.list.some((s) => s.name === 'Shield' && s.level === 1))
check('prepared lines are prepared, with their level from the library', t.list.find((s) => s.name === 'Cure Wounds')?.prepared === true && t.list.find((s) => s.name === 'Bless')?.key === 'spell:bless')
check('what has no level stays in the text', t.rest === 'Prepared: Homebrew Glow\nAsk the GM about the relic', JSON.stringify(t.rest))
check('the list is sorted by level, then name', t.list[0].level === 0 && t.list.at(-1)!.level === 1 && t.list[0].name === 'Guidance')
check('a spell named twice is listed once', spellsFromText('Level 1: Shield\nLevel 1: Shield', lookup).list.length === 1)

// both editions in the library: a 2014 character gets the 2014 copy, a 2024 one the 2024 copy, and an older library what it has
const copies = [{ name: 'Fireball', system: '5e-2024', key: 'a' }, { name: 'Fireball', system: '5e-2014', key: 'b' }, { name: 'Shield', system: '5e-2024', key: 'c' }, { name: 'Glimmer', system: '', key: 'd' }]
check('the copy of the 2014 rules for a 2014 character', preferEdition(copies, '5e').map((x) => x.key).join() === 'b,c,d', preferEdition(copies, '5e').map((x) => x.key).join())
check('the copy of the 2024 rules for a 2024 character', preferEdition(copies, '5e-2024').map((x) => x.key).join() === 'a,c,d')
const index = { version: 1, sources: {}, rows: [
  ['spell:srd-2024_fireball', 'spell', 'Fireball', 'srd-2024', ''], ['spell:srd_fireball', 'spell', 'Fireball', 'srd-2014', ''],
  ['spell:srd-2024_shield', 'spell', 'Shield', 'srd-2024', ''], ['creature:srd_goblin', 'creature', 'Goblin', 'srd-2014', ''], ['creature:srd-2024_goblin', 'creature', 'Goblin', 'srd-2024', ''],
  ['class:srd-2024_wizard', 'class', 'Wizard', 'srd-2024', ''],
] } as any
const left = index.rows.filter(editionFilter(index, '5e')).map((r: string[]) => r[0])
check('pickers of a 2014 sheet hide the 2024 copy when there is a 2014 one', !left.includes('spell:srd-2024_fireball') && left.includes('spell:srd_fireball') && !left.includes('creature:srd-2024_goblin'), JSON.stringify(left))
check('but keep a 2024 entry the library has no 2014 copy of, and leave other categories alone', left.includes('spell:srd-2024_shield') && left.includes('class:srd-2024_wizard'))
check('pickers of a 2024 sheet hide the 2014 copies', !index.rows.filter(editionFilter(index, '5e-2024')).some((r: string[]) => r[3] === 'srd-2014'))

console.log(failed ? `\n${failed} FAILED` : '\nall passed')
process.exit(failed ? 1 : 0)
