import type { Feature } from './sheet'

// The features of the twelve classes of the rules, level 1 to 20, short and in our own words: the 2014 rules (SRD 5.1) and the
// 2024 rules (SRD 5.2). A sheet gets them as it levels, with or without the library; the library's longer text replaces ours
// when it is there. Subclass features and choices made elsewhere (ability score improvements, a subclass, Mystic Arcanum) are not here.
// Some texts follow the level (Sneak Attack's dice, the Martial Arts die): they are written again on every level up, unless
// someone changed them by hand.

type Ruleset = '5e' | '5e-2024'
/** What a text may follow: the class level and the subclass. */
export interface FeatureCtx { level: number; subclass: string }
export interface ClassFeature {
  level: number
  name: string
  text: string | ((c: FeatureCtx) => string)
  /** texts of older versions of the sheet, which are written again too */
  was?: string[]
}

const step = (l: number, s: [number, string][]) => { let v = s[0][1]; for (const [from, x] of s) if (l >= from) v = x; return v }
const words = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const n = (k: number) => words[k] ?? String(k)
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
const sneak = (l: number) => `${Math.ceil(l / 2)}d6`
const inspDie = (l: number) => step(l, [[1, 'd6'], [5, 'd8'], [10, 'd10'], [15, 'd12']])
const move = (l: number) => step(l, [[2, '10'], [6, '15'], [10, '20'], [14, '25'], [18, '30']])

// the texts the builder wrote before this table, so the sheets it made are brought up to date as well
const OLD = {
  rage: 'Bonus action: advantage on Strength checks and saves, extra damage with Strength attacks, resistance to bludgeoning, piercing and slashing damage. Twice per long rest.',
  rageRes: 'Bonus action: advantage on Strength checks and saves, extra damage with Strength attacks, resistance to bludgeoning, piercing and slashing damage.',
  rage24: 'Bonus action: resistance to bludgeoning, piercing and slashing damage, Rage damage with Strength attacks, advantage on Strength checks and saves. One use back on a short rest.',
  bardic: 'Bonus action: a creature within 60 feet gains a d6 to add to one ability check, attack roll or saving throw. Uses equal to your Charisma modifier per long rest.',
  bardicRes: 'Bonus action: a creature within 60 feet gains a Bardic Inspiration die to add to one roll.',
  bardicRes24: 'Bonus action: a creature within 60 feet gains a Bardic Inspiration die to add to a failed d20 test.',
  bardSpells: 'Charisma is your spellcasting ability. You know two cantrips and four 1st-level spells.',
  clericSpells: 'Wisdom is your spellcasting ability. You know three cantrips and prepare Wisdom modifier + level spells each day.',
  domain: 'Choose a domain at level 1; it grants domain spells and features.',
  druidSpells: 'Wisdom is your spellcasting ability. You know two cantrips and prepare Wisdom modifier + level spells each day.',
  martial: 'Use Dexterity for unarmed strikes and monk weapons, which deal at least 1d4; an unarmed strike as a bonus action after attacking.',
  expertise: 'Double your proficiency bonus for two of your skill proficiencies (mark them with the diamond on the sheet).',
  sneak: 'Once per turn, 1d6 extra damage to a creature you hit with a finesse or ranged weapon when you have advantage or an ally is next to it.',
  sorcSpells: 'Charisma is your spellcasting ability. You know four cantrips and two 1st-level spells.',
  origin: 'Choose the source of your magic at level 1; it grants features.',
  patron: 'You made a pact with a being of power; it grants features.',
  wizSpells: 'Intelligence is your spellcasting ability. Your spellbook holds six 1st-level spells; prepare Intelligence modifier + level of them each day.',
}

const spellcasting = (ability: string, how: string, was: string[] = [], level = 1): ClassFeature => ({ level, name: 'Spellcasting', text: `${ability} is your spellcasting ability. ${how}`, was })
const subclassText = (what: string, level: number, gives: string) => (c: FeatureCtx) => (c.subclass.trim() ? `${c.subclass.trim()}: ${gives}` : `Choose ${what} at level ${level}; it ${gives.replace(/^it /, '')}`)

