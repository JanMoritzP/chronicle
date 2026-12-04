import { creatureToStatBlock, importPlan } from '../web/src/lib/open5e'
import { emptyPf2eCharacter, pfAc, pfClassDc, pfDerived, pfPerception, pfRestPatch, pfSave, pfSkill, pfSpellAttack, pfSpellDc, pfStrike, rankBonus, emptyPf2eCreature, multipleAttack, emptyCharacter, longRestPatch, proficiency, skillBonus, spellAttack, spellDC, characterLevel, isCharacter, rollsIn, abilityMod, sheetOf, wholeSheetPatch, crFromText, crText, initiativeBonus, passivePerception, profBonus, saveBonus, sheetFromCreature, sheetFromLegacy, speedText } from '../web/src/lib/sheet'
import type { LibraryEntry } from '../web/src/types'
import { armorClass, patchSheetLocal } from '../web/src/lib/sheet'
import { attackFromText, attackText, characterDerived } from '../web/src/lib/derived'

let failed = 0
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }

const dragon: LibraryEntry = {
  key: 'creature:test-drake', category: 'creature', name: 'Test Drake', source: 'srd', sourceName: 'SRD', license: '', permalink: '',
  data: {
    ruleset: '5e', size: { name: 'Large' }, type: { name: 'Dragon' }, alignment: 'chaotic evil',
    ability_scores: { strength: 19, dexterity: 12, constitution: 17, intelligence: 8, wisdom: 11, charisma: 10 },
    armor_class: 17, armor_detail: 'natural armor', hit_points: 110, hit_dice: '13d10 + 39',
    speed: { unit: 'feet', walk: 40, fly: 80 }, speed_all: { hover: true },
    saving_throws: { dexterity: 4, wisdom: 3 }, skill_bonuses: { perception: 6, stealth: 4, sleight_of_hand: 4 },
    darkvision_range: 60, blindsight_range: 10, passive_perception: 16,
    resistances_and_immunities: { damage_immunities_display: 'fire', damage_resistances: [{ name: 'Cold' }], condition_immunities: [] },
    languages: { as_string: 'Common, Draconic' }, challenge_rating: '5', experience_points: 1800,
    traits: [{ name: 'Keen Senses', desc: 'It has advantage on Perception checks.' }],
    actions: [
      { name: 'Bite', desc: 'Melee Weapon Attack: +7 to hit.', action_type: 'ACTION', order_in_statblock: 1 },
      { name: 'Fire Breath', desc: 'Exhales fire.', action_type: 'ACTION', order_in_statblock: 2, usage_limits: { type: 'RECHARGE_ON_ROLL', param: 5 } },
      { name: 'Tail', desc: 'Swipes.', action_type: 'LEGENDARY_ACTION', legendary_action_cost: 2 },
    ],
  },
}

const s = sheetFromCreature(dragon)
check('name, size, type', s.name === 'Test Drake' && s.size === 'Large' && s.type === 'dragon' && s.alignment === 'chaotic evil')
check('abilities are numbers', s.abilities.str === 19 && abilityMod(s.abilities.str) === 4 && abilityMod(9) === -1)
check('ac and hp', s.ac.value === 17 && s.ac.note === 'natural armor' && s.hp.max === 110 && s.hp.formula === '13d10 + 39')
check('speed uses printed values and hover', s.speed.walk === 40 && s.speed.fly === 80 && s.speed.hover === true && speedText(s) === '40 ft., fly 80 ft. (hover)')
check('saves: explicit and fallback', saveBonus(s, 'dex') === 4 && saveBonus(s, 'str') === 4 && saveBonus(s, 'int') === -1)
check('skills keep spaces', s.skills['sleight of hand'] === 4 && s.skills.perception === 6)
check('senses and passive', s.senses.darkvision === 60 && s.senses.blindsight === 10 && passivePerception(s) === 16)
check('initiative falls back to dex', initiativeBonus(s) === 1)
check('damage text', s.immunities === 'fire' && s.resistances === 'cold' && s.conditionImmunities === '')
check('cr and xp', s.cr === 5 && s.xp === 1800 && profBonus(5) === 3 && profBonus(0.25) === 2 && profBonus(17) === 6 && profBonus(21) === 7)
check('features by group', s.features.traits.length === 1 && s.features.actions.map((f) => f.name).join() === 'Bite,Fire Breath' && s.features.legendary[0].cost === 2)
check('recharge usage', s.features.actions[1].usage?.type === 'recharge' && (s.features.actions[1].usage as { min: number }).min === 5)

