import { buildCharacter, CLASSES, scoresAt, extraSkillCount, finalScores, grantedSkills, languagesOf, levelOnePicks, pointsSpent, problems, rollScores, spellPicks, startingGold, suggestedScores, type Choices } from '../web/src/lib/builder'
import { homebrewCatalog, type HomebrewOption } from '../web/src/lib/homebrew'
import { characterLevel, initiativeBonus, proficiency, saveBonus, skillBonus, spellDC } from '../web/src/lib/sheet'

let failed = 0
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }

const fighter = CLASSES.find((c) => c.id === 'fighter')!
const base: Choices = {
  ruleset: '5e', name: 'Brann', classId: 'fighter', speciesId: 'dwarf', backgroundId: 'soldier',
  base: suggestedScores(fighter), bonus: {}, skills: ['perception', 'survival'],
}

check('the standard array goes to what the class needs first', JSON.stringify(suggestedScores(fighter)) === JSON.stringify({ str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 }))
check('a 2014 hill dwarf adds 2 to Constitution and 1 to Wisdom', finalScores(base).con === 15 && finalScores(base).wis === 11)
check('the background and species give their skills', grantedSkills(base).join() === 'athletics,intimidation')
check('nothing is missing from a full set of choices', problems(base).length === 0, problems(base).join(' '))
check('too few skills is named', problems({ ...base, skills: ['perception'] }).some((p) => p.includes('Choose 2 skills')))
check('a missing name is named', problems({ ...base, name: ' ' }).some((p) => p.includes('name')))

const s = buildCharacter(base)
check('a level 1 fighter: hit die plus Constitution plus dwarven toughness', s.hp.max === 13 && s.hp.current === 13)
check('chain mail, a shield and the Defense style make 19', s.ac.value === 19)
check('one d10 hit die', s.hitDice?.length === 1 && s.hitDice[0].sides === 10 && s.hitDice[0].total === 1)
check('proficient in Strength and Constitution saves', saveBonus(s, 'str') === 4 && saveBonus(s, 'con') === 4 && saveBonus(s, 'dex') === 2)
check('chosen and granted skills both count', skillBonus(s, 'athletics') === 4 && skillBonus(s, 'perception') === 2 && skillBonus(s, 'stealth') === 2)
check('level 1, proficiency +2, a character sheet', characterLevel(s) === 1 && proficiency(s) === 2 && s.kind === 'character')
check('a dwarf walks 25 feet and sees in the dark', s.speed.walk === 25 && s.senses.darkvision === 60)
check('the attacks are worked out, in stat block words the table rolls from', s.features.actions[0].text === 'Weapon attack: +4 to hit. Hit: 6 (1d8 + 2) slashing damage. Versatile (1d10).' && s.features.actions[0].attack?.ability === 'str', s.features.actions[0].text)
check('a dwarf keeps their extra hit point per level for later levels', s.hp.perLevel === 1)
check('a level 1 fighter counts one Second Wind, back on a short rest', s.features.traits.find((f) => f.name === 'Second Wind')?.usage?.type === 'rest')
check('a fighter casts nothing', !s.spellcasting?.ability && !(s.spellcasting?.slots ?? []).length)

const wiz = buildCharacter({ ...base, classId: 'wizard', speciesId: 'elf', backgroundId: 'sage', base: suggestedScores(CLASSES.find((c) => c.id === 'wizard')!), skills: ['investigation', 'insight'] })
check('a high elf wizard: Intelligence 16, two first-level slots, spell save DC 13', wiz.abilities.int === 16 && wiz.spellcasting?.ability === 'int' && wiz.spellcasting.slots[0]?.total === 2 && spellDC(wiz) === 13)
check('a wizard has 6 + Constitution hit points', wiz.hp.max === 6 + Math.floor((wiz.abilities.con - 10) / 2))

const halfElf: Choices = { ...base, speciesId: 'half-elf', bonus: { free: ['str', 'con', 'dex'] } }
check('a half-elf raises only two more scores', finalScores(halfElf).str === 16 && finalScores(halfElf).con === 14 && finalScores(halfElf).dex === 14)

const modern: Choices = { ...base, ruleset: '5e-2024', speciesId: 'dwarf', backgroundId: 'soldier', bonus: { plus2: 'str', plus1: 'con' } }
check('2024: the background raises the scores, the species does not', finalScores(modern).str === 17 && finalScores(modern).con === 14 && finalScores(modern).wis === 10)
check('2024: three +1 instead', finalScores({ ...modern, bonus: { spread: true } }).dex === 15)
check('2024: a score the background does not list is not raised', finalScores({ ...modern, bonus: { plus2: 'cha', plus1: 'con' } }).cha === 8)
check('2024: the background feat is on the sheet', buildCharacter(modern).features.traits.some((f) => f.name.startsWith('Savage Attacker')))
check('2024: the choice of raised scores is asked for', problems({ ...modern, bonus: {} }).some((p) => p.includes('background raises')))
check('2024 dwarves see 120 feet', buildCharacter(modern).senses.darkvision === 120)
check('2024 paladins have spell slots at level 1, 2014 ones do not', buildCharacter({ ...modern, classId: 'paladin', skills: ['insight', 'medicine'] }).spellcasting?.slots[0]?.total === 2 && !buildCharacter({ ...base, classId: 'paladin', skills: ['insight', 'medicine'] }).spellcasting?.slots.length)

check('point buy counts 27 points for 15, 15, 15, 8, 8, 8', pointsSpent({ str: 15, dex: 15, con: 15, int: 8, wis: 8, cha: 8 }) === 27)
let i = 0
const fixed = () => [0.99, 0.0, 0.5, 0.99][i++ % 4]
check('4d6 drops the lowest die', rollScores(fixed)[0] === 6 + 6 + 4)
check('scores never go above 20', finalScores({ ...base, base: { ...base.base, con: 20 } }).con === 20)