const BARBARIAN_2014: ClassFeature[] = [
  { level: 1, name: 'Rage', text: 'Bonus action, not in heavy armor: advantage on Strength checks and saves, Rage damage with Strength melee attacks, resistance to bludgeoning, piercing and slashing damage. Lasts a minute; ends early if you neither attack nor take damage for a turn.', was: [OLD.rage, OLD.rageRes] },
  { level: 1, name: 'Unarmored Defense', text: 'Without armor, armor class is 10 + Dexterity + Constitution modifiers. A shield still counts.' },
  { level: 2, name: 'Reckless Attack', text: 'On your first attack of a turn, attack with advantage using Strength in melee; attacks against you have advantage until your next turn.' },
  { level: 2, name: 'Danger Sense', text: 'Advantage on Dexterity saves against effects you can see, while not blinded, deafened or incapacitated.' },
  { level: 5, name: 'Fast Movement', text: 'Your speed is 10 feet faster while you wear no heavy armor (already counted).' },
  { level: 7, name: 'Feral Instinct', text: 'Advantage on initiative rolls (already counted); when surprised, you can still act on your first turn if you rage first.' },
  { level: 9, name: 'Brutal Critical', text: (c) => { const k = c.level >= 17 ? 3 : c.level >= 13 ? 2 : 1; return `Roll ${n(k)} more weapon damage ${k === 1 ? 'die' : 'dice'} on a critical hit with a melee attack.` } },
  { level: 11, name: 'Relentless Rage', text: 'Dropping to 0 hit points while raging: a DC 10 Constitution save keeps you at 1 hit point. The DC rises by 5 each time, back to 10 after a rest.' },
  { level: 15, name: 'Persistent Rage', text: 'Your rage ends early only if you fall unconscious or choose to end it.' },
  { level: 18, name: 'Indomitable Might', text: 'A Strength check total lower than your Strength score uses the score instead.' },
  { level: 20, name: 'Primal Champion', text: 'Strength and Constitution rise by 4, to at most 24 (add them on the sheet).' },
]
const BARBARIAN_2024: ClassFeature[] = [
  { level: 1, name: 'Rage', text: 'Bonus action, not in heavy armor: resistance to bludgeoning, piercing and slashing damage, Rage damage with Strength attacks, advantage on Strength checks and saves. Lasts until the end of your next turn and can be kept going a turn at a time, up to 10 minutes. One use back on a short rest.', was: [OLD.rage, OLD.rage24] },
  { level: 1, name: 'Unarmored Defense', text: 'Without armor, armor class is 10 + Dexterity + Constitution modifiers. A shield still counts.' },
  { level: 2, name: 'Danger Sense', text: 'Advantage on Dexterity saves, unless incapacitated.' },
  { level: 2, name: 'Reckless Attack', text: 'On your first roll of a turn, attack with advantage using Strength; attacks against you have advantage until your next turn.' },
  { level: 3, name: 'Primal Knowledge', text: 'One more skill from the barbarian list. While raging, Acrobatics, Intimidation, Perception, Stealth and Survival checks can use Strength.' },
  { level: 5, name: 'Fast Movement', text: 'Your speed is 10 feet faster while you wear no heavy armor (already counted).' },
  { level: 7, name: 'Feral Instinct', text: 'Advantage on initiative rolls (already counted).' },
  { level: 7, name: 'Instinctive Pounce', text: 'When you rage, move up to half your speed.' },
  { level: 9, name: 'Brutal Strike', text: (c) => `With Reckless Attack, give up advantage on one Strength attack: on a hit it deals ${c.level >= 17 ? '2d10' : '1d10'} more damage and ${c.level >= 17 ? 'two effects' : 'an effect'}: Forceful Blow (push 15 feet) or Hamstring Blow (speed 15 feet lower)${c.level >= 13 ? ', or Staggering Blow (disadvantage on its next save) or Sundering Blow (+5 to the next attack against it)' : ''}.` },
  { level: 11, name: 'Relentless Rage', text: 'Dropping to 0 hit points while raging: a DC 10 Constitution save leaves you at twice your barbarian level in hit points. The DC rises by 5 each time, back to 10 after a rest.' },
  { level: 15, name: 'Persistent Rage', text: 'Rolling initiative restores all your rages once a long rest; your rage lasts 10 minutes without being kept going.' },
  { level: 18, name: 'Indomitable Might', text: 'A Strength check or save total lower than your Strength score uses the score instead.' },
  { level: 20, name: 'Primal Champion', text: 'Strength and Constitution rise by 4, to at most 25 (add them on the sheet).' },
]
const BARD_2014: ClassFeature[] = [
  spellcasting('Charisma', 'The spell book of the sheet counts the cantrips and spells you know; an instrument can be your focus.', [OLD.bardSpells]),
  { level: 1, name: 'Bardic Inspiration', text: (c) => `Bonus action: a creature within 60 feet that can hear you gains a ${inspDie(c.level)} to add to one ability check, attack roll or saving throw within 10 minutes.`, was: [OLD.bardic, OLD.bardicRes] },
  { level: 2, name: 'Jack of All Trades', text: 'Half your proficiency bonus, rounded down, on ability checks without proficiency (already counted).' },
  { level: 2, name: 'Song of Rest', text: (c) => `Allies who spend hit dice during your short rest regain ${step(c.level, [[2, '1d6'], [9, '1d8'], [13, '1d10'], [17, '1d12']])} more hit points.` },
  { level: 3, name: 'Expertise', text: (c) => `Double your proficiency bonus for ${c.level >= 10 ? 'four' : 'two'} of your skill proficiencies (the diamond on the sheet).` },
  { level: 5, name: 'Font of Inspiration', text: 'Your Bardic Inspiration comes back on a short rest too.' },
  { level: 6, name: 'Countercharm', text: 'Action: until the end of your next turn, you and creatures within 30 feet have advantage on saves against being frightened or charmed.' },
  { level: 10, name: 'Magical Secrets', text: (c) => `${cap(n(c.level >= 18 ? 6 : c.level >= 14 ? 4 : 2))} spells from any class, counted as bard spells.` },
  { level: 20, name: 'Superior Inspiration', text: 'Rolling initiative with no Bardic Inspiration left gives you one use back.' },
]
const BARD_2024: ClassFeature[] = [
  { level: 1, name: 'Bardic Inspiration', text: (c) => `Bonus action: a creature within 60 feet gains a ${inspDie(c.level)} to add to a d20 test it fails within an hour. Uses equal to your Charisma modifier (at least one) per long rest${c.level >= 5 ? ', and on a short rest' : ''}.`, was: [OLD.bardic, OLD.bardicRes24] },
  spellcasting('Charisma', 'You prepare the spells of the spell book on the sheet; an instrument can be your focus.', [OLD.bardSpells]),
  { level: 2, name: 'Expertise', text: (c) => `Double your proficiency bonus for ${c.level >= 9 ? 'four' : 'two'} of your skill proficiencies (the diamond on the sheet).` },
  { level: 2, name: 'Jack of All Trades', text: 'Half your proficiency bonus, rounded down, on ability checks without proficiency (already counted).' },
  { level: 5, name: 'Font of Inspiration', text: 'Your Bardic Inspiration comes back on a short rest too, and you can spend a spell slot to get a use back.' },
  { level: 7, name: 'Countercharm', text: 'Reaction: a creature within 30 feet that fails a save against being charmed or frightened rerolls it with advantage.' },
  { level: 10, name: 'Magical Secrets', text: 'Your prepared spells can come from the bard, cleric, druid and wizard lists.' },
  { level: 18, name: 'Superior Inspiration', text: 'Rolling initiative gives you Bardic Inspiration back up to two uses.' },
  { level: 20, name: 'Words of Creation', text: 'Power Word Heal and Power Word Kill are always prepared, and can target a second creature within 10 feet of the first.' },
]
const CLERIC_2014: ClassFeature[] = [
  spellcasting('Wisdom', 'Prepare Wisdom modifier + cleric level spells from the cleric list after a long rest (at least one); your domain spells are always prepared.', [OLD.clericSpells]),
  { level: 1, name: 'Divine Domain', text: subclassText('a domain', 1, 'grants domain spells, always prepared, and features at levels 1, 2, 6, 8 and 17.'), was: [OLD.domain] },
  { level: 2, name: 'Channel Divinity', text: (c) => `Turn Undead: undead within 30 feet that fail a Wisdom save flee for a minute${c.level >= 5 ? `, and those of challenge rating ${step(c.level, [[5, '1/2'], [8, '1'], [11, '2'], [14, '3'], [17, '4']])} or lower are destroyed` : ''}. Or the power of your domain.` },
  { level: 5, name: 'Destroy Undead', text: (c) => `Turn Undead destroys undead of challenge rating ${step(c.level, [[5, '1/2'], [8, '1'], [11, '2'], [14, '3'], [17, '4']])} or lower that fail the save.` },
  { level: 10, name: 'Divine Intervention', text: (c) => (c.level >= 20 ? 'Action: your god intervenes, without a roll. Once a week.' : `Action: roll percentile dice; ${c.level} or lower and your god intervenes. Once a week if it works, else once a long rest.`) },
]
const CLERIC_2024: ClassFeature[] = [
  spellcasting('Wisdom', 'Prepare the number of cleric spells the class table gives after a long rest; your domain spells are always prepared.', [OLD.clericSpells]),
  { level: 2, name: 'Channel Divinity', text: 'Divine Spark: heal or deal radiant or necrotic damage, 1d8 + Wisdom modifier, at a creature within 30 feet. Turn Undead: undead within 30 feet that fail a Wisdom save are frightened for a minute. Or the power of your domain. One use back on a short rest.' },
  { level: 3, name: 'Divine Domain', text: subclassText('a domain', 3, 'grants domain spells, always prepared, and features at levels 3, 6 and 17.'), was: [OLD.domain] },
  { level: 5, name: 'Sear Undead', text: 'Turn Undead also deals radiant damage to each undead that fails the save: as many d8 as your Wisdom modifier.' },
  { level: 7, name: 'Blessed Strikes', text: (c) => `Divine Strike (1d8 radiant or necrotic once a turn with a weapon) or Potent Spellcasting (Wisdom modifier on cleric cantrip damage)${c.level >= 14 ? '. Improved: Divine Strike deals 2d8, or Potent Spellcasting also gives temporary hit points' : ''}.` },
  { level: 10, name: 'Divine Intervention', text: (c) => (c.level >= 20 ? 'Action: cast any cleric spell of level 5 or lower without a slot or components, or Wish. Once a long rest; after Wish, 2d4 long rests.' : 'Action: cast any cleric spell of level 5 or lower without a slot or components. Once a long rest.') },
]
const DRUID_2014: ClassFeature[] = [
  { level: 1, name: 'Druidic', text: 'You know Druidic, the secret language of druids, and can leave hidden messages in it.' },
  spellcasting('Wisdom', 'Prepare Wisdom modifier + druid level spells from the druid list after a long rest (at least one).', [OLD.druidSpells]),
  { level: 2, name: 'Wild Shape', text: (c) => `Action: turn into a beast you have seen, of challenge rating ${step(c.level, [[2, '1/4, without a flying or swimming speed'], [4, '1/2, without a flying speed'], [8, '1']])}, for ${Math.floor(c.level / 2)} hours.` },
  { level: 2, name: 'Druid Circle', text: subclassText('a circle', 2, 'grants features at levels 2, 6, 10 and 14.') },
  { level: 18, name: 'Timeless Body', text: 'You age one year for every ten.' },
  { level: 18, name: 'Beast Spells', text: 'Cast spells in Wild Shape, without material components that have no cost.' },
  { level: 20, name: 'Archdruid', text: 'Wild Shape without limit, and no verbal, somatic or costless material components for druid spells.' },
]
const DRUID_2024: ClassFeature[] = [
  spellcasting('Wisdom', 'Prepare the number of druid spells the class table gives after a long rest.', [OLD.druidSpells]),
  { level: 1, name: 'Druidic', text: 'You know Druidic, and Speak with Animals is always prepared.' },
  { level: 2, name: 'Wild Shape', text: (c) => `Bonus action: take the shape of a beast you know, of challenge rating ${step(c.level, [[2, '1/4, without a fly speed'], [4, '1/2, without a fly speed'], [8, '1']])}, for ${Math.floor(c.level / 2)} hours. One use back on a short rest.` },
  { level: 2, name: 'Wild Companion', text: 'Spend a spell slot or a Wild Shape use to cast Find Familiar without material components.' },
  { level: 3, name: 'Druid Circle', text: subclassText('a circle', 3, 'grants features at levels 3, 6, 10 and 14.') },
  { level: 5, name: 'Wild Resurgence', text: 'With no Wild Shape uses left, spend a spell slot for one. Once a long rest, turn a Wild Shape use into a level 1 spell slot.' },
  { level: 7, name: 'Elemental Fury', text: (c) => (c.level >= 15 ? 'Improved: Potent Spellcasting adds 300 feet to cantrip range, or Primal Strike deals 2d8.' : 'Potent Spellcasting (Wisdom modifier on druid cantrip damage) or Primal Strike (1d8 cold, fire, lightning or thunder once a turn with a weapon or beast form attack).') },
  { level: 18, name: 'Beast Spells', text: 'Cast spells in Wild Shape, without material components that have no cost.' },
  { level: 20, name: 'Archdruid', text: 'Rolling initiative with no Wild Shape left gives one back; turn Wild Shape uses into spell slots; you age one year for every ten.' },
]
const FIGHTER_2014: ClassFeature[] = [
  { level: 1, name: 'Fighting Style', text: 'Defense: +1 armor class while wearing armor (already counted), or another style of your choice.' },
  { level: 1, name: 'Second Wind', text: 'Bonus action: regain 1d10 + fighter level hit points. Once per short or long rest.' },
  { level: 2, name: 'Action Surge', text: (c) => `One more action on your turn${c.level >= 17 ? ', twice a rest but once a turn' : ''}. Back on a short rest.` },
  { level: 3, name: 'Martial Archetype', text: subclassText('an archetype', 3, 'grants features at levels 3, 7, 10, 15 and 18.') },
  { level: 9, name: 'Indomitable', text: 'Reroll a failed saving throw; you must use the new roll.' },
]
const FIGHTER_2024: ClassFeature[] = [
  { level: 1, name: 'Fighting Style', text: 'Defense: +1 armor class while wearing armor (already counted), or another Fighting Style feat of your choice.' },
  { level: 1, name: 'Second Wind', text: 'Bonus action: regain 1d10 + fighter level hit points. One use back on a short rest.' },
  { level: 2, name: 'Action Surge', text: (c) => `One more action on your turn, not for Magic${c.level >= 17 ? '; twice a rest but once a turn' : ''}. Back on a short rest.` },
  { level: 2, name: 'Tactical Mind', text: 'Failing an ability check: spend a Second Wind use to add 1d10; it is not spent if the check still fails.' },
  { level: 3, name: 'Martial Archetype', text: subclassText('a subclass', 3, 'grants features at levels 3, 7, 10, 15 and 18.') },
  { level: 5, name: 'Tactical Shift', text: 'Using Second Wind, move up to half your speed without opportunity attacks.' },
  { level: 9, name: 'Indomitable', text: 'Reroll a failed saving throw with a bonus of your fighter level.' },
  { level: 9, name: 'Tactical Master', text: 'Attacking with a weapon whose mastery you use, use Push, Sap or Slow in its place.' },
  { level: 13, name: 'Studied Attacks', text: 'Missing a creature gives you advantage on your next attack against it before the end of your next turn.' },
]
const MONK_2014: ClassFeature[] = [
  { level: 1, name: 'Unarmored Defense', text: 'Without armor or a shield, armor class is 10 + Dexterity + Wisdom modifiers.' },
  { level: 1, name: 'Martial Arts', text: (c) => `Dexterity for unarmed strikes and monk weapons, which deal at least ${step(c.level, [[1, '1d4'], [5, '1d6'], [11, '1d8'], [17, '1d10']])} (on the attacks); an unarmed strike as a bonus action after attacking.`, was: [OLD.martial] },
  { level: 2, name: 'Ki', text: 'Ki points: Flurry of Blows (two unarmed strikes as a bonus action), Patient Defense (Dodge as a bonus action), Step of the Wind (Disengage or Dash as a bonus action, jump twice as far). Back on a short rest.' },
  { level: 2, name: 'Unarmored Movement', text: (c) => `Your speed is ${move(c.level)} feet faster without armor or a shield (already counted)${c.level >= 9 ? '; move along walls and across liquids on your turn' : ''}.` },
  { level: 3, name: 'Monastic Tradition', text: subclassText('a tradition', 3, 'grants features at levels 3, 6, 11 and 17.') },
  { level: 3, name: 'Deflect Missiles', text: 'Reaction: reduce the damage of a ranged weapon attack by 1d10 + Dexterity modifier + monk level; at 0, catch it and throw it back for a ki point.' },
  { level: 4, name: 'Slow Fall', text: 'Reaction: reduce falling damage by five times your monk level.' },
  { level: 5, name: 'Stunning Strike', text: 'Hitting with a melee weapon attack, spend a ki point: the target makes a Constitution save or is stunned until the end of your next turn.' },
  { level: 6, name: 'Ki-Empowered Strikes', text: 'Your unarmed strikes count as magical.' },
  { level: 7, name: 'Evasion', text: 'A Dexterity save for half damage: none on a success, half on a failure.' },
  { level: 7, name: 'Stillness of Mind', text: 'Action: end one effect charming or frightening you.' },
  { level: 10, name: 'Purity of Body', text: 'Immune to disease and poison.' },
  { level: 13, name: 'Tongue of the Sun and Moon', text: 'You understand every spoken language, and every creature that knows a language understands you.' },
  { level: 14, name: 'Diamond Soul', text: 'Proficiency in every saving throw; spend a ki point to reroll a failed one.' },
  { level: 15, name: 'Timeless Body', text: 'No frailty of old age, no aging by magic, no food or water needed.' },
  { level: 18, name: 'Empty Body', text: 'Four ki points: invisible and resistant to all damage but force for a minute. Eight: cast Astral Projection.' },
  { level: 20, name: 'Perfect Self', text: 'Rolling initiative with no ki points gives you four.' },
]
const MONK_2024: ClassFeature[] = [
  { level: 1, name: 'Martial Arts', text: (c) => `Dexterity for unarmed strikes and monk weapons, which deal at least ${step(c.level, [[1, '1d6'], [5, '1d8'], [11, '1d10'], [17, '1d12']])} (on the attacks); an unarmed strike as a bonus action.`, was: [OLD.martial] },
  { level: 1, name: 'Unarmored Defense', text: 'Without armor or a shield, armor class is 10 + Dexterity + Wisdom modifiers.' },
  { level: 2, name: "Monk's Focus", text: (c) => `Focus points: Flurry of Blows (${c.level >= 10 ? 'three' : 'two'} unarmed strikes as a bonus action), Patient Defense (Disengage, or Disengage and Dodge for a point), Step of the Wind (Dash, or Disengage and Dash and twice the jump for a point). Back on a short rest.` },
  { level: 2, name: 'Unarmored Movement', text: (c) => `Your speed is ${move(c.level)} feet faster without armor or a shield (already counted).` },
  { level: 2, name: 'Uncanny Metabolism', text: 'Rolling initiative, regain all focus points and hit points equal to a Martial Arts die roll + monk level. Once a long rest.' },
  { level: 3, name: 'Deflect Attacks', text: 'Reaction: reduce the damage of an attack that hits you by 1d10 + Dexterity modifier + monk level; at 0, spend a focus point to redirect it.' },
  { level: 3, name: 'Monastic Tradition', text: subclassText('a subclass', 3, 'grants features at levels 3, 6, 11 and 17.') },
  { level: 4, name: 'Slow Fall', text: 'Reaction: reduce falling damage by five times your monk level.' },
  { level: 5, name: 'Stunning Strike', text: 'Once a turn, hitting with a monk weapon or unarmed strike, spend a focus point: the target makes a Constitution save or is stunned until the start of your next turn; on a success its speed is halved and your next attack has advantage.' },
  { level: 6, name: 'Empowered Strikes', text: 'Your unarmed strikes can deal force damage.' },
  { level: 7, name: 'Evasion', text: 'A Dexterity save for half damage: none on a success, half on a failure.' },
  { level: 9, name: 'Acrobatic Movement', text: 'Move along walls and across liquids on your turn, without armor or a shield.' },
  { level: 10, name: 'Heightened Focus', text: 'Flurry of Blows makes three strikes; Patient Defense and Step of the Wind give more.' },
  { level: 10, name: 'Self-Restoration', text: 'End being charmed, frightened or poisoned at the end of each of your turns; no exhaustion from going without food or water.' },
  { level: 13, name: 'Deflect Energy', text: 'Deflect Attacks works against any damage of an attack, not only bludgeoning, piercing or slashing.' },
  { level: 14, name: 'Disciplined Survivor', text: 'Proficiency in every saving throw; spend a focus point to reroll a failed one.' },
  { level: 15, name: 'Perfect Focus', text: 'Rolling initiative with three focus points or fewer, you have four.' },
  { level: 18, name: 'Superior Defense', text: 'Three focus points: resistance to all damage but force for a minute.' },
  { level: 20, name: 'Body and Mind', text: 'Dexterity and Wisdom rise by 4, to at most 25 (add them on the sheet).' },
]
const PALADIN_2014: ClassFeature[] = [
  { level: 1, name: 'Divine Sense', text: 'Action: know where celestials, fiends and undead are within 60 feet until the end of your next turn. 1 + Charisma modifier times per long rest.' },
  { level: 1, name: 'Lay on Hands', text: 'A pool of 5 × paladin level hit points to heal with a touch, refilled on a long rest; 5 of them cure a disease or poison.' },
  { level: 2, name: 'Fighting Style', text: 'A fighting style of your choice.' },
  spellcasting('Charisma', 'Prepare Charisma modifier + half your paladin level spells after a long rest; your oath spells are always prepared.', [], 2),
  { level: 2, name: 'Divine Smite', text: 'Hitting with a melee weapon, spend a spell slot: 2d8 radiant damage, +1d8 a slot level above 1st (at most 5d8), +1d8 against undead or fiends.' },
  { level: 3, name: 'Divine Health', text: 'Immune to disease.' },
  { level: 3, name: 'Sacred Oath', text: subclassText('an oath', 3, 'grants oath spells, always prepared, Channel Divinity and features at levels 3, 7, 15 and 20.') },
  { level: 6, name: 'Aura of Protection', text: (c) => `You and friendly creatures within ${c.level >= 18 ? 30 : 10} feet add your Charisma modifier to saving throws while you are conscious (already counted for you).` },
  { level: 10, name: 'Aura of Courage', text: (c) => `You and friendly creatures within ${c.level >= 18 ? 30 : 10} feet cannot be frightened while you are conscious.` },
  { level: 11, name: 'Improved Divine Smite', text: 'Every melee weapon hit deals 1d8 more radiant damage.' },
  { level: 14, name: 'Cleansing Touch', text: 'Action: end a spell on yourself or a willing creature you touch. Charisma modifier times per long rest.' },
]
const PALADIN_2024: ClassFeature[] = [
  { level: 1, name: 'Lay on Hands', text: 'Bonus action: heal from a pool of 5 × paladin level hit points with a touch, refilled on a long rest; 5 of them end the poisoned condition.' },
  spellcasting('Charisma', 'Prepare the number of paladin spells the class table gives after a long rest; your oath spells are always prepared.'),
  { level: 2, name: 'Fighting Style', text: 'A Fighting Style feat of your choice, or Blessed Warrior (two cleric cantrips).' },
  { level: 2, name: "Paladin's Smite", text: 'Divine Smite is always prepared, and once a long rest it is cast without a spell slot.' },
  { level: 3, name: 'Channel Divinity', text: 'Divine Sense: know where celestials, fiends and undead are within 60 feet for 10 minutes. Or the power of your oath. One use back on a short rest.' },
  { level: 3, name: 'Sacred Oath', text: subclassText('an oath', 3, 'grants oath spells, always prepared, and features at levels 3, 7, 15 and 20.') },
  { level: 5, name: 'Faithful Steed', text: 'Find Steed is always prepared, and once a long rest it is cast without a spell slot.' },
  { level: 6, name: 'Aura of Protection', text: (c) => `You and allies within ${c.level >= 18 ? 30 : 10} feet add your Charisma modifier to saving throws while you are not incapacitated (already counted for you).` },
  { level: 9, name: 'Abjure Foes', text: 'A use of Channel Divinity: Charisma modifier creatures within 60 feet make a Wisdom save or are frightened and slowed for a minute.' },
  { level: 10, name: 'Aura of Courage', text: (c) => `You and allies within ${c.level >= 18 ? 30 : 10} feet cannot be frightened while you are not incapacitated.` },
  { level: 11, name: 'Radiant Strikes', text: 'Every hit with a melee weapon or unarmed strike deals 1d8 more radiant damage.' },
  { level: 14, name: 'Restoring Touch', text: 'Lay on Hands can also end blinded, charmed, deafened, frightened, paralyzed or stunned, for 5 hit points each.' },
]
const RANGER_2014: ClassFeature[] = [
  { level: 1, name: 'Favored Enemy', text: 'Advantage on Survival checks to track, and Intelligence checks to recall information, about one type of creature.' },
  { level: 1, name: 'Natural Explorer', text: 'Your favored terrain makes travel and foraging easier for the group.' },
  { level: 2, name: 'Fighting Style', text: 'A fighting style of your choice.' },
  spellcasting('Wisdom', 'The spell book of the sheet counts the spells you know.', [], 2),
  { level: 3, name: 'Ranger Archetype', text: subclassText('an archetype', 3, 'grants features at levels 3, 7, 11 and 15.') },
  { level: 3, name: 'Primeval Awareness', text: 'Spend a spell slot: for a minute a slot level, sense aberrations, celestials, dragons, elementals, fey, fiends and undead within a mile.' },
  { level: 8, name: "Land's Stride", text: 'Nonmagical difficult terrain costs no extra movement, and plants do not hurt you; advantage on saves against magical plants.' },
  { level: 10, name: 'Hide in Plain Sight', text: 'A minute of camouflage: +10 to Stealth while you stay still against a solid surface.' },
  { level: 14, name: 'Vanish', text: 'Hide as a bonus action, and nonmagical means cannot track you.' },
  { level: 18, name: 'Feral Senses', text: 'No disadvantage attacking creatures you cannot see, and you know where invisible ones within 30 feet are.' },
  { level: 20, name: 'Foe Slayer', text: 'Once a turn, add your Wisdom modifier to the attack or damage roll against a favored enemy.' },
]
const RANGER_2024: ClassFeature[] = [
  spellcasting('Wisdom', 'Prepare the number of ranger spells the class table gives after a long rest.'),
  { level: 1, name: 'Favored Enemy', text: "Hunter's Mark is always prepared, and cast a number of times per long rest without a spell slot." },
  { level: 2, name: 'Deft Explorer', text: 'Expertise in one skill you are proficient in, and two more languages.' },
  { level: 2, name: 'Fighting Style', text: 'A Fighting Style feat of your choice, or Druidic Warrior (two druid cantrips).' },
  { level: 3, name: 'Ranger Archetype', text: subclassText('a subclass', 3, 'grants features at levels 3, 7, 11 and 15.') },
  { level: 6, name: 'Roving', text: 'Your speed is 10 feet faster without heavy armor, and you have a climb and swim speed equal to it.' },
  { level: 9, name: 'Expertise', text: 'Expertise in two more skills you are proficient in.' },
  { level: 10, name: 'Tireless', text: 'Action: gain 1d8 + Wisdom modifier temporary hit points, Wisdom modifier times per long rest; a short rest removes a level of exhaustion.' },
  { level: 13, name: 'Relentless Hunter', text: "Taking damage cannot break your concentration on Hunter's Mark." },
  { level: 14, name: "Nature's Veil", text: 'Bonus action: invisible until the end of your next turn. Wisdom modifier times per long rest.' },
  { level: 17, name: 'Precise Hunter', text: "Advantage on attacks against the creature of your Hunter's Mark." },
  { level: 18, name: 'Feral Senses', text: 'Blindsight 30 feet.' },
  { level: 20, name: 'Foe Slayer', text: "The damage die of Hunter's Mark is a d10." },
]
const ROGUE_2014: ClassFeature[] = [
  { level: 1, name: 'Expertise', text: (c) => `Double your proficiency bonus for ${c.level >= 6 ? 'four' : 'two'} of your skill proficiencies, or thieves' tools (the diamond on the sheet).`, was: [OLD.expertise] },
  { level: 1, name: 'Sneak Attack', text: (c) => `Once per turn, ${sneak(c.level)} extra damage to a creature you hit with a finesse or ranged weapon when you have advantage or an ally is next to it.`, was: [OLD.sneak] },
  { level: 1, name: "Thieves' Cant", text: 'A secret mix of dialect, jargon and code.' },
  { level: 2, name: 'Cunning Action', text: 'Bonus action: Dash, Disengage or Hide.' },
  { level: 3, name: 'Roguish Archetype', text: subclassText('an archetype', 3, 'grants features at levels 3, 9, 13 and 17.') },
  { level: 5, name: 'Uncanny Dodge', text: 'Reaction: halve the damage of an attack that hits you from an attacker you can see.' },
  { level: 7, name: 'Evasion', text: 'A Dexterity save for half damage: none on a success, half on a failure.' },
  { level: 11, name: 'Reliable Talent', text: 'An ability check with proficiency treats a d20 roll of 9 or lower as 10.' },
  { level: 14, name: 'Blindsense', text: 'You know where hidden or invisible creatures within 10 feet are, if you can hear.' },
  { level: 15, name: 'Slippery Mind', text: 'Proficiency in Wisdom saving throws.' },
  { level: 18, name: 'Elusive', text: 'No attack roll has advantage against you while you are not incapacitated.' },
  { level: 20, name: 'Stroke of Luck', text: 'Turn a miss into a hit, or a failed ability check into a 20. Once per short or long rest.' },
]
const ROGUE_2024: ClassFeature[] = [
  { level: 1, name: 'Expertise', text: (c) => `Double your proficiency bonus for ${c.level >= 6 ? 'four' : 'two'} of your skill proficiencies (the diamond on the sheet).`, was: [OLD.expertise] },
  { level: 1, name: 'Sneak Attack', text: (c) => `Once per turn, ${sneak(c.level)} extra damage to a creature you hit with a finesse or ranged weapon when you have advantage or an ally is next to it.`, was: [OLD.sneak] },
  { level: 1, name: "Thieves' Cant", text: 'A secret mix of dialect, jargon and code, and one more language.' },
  { level: 2, name: 'Cunning Action', text: 'Bonus action: Dash, Disengage or Hide.' },
  { level: 3, name: 'Roguish Archetype', text: subclassText('a subclass', 3, 'grants features at levels 3, 9, 13 and 17.') },
  { level: 3, name: 'Steady Aim', text: 'Bonus action, if you have not moved: advantage on your next attack this turn; your speed is 0 until the end of the turn.' },
  { level: 5, name: 'Cunning Strike', text: (c) => `Give up Sneak Attack dice for an effect: Poison (1d6, Constitution save or poisoned), Trip (1d6, Dexterity save or prone), Withdraw (1d6, move half your speed)${c.level >= 14 ? '; Daze (2d6), Knock Out (6d6) or Obscure (3d6)' : ''}${c.level >= 11 ? '. Two effects at once' : ''}.` },
  { level: 5, name: 'Uncanny Dodge', text: 'Reaction: halve the damage of an attack that hits you from an attacker you can see.' },
  { level: 7, name: 'Evasion', text: 'A Dexterity save for half damage: none on a success, half on a failure.' },
  { level: 7, name: 'Reliable Talent', text: 'An ability check with proficiency treats a d20 roll of 9 or lower as 10.' },
  { level: 15, name: 'Slippery Mind', text: 'Proficiency in Wisdom and Charisma saving throws.' },
  { level: 18, name: 'Elusive', text: 'No attack roll has advantage against you while you are not incapacitated.' },
  { level: 20, name: 'Stroke of Luck', text: 'Turn a failed d20 test into a 20. Once per short or long rest.' },
]
const metamagic = (l: number, at: [number, string][]) => `Metamagic: ${step(l, at)} options to shape your spells with sorcery points.`
const SORCERER_2014: ClassFeature[] = [
  spellcasting('Charisma', 'The spell book of the sheet counts the cantrips and spells you know.', [OLD.sorcSpells]),
  { level: 1, name: 'Sorcerous Origin', text: subclassText('the source of your magic', 1, 'grants features at levels 1, 6, 14 and 18.'), was: [OLD.origin] },
  { level: 2, name: 'Sorcery Points', text: 'Font of Magic: sorcery points, back on a long rest. Bonus action: turn spell slots into points or points into slots.' },
  { level: 3, name: 'Metamagic', text: (c) => metamagic(c.level, [[3, 'two'], [10, 'three'], [17, 'four']]) },
  { level: 20, name: 'Sorcerous Restoration', text: 'Regain 4 sorcery points on a short rest.' },
]
const SORCERER_2024: ClassFeature[] = [
  spellcasting('Charisma', 'Prepare the number of sorcerer spells the class table gives; change one on a level up.', [OLD.sorcSpells]),
  { level: 2, name: 'Sorcery Points', text: 'Font of Magic: sorcery points, back on a long rest. Turn spell slots into points, or points into slots as a bonus action.' },
  { level: 2, name: 'Metamagic', text: (c) => metamagic(c.level, [[2, 'two'], [10, 'four'], [17, 'six']]) },
  { level: 3, name: 'Sorcerous Origin', text: subclassText('a subclass', 3, 'grants features at levels 3, 6, 14 and 18.'), was: [OLD.origin] },
  { level: 5, name: 'Sorcerous Restoration', text: 'On a short rest, regain sorcery points up to half your sorcerer level. Once a long rest.' },
  { level: 7, name: 'Sorcery Incarnate', text: 'With no Innate Sorcery left, spend 2 sorcery points for it; while it lasts, use two Metamagic options on one spell.' },
  { level: 20, name: 'Arcane Apotheosis', text: 'While Innate Sorcery is active, one Metamagic option a turn costs no sorcery points.' },
]
const invocations = (l: number, t: number[]) => `Eldritch Invocations: ${t[l - 1]} known, from the warlock's list.`
const WARLOCK_2014: ClassFeature[] = [
  { level: 1, name: 'Otherworldly Patron', text: subclassText('a patron', 1, 'grants features at levels 1, 6, 10 and 14, and adds spells to your list.'), was: [OLD.patron] },
  { level: 1, name: 'Pact Magic', text: 'Charisma is your spellcasting ability. Your spell slots are all of one level and come back on a short rest.' },
  { level: 2, name: 'Eldritch Invocations', text: (c) => invocations(c.level, [0, 2, 2, 2, 3, 3, 4, 4, 5, 5, 5, 6, 6, 6, 7, 7, 7, 8, 8, 8]) },
  { level: 3, name: 'Pact Boon', text: 'Pact of the Chain (a familiar), the Blade (a pact weapon) or the Tome (three more cantrips).' },
  { level: 20, name: 'Eldritch Master', text: 'One minute of entreaty to your patron restores all your Pact Magic slots. Once a long rest.' },
]
const WARLOCK_2024: ClassFeature[] = [
  { level: 1, name: 'Eldritch Invocations', text: (c) => invocations(c.level, [1, 3, 3, 3, 5, 5, 6, 6, 7, 7, 7, 8, 8, 8, 9, 9, 9, 10, 10, 10]) },
  { level: 1, name: 'Pact Magic', text: 'Charisma is your spellcasting ability. Your spell slots are all of one level and come back on a short rest.' },
  { level: 2, name: 'Magical Cunning', text: 'One minute of rite: regain Pact Magic slots up to half your maximum, rounded up. Once a long rest.' },
  { level: 3, name: 'Otherworldly Patron', text: subclassText('a patron', 3, 'grants patron spells, always prepared, and features at levels 3, 6, 10 and 14.'), was: [OLD.patron] },
  { level: 9, name: 'Contact Patron', text: 'Contact Other Plane is always prepared, cast without a slot once a long rest, and its save always succeeds.' },
  { level: 20, name: 'Eldritch Master', text: 'Magical Cunning restores all your Pact Magic slots.' },
]
const WIZARD_2014: ClassFeature[] = [
  spellcasting('Intelligence', 'Prepare Intelligence modifier + wizard level spells from your spellbook after a long rest; two more go in the book each level.', [OLD.wizSpells]),
  { level: 1, name: 'Arcane Recovery', text: 'Once a day after a short rest, regain spell slots of a combined level up to half your wizard level (rounded up), none of level 6 or higher.' },
  { level: 2, name: 'Arcane Tradition', text: subclassText('a school', 2, 'grants features at levels 2, 6, 10 and 14.') },
  { level: 18, name: 'Spell Mastery', text: 'A level 1 and a level 2 spell from your spellbook, cast at their lowest level without a slot.' },
  { level: 20, name: 'Signature Spells', text: 'Two level 3 spells, always prepared and each cast once without a slot per short rest.' },
]
const WIZARD_2024: ClassFeature[] = [
  spellcasting('Intelligence', 'Prepare the number of wizard spells the class table gives from your spellbook after a long rest; two more go in the book each level.', [OLD.wizSpells]),
  { level: 1, name: 'Ritual Adept', text: 'Cast any ritual spell of your spellbook as a ritual without preparing it.' },
  { level: 1, name: 'Arcane Recovery', text: 'Once a day after a short rest, regain spell slots of a combined level up to half your wizard level (rounded up), none of level 6 or higher.' },
  { level: 2, name: 'Scholar', text: 'Expertise in one of Arcana, History, Investigation, Medicine, Nature or Religion, if you are proficient in it.' },
  { level: 3, name: 'Arcane Tradition', text: subclassText('a subclass', 3, 'grants features at levels 3, 6, 10 and 14.') },
  { level: 5, name: 'Memorize Spell', text: 'After a short rest, swap one prepared wizard spell for another of your spellbook.' },
  { level: 18, name: 'Spell Mastery', text: 'A level 1 and a level 2 spell from your spellbook with a casting time of an action, cast at their lowest level without a slot.' },
  { level: 20, name: 'Signature Spells', text: 'Two level 3 spells, always prepared and each cast once without a slot per short rest.' },
]