// the old string data and the structured sheet must agree
const legacy = creatureToStatBlock(dragon)
const l = sheetFromLegacy(legacy.data, legacy.template)
check('legacy: identity', l.name === s.name && l.size === s.size && l.type === s.type && l.alignment === s.alignment)
check('legacy: abilities', JSON.stringify(l.abilities) === JSON.stringify(s.abilities))
check('legacy: ac and hp', l.ac.value === 17 && l.ac.note === 'natural armor' && l.hp.max === 110 && l.hp.formula === '13d10 + 39')
check('legacy: speed', JSON.stringify(l.speed) === JSON.stringify(s.speed))
check('legacy: saves and skills', JSON.stringify(l.saves) === JSON.stringify(s.saves) && JSON.stringify(l.skills) === JSON.stringify(s.skills))
check('legacy: senses', JSON.stringify(l.senses) === JSON.stringify(s.senses) && l.passivePerception === 16)
check('legacy: cr and xp', l.cr === 5 && l.xp === 1800)
check('legacy: features', l.features.actions.map((f) => f.name).join() === 'Bite,Fire Breath' && l.features.actions[1].usage?.type === 'recharge' && l.features.legendary[0].cost === 2)

// 2024 layout: saves are per ability and initiative is printed
const modern = creatureToStatBlock({ ...dragon, data: { ...dragon.data, ruleset: '5e-2024', initiative_bonus: 3 } })
const m = sheetFromLegacy(modern.data, modern.template)
check('legacy 2024: ruleset, saves, initiative', m.ruleset === '5e-2024' && m.saves.dex === 4 && m.saves.wis === 3 && m.initiative === 3)

check('cr text round trip', crText(0.125) === '1/8' && crFromText('1/4 (50 XP)') === 0.25 && crFromText('13 (10,000 XP)') === 13)
check('hand typed speed', JSON.stringify(sheetFromLegacy({ speed: '30 ft., swim 40 ft.' }).speed) === JSON.stringify({ walk: 30, swim: 40 }))
check('empty data does not throw', sheetFromLegacy({}).hp.max === 1)

const ro = rollsIn('Melee Weapon Attack: +4 to hit, reach 5 ft. Hit: 5 (1d6 + 2) slashing damage plus 3 (1d6) fire damage.')
check('attack and damage are found in the text', ro.attack === 4 && ro.damage.length === 2 && ro.damage[0].expr === '1d6+2' && ro.damage[0].type === 'slashing' && ro.damage[1].type === 'fire')
check('a saving throw is found', rollsIn('Each creature must succeed on a DC 13 Dexterity saving throw').save?.dc === 13 && rollsIn('nothing here').attack === null)
check('a minus sign in the bonus', rollsIn('−1 to hit').attack === -1 || rollsIn('-1 to hit').attack === -1)