// homebrew: a class, species and background of your own, next to the rules' own
const hb: HomebrewOption[] = [
  { id: 'page:k', category: 'class', name: 'Storm knight', from: 'this world', rules: { die: 12, primary: ['str'], saves: ['str', 'cha'], skills: { count: 1, from: ['athletics', 'nonsense'] }, armor: { base: 14, dex: 'max2', shield: true, note: 'scale mail and shield' }, features: [{ name: 'Thunder strike', text: '1d6 thunder.' }], attacks: [{ name: 'Maul', ability: 'str', damage: '2d6' }], kit: [{ name: 'Maul', equipped: true }] } },
  { id: 'lib:species:hb.x.tidekin', category: 'species', name: 'Tidekin', from: 'Sea book', rules: { size: 'Small', speed: 25, darkvision: 60, asi: { wis: 2, cha: 9 }, hpPerLevel: 1, skills: ['survival'], traits: [{ name: 'Tidal lungs', text: 'Breathe water.' }], languages: 'Common, Aquan' } },
  { id: 'page:b', category: 'background', name: 'Lighthouse keeper', from: 'this world', rules: { skills: ['perception', 'insight', 'arcana'], tools: "Navigator's tools", abilities: ['wis', 'con', 'int'], feat: 'Alert' } },
]
const cat = homebrewCatalog('5e', hb)
const hc: Choices = { ...base, classId: 'page:k', speciesId: 'lib:species:hb.x.tidekin', backgroundId: 'page:b', skills: ['athletics'] }
check('homebrew is offered next to the rules', cat.classes.some((c) => c.id === 'page:k') && cat.classes.some((c) => c.id === 'fighter'))
check('homebrew rules are made safe (unknown skills dropped, raises capped at 3)', cat.classes.find((c) => c.id === 'page:k')!.skills.from.length === 1 && cat.species.find((s) => s.name === 'Tidekin')!.asi!.cha === 3)
check('a background keeps two skills at most', cat.backgrounds.find((b) => b.id === 'page:b')!.skills.length === 2)
check('nothing is missing with homebrew choices', problems(hc, cat).length === 0, problems(hc, cat).join(' '))
const hs = buildCharacter(hc, cat)
check('the homebrew class sets hit points with the species toughness', hs.hp.max === 12 + Math.floor((finalScores(hc, cat).con - 10) / 2) + 1, String(hs.hp.max))
check('the homebrew armor class is base + Dexterity (at most 2) + shield', hs.ac.value === 14 + Math.min(2, Math.floor((base.base.dex - 10) / 2)) + 2, String(hs.ac.value))
check('homebrew features and traits are on the sheet', hs.features.traits.some((f) => f.name === 'Thunder strike') && hs.features.traits.some((f) => f.name === 'Tidal lungs'))
check('the homebrew species raises its scores in 2014', finalScores(hc, cat).wis === base.base.wis + 2)
check('the 2024 rules ignore a species raise', homebrewCatalog('5e-2024', hb).species.find((s) => s.name === 'Tidekin')!.asi === undefined)
check('homebrew skills come from the species and background', grantedSkills(hc, cat).join() === 'perception,insight,survival', grantedSkills(hc, cat).join())
check('a 2024 homebrew background without raises asks for none', problems({ ...hc, ruleset: '5e-2024', bonus: {} }, homebrewCatalog('5e-2024', [hb[0], hb[1], { ...hb[2], rules: { skills: ['perception', 'insight'], tools: '' } }])).length === 0)
// starting spells go into the spell list, by level, prepared where the class prepares them
const book = wiz.spellList ?? []
check('a wizard starts with cantrips and a spellbook in the list', book.some((x) => x.name === 'Fire Bolt' && x.level === 0) && book.some((x) => x.name === 'Magic Missile' && x.level === 1 && !x.prepared), JSON.stringify(book))
check('nothing is left in the text when every spell went into the list', wiz.spells === '')
const cleric = buildCharacter({ ...base, classId: 'cleric', base: suggestedScores(CLASSES.find((c) => c.id === 'cleric')!), skills: ['insight', 'religion'] })
check('a cleric has its spells prepared', (cleric.spellList ?? []).filter((x) => x.level === 1).every((x) => x.prepared) && (cleric.spellList ?? []).some((x) => x.name === 'Bless'))
check('a fighter has no spells', !buildCharacter(base).spellList)

// ---- level 1 picks: fighting style, subclass, species choices, languages, expertise, spells and equipment
const archer = buildCharacter({ ...base, options: { fightingStyle: 'Archery' }, kit: 'archer' })
check('an archer fighter: leather armor, +2 to hit with the longbow, no Defense', archer.ac.value === 11 + 2 && archer.features.actions[0].text.includes('+6 to hit') && archer.features.traits.some((f) => f.name === 'Fighting Style: Archery'), archer.features.actions[0].text)
const duelist = buildCharacter({ ...base, options: { fightingStyle: 'Dueling' } })
check('Dueling adds 2 to one-handed melee damage, not to the crossbow', duelist.features.actions[0].text.includes('(1d8 + 4)') && duelist.features.actions[1].text.includes('(1d8 + 2)') && duelist.features.actions[0].attack?.toDamage === 2, duelist.features.actions.map((a) => a.text).join(' | '))
check('Defense needs armor: a fighter with gold has none', buildCharacter({ ...base, kit: 'gold' }).ac.value === 10 + 2 && !buildCharacter({ ...base, kit: 'gold' }).ac.note.includes('Defense'))
const goldFighter = buildCharacter({ ...base, kit: 'gold' })
check('gold instead of a kit: no gear, the class gold and an unarmed strike', !goldFighter.inventory!.length && goldFighter.currency!.gp === startingGold(base) && goldFighter.features.actions[0].name === 'Unarmed strike', JSON.stringify(goldFighter.currency))
check('a barbarian with gold keeps Unarmored Defense', buildCharacter({ ...base, classId: 'barbarian', kit: 'gold', skills: ['athletics', 'survival'] }).ac.note === 'Unarmored Defense')
check('2024 gold adds the background 50 gp', startingGold({ ruleset: '5e-2024', classId: 'fighter' }) === 205 && startingGold({ ruleset: '5e', classId: 'fighter' }) === 125)