export const CLASS_FEATURES: Record<Ruleset, Record<string, ClassFeature[]>> = {
  '5e': {
    barbarian: BARBARIAN_2014, bard: BARD_2014, cleric: CLERIC_2014, druid: DRUID_2014, fighter: FIGHTER_2014, monk: MONK_2014,
    paladin: PALADIN_2014, ranger: RANGER_2014, rogue: ROGUE_2014, sorcerer: SORCERER_2014, warlock: WARLOCK_2014, wizard: WIZARD_2014,
  },
  '5e-2024': {
    barbarian: BARBARIAN_2024, bard: BARD_2024, cleric: CLERIC_2024, druid: DRUID_2024, fighter: FIGHTER_2024, monk: MONK_2024,
    paladin: PALADIN_2024, ranger: RANGER_2024, rogue: ROGUE_2024, sorcerer: SORCERER_2024, warlock: WARLOCK_2024, wizard: WIZARD_2024,
  },
}

const key = (s: string) => s.trim().toLowerCase()
const rulesOf = (r: string | undefined): Ruleset => (r === '5e-2024' ? '5e-2024' : '5e')
const render = (f: ClassFeature, c: FeatureCtx) => (typeof f.text === 'string' ? f.text : f.text(c))

/** The built-in features a class gains at exactly this class level, with their texts for it. */
export function classFeaturesGained(className: string, level: number, ruleset: string | undefined, subclass = ''): { name: string; text: string }[] {
  return (CLASS_FEATURES[rulesOf(ruleset)][key(className)] ?? []).filter((f) => f.level === level).map((f) => ({ name: f.name, text: render(f, { level, subclass }) }))
}