const ch = emptyCharacter()
ch.abilities = { str: 8, dex: 14, con: 14, int: 18, wis: 12, cha: 10 }
ch.classes = [{ name: 'Wizard', level: 5 }]
ch.profs = { saves: ['int', 'wis'], skills: { arcana: 'e', stealth: 'p' } }
ch.spellcasting = { ability: 'int', slots: [{ total: 4, used: 3 }, { total: 3, used: 3 }, { total: 2, used: 0 }] }
ch.hitDice = [{ sides: 6, total: 5, used: 4 }]
ch.hp = { max: 28, formula: '', current: 3, temp: 2 }
check('a character is told apart and has a level', isCharacter(ch) && !isCharacter(sheetFromLegacy({})) && characterLevel(ch) === 5)
check('proficiency follows the level', proficiency(ch) === 3 && proficiency({ ...ch, classes: [{ name: 'a', level: 1 }] }) === 2 && proficiency({ ...ch, classes: [{ name: 'a', level: 9 }] }) === 4 && proficiency({ ...ch, classes: [{ name: 'a', level: 17 }] }) === 6)
check('multiclass levels add up', characterLevel({ ...ch, classes: [{ name: 'a', level: 3 }, { name: 'b', level: 2 }] }) === 5)
check('saves add proficiency when proficient', saveBonus(ch, 'int') === 7 && saveBonus(ch, 'dex') === 2 && saveBonus(ch, 'wis') === 4)
check('skills: expertise doubles, proficient adds, others are the modifier', skillBonus(ch, 'arcana') === 10 && skillBonus(ch, 'stealth') === 5 && skillBonus(ch, 'history') === 4 && skillBonus(ch, 'athletics') === -1)
check('passive Perception uses the skill', passivePerception(ch) === 11)
check('spell save DC and attack bonus', spellDC(ch) === 15 && spellAttack(ch) === 7 && spellDC(emptyCharacter()) === null)
const geared = { ...ch, inventory: [{ name: 'Cloak of protection', qty: 1, equipped: true, note: '', saveBonus: 1 }, { name: 'Wand', qty: 1, equipped: true, note: '', spellBonus: 2 }, { name: 'Spare cloak', qty: 1, equipped: false, note: '', saveBonus: 1 }] }
check('an equipped item adds to every saving throw', saveBonus(geared as any, 'int') === 8 && saveBonus(geared as any, 'dex') === 3)
check('and one that is not equipped does not', saveBonus({ ...geared, inventory: geared.inventory.slice(2) } as any, 'int') === 7)
check('a wand adds to the spell save DC and the spell attack', spellDC(geared as any) === 17 && spellAttack(geared as any) === 9)
const rest = longRestPatch(ch) as any
check('a long rest restores hit points, slots and half the hit dice', rest['hp.current'] === 28 && rest['hp.temp'] === 0 && rest['spellcasting.slots'].every((s: any) => s.used === 0) && rest.hitDice[0].used === 2 && rest.deathSaves.fail === 0)
check('creatures are unchanged', saveBonus(s, 'dex') === 4 && skillBonus(s, 'stealth') === 4 && skillBonus(s, 'athletics') === 4)

const pf = emptyPf2eCreature()
pf.pf2e!.perception = 9
check('a Pathfinder 2e creature rolls initiative with Perception', initiativeBonus(pf) === 9 && pf.ruleset === 'pf2e' && initiativeBonus({ ...pf, initiative: 3 }) === 3)
check('multiple attack penalty: -5 and -10, agile -4 and -8', JSON.stringify(multipleAttack(15)) === '[15,10,5]' && JSON.stringify(multipleAttack(15, true)) === '[15,11,7]')

const pc = emptyPf2eCharacter()
pc.pf2e!.level = 5
pc.pf2e!.mods = { str: 4, dex: 2, con: 1, int: 0, wis: 3, cha: 1 }
const cc = pc.pf2e!.char!
cc.keyAbility = 'str'
cc.ranks = { perception: 2, fort: 2, ref: 1, will: 2, classDc: 1, spell: 1, armor: 1, skills: { athletics: 3, stealth: 1 } }
cc.armor = { name: 'Breastplate', bonus: 4, dexCap: 1 }
cc.acExtra = 1
cc.strikes = [{ name: 'Longsword', ability: 'str', rank: 2, item: 1, damage: '1d8+4 slashing', agile: false, note: '' }]
cc.spellAbility = 'wis'
check('proficiency is level plus two per rank, nothing untrained', rankBonus(5, 0) === 0 && rankBonus(5, 1) === 7 && rankBonus(5, 2) === 9 && rankBonus(5, 4) === 13)
check('Perception and saves from modifiers and ranks', pfPerception(pc) === 12 && pfSave(pc, 'fort') === 10 && pfSave(pc, 'ref') === 9 && pfSave(pc, 'will') === 12)
check('skills: master Athletics, trained Stealth, untrained Arcana', pfSkill(pc, 'athletics') === 15 && pfSkill(pc, 'stealth') === 9 && pfSkill(pc, 'arcana') === 0)
check('armor class caps Dexterity at what the armor allows', pfAc(pc) === 10 + 1 + 4 + 7 + 1)
check('a strike adds the ability, the rank and the item', pfStrike(pc, cc.strikes[0]) === 4 + 9 + 1)
check('class DC and spell numbers', pfClassDc(pc) === 10 + 4 + 7 && pfSpellAttack(pc) === 3 + 7 && pfSpellDc(pc) === 20 && pfClassDc(emptyPf2eCharacter()) === null)
const dv = pfDerived(pc) as any
check('the numbers other parts read are written back', dv['pf2e.perception'] === 12 && dv['pf2e.will'] === 12 && dv['ac.value'] === 23)
pc.hp = { max: 60, formula: '', current: 10, temp: 0 }
pc.spellcasting = { ability: '', slots: [{ total: 3, used: 3 }] }
const prest = pfRestPatch(pc) as any
check('a night of rest heals Constitution times level and returns spells', prest['hp.current'] === 15 && prest['spellcasting.slots'][0].used === 0 && (pfRestPatch({ ...pc, hp: { max: 8, formula: '', current: 5 } }) as any)['hp.current'] === 8)