const warlock: Choices = { ...base, classId: 'warlock', speciesId: 'tiefling', backgroundId: 'criminal', base: suggestedScores(CLASSES.find((c) => c.id === 'warlock')!), skills: ['arcana', 'history'] }
check('a 2014 warlock picks a patron at level 1', levelOnePicks(warlock).some((p) => p.id === 'subclass' && p.options.some((o) => o.value === 'The Fiend')))
check('no patron chosen is named', problems(warlock).some((p) => p.includes('otherworldly patron')), problems(warlock).join(' '))
check('a 2024 warlock picks no subclass at level 1', !levelOnePicks({ ...warlock, ruleset: '5e-2024' }).some((p) => p.id === 'subclass'))
const wl = buildCharacter({ ...warlock, options: { subclass: 'The Great Old One' } })
check('a patron typed by name goes on the class', wl.classes?.[0]?.subclass === 'The Great Old One')
check('a 2014 tiefling knows Thaumaturgy, which does not count as a warlock cantrip', (wl.spellList ?? []).some((s) => s.name === 'Thaumaturgy' && s.always))
check('a warlock has one Pact Magic slot apart from other slots', wl.spellcasting?.pact?.level === 1 && wl.spellcasting.pact.total === 1 && !wl.spellcasting.slots.length)
const draco = buildCharacter({ ...warlock, classId: 'sorcerer', options: { subclass: 'Draconic Bloodline' }, skills: ['deception', 'intimidation'] })
check('a draconic sorcerer has a hit point more and armor class 13 + Dexterity', draco.hp.max === 6 + Math.floor((draco.abilities.con - 10) / 2) + 1 && draco.ac.value === 13 + Math.floor((draco.abilities.dex - 10) / 2), `${draco.hp.max} ${draco.ac.value}`)

const dragon: Choices = { ...base, speciesId: 'dragonborn', options: { ancestry: 'Silver' } }
const db = buildCharacter(dragon)
check('a silver dragonborn resists cold and says so on the breath weapon', db.resistances === 'cold' && db.features.traits.some((t) => t.name === 'Breath Weapon' && t.text.includes('cold')) && db.species.includes('silver'))
check('a dragonborn without an ancestry is asked for one', problems({ ...dragon, options: {} }).some((p) => p.includes('draconic ancestry')))

const halfElfRogue: Choices = { ...base, classId: 'rogue', speciesId: 'half-elf', backgroundId: 'urchin', bonus: { free: ['dex', 'con'] }, skills: ['acrobatics', 'deception', 'insight', 'perception'], extraSkills: ['arcana', 'history'], expertise: ['stealth', 'perception'], languages: ['Draconic'] }
check('a half-elf rogue has no open choices when everything is chosen', problems(halfElfRogue).length === 0, problems(halfElfRogue).join(' '))
check('a half-elf chooses two skills of their own', extraSkillCount(halfElfRogue) === 2 && problems({ ...halfElfRogue, extraSkills: [] }).some((p) => p.includes('2 more skills')))
check('a rogue is asked for expertise', problems({ ...halfElfRogue, expertise: [] }).some((p) => p.includes('expertise')))
const rogue = buildCharacter(halfElfRogue)
check('expertise doubles the proficiency bonus', rogue.profs!.skills.stealth === 'e' && skillBonus(rogue, 'stealth') === skillBonus(rogue, 'acrobatics') + 2, `${skillBonus(rogue, 'stealth')} ${skillBonus(rogue, 'acrobatics')}`)
check('the chosen skills of your own count', rogue.profs!.skills.arcana === 'p' && rogue.profs!.skills.history === 'p')
check('the chosen language joins the ones the species gives', rogue.languages === 'Common, Elvish, Draconic', rogue.languages)
check('a language not yet chosen is named, and the sheet still says how many are open', problems({ ...halfElfRogue, languages: [] }).some((p) => p.includes('1 more language')) && buildCharacter({ ...halfElfRogue, languages: [] }).languages.endsWith('and 1 more'))
check('a sage background leaves two languages open', languagesOf({ ruleset: '5e', speciesId: 'dwarf', backgroundId: 'sage' }).open === 2 && languagesOf({ ruleset: '5e', speciesId: 'dwarf', backgroundId: 'sage' }).known.join() === 'Common,Dwarvish')
check('languages are not in the tools line any more', !buildCharacter({ ...base, backgroundId: 'sage', languages: ['Elvish', 'Giant'] }).profs!.tools.toLowerCase().includes('language'))

const human24: Choices = { ...modern, speciesId: 'human', backgroundId: 'farmer', bonus: { spread: true }, options: { originFeat: 'Alert' }, extraSkills: ['stealth'], languages: ['Elvish', 'Orc'] }
const h24 = buildCharacter(human24)
check('a 2024 human farmer with Alert: Tough adds 2 hit points, Alert the proficiency bonus to initiative', h24.hp.max === 10 + Math.floor((finalScores(human24).con - 10) / 2) + 2 && initiativeBonus(h24) === Math.floor((h24.abilities.dex - 10) / 2) + 2, `${h24.hp.max} ${initiativeBonus(h24)}`)
check('Tough is kept for later levels', h24.hp.perLevel === 2)
check('both feats are on the sheet with what they do', h24.features.traits.some((f) => f.name === 'Tough (feat)' && f.text.includes('2')) && h24.features.traits.some((f) => f.name === 'Alert (feat)'))
check('the Skilled feat gives three skills of your own', extraSkillCount({ ...human24, options: { originFeat: 'Skilled' } }) === 4)
check('a 2024 human is asked for their Versatile feat', problems({ ...human24, options: {} }).some((p) => p.includes('origin feat')))