/** True when the class is one of the twelve of the rules, whose features this table has. */
export const knowsClass = (className: string) => key(className) in CLASS_FEATURES['5e']

/** A feature on the sheet is this one: by its name, or with words after it ("Fighting Style: Defense", "Rage (level 1)"). */
const sameName = (have: string, want: string) => { const h = key(have), w = key(want); return h === w || h.startsWith(`${w} (`) || h.startsWith(`${w}:`) }

/**
 * The traits with the texts that follow the level (Sneak Attack's dice, Expertise's count, a subclass named) written for the
 * classes' levels now. Only a text this table wrote (at any level) or an older version of it is written again: one typed or
 * taken from the library stays. Returns the same array when nothing changes.
 */
export function refreshFeatureTexts(traits: Feature[], classes: { name: string; level: number; subclass?: string }[], ruleset: string | undefined): Feature[] {
  let out = traits
  for (const c of classes) {
    for (const f of CLASS_FEATURES[rulesOf(ruleset)][key(c.name)] ?? []) {
      if (typeof f.text === 'string' && !f.was?.length) continue
      const ctx = { level: c.level, subclass: c.subclass ?? '' }
      const now = render(f, ctx)
      const i = out.findIndex((t) => sameName(t.name, f.name))
      if (i < 0 || out[i].text === now) continue
      const old = out[i].text
      const ours = f.was?.includes(old) || Array.from({ length: 20 }, (_, k) => k + 1).some((l) => render(f, { level: l, subclass: '' }) === old || render(f, { level: l, subclass: ctx.subclass }) === old)
      if (ours) out = out.map((t, j) => (j === i ? { ...t, text: now } : t))
    }
  }
  return out
}