const plan = importPlan(dragon, null as any)
check('import writes the sheet and the old stat block', plan.props.sheet?.hp.max === 110 && plan.props.data.main.data.hp === '110 (13d10 + 39)')
check('sheetOf prefers the stored sheet', sheetOf(plan.props)?.name === 'Test Drake' && sheetOf({ data: { main: { template: '5e-monster', data: { name: 'Old', hp: '9 (2d8)' } } } })?.hp.max === 9 && sheetOf({}) === null)
check('whole patch has every top-level key', Object.keys(wholeSheetPatch(s)).length === Object.keys(s).length)

// ---------- what a character sheet works out after every change ----------
const hero: any = { ...emptyCharacter('5e'), abilities: { str: 16, dex: 14, con: 12, int: 10, wis: 10, cha: 10 }, classes: [{ name: 'Fighter', level: 4 }] }
const sword = { ability: 'str' as const, damage: '1d8', note: 'slashing, versatile (1d10)' }
hero.features = { ...hero.features, actions: [{ name: 'Longsword', text: attackText(hero, sword), attack: sword }] }
check('an attack in stat block words', hero.features.actions[0].text === 'Weapon attack: +5 to hit. Hit: 7 (1d8 + 3) slashing damage. Versatile (1d10).', hero.features.actions[0].text)
check('the table reads its rolls from it', rollsIn(hero.features.actions[0].text).attack === 5 && rollsIn(hero.features.actions[0].text).damage[0]?.expr === '1d8+3')
const lvl5 = patchSheetLocal(hero, { classes: [{ name: 'Fighter', level: 5 }] })
const d5 = characterDerived(hero, lvl5) as any
check('reaching level 5 raises the attack with the proficiency bonus', d5['features.actions']?.[0].text.startsWith('Weapon attack: +6 to hit'))
const str18 = patchSheetLocal(hero, { 'abilities.str': 18 })
check('a higher Strength raises to hit and damage', (characterDerived(hero, str18) as any)['features.actions'][0].text.includes('+6 to hit. Hit: 8 (1d8 + 4)'))
const magic = { ...hero, features: { ...hero.features, actions: [{ ...hero.features.actions[0], attack: { ...sword, magic: 1 } }] } }
check('a +1 weapon adds to both', attackText(magic, magic.features.actions[0].attack).includes('+6 to hit. Hit: 8 (1d8 + 4)'))
const typed = patchSheetLocal(hero, { 'features.actions': [{ ...hero.features.actions[0], text: 'My own words, +9 to hit.' }] })
const t2 = (characterDerived(hero, typed) as any)['features.actions'][0]
check('text changed by hand stays and loses its numbers', t2.text === 'My own words, +9 to hit.' && !t2.attack)
check('nothing to do when nothing changed that matters', Object.keys(characterDerived(hero, patchSheetLocal(hero, { name: 'Brann' }))).length === 0)
const old: any = { ...hero, classes: [{ name: 'Fighter', level: 1 }], features: { ...hero.features, actions: [{ name: 'Longsword', text: 'Weapon attack: +5 to hit. Hit: 1d8+3 damage (slashing, versatile (1d10)).' }, { name: 'Light crossbow', text: 'Weapon attack: +4 to hit. Hit: 1d8+2 damage (piercing, range 80/320, loading).' }] } }
check('the words the builder used to write are read back as numbers', attackFromText(old.features.actions[0], old)?.ability === 'str' && attackFromText(old.features.actions[1], old)?.ability === 'dex')
const oldUp = (characterDerived(old, patchSheetLocal(old, { classes: [{ name: 'Fighter', level: 5 }] })) as any)['features.actions']
check('an older character levelled up gets its attacks worked out', oldUp[0].text.startsWith('Weapon attack: +6 to hit') && oldUp[1].text.startsWith('Weapon attack: +5 to hit') && !!oldUp[0].attack)
check('text that does not fit the numbers is left alone', attackFromText({ name: 'Bite', text: 'Weapon attack: +9 to hit. Hit: 1d8+3 damage.' }, old) === null)
const merged: any = { ...emptyCharacter('5e'), classes: [{ name: 'Warlock', level: 5 }], spellcasting: { ability: 'cha', slots: [{ total: 0, used: 0 }, { total: 0, used: 0 }, { total: 2, used: 1 }] } }
const split = characterDerived(merged, merged) as any
check('pact slots counted among the slots are put apart once', JSON.stringify(split['spellcasting.slots']) === '[]' && split['spellcasting.pact']?.level === 3 && split['spellcasting.pact'].total === 2)
const shielded: any = { ...emptyCharacter('5e'), ac: { value: 16, note: '' }, inventory: [{ name: 'Shield +1', qty: 1, equipped: true, note: '', acBonus: 1 }, { name: 'Ring of protection', qty: 1, equipped: false, note: '', acBonus: 1 }] }
check('armor class counts what equipped items add', armorClass(shielded) === 17)
const rest24 = longRestPatch({ ...emptyCharacter('5e-2024'), hitDice: [{ sides: 10, total: 8, used: 8 }], features: { traits: [{ name: 'Rage', text: '', usage: { type: 'perDay', times: 3 }, used: 2 }], actions: [], bonus: [], reactions: [], legendary: [] } } as any)
check('a 2024 long rest on the sheet returns every hit die and the uses', (rest24.hitDice as any)[0].used === 0 && (rest24['features.traits'] as any)[0].used === 0)