const drow = buildCharacter({ ...modern, speciesId: 'elf', options: { lineage: 'Drow' }, languages: ['Elvish', 'Undercommon'] })
check('a drow sees 120 feet and knows Dancing Lights', drow.senses.darkvision === 120 && (drow.spellList ?? []).some((s) => s.name === 'Dancing Lights' && s.level === 0) && drow.species === 'Elf (drow)')
check('a wood elf walks 35 feet', buildCharacter({ ...modern, speciesId: 'elf', options: { lineage: 'Wood elf' } }).speed.walk === 35)
const infernal = buildCharacter({ ...modern, speciesId: 'tiefling', options: { legacy: 'Infernal' } })
check('an infernal tiefling resists fire and knows Fire Bolt and Thaumaturgy', infernal.resistances === 'fire' && ['Fire Bolt', 'Thaumaturgy'].every((n) => (infernal.spellList ?? []).some((s) => s.name === n)))
check('a fighter with species cantrips casts them with a set ability', infernal.spellcasting?.ability === 'int')
check('a 2014 high elf is asked for a wizard cantrip', levelOnePicks({ ...base, speciesId: 'elf' }).some((p) => p.id === 'cantrip'))

check('spells to choose: a 2014 cleric prepares Wisdom + 1', spellPicks({ ...base, classId: 'cleric', base: suggestedScores(CLASSES.find((c) => c.id === 'cleric')!) })?.spells === 3 + 1)
check('spells to choose: a 2024 paladin prepares two and has no cantrips, a 2014 one casts nothing yet', spellPicks({ ...modern, classId: 'paladin' })?.spells === 2 && spellPicks({ ...modern, classId: 'paladin' })?.cantrips === 0 && spellPicks({ ...base, classId: 'paladin' }) === null)
check('spells to choose: a wizard fills a spellbook of six', spellPicks({ ...base, classId: 'wizard' })?.book === true && spellPicks({ ...base, classId: 'wizard' })?.spells === 6)
const pick: Choices = { ...base, classId: 'cleric', options: { subclass: 'Knowledge Domain' }, skills: ['insight', 'history'], spells: [{ name: 'Guidance', level: 0, key: 'srd:guidance' }, { name: 'Bless', level: 1 }] }
const pc = buildCharacter(pick)
check('chosen spells replace the suggestions, prepared where the class prepares', (pc.spellList ?? []).length === 2 && pc.spellList!.find((s) => s.name === 'Bless')?.prepared === true && pc.spellList!.find((s) => s.name === 'Guidance')?.key === 'srd:guidance' && pc.spells === '')
const life = buildCharacter({ ...pick, options: { subclass: 'Life Domain' } })
check('a 2014 Life Domain cleric has Bless and Cure Wounds always prepared, Bless chosen too', (life.spellList ?? []).length === 3 && life.spellList!.filter((s) => s.always).map((s) => s.name).join() === 'Bless,Cure Wounds', JSON.stringify(life.spellList))
check('a domain chosen at level 1 is on the sheet', life.classes?.[0]?.subclass === 'Life Domain')
check('without chosen spells the suggestions stay', (buildCharacter({ ...pick, spells: undefined }).spellList ?? []).some((s) => s.name === 'Sacred Flame'))