// ---------- spells a subclass always has prepared ----------

type Granted = [classLevel: number, spellLevel: number, name: string]
/** The always prepared spells of the subclasses of the rules (SRD 5.1 and 5.2) that have them for every character. */
const SUBCLASS_SPELLS: Record<Ruleset, { cls: string; match: RegExp; spells: Granted[] }[]> = {
  '5e': [
    { cls: 'cleric', match: /\blife\b/i, spells: [[1, 1, 'Bless'], [1, 1, 'Cure Wounds'], [3, 2, 'Lesser Restoration'], [3, 2, 'Spiritual Weapon'], [5, 3, 'Beacon of Hope'], [5, 3, 'Revivify'], [7, 4, 'Death Ward'], [7, 4, 'Guardian of Faith'], [9, 5, 'Mass Cure Wounds'], [9, 5, 'Raise Dead']] },
    { cls: 'paladin', match: /devotion/i, spells: [[3, 1, 'Protection from Evil and Good'], [3, 1, 'Sanctuary'], [5, 2, 'Lesser Restoration'], [5, 2, 'Zone of Truth'], [9, 3, 'Beacon of Hope'], [9, 3, 'Dispel Magic'], [13, 4, 'Freedom of Movement'], [13, 4, 'Guardian of Faith'], [17, 5, 'Commune'], [17, 5, 'Flame Strike']] },
  ],
  '5e-2024': [
    { cls: 'cleric', match: /\blife\b/i, spells: [[3, 2, 'Aid'], [3, 1, 'Bless'], [3, 1, 'Cure Wounds'], [3, 2, 'Lesser Restoration'], [5, 3, 'Mass Healing Word'], [5, 3, 'Revivify'], [7, 4, 'Aura of Life'], [7, 4, 'Death Ward'], [9, 5, 'Greater Restoration'], [9, 5, 'Mass Cure Wounds']] },
    { cls: 'paladin', match: /devotion/i, spells: [[3, 1, 'Protection from Evil and Good'], [3, 1, 'Shield of Faith'], [5, 2, 'Aid'], [5, 2, 'Zone of Truth'], [9, 3, 'Beacon of Hope'], [9, 3, 'Dispel Magic'], [13, 4, 'Freedom of Movement'], [13, 4, 'Guardian of Faith'], [17, 5, 'Commune'], [17, 5, 'Flame Strike']] },
    { cls: 'warlock', match: /fiend/i, spells: [[3, 1, 'Burning Hands'], [3, 1, 'Command'], [3, 2, 'Scorching Ray'], [3, 2, 'Suggestion'], [5, 3, 'Fireball'], [5, 3, 'Stinking Cloud'], [7, 4, 'Fire Shield'], [7, 4, 'Wall of Fire'], [9, 5, 'Geas'], [9, 5, 'Insect Plague']] },
    { cls: 'sorcerer', match: /draconic/i, spells: [[3, 1, 'Chromatic Orb'], [3, 1, 'Command'], [3, 2, 'Alter Self'], [3, 2, "Dragon's Breath"], [5, 3, 'Fear'], [5, 3, 'Fly'], [7, 4, 'Arcane Eye'], [7, 4, 'Charm Monster'], [9, 5, 'Legend Lore'], [9, 5, 'Summon Dragon']] },
  ],
}