// ---- class bonuses, armor, speed, experience (8 to 15) ----
{
  const { checkBonus, skillRoll, auraBonus, levelForXp, XP_LEVELS, walkSpeed, characterSpeedText, wornArmor } = await import('../web/src/lib/sheet')
  const { acFromGear } = await import('../web/src/lib/derived')
  const pc = (over: Record<string, unknown>) => ({ ...emptyCharacter('5e'), abilities: { str: 14, dex: 16, con: 14, int: 10, wis: 14, cha: 16 }, ...over }) as any
  const bard = pc({ classes: [{ name: 'Bard', level: 5 }], profs: { saves: [], skills: { performance: 'p' } } })
  check('Jack of All Trades adds half the proficiency bonus to untrained skills only', skillBonus(bard, 'arcana') === 0 + 1 && skillBonus(bard, 'performance') === 3 + 3, `${skillBonus(bard, 'arcana')} ${skillBonus(bard, 'performance')}`)
  check('and to plain checks and initiative', checkBonus(bard, 'str') === 2 + 1 && initiativeBonus(bard) === 3 + 1)
  check('a bard below level 2 has no Jack of All Trades', skillBonus({ ...bard, classes: [{ name: 'Bard', level: 1 }] }, 'arcana') === 0)
  const champ = pc({ classes: [{ name: 'Fighter', level: 7, subclass: 'Champion' }], profs: { saves: [], skills: {} } })
  check('a 2014 champion adds half the bonus, rounded up, to Strength, Dexterity and Constitution checks', skillBonus(champ, 'athletics') === 2 + 2 && skillBonus(champ, 'arcana') === 0)
  check('not by the 2024 rules', skillBonus({ ...champ, ruleset: '5e-2024' }, 'athletics') === 2)
  const rogue = pc({ classes: [{ name: 'Rogue', level: 11 }], profs: { saves: [], skills: { stealth: 'e' } } })
  check('Reliable Talent rolls a proficient skill with a minimum of 10', skillRoll(rogue, 'stealth') === '1d20min10+11' && skillRoll(rogue, 'arcana') === '1d20+0', skillRoll(rogue, 'stealth'))
  check('not before level 11', skillRoll({ ...rogue, classes: [{ name: 'Rogue', level: 10 }] }, 'stealth') === '1d20+11')
  const paladin = pc({ classes: [{ name: 'Paladin', level: 6 }], profs: { saves: ['wis', 'cha'], skills: {} } })
  check('Aura of Protection adds Charisma to every save from level 6', auraBonus(paladin) === 3 && saveBonus(paladin, 'dex') === 3 + 3 && saveBonus({ ...paladin, classes: [{ name: 'Paladin', level: 5 }] }, 'dex') === 3)
  check('Alert adds 5 by the 2014 rules and the proficiency bonus by 2024', initiativeBonus(pc({ features: { traits: [{ name: 'Alert', text: '' }], actions: [], bonus: [], reactions: [], legendary: [] } })) === 3 + 5
    && initiativeBonus({ ...pc({ features: { traits: [{ name: 'Alert (feat)', text: '' }], actions: [], bonus: [], reactions: [], legendary: [] } }), ruleset: '5e-2024' }) === 3 + 2)
  const thaum = { ...pc({ features: { traits: [{ name: 'Divine Order: Thaumaturge', text: '' }], actions: [], bonus: [], reactions: [], legendary: [] }, profs: { saves: [], skills: { religion: 'p' } } }), ruleset: '5e-2024' }
  check('a Thaumaturge adds Wisdom to Arcana and Religion', skillBonus(thaum, 'religion') === 0 + 2 + 2 && skillBonus(thaum, 'arcana') === 2 && skillBonus(thaum, 'history') === 0)
  check('experience points reach levels', levelForXp(0) === 1 && levelForXp(299) === 1 && levelForXp(300) === 2 && levelForXp(6500) === 5 && levelForXp(400000) === 20 && XP_LEVELS.length === 20)

  const gear = (names: string[]) => names.map((name) => ({ name, qty: 1, equipped: true, note: '' }))
  check('armor is read from the items worn, longest name first', wornArmor(pc({ inventory: gear(['Studded leather armor', 'Leather pouch']) })).armor?.base === 12 && wornArmor(pc({ inventory: gear(['Breastplate']) })).armor?.base === 14)
  check('a shield is seen', wornArmor(pc({ inventory: gear(['Shield']) })).shield)
  const defense = pc({ classes: [{ name: 'Fighter', level: 1 }], inventory: gear(['Chain mail', 'Shield']), features: { traits: [{ name: 'Fighting Style: Defense', text: '' }], actions: [], bonus: [], reactions: [], legendary: [] } })
  check('chain mail, a shield and Defense make 19', acFromGear(defense).value === 19 && acFromGear(defense).note === 'chain mail and shield, Defense', JSON.stringify(acFromGear(defense)))
  check('medium armor adds Dexterity up to 2', acFromGear(pc({ inventory: gear(['Scale mail']) })).value === 16)
  check('a monk without armor uses Unarmored Defense, and loses it with a shield', acFromGear(pc({ classes: [{ name: 'Monk', level: 1 }] })).value === 10 + 3 + 2 && acFromGear(pc({ classes: [{ name: 'Monk', level: 1 }], inventory: gear(['Shield']) })).value === 10 + 3 + 2)
  check('a barbarian keeps Unarmored Defense with a shield', acFromGear(pc({ classes: [{ name: 'Barbarian', level: 1 }], inventory: gear(['Shield']) })).value === 10 + 3 + 2 + 2)
  const auto = pc({ ac: { value: 10, note: '', auto: true }, classes: [{ name: 'Fighter', level: 1 }] })
  const equipped = characterDerived(auto, { ...auto, inventory: gear(['Plate']) })
  check('an armor class that follows the gear changes when armor is put on', (equipped.ac as any)?.value === 18)
  check('one typed by hand stays', characterDerived({ ...auto, ac: { value: 12, note: '' } }, { ...auto, ac: { value: 12, note: '' }, inventory: gear(['Plate']) }).ac === undefined)

  const monk = pc({ classes: [{ name: 'Monk', level: 6 }] })
  check('a monk moves faster without armor', walkSpeed(monk) === 30 + 15 && walkSpeed({ ...monk, inventory: gear(['Leather armor']) }) === 30)
  check('a barbarian from level 5, not in heavy armor', walkSpeed(pc({ classes: [{ name: 'Barbarian', level: 5 }] })) === 40 && walkSpeed(pc({ classes: [{ name: 'Barbarian', level: 5 }], inventory: gear(['Plate']) })) === 30)
  check('a 2024 ranger from level 6 climbs and swims too', characterSpeedText({ ...pc({ classes: [{ name: 'Ranger', level: 6 }] }), ruleset: '5e-2024' }) === '40 ft., climb 40 ft., swim 40 ft.')
  check('other speeds show', characterSpeedText(pc({ speed: { walk: 30, fly: 60 } })) === '30 ft., fly 60 ft.')
  check('an attack shows its mastery, Topple with its DC', attackText(pc({ classes: [{ name: 'Fighter', level: 1 }] }), { ability: 'str', damage: '1d8', note: 'bludgeoning', mastery: 'Topple' }).endsWith('Mastery: Topple (DC 12 Constitution save or prone).'))
}