// ---- 2024 kits, training, orders, Magic Initiate, the 2014 ranger, higher levels ----
{
  const { kitsOf, MI_SPELLS, targetLevel, asiFor } = await import('../web/src/lib/builder')
  const m24 = (over: Partial<Choices>): Choices => ({ ...modern, ...over })
  const f24 = buildCharacter(m24({ classId: 'fighter', skills: ['athletics', 'perception'] }))
  check('a 2024 fighter starts with the 2024 kit', f24.inventory!.some((i) => i.name === 'Flail') && f24.currency!.gp === 50 + 4 && kitsOf(fighter, '5e-2024')[0].gold === 4)
  check('and masters three of its weapons', f24.features.actions.filter((a) => a.attack?.mastery).map((a) => `${a.name}:${a.attack!.mastery}`).join(' ') === 'Greatsword:Graze Flail:Sap Javelin:Slow', f24.features.actions.map((a) => a.attack?.mastery).join(' '))
  check('a Weapon Mastery trait says which', f24.features.traits.some((t) => t.name === 'Weapon Mastery' && /Graze with the greatsword/.test(t.text)))
  check('armor class follows the armor: chain mail and Defense', f24.ac.auto === true && f24.ac.value === 17 && f24.ac.note === 'chain mail, Defense', JSON.stringify(f24.ac))
  check('armor and weapon training are on the sheet', f24.profs!.armor === 'light armor, medium armor, heavy armor, shields' && f24.profs!.weapons === 'simple weapons, martial weapons')
  const old = buildCharacter({ ...base, classId: 'fighter', skills: ['athletics', 'perception'] })
  check('a 2014 fighter keeps the 2014 kit and no masteries', old.inventory!.some((i) => i.name === 'Longsword') && !old.features.actions.some((a) => a.attack?.mastery) && old.ac.value === 19)
  check('Alert is no longer a fixed initiative', buildCharacter(m24({ classId: 'fighter', backgroundId: 'guard', skills: ['acrobatics', 'history'] })).initiative === undefined)

  const cl = m24({ classId: 'cleric', skills: ['insight', 'medicine'] })
  check('a 2024 cleric chooses a divine order, Protector unless they choose', levelOnePicks(cl).some((p) => p.id === 'divineOrder' && p.default === 'Protector'))
  const prot = buildCharacter(cl)
  check('a Protector trains in heavy armor and martial weapons', /heavy armor/.test(prot.profs!.armor!) && /martial weapons/.test(prot.profs!.weapons!) && prot.features.traits.some((t) => t.name === 'Divine Order: Protector'))
  check('a Thaumaturge chooses one more cantrip', spellPicks({ ...cl, options: { divineOrder: 'Thaumaturge' } })!.cantrips === spellPicks(cl)!.cantrips + 1)

  const acolyte = m24({ classId: 'fighter', backgroundId: 'acolyte', skills: ['athletics', 'perception'] })
  const miPicks = levelOnePicks(acolyte).filter((p) => p.id.startsWith('mi0'))
  check('Magic Initiate asks for an ability, two cantrips and a spell, with defaults', miPicks.map((p) => p.id).join(' ') === 'mi0Ability mi0Cantrip1 mi0Cantrip2 mi0Spell' && miPicks.every((p) => p.default))
  const ac = buildCharacter({ ...acolyte, options: { mi0Cantrip1: 'Light', mi0Cantrip2: 'Thaumaturgy', mi0Spell: 'Bless' } })
  check('its spells are on the sheet, always prepared and apart from a class', ['Light', 'Thaumaturgy', 'Bless'].every((n) => ac.spellList!.some((s) => s.name === n && s.always && s.class === 'Magic Initiate (Cleric)')))
  check('and a fighter casts them with Wisdom', ac.spellcasting!.ability === 'wis' && ac.features.traits.some((t) => /Bless is always prepared/.test(t.text)))
  check('the same cantrip twice is a problem', problems({ ...acolyte, options: { mi0Cantrip1: 'Light', mi0Cantrip2: 'Light' } }).some((p) => /two different/.test(p)))
  check('a human whose Versatile feat is Magic Initiate chooses the class', levelOnePicks(m24({ classId: 'fighter', speciesId: 'human', backgroundId: 'soldier', options: { originFeat: 'Magic Initiate' } })).some((p) => p.id === 'mi1Class'))
  check('the lists are the SRD\'s', MI_SPELLS.Wizard.cantrips.includes('Fire Bolt') && MI_SPELLS.Cleric.spells.includes('Guiding Bolt'))

  const ranger: Choices = { ...base, classId: 'ranger', skills: ['nature', 'stealth', 'survival'] }
  check('a 2014 ranger chooses a favored enemy and terrain', problems(ranger).some((p) => /favored enemy/.test(p)) && problems(ranger).some((p) => /favored terrain/.test(p)))
  const rs = buildCharacter({ ...ranger, options: { favoredEnemy: 'Undead', terrain: 'Forest' } })
  check('and they name the features', rs.features.traits.some((t) => t.name === 'Favored Enemy: Undead') && rs.features.traits.some((t) => t.name === 'Natural Explorer: Forest'))

  // higher levels
  check('the level is 1 to 20', targetLevel({}) === 1 && targetLevel({ level: 25 }) === 20 && targetLevel({ level: 0 }) === 1)
  check('ability score improvements go to the main score, then Constitution', JSON.stringify(asiFor({ str: 16, dex: 10, con: 14, int: 8, wis: 10, cha: 10 }, fighter)) === JSON.stringify({ str: 2 }) && JSON.stringify(asiFor({ str: 19, dex: 20, con: 14, int: 8, wis: 10, cha: 10 }, fighter)) === JSON.stringify({ str: 1, con: 1 }))
  const lv5 = buildCharacter({ ...base, classId: 'fighter', skills: ['athletics', 'perception'], level: 5, options: { subclass: 'Champion' } }, undefined, (l, sub) => (l === 5 ? [{ name: 'Extra Attack', text: 'Attack twice.' }] : l === 3 && sub ? [{ name: 'Improved Critical', text: 'Crit on 19.' }] : []))
  check('a level 5 fighter is built by levelling up', characterLevel(lv5) === 5 && lv5.classes![0].subclass === 'Champion' && lv5.hitDice![0].total === 5, JSON.stringify(lv5.classes))
  const conMod = Math.floor((finalScores({ ...base, classId: 'fighter', skills: [] }).con - 10) / 2)
  check('with average hit points and the dwarf\'s extra ones', lv5.hp.max === 10 + conMod + 1 + 4 * (6 + conMod + 1) && lv5.hp.current === lv5.hp.max, `${lv5.hp.max}`)
  check('the level 4 improvement on Strength', lv5.abilities.str === finalScores({ ...base, classId: 'fighter', skills: [] }).str + 2)
  check('the features found for each level', lv5.features.traits.some((t) => t.name === 'Extra Attack') && lv5.features.traits.some((t) => t.name === 'Improved Critical'))
  check('and the attack at the new proficiency bonus', proficiency(lv5) === 3 && /^Weapon attack: \+\d+ to hit/.test(lv5.features.actions[0].text) && lv5.features.actions[0].text !== old.features.actions[0].text)
  check('a subclass after level 1 is asked for only when the level reaches it', !levelOnePicks({ ...base, classId: 'fighter' }).some((p) => p.id === 'subclass') && levelOnePicks({ ...base, classId: 'fighter', level: 3 }).some((p) => p.id === 'subclass'))
}

// ---- spells above level 1 ----
{
  const sc = (id: string) => suggestedScores(CLASSES.find((c) => c.id === id)!)
  const wiz = spellPicks({ ...base, classId: 'wizard', base: sc('wizard'), level: 5 })!
  check('a 2014 wizard 5 has four cantrips and a spellbook of 14 up to level 3', wiz.cantrips === 4 && wiz.spells === 14 && wiz.maxLevel === 3 && wiz.book, JSON.stringify(wiz))
  const sor = spellPicks({ ...base, classId: 'sorcerer', base: sc('sorcerer'), level: 5 })!
  check('a 2014 sorcerer 5 knows five cantrips and six spells', sor.cantrips === 5 && sor.spells === 6 && sor.maxLevel === 3 && !sor.prepares, JSON.stringify(sor))
  const pal = { ...base, classId: 'paladin', base: sc('paladin'), level: 5 }
  const pp = spellPicks(pal)!
  check('a 2014 paladin 5 prepares Charisma + 2 of level 1 and 2', pp.cantrips === 0 && pp.maxLevel === 2 && pp.prepares && pp.spells === Math.max(1, Math.floor((scoresAt(pal).cha - 10) / 2) + 2), JSON.stringify(pp))
  const cl5 = spellPicks({ ...modern, classId: 'cleric', level: 5 })!
  check('a 2024 cleric 5 prepares nine spells and knows four cantrips', cl5.cantrips === 4 && cl5.spells === 9 && cl5.maxLevel === 3, JSON.stringify(cl5))
  check('a 2014 warlock 5 casts up to level 3', spellPicks({ ...base, classId: 'warlock', base: sc('warlock'), level: 5 })!.maxLevel === 3)
  check('a 2014 fighter 3 without a subclass casts nothing, an Eldritch Knight does', spellPicks({ ...base, classId: 'fighter', level: 3 }) === null && spellPicks({ ...base, classId: 'fighter', level: 3, options: { subclass: 'Eldritch Knight' } })?.cantrips === 2)
  const w3 = buildCharacter({ ...base, classId: 'wizard', base: sc('wizard'), skills: ['arcana', 'history'], level: 3, spells: [{ name: 'Fire Bolt', level: 0 }, { name: 'Shield', level: 1 }, { name: 'Misty Step', level: 2 }, { name: 'Fireball', level: 3 }] })
  check('the chosen spells keep their levels, and none above what the character casts', ['Shield:1', 'Misty Step:2'].every((x) => (w3.spellList ?? []).some((s) => `${s.name}:${s.level}` === x)) && !(w3.spellList ?? []).some((s) => s.name === 'Fireball'))
}