/** The spells a subclass has always prepared up to a class level (domain, oath and patron spells), by spell level. */
export function subclassSpells(className: string, subclass: string | undefined, level: number, ruleset: string | undefined): { name: string; level: number }[] {
  if (!subclass?.trim()) return []
  const g = SUBCLASS_SPELLS[rulesOf(ruleset)].find((x) => x.cls === key(className) && x.match.test(subclass))
  return (g?.spells ?? []).filter(([at]) => at <= level).map(([, l, name]) => ({ name, level: l }))
}

/**
 * The spell list with the subclass spells of the classes added, always prepared; one already on
 * the list (chosen before) becomes always prepared. Returns the same list when nothing changes.
 */
export function withSubclassSpells<T extends { name: string; level: number; always?: boolean; prepared?: boolean; class?: string }>(list: T[], classes: { name: string; level: number; subclass?: string }[], ruleset: string | undefined): T[] {
  let out = list
  for (const c of classes) {
    for (const s of subclassSpells(c.name, c.subclass, c.level, ruleset)) {
      const i = out.findIndex((x) => key(x.name) === key(s.name))
      if (i >= 0) {
        if (!out[i].always) out = out.map((x, j) => (j === i ? { ...x, always: true, prepared: undefined } : x))
        continue
      }
      // marked with the class, so the spell book finds its rules (its save DC) and does not count it
      out = [...out, { name: s.name, level: s.level, always: true, ...(classes.length > 1 ? { class: c.name.trim() } : {}) } as T]
    }
  }
  return out === list ? list : [...out].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
}