// ---- casting ----
{
  const { castChoices, castPatch, cantripDice, spellDamage } = await import('../web/src/lib/casting')
  const caster = { ...emptyCharacter('5e'), classes: [{ name: 'Wizard', level: 5 }, { name: 'Warlock', level: 2 }], spellcasting: { ability: 'int', slots: [{ total: 4, used: 0 }, { total: 3, used: 3 }, { total: 2, used: 0 }], pact: { level: 1, total: 2, used: 0 } } } as any
  const ch = castChoices(caster, 1)
  check('a level 1 spell can be cast with any slot of its level or higher, and a pact slot', ch.map((c) => `${c.slot}:${c.left}`).join(' ') === '1:4 2:0 3:2 pact:2', ch.map((c) => `${c.slot}:${c.left}`).join(' '))
  check('a level 2 spell not with a level 1 pact slot', castChoices(caster, 2).every((c) => c.slot !== 'pact'))
  check('casting spends the slot chosen', (castPatch(caster, { slot: 3 })!['spellcasting.slots'] as any)[2].used === 1 && (castPatch(caster, { slot: 'pact' })!['spellcasting.pact'] as any).used === 1)
  check('nothing to spend when none is left', castPatch(caster, { slot: 2 }) === null)
  check('cantrips roll more dice at 5, 11 and 17', [1, 4, 5, 10, 11, 17, 20].map(cantripDice).join('') === '1122344')
  const fireBolt = { level: 0, desc: 'Make a ranged spell attack. On a hit, the target takes 1d10 fire damage.', damage_types: ['fire'] }
  check('a cantrip from its text grows with the character', JSON.stringify(spellDamage(fireBolt, 0, 11)) === JSON.stringify({ dice: '3d10', type: 'fire' }))
  const burning = { level: 1, desc: 'Each creature takes 3d6 fire damage on a failed save.', higher_level: 'The damage increases by 1d6 for each slot level above 1st.' }
  check('a spell cast higher adds the dice its text names', spellDamage(burning, 3, 5)?.dice === '5d6' && spellDamage(burning, 1, 5)?.dice === '3d6' && spellDamage(burning, 1, 5)?.type === 'fire')
  const listed = { level: 1, damage_roll: '3d6', damage_types: ['fire'], casting_options: [{ type: 'slot_level_2', damage_roll: '4d6' }, { type: 'slot_level_3', damage_roll: '5d6' }] }
  check('the library\'s own table of dice wins', spellDamage(listed, 3, 5)?.dice === '5d6' && spellDamage(listed, 1, 5)?.dice === '3d6')
  check('a spell without damage dice has none', spellDamage({ level: 1, desc: 'You bless up to three creatures.' }, 1, 1) === null)
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1) }
console.log('\nall passed')