// ---- a monk's unarmed strike follows Martial Arts ----
{
  const { characterDerived } = await import('../web/src/lib/derived')
  const { levelUp } = await import('../web/src/lib/levelup')
  const { patchSheetLocal } = await import('../web/src/lib/sheet')
  const sc = suggestedScores(CLASSES.find((c) => c.id === 'monk')!)
  const unarmed = (s: ReturnType<typeof buildCharacter>) => s.features.actions.find((a) => /^Unarmed strike/.test(a.name))
  const m5 = buildCharacter({ ...base, classId: 'monk', base: sc, skills: ['acrobatics', 'insight'], level: 5 })
  check('a 2014 monk built at 5 strikes with 1d6', unarmed(m5)?.attack?.damage === '1d6' && /1d6/.test(unarmed(m5)!.text), unarmed(m5)?.text)
  const m4 = buildCharacter({ ...base, classId: 'monk', base: sc, skills: ['acrobatics', 'insight'], level: 4 })
  const r = levelUp(m4, 'Monk')
  if ('error' in r) check('level up a monk', false, r.error)
  else {
    const after = patchSheetLocal(m4, r.patch)
    const d = characterDerived(m4, after) as Record<string, any>
    const u = (d['features.actions'] ?? []).find((a: any) => /^Unarmed strike/.test(a.name))
    check('levelling a monk to 5 raises the unarmed strike to 1d6 and keeps its numbers', u?.attack?.damage === '1d6' && /1d6/.test(u.text), JSON.stringify(u))
  }
}