// ---------- species traits that follow the level ----------

const PB_USES = /proficiency bonus times per (short or )?long rest/i
/** Traits used a number of times equal to the proficiency bonus, by name, when their text does not say it (a giant ancestry chosen). */
const PB_NAMES = /^(stonecunning|giant ancestry|adrenaline rush)\b/i

/**
 * Species traits at a character level: a use counter for those used proficiency bonus times a rest (Stonecunning, a giant
 * ancestry, a 2024 breath weapon), and a breath weapon's damage dice. Returns the same array when nothing changes.
 */
export function withSpeciesUses(traits: Feature[], level: number, ruleset: string | undefined): Feature[] {
  const pb = 2 + Math.floor((Math.max(1, level) - 1) / 4)
  const modern = rulesOf(ruleset) === '5e-2024'
  let out = traits
  out.forEach((t, i) => {
    let next = t
    const m = PB_USES.exec(t.text)
    if (m || (modern && PB_NAMES.test(t.name))) {
      const short = !!m?.[1] || /^adrenaline rush\b/i.test(t.name)
      const usage = { type: short ? 'rest' : 'perDay', times: pb } as const
      if (JSON.stringify(t.usage) !== JSON.stringify(usage)) next = { ...next, usage, ...(t.used ? { used: Math.min(t.used, pb) } : {}) }
    }
    if (/^breath weapon\b/i.test(t.name)) {
      // 2014: 2d6, 3d6 at 6, 4d6 at 11, 5d6 at 16; 2024: 1d10, 2d10 at 5, 3d10 at 11, 4d10 at 17
      const dice = modern ? `${level >= 17 ? 4 : level >= 11 ? 3 : level >= 5 ? 2 : 1}d10` : `${level >= 16 ? 5 : level >= 11 ? 4 : level >= 6 ? 3 : 2}d6`
      const text = next.text.replace(modern ? /: \dd10 damage/ : /: \dd6 damage/, `: ${dice} damage`)
      if (text !== next.text) next = { ...next, text }
    }
    if (next !== t) out = out.map((x, j) => (j === i ? next : x))
  })
  return out
}