// ---- expertise, the second class's skill, class extras on attacks, feats, Mystic Arcanum, monk weapons, speed ----
{
  const { characterDerived, attackText } = await import('../web/src/lib/derived')
  const { levelUp, expertiseAt } = await import('../web/src/lib/levelup')
  const { patchSheetLocal, rollsIn } = await import('../web/src/lib/sheet')
  const { speedNow } = await import('../web/src/lib/systems')
  const { expertiseCount } = await import('../web/src/lib/builder')
  const sc = (id: string) => suggestedScores(CLASSES.find((c) => c.id === id)!)
  check('expertise: a rogue 2 at 1 and 6, a 2014 bard at 3 and 10, a 2024 bard at 2 and 9, a 2024 ranger 1 at 2', expertiseAt('Rogue', 6) === 2 && expertiseAt('Bard', 3) === 2 && expertiseAt('Bard', 2, '5e-2024') === 2 && expertiseAt('Bard', 2) === 0 && expertiseAt('Ranger', 2, '5e-2024') === 1)
  check('the builder counts the expertise up to the level', expertiseCount({ ...base, classId: 'rogue', level: 6 }) === 4 && expertiseCount({ ...modern, classId: 'bard', level: 9 }) === 4 && expertiseCount({ ...base, classId: 'bard', level: 2 }) === 0)
  const rogue5 = buildCharacter({ ...base, classId: 'rogue', base: sc('rogue'), skills: ['stealth', 'acrobatics', 'perception', 'deception'], expertise: ['stealth', 'acrobatics'], level: 5 })
  const r6 = levelUp(rogue5, 'Rogue', { expertise: ['perception', 'deception'] })
  check('a rogue 6 takes expertise in two proficient skills', !('error' in r6) && (r6.patch['profs.skills'] as any).perception === 'e' && (r6.patch['profs.skills'] as any).deception === 'e', 'error' in r6 ? r6.error : '')
  const bad = levelUp(rogue5, 'Rogue', { expertise: ['arcana'] })
  check('expertise needs proficiency', 'error' in bad && /proficiency in arcana/.test(bad.error))
  const none = levelUp(rogue5, 'Rogue')
  check('without a choice the level says what to choose', !('error' in none) && none.lines.some((l) => /^Expertise: 2 skills/.test(l)))
  const fighter = buildCharacter({ ...base, classId: 'fighter', base: { str: 15, dex: 14, con: 14, int: 10, wis: 10, cha: 8 }, skills: ['athletics', 'perception'] })
  const mc = levelUp(fighter, 'Rogue', { skills: ['stealth'] })
  check('a second class of rogue gives its skill', !('error' in mc) && (mc.patch['profs.skills'] as any).stealth === 'p', 'error' in mc ? mc.error : '')
  check('only one', 'error' in levelUp(fighter, 'Rogue', { skills: ['stealth', 'insight'] }))

  const barb = buildCharacter({ ...base, classId: 'barbarian', base: sc('barbarian'), skills: ['athletics', 'survival'], level: 9 })
  const axe = barb.features.actions.find((a) => a.attack?.ability === 'str')!
  check('a barbarian 9 attacks twice and rages for +3', /Attack action: 2 attacks\./.test(axe.text) && /Raging: \+3 damage\./.test(axe.text), axe.text)
  const rr = rollsIn(axe.text)
  check('the raging damage is a roll of its own', rr.extra.some((x) => x.name === 'Raging' && /^\dd\d+\+\d+$/.test(x.expr)) && rr.damage.length === 1, JSON.stringify(rr.extra))
  const rog = buildCharacter({ ...base, classId: 'rogue', base: sc('rogue'), skills: ['stealth', 'acrobatics', 'perception', 'deception'], expertise: ['stealth', 'acrobatics'], level: 5 })
  const sword = rog.features.actions.find((a) => a.attack?.ability === 'finesse')!
  check('a rogue 5 sneak attacks for 3d6', /Sneak Attack: 3d6 once a turn\./.test(sword.text) && rollsIn(sword.text).extra.some((x) => x.name === 'Sneak Attack' && x.expr === '3d6'), sword.text)
  const f11 = buildCharacter({ ...base, classId: 'fighter', base: sc('fighter'), skills: ['athletics', 'perception'], level: 11 })
  check('a fighter 11 attacks three times', f11.features.actions.some((a) => /Attack action: 3 attacks/.test(a.text)))
  // a sheet written before: its attack text without the extras still counts as worked out, not typed by hand
  const old = { ...barb, features: { ...barb.features, actions: barb.features.actions.map((a) => (a === axe ? { ...a, text: a.text.replace(/ Attack action.*$/, '') } : a)) } }
  const d = characterDerived(old, patchSheetLocal(old, { xp: 1 })) as Record<string, any>
  const kept = (d['features.actions'] ?? []).find((a: any) => a.name === axe.name)
  check('an attack written before the extras keeps its numbers', kept?.attack && /Raging/.test(kept.text), JSON.stringify(kept))

  const tough = buildCharacter({ ...base, classId: 'fighter', base: sc('fighter'), skills: ['athletics', 'perception'], level: 4, options: { asi4: 'Tough' } })
  const plain = buildCharacter({ ...base, classId: 'fighter', base: sc('fighter'), skills: ['athletics', 'perception'], level: 4 })
  check('a feat in place of the improvement: Tough adds 2 a level and the scores stay', tough.hp.max === plain.hp.max + 8 - (plain.abilities.con !== tough.abilities.con ? 4 : 0) && tough.features.traits.some((t) => t.name === 'Tough'), `${tough.hp.max} ${plain.hp.max}`)
  check('the builder asks at each improvement level', levelOnePicks({ ...base, classId: 'fighter', level: 8 }).filter((p) => /^asi/.test(p.id)).map((p) => p.id).join() === 'asi4,asi6,asi8')
  const boon = buildCharacter({ ...modern, classId: 'fighter', skills: ['athletics', 'perception'], level: 19, options: { asi19: 'Boon of Fate' } })
  check('a 2024 level 19 takes an Epic Boon', boon.features.traits.some((t) => t.name === 'Boon of Fate' && /2d4/.test(t.text)) && levelOnePicks({ ...modern, classId: 'fighter', level: 19 }).some((p) => p.id === 'asi19' && /Epic Boon/.test(p.label)))

  const wl = spellPicks({ ...base, classId: 'warlock', base: sc('warlock'), level: 13 })!
  check('a warlock 13 chooses Mystic Arcanum of level 6 and 7', wl.arcanum.join() === '6,7' && wl.maxLevel === 5, JSON.stringify(wl))
  const w13 = buildCharacter({ ...base, classId: 'warlock', base: sc('warlock'), skills: ['arcana', 'deception'], level: 13, spells: [{ name: 'Eldritch Blast', level: 0 }, { name: 'Hex', level: 1 }, { name: 'Eyebite', level: 6 }, { name: 'Forcecage', level: 7 }, { name: 'Maze', level: 8 }] })
  check('their spells are on the sheet, always ready and not counted, none past the level', ['Eyebite', 'Forcecage'].every((n) => w13.spellList!.some((s) => s.name === n && s.always)) && !w13.spellList!.some((s) => s.name === 'Maze'))

  const m11 = buildCharacter({ ...base, classId: 'monk', base: sc('monk'), skills: ['acrobatics', 'insight'], level: 11 })
  check('a 2014 monk 11 strikes with 1d8 and the shortsword deals 1d8', m11.features.actions.find((a) => /^Unarmed/.test(a.name))?.attack?.damage === '1d8' && m11.features.actions.find((a) => a.name === 'Shortsword')?.attack?.damage === '1d8', m11.features.actions.map((a) => `${a.name}:${a.attack?.damage}`).join(' '))

  check('speed: 2024 exhaustion 2 takes 10 feet, 2014 exhaustion 2 halves it, 5 stops it', speedNow(30, ['Exhaustion 2'], [], '5e-2024') === 20 && speedNow(30, ['Exhaustion 2'], [], '5e') === 15 && speedNow(30, ['Exhaustion 5'], [], '5e') === 0)
  check('speed: grappled stops, slowed takes 10', speedNow(30, ['Grappled'], [], '5e') === 0 && speedNow(30, [], [{ name: 'Slowed' }], '5e-2024') === 20 && speedNow(30, ['Exhaustion 1'], [], '5e') === 30)
  void attackText
}

// ---- the class features of every level, texts that follow the level, subclass spells, species uses ----
{
  const { refreshFeatureTexts } = await import('../web/src/lib/classFeatures')
  const { levelUp } = await import('../web/src/lib/levelup')
  const { initiativeAdvantage } = await import('../web/src/lib/sheet')
  const { spellCounts } = await import('../web/src/lib/spells')
  const { classSkillCount } = await import('../web/src/lib/builder')
  const sc = (id: string) => suggestedScores(CLASSES.find((c) => c.id === id)!)
  const t = (sh: any, n: string) => sh.features.traits.find((f: any) => f.name === n || f.name.startsWith(`${n}:`))
  const rogue = buildCharacter({ ...base, classId: 'rogue', speciesId: 'halfling', base: sc('rogue'), skills: ['acrobatics', 'perception', 'investigation', 'insight'], expertise: ['stealth', 'acrobatics', 'perception', 'insight'], level: 6 })
  check('a rogue 6: Sneak Attack 3d6 and expertise in four skills in the texts', /3d6/.test(t(rogue, 'Sneak Attack')?.text) && /four/.test(t(rogue, 'Expertise')?.text), `${t(rogue, 'Sneak Attack')?.text} | ${t(rogue, 'Expertise')?.text}`)
  check('a rogue 6 has Cunning Action and Uncanny Dodge without a library', !!t(rogue, 'Cunning Action') && !!t(rogue, 'Uncanny Dodge') && !t(rogue, 'Evasion'))
  check('the daggers of the kit are an attack too', rogue.features.actions.some((a) => a.name === 'Dagger' && a.attack?.damage === '1d4'))
  const barb = buildCharacter({ ...modern, classId: 'barbarian', speciesId: 'goliath', backgroundId: 'soldier', base: sc('barbarian'), skills: ['perception', 'survival', 'athletics'], level: 9 })
  check('a 2024 barbarian 9: rages without a stale count, and has its features', !/Twice/.test(t(barb, 'Rage').text) && ['Reckless Attack', 'Danger Sense', 'Primal Knowledge', 'Fast Movement', 'Feral Instinct', 'Instinctive Pounce', 'Brutal Strike'].every((n) => t(barb, n)), barb.features.traits.map((f) => f.name).join(', '))
  check('its Weapon Mastery counts three kinds of weapons', /^Mastery of 3 kinds of weapons\./.test(t(barb, 'Weapon Mastery').text), t(barb, 'Weapon Mastery').text)
  check('Primal Knowledge: a 2024 barbarian 3 chooses one more class skill', classSkillCount({ ...modern, classId: 'barbarian', level: 3 }) === 3 && classSkillCount({ ...modern, classId: 'barbarian', level: 2 }) === 2 && classSkillCount({ ...base, classId: 'barbarian', level: 3 }) === 2)
  check('Feral Instinct rolls initiative with advantage', initiativeAdvantage(barb) && !initiativeAdvantage(rogue))
  check('the Giant Ancestry counts its uses by the proficiency bonus', t(barb, 'Giant Ancestry')?.usage?.times === 4, JSON.stringify(t(barb, 'Giant Ancestry')))
  const cleric = buildCharacter({ ...modern, classId: 'cleric', speciesId: 'dwarf', backgroundId: 'sage', base: sc('cleric'), skills: ['insight', 'medicine'], level: 5, options: { subclass: 'Life Domain' } })
  check('a 2024 cleric: the 2024 spellcasting text, and the domain named at 3', !/Wisdom modifier \+ level/.test(t(cleric, 'Spellcasting').text) && /^Life Domain:/.test(t(cleric, 'Divine Domain')?.text ?? ''), `${t(cleric, 'Spellcasting').text} | ${t(cleric, 'Divine Domain')?.text}`)
  check('a 2024 Life Domain cleric 5 has its domain spells always prepared', ['Aid', 'Bless', 'Cure Wounds', 'Lesser Restoration', 'Mass Healing Word', 'Revivify'].every((n) => cleric.spellList?.some((s) => s.name === n && s.always)) && !cleric.spellList?.some((s) => s.name === 'Death Ward'), JSON.stringify(cleric.spellList?.filter((s) => s.always)))
  check('Stonecunning counts its uses (3 at level 5)', t(cleric, 'Stonecunning')?.usage?.times === 3)
  check('a 2024 sorcerer and warlock choose their subclass at 3, not 1', !t(buildCharacter({ ...modern, classId: 'sorcerer', base: sc('sorcerer'), skills: ['arcana', 'insight'] }), 'Sorcerous Origin') && !!t(buildCharacter({ ...modern, classId: 'warlock', base: sc('warlock'), skills: ['arcana', 'history'] }), 'Eldritch Invocations'))
  check('a 2024 ranger has no Natural Explorer', !t(buildCharacter({ ...modern, classId: 'ranger', base: sc('ranger'), skills: ['nature', 'survival', 'stealth'] }), 'Natural Explorer'))
  // a sheet made before: its old texts are written again on a level up, one changed by hand is kept
  const old = { ...rogue, classes: [{ name: 'Rogue', level: 2 }], features: { ...rogue.features, traits: [
    { name: 'Sneak Attack', text: 'Once per turn, 1d6 extra damage to a creature you hit with a finesse or ranged weapon when you have advantage or an ally is next to it.' },
    { name: 'Expertise', text: 'My own words.' },
  ] } }
  const up = levelUp(old, 'Rogue')
  const upTraits = 'error' in up ? [] : (up.patch['features.traits'] as any[])
  check('a level up writes Sneak Attack for the level and keeps a text written by hand', upTraits.find((f) => f.name === 'Sneak Attack')?.text.includes('2d6') && upTraits.find((f) => f.name === 'Expertise')?.text === 'My own words.' && upTraits.some((f) => f.name === 'Roguish Archetype'), JSON.stringify(upTraits))
  check('refreshing changes nothing that is current', refreshFeatureTexts(rogue.features.traits, rogue.classes!, rogue.ruleset) === rogue.features.traits)
  const mi = buildCharacter({ ...modern, classId: 'cleric', backgroundId: 'acolyte', base: sc('cleric'), skills: ['insight', 'medicine'] })
  const rules = { name: 'Cleric', level: 1, mode: 'prepared', cantrips: 3, spells: 4, maxLevel: 1 } as any
  check('cantrips of the species or a feat are not counted with the class', spellCounts([{ name: 'Light', level: 0 }, { name: 'Thaumaturgy', level: 0, always: true }], rules).cantrips === 1 && !!mi)
}

if (failed) { console.log(`${failed} failed`); process.exit(1) }
console.log('all passed')
