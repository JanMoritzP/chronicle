import { ABILITIES, abilityMod, emptyCharacter, patchSheetLocal, type Ability, type AttackData, type Feature, type InventoryItem, type Proficiency, type Sheet, type SpellEntry } from './sheet'
import { spellRules, spellsFromText } from './spells'
import { CLASS_TRAINING, classSkillsAt, expertiseAt, givesAsi, joinTraining, levelUp, pactSlots, slotsFor, SUBCLASSES, subclassLevel, withResources } from './levelup'
import { classFeaturesGained, knowsClass, withSpeciesUses, withSubclassSpells } from './classFeatures'
import { acFromGear, attackText, MASTERY_TEXT, monkDamage, WEAPON_MASTERY } from './derived'

// Making a new 5e character step by step: class, species, background, ability scores, skills, equipment. The rules are the
// System Reference Document's (5.1 for the 2014 rules, 5.2 for 2024), kept short: names, numbers and one line per feature,
// so the sheet that comes out is right at level 1. A higher level is reached by levelling that sheet up (average hit points,
// ability score improvements on the class's main scores), with class features the caller finds in the library. Pure functions, no page or server.

export type Ruleset = '5e' | '5e-2024'

export interface ClassDef {
  id: string; name: string; die: number; primary: Ability[]; saves: Ability[]
  skills: { count: number; from: string[] | 'any' }
  spell?: Ability
  /** how its spell slots grow; the classes of the rules are known by name */
  caster?: 'full' | 'half' | 'third' | 'pact'
  subclassLevel?: number
  /** armor class of the starting kit, from the final ability scores */
  ac: (m: Record<Ability, number>) => { value: number; note: string }
  kit: { name: string; qty?: number; weight?: number; equipped?: boolean; note?: string }[]
  /** what a level 1 character of the class can do, one line each */
  features: { name: string; text: string }[]
  attacks: { name: string; ability: 'str' | 'dex' | 'finesse'; damage: string; note?: string }[]
  /** cantrips and spells to choose at level 1, as a reminder on the sheet */
  spells?: string
}

const ANY = 'any' as const
const unarmored = (m: Record<Ability, number>) => ({ value: 10 + m.dex, note: 'no armor' })

export const CLASSES: ClassDef[] = [
  { id: 'barbarian', name: 'Barbarian', die: 12, primary: ['str'], saves: ['str', 'con'], skills: { count: 2, from: ['animal handling', 'athletics', 'intimidation', 'nature', 'perception', 'survival'] },
    ac: (m) => ({ value: 10 + m.dex + m.con, note: 'Unarmored Defense' }),
    kit: [{ name: 'Greataxe', weight: 7, equipped: true }, { name: 'Handaxe', qty: 4, weight: 2 }, { name: "Explorer's pack", weight: 59 }],
    features: [{ name: 'Rage', text: 'Bonus action: advantage on Strength checks and saves, extra damage with Strength attacks, resistance to bludgeoning, piercing and slashing damage. Twice per long rest.' }, { name: 'Unarmored Defense', text: 'Without armor, armor class is 10 + Dexterity + Constitution modifiers. A shield still counts.' }],
    attacks: [{ name: 'Greataxe', ability: 'str', damage: '1d12', note: 'slashing, heavy, two-handed' }, { name: 'Handaxe', ability: 'str', damage: '1d6', note: 'slashing, light, thrown 20/60' }] },
  { id: 'bard', name: 'Bard', die: 8, primary: ['cha'], saves: ['dex', 'cha'], skills: { count: 3, from: ANY }, spell: 'cha',
    ac: (m) => ({ value: 11 + m.dex, note: 'leather armor' }),
    kit: [{ name: 'Leather armor', weight: 10, equipped: true }, { name: 'Rapier', weight: 2, equipped: true }, { name: 'Dagger', weight: 1 }, { name: 'Lute', weight: 2 }, { name: "Entertainer's pack", weight: 38 }],
    features: [{ name: 'Bardic Inspiration', text: 'Bonus action: a creature within 60 feet gains a d6 to add to one ability check, attack roll or saving throw. Uses equal to your Charisma modifier per long rest.' }, { name: 'Spellcasting', text: 'Charisma is your spellcasting ability. You know two cantrips and four 1st-level spells.' }],
    attacks: [{ name: 'Rapier', ability: 'finesse', damage: '1d8', note: 'piercing, finesse' }, { name: 'Dagger', ability: 'finesse', damage: '1d4', note: 'piercing, finesse, light, thrown 20/60' }],
    spells: 'Cantrips (2): Vicious Mockery, Minor Illusion\nLevel 1 (4): Healing Word, Charm Person, Dissonant Whispers, Faerie Fire' },
  { id: 'cleric', name: 'Cleric', die: 8, primary: ['wis'], saves: ['wis', 'cha'], skills: { count: 2, from: ['history', 'insight', 'medicine', 'persuasion', 'religion'] }, spell: 'wis',
    ac: (m) => ({ value: 16 + Math.min(2, m.dex), note: 'scale mail and shield' }),
    kit: [{ name: 'Scale mail', weight: 45, equipped: true }, { name: 'Shield', weight: 6, equipped: true, note: '+2 armor class' }, { name: 'Mace', weight: 4, equipped: true }, { name: 'Holy symbol', weight: 1 }, { name: "Priest's pack", weight: 24 }],
    features: [{ name: 'Spellcasting', text: 'Wisdom is your spellcasting ability. You know three cantrips and prepare Wisdom modifier + level spells each day.' }, { name: 'Divine Domain', text: 'Choose a domain at level 1; it grants domain spells and features.' }],
    attacks: [{ name: 'Mace', ability: 'str', damage: '1d6', note: 'bludgeoning' }],
    spells: 'Cantrips (3): Sacred Flame, Guidance, Light\nPrepared: Bless, Cure Wounds, Healing Word, Shield of Faith' },
  { id: 'druid', name: 'Druid', die: 8, primary: ['wis'], saves: ['int', 'wis'], skills: { count: 2, from: ['arcana', 'animal handling', 'insight', 'medicine', 'nature', 'perception', 'religion', 'survival'] }, spell: 'wis',
    ac: (m) => ({ value: 13 + m.dex, note: 'leather armor and wooden shield' }),
    kit: [{ name: 'Leather armor', weight: 10, equipped: true }, { name: 'Wooden shield', weight: 6, equipped: true, note: '+2 armor class' }, { name: 'Scimitar', weight: 3, equipped: true }, { name: 'Druidic focus', weight: 1 }, { name: "Explorer's pack", weight: 59 }],
    features: [{ name: 'Druidic', text: 'You know Druidic, the secret language of druids.' }, { name: 'Spellcasting', text: 'Wisdom is your spellcasting ability. You know two cantrips and prepare Wisdom modifier + level spells each day.' }],
    attacks: [{ name: 'Scimitar', ability: 'finesse', damage: '1d6', note: 'slashing, finesse, light' }],
    spells: 'Cantrips (2): Produce Flame, Guidance\nPrepared: Cure Wounds, Entangle, Faerie Fire, Goodberry' },
  { id: 'fighter', name: 'Fighter', die: 10, primary: ['str', 'dex'], saves: ['str', 'con'], skills: { count: 2, from: ['acrobatics', 'animal handling', 'athletics', 'history', 'insight', 'intimidation', 'perception', 'survival'] },
    ac: () => ({ value: 18, note: 'chain mail and shield' }),
    kit: [{ name: 'Chain mail', weight: 55, equipped: true }, { name: 'Shield', weight: 6, equipped: true, note: '+2 armor class' }, { name: 'Longsword', weight: 3, equipped: true }, { name: 'Light crossbow', weight: 5 }, { name: 'Crossbow bolts', qty: 20, weight: 0.075 }, { name: "Dungeoneer's pack", weight: 61.5 }],
    features: [{ name: 'Fighting Style', text: 'Defense: +1 armor class while wearing armor (already counted), or another style of your choice.' }, { name: 'Second Wind', text: 'Bonus action: regain 1d10 + fighter level hit points. Once per short or long rest.' }],
    attacks: [{ name: 'Longsword', ability: 'str', damage: '1d8', note: 'slashing, versatile (1d10)' }, { name: 'Light crossbow', ability: 'dex', damage: '1d8', note: 'piercing, range 80/320, loading' }] },
  { id: 'monk', name: 'Monk', die: 8, primary: ['dex', 'wis'], saves: ['str', 'dex'], skills: { count: 2, from: ['acrobatics', 'athletics', 'history', 'insight', 'religion', 'stealth'] },
    ac: (m) => ({ value: 10 + m.dex + m.wis, note: 'Unarmored Defense' }),
    kit: [{ name: 'Shortsword', weight: 2, equipped: true }, { name: 'Dart', qty: 10, weight: 0.25 }, { name: "Explorer's pack", weight: 59 }],
    features: [{ name: 'Unarmored Defense', text: 'Without armor or a shield, armor class is 10 + Dexterity + Wisdom modifiers.' }, { name: 'Martial Arts', text: 'Use Dexterity for unarmed strikes and monk weapons, which deal at least 1d4; an unarmed strike as a bonus action after attacking.' }],
    attacks: [{ name: 'Shortsword', ability: 'finesse', damage: '1d6', note: 'piercing, finesse, light' }, { name: 'Unarmed strike', ability: 'finesse', damage: '1d4', note: 'bludgeoning' }] },
  { id: 'paladin', name: 'Paladin', die: 10, primary: ['str', 'cha'], saves: ['wis', 'cha'], skills: { count: 2, from: ['athletics', 'insight', 'intimidation', 'medicine', 'persuasion', 'religion'] }, spell: 'cha',
    ac: () => ({ value: 18, note: 'chain mail and shield' }),
    kit: [{ name: 'Chain mail', weight: 55, equipped: true }, { name: 'Shield', weight: 6, equipped: true, note: '+2 armor class' }, { name: 'Longsword', weight: 3, equipped: true }, { name: 'Javelin', qty: 5, weight: 2 }, { name: 'Holy symbol', weight: 1 }, { name: "Priest's pack", weight: 24 }],
    features: [{ name: 'Divine Sense', text: 'Know where celestials, fiends and undead are within 60 feet until the end of your next turn. 1 + Charisma modifier times per long rest.' }, { name: 'Lay on Hands', text: 'A pool of 5 × paladin level hit points to heal with a touch, refilled on a long rest.' }],
    attacks: [{ name: 'Longsword', ability: 'str', damage: '1d8', note: 'slashing, versatile (1d10)' }, { name: 'Javelin', ability: 'str', damage: '1d6', note: 'piercing, thrown 30/120' }] },
  { id: 'ranger', name: 'Ranger', die: 10, primary: ['dex', 'wis'], saves: ['str', 'dex'], skills: { count: 3, from: ['animal handling', 'athletics', 'insight', 'investigation', 'nature', 'perception', 'stealth', 'survival'] }, spell: 'wis',
    ac: (m) => ({ value: 14 + Math.min(2, m.dex), note: 'scale mail' }),
    kit: [{ name: 'Scale mail', weight: 45, equipped: true }, { name: 'Shortsword', qty: 2, weight: 2, equipped: true }, { name: 'Longbow', weight: 2 }, { name: 'Arrows', qty: 20, weight: 0.05 }, { name: "Explorer's pack", weight: 59 }],
    features: [{ name: 'Favored Enemy', text: 'Advantage on Survival checks to track, and Intelligence checks to recall information, about one type of creature.' }, { name: 'Natural Explorer', text: 'Your favored terrain makes travel and foraging easier for the group.' }],
    attacks: [{ name: 'Longbow', ability: 'dex', damage: '1d8', note: 'piercing, range 150/600, heavy, two-handed' }, { name: 'Shortsword', ability: 'finesse', damage: '1d6', note: 'piercing, finesse, light' }] },
  { id: 'rogue', name: 'Rogue', die: 8, primary: ['dex'], saves: ['dex', 'int'], skills: { count: 4, from: ['acrobatics', 'athletics', 'deception', 'insight', 'intimidation', 'investigation', 'perception', 'performance', 'persuasion', 'sleight of hand', 'stealth'] },
    ac: (m) => ({ value: 11 + m.dex, note: 'leather armor' }),
    kit: [{ name: 'Leather armor', weight: 10, equipped: true }, { name: 'Rapier', weight: 2, equipped: true }, { name: 'Shortbow', weight: 2 }, { name: 'Arrows', qty: 20, weight: 0.05 }, { name: 'Dagger', qty: 2, weight: 1 }, { name: "Thieves' tools", weight: 1 }, { name: "Burglar's pack", weight: 44.5 }],
    features: [{ name: 'Expertise', text: 'Double your proficiency bonus for two of your skill proficiencies (mark them with the diamond on the sheet).' }, { name: 'Sneak Attack', text: 'Once per turn, 1d6 extra damage to a creature you hit with a finesse or ranged weapon when you have advantage or an ally is next to it.' }, { name: "Thieves' Cant", text: 'A secret mix of dialect, jargon and code.' }],
    attacks: [{ name: 'Rapier', ability: 'finesse', damage: '1d8', note: 'piercing, finesse' }, { name: 'Shortbow', ability: 'dex', damage: '1d6', note: 'piercing, range 80/320' }] },
  { id: 'sorcerer', name: 'Sorcerer', die: 6, primary: ['cha'], saves: ['con', 'cha'], skills: { count: 2, from: ['arcana', 'deception', 'insight', 'intimidation', 'persuasion', 'religion'] }, spell: 'cha',
    ac: unarmored,
    kit: [{ name: 'Light crossbow', weight: 5, equipped: true }, { name: 'Crossbow bolts', qty: 20, weight: 0.075 }, { name: 'Dagger', qty: 2, weight: 1 }, { name: 'Arcane focus', weight: 1 }, { name: "Dungeoneer's pack", weight: 61.5 }],
    features: [{ name: 'Spellcasting', text: 'Charisma is your spellcasting ability. You know four cantrips and two 1st-level spells.' }, { name: 'Sorcerous Origin', text: 'Choose the source of your magic at level 1; it grants features.' }],
    attacks: [{ name: 'Light crossbow', ability: 'dex', damage: '1d8', note: 'piercing, range 80/320, loading' }, { name: 'Dagger', ability: 'finesse', damage: '1d4', note: 'piercing, finesse, light, thrown 20/60' }],
    spells: 'Cantrips (4): Fire Bolt, Ray of Frost, Light, Prestidigitation\nLevel 1 (2): Magic Missile, Shield' },
  { id: 'warlock', name: 'Warlock', die: 8, primary: ['cha'], saves: ['wis', 'cha'], skills: { count: 2, from: ['arcana', 'deception', 'history', 'intimidation', 'investigation', 'nature', 'religion'] }, spell: 'cha',
    ac: (m) => ({ value: 11 + m.dex, note: 'leather armor' }),
    kit: [{ name: 'Leather armor', weight: 10, equipped: true }, { name: 'Light crossbow', weight: 5 }, { name: 'Crossbow bolts', qty: 20, weight: 0.075 }, { name: 'Dagger', qty: 2, weight: 1 }, { name: 'Arcane focus', weight: 1 }, { name: "Scholar's pack", weight: 10 }],
    features: [{ name: 'Otherworldly Patron', text: 'You made a pact with a being of power; it grants features.' }, { name: 'Pact Magic', text: 'Charisma is your spellcasting ability. Your spell slots come back on a short rest.' }],
    attacks: [{ name: 'Light crossbow', ability: 'dex', damage: '1d8', note: 'piercing, range 80/320, loading' }],
    spells: 'Cantrips (2): Eldritch Blast, Minor Illusion\nLevel 1 (2): Hex, Armor of Agathys' },
  { id: 'wizard', name: 'Wizard', die: 6, primary: ['int'], saves: ['int', 'wis'], skills: { count: 2, from: ['arcana', 'history', 'insight', 'investigation', 'medicine', 'religion'] }, spell: 'int',
    ac: unarmored,
    kit: [{ name: 'Quarterstaff', weight: 4, equipped: true }, { name: 'Spellbook', weight: 3 }, { name: 'Arcane focus', weight: 1 }, { name: "Scholar's pack", weight: 10 }],
    features: [{ name: 'Spellcasting', text: 'Intelligence is your spellcasting ability. Your spellbook holds six 1st-level spells; prepare Intelligence modifier + level of them each day.' }, { name: 'Arcane Recovery', text: 'Once a day after a short rest, regain spell slots of a combined level up to half your wizard level (rounded up).' }],
    attacks: [{ name: 'Quarterstaff', ability: 'str', damage: '1d6', note: 'bludgeoning, versatile (1d8)' }],
    spells: 'Cantrips (3): Fire Bolt, Mage Hand, Light\nSpellbook: Magic Missile, Shield, Sleep, Detect Magic, Mage Armor, Burning Hands' },
]

export interface SpeciesDef {
  id: string; name: string; size: string; speed: number; darkvision: number
  /** extra hit points per level (the dwarf's toughness) */
  hpPerLevel?: number
  /** 2014 only: the scores the species raises */
  asi?: Partial<Record<Ability, number>>
  /** 2014 half-elf: two more scores of the player's choice raised by 1 */
  freeAsi?: number
  languages: string
  traits: { name: string; text: string }[]
  skills?: string[]
}

export const SPECIES_2014: SpeciesDef[] = [
  { id: 'dwarf', name: 'Hill dwarf', size: 'Medium', speed: 25, darkvision: 60, hpPerLevel: 1, asi: { con: 2, wis: 1 }, languages: 'Common, Dwarvish', traits: [{ name: 'Dwarven Resilience', text: 'Advantage on saves against poison, resistance to poison damage.' }, { name: 'Dwarven Toughness', text: '+1 hit point per level (already added).' }, { name: 'Stonecunning', text: 'Double proficiency on History checks about stonework.' }] },
  { id: 'elf', name: 'High elf', size: 'Medium', speed: 30, darkvision: 60, asi: { dex: 2, int: 1 }, languages: 'Common, Elvish', skills: ['perception'], traits: [{ name: 'Fey Ancestry', text: 'Advantage on saves against being charmed; magic cannot put you to sleep.' }, { name: 'Trance', text: 'Four hours of meditation instead of sleep.' }, { name: 'Cantrip', text: 'One wizard cantrip, cast with Intelligence.' }] },
  { id: 'halfling', name: 'Lightfoot halfling', size: 'Small', speed: 25, darkvision: 0, asi: { dex: 2, cha: 1 }, languages: 'Common, Halfling', traits: [{ name: 'Lucky', text: 'Reroll a natural 1 on an attack roll, ability check or saving throw.' }, { name: 'Brave', text: 'Advantage on saves against being frightened.' }, { name: 'Naturally Stealthy', text: 'Hide behind a creature at least one size larger.' }] },
  { id: 'human', name: 'Human', size: 'Medium', speed: 30, darkvision: 0, asi: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 }, languages: 'Common and one more', traits: [] },
  { id: 'dragonborn', name: 'Dragonborn', size: 'Medium', speed: 30, darkvision: 0, asi: { str: 2, cha: 1 }, languages: 'Common, Draconic', traits: [{ name: 'Breath Weapon', text: 'Exhale destructive energy of your ancestry: 2d6 damage, Dexterity or Constitution save (DC 8 + Con + proficiency) for half. Once per short rest.' }, { name: 'Damage Resistance', text: 'Resistance to the damage type of your ancestry.' }] },
  { id: 'gnome', name: 'Rock gnome', size: 'Small', speed: 25, darkvision: 60, asi: { int: 2, con: 1 }, languages: 'Common, Gnomish', traits: [{ name: 'Gnome Cunning', text: 'Advantage on Intelligence, Wisdom and Charisma saves against magic.' }, { name: 'Tinker', text: 'Build tiny clockwork devices.' }] },
  { id: 'half-elf', name: 'Half-elf', size: 'Medium', speed: 30, darkvision: 60, asi: { cha: 2 }, freeAsi: 2, languages: 'Common, Elvish and one more', traits: [{ name: 'Fey Ancestry', text: 'Advantage on saves against being charmed; magic cannot put you to sleep.' }, { name: 'Skill Versatility', text: 'Proficiency in two skills of your choice.' }] },
  { id: 'half-orc', name: 'Half-orc', size: 'Medium', speed: 30, darkvision: 60, asi: { str: 2, con: 1 }, languages: 'Common, Orc', skills: ['intimidation'], traits: [{ name: 'Relentless Endurance', text: 'Drop to 1 hit point instead of 0, once per long rest.' }, { name: 'Savage Attacks', text: 'Roll one weapon damage die once more on a critical hit.' }] },
  { id: 'tiefling', name: 'Tiefling', size: 'Medium', speed: 30, darkvision: 60, asi: { cha: 2, int: 1 }, languages: 'Common, Infernal', traits: [{ name: 'Hellish Resistance', text: 'Resistance to fire damage.' }, { name: 'Infernal Legacy', text: 'Thaumaturgy cantrip; Hellish Rebuke at level 3, Darkness at 5.' }] },
]

export const SPECIES_2024: SpeciesDef[] = [
  { id: 'aasimar', name: 'Aasimar', size: 'Medium', speed: 30, darkvision: 60, languages: 'Common and two more', traits: [{ name: 'Celestial Resistance', text: 'Resistance to necrotic and radiant damage.' }, { name: 'Healing Hands', text: 'Heal a touched creature by d4 per proficiency bonus, once per long rest.' }] },
  { id: 'dragonborn', name: 'Dragonborn', size: 'Medium', speed: 30, darkvision: 60, languages: 'Common and two more', traits: [{ name: 'Breath Weapon', text: 'Replace one attack with a 15-foot cone or 30-foot line: 1d10 damage, Dexterity save for half. Proficiency bonus times per long rest.' }, { name: 'Damage Resistance', text: 'Resistance to the damage type of your ancestry.' }] },
  { id: 'dwarf', name: 'Dwarf', size: 'Medium', speed: 30, darkvision: 120, hpPerLevel: 1, languages: 'Common and two more', traits: [{ name: 'Dwarven Resilience', text: 'Resistance to poison damage, advantage on saves against being poisoned.' }, { name: 'Dwarven Toughness', text: '+1 hit point per level (already added).' }, { name: 'Stonecunning', text: 'Tremorsense 60 feet as a bonus action, proficiency bonus times per long rest.' }] },
  { id: 'elf', name: 'Elf', size: 'Medium', speed: 30, darkvision: 60, languages: 'Common and two more', skills: ['perception'], traits: [{ name: 'Fey Ancestry', text: 'Advantage on saves against being charmed.' }, { name: 'Trance', text: 'A long rest in four hours.' }, { name: 'Elven Lineage', text: 'A cantrip of your lineage (drow, high elf or wood elf).' }] },
  { id: 'gnome', name: 'Gnome', size: 'Small', speed: 30, darkvision: 60, languages: 'Common and two more', traits: [{ name: 'Gnomish Cunning', text: 'Advantage on Intelligence, Wisdom and Charisma saves.' }] },
  { id: 'goliath', name: 'Goliath', size: 'Medium', speed: 35, darkvision: 0, languages: 'Common and two more', traits: [{ name: 'Giant Ancestry', text: 'A boon of your giant kin, proficiency bonus times per long rest.' }, { name: 'Powerful Build', text: 'Advantage on checks to end being grappled; count as one size larger for carrying.' }] },
  { id: 'halfling', name: 'Halfling', size: 'Small', speed: 30, darkvision: 0, languages: 'Common and two more', traits: [{ name: 'Luck', text: 'Reroll a 1 on a d20 test.' }, { name: 'Brave', text: 'Advantage on saves against being frightened.' }, { name: 'Halfling Nimbleness', text: 'Move through the space of a larger creature.' }] },
  { id: 'human', name: 'Human', size: 'Medium', speed: 30, darkvision: 0, languages: 'Common and two more', traits: [{ name: 'Resourceful', text: 'Heroic Inspiration after each long rest.' }, { name: 'Skillful', text: 'Proficiency in one skill of your choice.' }, { name: 'Versatile', text: 'An Origin feat of your choice.' }] },
  { id: 'orc', name: 'Orc', size: 'Medium', speed: 30, darkvision: 120, languages: 'Common and two more', traits: [{ name: 'Adrenaline Rush', text: 'Dash as a bonus action and gain temporary hit points equal to your proficiency bonus.' }, { name: 'Relentless Endurance', text: 'Drop to 1 hit point instead of 0, once per long rest.' }] },
  { id: 'tiefling', name: 'Tiefling', size: 'Medium', speed: 30, darkvision: 60, languages: 'Common and two more', traits: [{ name: 'Fiendish Legacy', text: 'A resistance and spells of your legacy (abyssal, chthonic or infernal).' }, { name: 'Otherworldly Presence', text: 'The Thaumaturgy cantrip.' }] },
]

export interface BackgroundDef {
  id: string; name: string; skills: string[]; tools: string
  /** 2024: the three scores the background may raise (+2/+1 or +1/+1/+1) and its Origin feat */
  abilities?: Ability[]; feat?: string
}

export const BACKGROUNDS_2014: BackgroundDef[] = [
  { id: 'acolyte', name: 'Acolyte', skills: ['insight', 'religion'], tools: 'Two languages' },
  { id: 'charlatan', name: 'Charlatan', skills: ['deception', 'sleight of hand'], tools: 'Disguise kit, forgery kit' },
  { id: 'criminal', name: 'Criminal', skills: ['deception', 'stealth'], tools: "Thieves' tools, a gaming set" },
  { id: 'entertainer', name: 'Entertainer', skills: ['acrobatics', 'performance'], tools: 'Disguise kit, a musical instrument' },
  { id: 'folk-hero', name: 'Folk hero', skills: ['animal handling', 'survival'], tools: "Artisan's tools, land vehicles" },
  { id: 'guild-artisan', name: 'Guild artisan', skills: ['insight', 'persuasion'], tools: "Artisan's tools, one language" },
  { id: 'hermit', name: 'Hermit', skills: ['medicine', 'religion'], tools: 'Herbalism kit, one language' },
  { id: 'noble', name: 'Noble', skills: ['history', 'persuasion'], tools: 'A gaming set, one language' },
  { id: 'outlander', name: 'Outlander', skills: ['athletics', 'survival'], tools: 'A musical instrument, one language' },
  { id: 'sage', name: 'Sage', skills: ['arcana', 'history'], tools: 'Two languages' },
  { id: 'sailor', name: 'Sailor', skills: ['athletics', 'perception'], tools: "Navigator's tools, water vehicles" },
  { id: 'soldier', name: 'Soldier', skills: ['athletics', 'intimidation'], tools: 'A gaming set, land vehicles' },
  { id: 'urchin', name: 'Urchin', skills: ['sleight of hand', 'stealth'], tools: "Disguise kit, thieves' tools" },
]

export const BACKGROUNDS_2024: BackgroundDef[] = [
  { id: 'acolyte', name: 'Acolyte', skills: ['insight', 'religion'], tools: "Calligrapher's supplies", abilities: ['int', 'wis', 'cha'], feat: 'Magic Initiate (Cleric)' },
  { id: 'artisan', name: 'Artisan', skills: ['investigation', 'persuasion'], tools: "Artisan's tools", abilities: ['str', 'dex', 'int'], feat: 'Crafter' },
  { id: 'charlatan', name: 'Charlatan', skills: ['deception', 'sleight of hand'], tools: 'Forgery kit', abilities: ['dex', 'con', 'cha'], feat: 'Skilled' },
  { id: 'criminal', name: 'Criminal', skills: ['sleight of hand', 'stealth'], tools: "Thieves' tools", abilities: ['dex', 'con', 'int'], feat: 'Alert' },
  { id: 'entertainer', name: 'Entertainer', skills: ['acrobatics', 'performance'], tools: 'A musical instrument', abilities: ['str', 'dex', 'cha'], feat: 'Musician' },
  { id: 'farmer', name: 'Farmer', skills: ['animal handling', 'nature'], tools: "Carpenter's tools", abilities: ['str', 'con', 'wis'], feat: 'Tough' },
  { id: 'guard', name: 'Guard', skills: ['athletics', 'perception'], tools: 'A gaming set', abilities: ['str', 'int', 'wis'], feat: 'Alert' },
  { id: 'guide', name: 'Guide', skills: ['stealth', 'survival'], tools: "Cartographer's tools", abilities: ['dex', 'con', 'wis'], feat: 'Magic Initiate (Druid)' },
  { id: 'hermit', name: 'Hermit', skills: ['medicine', 'religion'], tools: 'Herbalism kit', abilities: ['con', 'wis', 'cha'], feat: 'Healer' },
  { id: 'merchant', name: 'Merchant', skills: ['animal handling', 'persuasion'], tools: "Navigator's tools", abilities: ['con', 'int', 'cha'], feat: 'Lucky' },
  { id: 'noble', name: 'Noble', skills: ['history', 'persuasion'], tools: 'A gaming set', abilities: ['str', 'int', 'cha'], feat: 'Skilled' },
  { id: 'sage', name: 'Sage', skills: ['arcana', 'history'], tools: "Calligrapher's supplies", abilities: ['con', 'int', 'wis'], feat: 'Magic Initiate (Wizard)' },
  { id: 'sailor', name: 'Sailor', skills: ['acrobatics', 'perception'], tools: "Navigator's tools", abilities: ['str', 'dex', 'wis'], feat: 'Tavern Brawler' },
  { id: 'scribe', name: 'Scribe', skills: ['investigation', 'perception'], tools: "Calligrapher's supplies", abilities: ['dex', 'int', 'wis'], feat: 'Skilled' },
  { id: 'soldier', name: 'Soldier', skills: ['athletics', 'intimidation'], tools: 'A gaming set', abilities: ['str', 'dex', 'con'], feat: 'Savage Attacker' },
  { id: 'wayfarer', name: 'Wayfarer', skills: ['insight', 'stealth'], tools: "Thieves' tools", abilities: ['dex', 'wis', 'cha'], feat: 'Lucky' },
]

export const speciesFor = (r: Ruleset) => (r === '5e-2024' ? SPECIES_2024 : SPECIES_2014)
export const backgroundsFor = (r: Ruleset) => (r === '5e-2024' ? BACKGROUNDS_2024 : BACKGROUNDS_2014)

/** What can be chosen: the rules' own classes, species and backgrounds, and the homebrew ones of the world and its libraries. */
export interface Catalog { classes: ClassDef[]; species: SpeciesDef[]; backgrounds: BackgroundDef[] }
export const catalogFor = (r: Ruleset, extra?: Partial<Catalog>): Catalog => ({
  classes: [...CLASSES, ...(extra?.classes ?? [])],
  species: [...speciesFor(r), ...(extra?.species ?? [])],
  backgrounds: [...backgroundsFor(r), ...(extra?.backgrounds ?? [])],
})

// ---------- ability scores ----------

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8]
/** Point buy: what a score from 8 to 15 costs, out of 27 points. */
export const POINT_COST: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 }
export const POINT_BUDGET = 27
export const pointsSpent = (scores: Record<Ability, number>) => ABILITIES.reduce((n, a) => n + (POINT_COST[scores[a]] ?? 99), 0)

/** 4d6, the lowest dropped, six times. `rand` gives 0 to 1 (Math.random, or a fixed one in a test). */
export function rollScores(rand: () => number = Math.random): number[] {
  return Array.from({ length: 6 }, () => {
    const dice = Array.from({ length: 4 }, () => 1 + Math.floor(rand() * 6)).sort((a, b) => a - b)
    return dice[1] + dice[2] + dice[3]
  })
}

/** The standard array placed so the class's main scores get the best numbers, then Constitution and Dexterity. */
export function suggestedScores(cls: ClassDef): Record<Ability, number> {
  const order = [...new Set<Ability>([...cls.primary, 'con', 'dex', ...ABILITIES])]
  return Object.fromEntries(order.map((a, i) => [a, STANDARD_ARRAY[i]])) as Record<Ability, number>
}

export interface Choices {
  ruleset: Ruleset
  name: string
  player?: string
  classId: string
  speciesId: string
  backgroundId: string
  /** the scores before species or background raise them */
  base: Record<Ability, number>
  /** 2014 half-elf: the two scores they raise by 1. 2024: the background's +2 and +1 (or three +1 with `spread`). */
  bonus: { plus2?: Ability; plus1?: Ability; spread?: boolean; free?: Ability[] }
  /** skills picked from the class's list */
  skills: string[]
  alignment?: string
  /** skills of the player's choice on top of the class's: a 2014 half-elf (2), a 2024 human (1), the Skilled feat (3) */
  extraSkills?: string[]
  /** skills whose proficiency bonus is doubled (a rogue's two) */
  expertise?: string[]
  /** the level 1 picks by their id (see levelOnePicks): subclass, fightingStyle, ancestry, lineage, legacy, cantrip, originFeat */
  options?: Record<string, string>
  /** languages of the player's choice, where the species or background leaves some open */
  languages?: string[]
  /** cantrips and level 1 spells chosen from the class's list; missing: the class's suggested ones */
  spells?: { name: string; level: number; key?: string }[]
  /** the starting equipment: the class's kit (missing or 'kit'), another kit of the class by id, or 'gold' to buy your own */
  kit?: string
  /** the level to build at, 1 when missing */
  level?: number
}

/** The level the character is built at. */
export const targetLevel = (c: Pick<Choices, 'level'>) => Math.max(1, Math.min(20, Math.floor(c.level ?? 1)))

// ---------- level 1 picks ----------

export interface PickOption { value: string; label: string; text?: string }
export interface LevelPick {
  id: string
  label: string
  hint: string
  options: PickOption[]
  /** a name can be typed in place of the options (a subclass from another book) */
  free?: boolean
  /** what the sheet uses when nothing is picked; a pick without one must be made */
  default?: string
}

const FIGHTING_STYLES: Record<Ruleset, PickOption[]> = {
  '5e': [
    { value: 'Archery', label: 'Archery', text: '+2 to attack rolls with ranged weapons.' },
    { value: 'Defense', label: 'Defense', text: '+1 armor class while wearing armor.' },
    { value: 'Dueling', label: 'Dueling', text: '+2 damage with a melee weapon in one hand and no other weapon.' },
    { value: 'Great Weapon Fighting', label: 'Great Weapon Fighting', text: 'Reroll a 1 or 2 on a damage die of a two-handed or versatile melee weapon held in two hands.' },
    { value: 'Protection', label: 'Protection', text: 'With a shield, use your reaction to give disadvantage to an attack on a creature next to you.' },
    { value: 'Two-Weapon Fighting', label: 'Two-Weapon Fighting', text: 'Add your ability modifier to the damage of the second attack when fighting with two weapons.' },
  ],
  '5e-2024': [
    { value: 'Archery', label: 'Archery', text: '+2 to attack rolls with ranged weapons.' },
    { value: 'Defense', label: 'Defense', text: '+1 armor class while wearing light, medium or heavy armor.' },
    { value: 'Great Weapon Fighting', label: 'Great Weapon Fighting', text: 'Treat a 1 or 2 on a damage die of a two-handed or versatile melee weapon held in two hands as a 3.' },
    { value: 'Two-Weapon Fighting', label: 'Two-Weapon Fighting', text: 'Add your ability modifier to the damage of the extra attack of a light weapon.' },
  ],
}

/** The dragons a dragonborn descends from and the damage of their breath. */
export const DRAGON_ANCESTRIES: [string, string][] = [['Black', 'acid'], ['Blue', 'lightning'], ['Brass', 'fire'], ['Bronze', 'lightning'], ['Copper', 'acid'], ['Gold', 'fire'], ['Green', 'poison'], ['Red', 'fire'], ['Silver', 'cold'], ['White', 'cold']]

interface Lineage extends PickOption { cantrip?: string; darkvision?: number; speed?: number; resistance?: string }
const ELF_LINEAGES: Lineage[] = [
  { value: 'Drow', label: 'Drow', text: 'Darkvision 120 feet and the Dancing Lights cantrip; Faerie Fire at level 3, Darkness at 5.', cantrip: 'Dancing Lights', darkvision: 120 },
  { value: 'High elf', label: 'High elf', text: 'The Prestidigitation cantrip, swapped for another wizard cantrip after a long rest; Detect Magic at level 3, Misty Step at 5.', cantrip: 'Prestidigitation' },
  { value: 'Wood elf', label: 'Wood elf', text: 'Speed 35 feet and the Druidcraft cantrip; Longstrider at level 3, Pass without Trace at 5.', cantrip: 'Druidcraft', speed: 35 },
]
const GNOME_LINEAGES: Lineage[] = [
  { value: 'Forest gnome', label: 'Forest gnome', text: 'The Minor Illusion cantrip, and Speak with Animals proficiency bonus times per long rest.', cantrip: 'Minor Illusion' },
  { value: 'Rock gnome', label: 'Rock gnome', text: 'The Mending and Prestidigitation cantrips, and tiny clockwork devices.', cantrip: 'Mending' },
]
const GIANT_ANCESTRIES: Lineage[] = [
  { value: "Cloud's Jaunt", label: "Cloud's Jaunt", text: 'Bonus action: teleport up to 30 feet to a space you can see.' },
  { value: "Fire's Burn", label: "Fire's Burn", text: 'When you hit with an attack, deal an extra 1d10 fire damage.' },
  { value: "Frost's Chill", label: "Frost's Chill", text: 'When you hit with an attack, deal an extra 1d6 cold damage and reduce the speed of the target by 10 feet.' },
  { value: "Hill's Tumble", label: "Hill's Tumble", text: 'When you hit a Large or smaller creature, knock it prone.' },
  { value: "Stone's Endurance", label: "Stone's Endurance", text: 'Reaction when you take damage: reduce it by 1d12 + your Constitution modifier.' },
  { value: "Storm's Thunder", label: "Storm's Thunder", text: 'Reaction when a creature within 60 feet damages you: deal 1d8 thunder damage to it.' },
]
const FIENDISH_LEGACIES: Lineage[] = [
  { value: 'Abyssal', label: 'Abyssal', text: 'Resistance to poison damage and the Poison Spray cantrip; Ray of Sickness at level 3, Hold Person at 5.', cantrip: 'Poison Spray', resistance: 'poison' },
  { value: 'Chthonic', label: 'Chthonic', text: 'Resistance to necrotic damage and the Chill Touch cantrip; False Life at level 3, Ray of Enfeeblement at 5.', cantrip: 'Chill Touch', resistance: 'necrotic' },
  { value: 'Infernal', label: 'Infernal', text: 'Resistance to fire damage and the Fire Bolt cantrip; Hellish Rebuke at level 3, Darkness at 5.', cantrip: 'Fire Bolt', resistance: 'fire' },
]
/** The wizard cantrips of the 2014 rules, for a high elf's. */
export const WIZARD_CANTRIPS = ['Acid Splash', 'Chill Touch', 'Dancing Lights', 'Fire Bolt', 'Light', 'Mage Hand', 'Mending', 'Message', 'Minor Illusion', 'Poison Spray', 'Prestidigitation', 'Ray of Frost', 'Shocking Grasp', 'True Strike']

/** The Origin feats of the 2024 rules, one line each, for a background's feat and a human's Versatile. */
export const ORIGIN_FEATS: Record<string, string> = {
  Alert: 'Add your proficiency bonus to initiative (already added), and swap initiative with a willing ally.',
  Crafter: "Proficiency with three artisan's tools, 20% off nonmagical gear, and quick crafting after a long rest.",
  Healer: "Use a healer's kit to spend a hit die and heal that much plus your proficiency bonus; reroll 1s on healing dice.",
  Lucky: 'Luck points equal to your proficiency bonus per long rest: advantage on a d20 test, or disadvantage on an attack against you.',
  'Magic Initiate': 'Two cantrips and one level 1 spell of the class named, the spell once per long rest without a slot.',
  Musician: 'Proficiency with three musical instruments; after a rest, give Heroic Inspiration to allies who hear you play.',
  'Savage Attacker': 'Once per turn, roll the damage dice of a weapon hit twice and use either.',
  Skilled: 'Proficiency in three skills or tools of your choice.',
  'Tavern Brawler': 'Unarmed strikes deal 1d4 + Strength, reroll 1s on their damage, proficiency with improvised weapons, and push a creature 5 feet.',
  Tough: 'Your hit point maximum rises by 2 for every level (already added).',
}
const featName = (f: string) => f.replace(/\s*\(.*\)$/, '').trim()

/** What an ability score improvement level gives when it is not a feat: the class's main scores go up (see asiFor). */
export const SCORES_PICK = 'Ability scores'
/** Feats the builder offers in place of an ability score improvement, one line each; another can be typed. */
export const GENERAL_FEATS: Record<Ruleset, Record<string, string>> = {
  '5e': {
    Alert: '+5 to initiative (already added), you cannot be surprised while conscious, and hidden attackers gain no advantage against you.',
    Grappler: 'Advantage on attack rolls against a creature you are grappling; you can try to pin it.',
    Lucky: 'Three luck points per long rest: roll another d20 for an attack, check or save, or for an attack against you.',
    Resilient: 'One ability score rises by 1 and you gain proficiency in its saving throws.',
    Sentinel: 'Creatures you hit with opportunity attacks stop moving; Disengage does not stop your opportunity attacks.',
    Tough: 'Your hit point maximum rises by 2 for every level (already added).',
    'War Caster': 'Advantage on Constitution saves to keep concentration, and a spell as an opportunity attack.',
  },
  '5e-2024': {
    Grappler: 'Strength or Dexterity rises by 1; a hit with an unarmed strike can also grapple, with advantage against the creature you grapple.',
    ...ORIGIN_FEATS,
  },
}
/** The Epic Boons of the System Reference Document 5.2, for a 2024 character's level 19. */
export const EPIC_BOONS: Record<string, string> = {
  'Boon of Combat Prowess': 'One ability score rises by 1 (up to 30). When you miss with an attack, you can hit instead, once a turn.',
  'Boon of Dimensional Travel': 'One ability score rises by 1 (up to 30). After the Attack action or a Magic action, teleport up to 30 feet.',
  'Boon of Fate': 'One ability score rises by 1 (up to 30). Add or subtract 2d4 from a d20 test you can see, once a short or long rest.',
  'Boon of Irresistible Offense': 'One ability score rises by 1 (up to 30). Your bludgeoning, piercing and slashing damage ignores resistance; a natural 20 adds damage equal to the score raised.',
  'Boon of Spell Recall': 'Intelligence, Wisdom or Charisma rises by 1 (up to 30). Cast a spell of level 1 to 4 without spending the slot, once a long rest.',
  'Boon of the Night Spirit': 'One ability score rises by 1 (up to 30). Become invisible in dim light or darkness, and resist all damage but psychic and radiant there.',
  'Boon of Truesight': 'One ability score rises by 1 (up to 30). Truesight to 60 feet.',
}
/** The ability score improvement levels up to the chosen level, for the builder's picks. */
export function asiLevels(c: Choices, cat: Catalog = catalogFor(c.ruleset)): number[] {
  const cls = cat.classes.find((x) => x.id === c.classId)
  if (!cls) return []
  const out: number[] = []
  for (let l = 2; l <= targetLevel(c); l++) if (givesAsi(cls.name, l)) out.push(l)
  return out
}
/** What the character takes at an improvement level: SCORES_PICK, or the name of a feat (an Epic Boon at a 2024 level 19). */
export const asiPick = (c: Choices, level: number) => c.options?.[`asi${level}`]?.trim() || SCORES_PICK

/** Languages a character may learn. */
export const LANGUAGES = ['Common', 'Dwarvish', 'Elvish', 'Giant', 'Gnomish', 'Goblin', 'Halfling', 'Orc', 'Abyssal', 'Celestial', 'Draconic', 'Deep Speech', 'Infernal', 'Primordial', 'Sylvan', 'Undercommon']
const WORDS: Record<string, number> = { one: 1, two: 2, three: 3 }
const openLanguages = (text: string) => { const m = /\b(one|two|three)\s+(?:more|languages?)\b/i.exec(text ?? ''); return m ? WORDS[m[1].toLowerCase()] : 0 }
const withoutOpen = (text: string) => (text ?? '').replace(/\s*(?:,\s*)?(?:and\s+)?\b(?:one|two|three)\s+(?:more|languages?)\b/gi, '').replace(/^[,\s]+|[,\s]+$/g, '')

/** The languages a character knows without choosing, and how many more they choose. */
export function languagesOf(c: Pick2<'ruleset' | 'speciesId' | 'backgroundId'>, cat: Catalog = catalogFor(c.ruleset)): { known: string[]; open: number } {
  const sp = cat.species.find((s) => s.id === c.speciesId)
  const bg = cat.backgrounds.find((b) => b.id === c.backgroundId)
  const known = withoutOpen(sp?.languages ?? '').split(/,\s*|\s+and\s+/).map((x) => x.trim()).filter(Boolean)
  return { known: [...new Set(known)], open: openLanguages(sp?.languages ?? '') + openLanguages(bg?.tools ?? '') }
}
type Pick2<K extends keyof Choices> = Pick<Choices, K>

/** The Origin feat a 2024 character has: the background's and a human's Versatile one. */
export function originFeats(c: Choices, cat: Catalog = catalogFor(c.ruleset)): string[] {
  if (c.ruleset !== '5e-2024') return []
  const bg = cat.backgrounds.find((b) => b.id === c.backgroundId)
  return [bg?.feat, c.speciesId === 'human' ? c.options?.originFeat : undefined].filter((f): f is string => !!f)
}

/** How many skills of the player's own choice the character gets beyond the class's. */
export function extraSkillCount(c: Choices, cat: Catalog = catalogFor(c.ruleset)): number {
  const skilled = originFeats(c, cat).filter((f) => featName(f) === 'Skilled').length * 3
  if (c.ruleset === '5e') return (c.speciesId === 'half-elf' ? 2 : 0) + skilled
  return (c.speciesId === 'human' ? 1 : 0) + skilled
}
/** How many skills to choose from the class's list: its number, and one more for a 2024 barbarian's Primal Knowledge from level 3. */
export function classSkillCount(c: Choices, cat: Catalog = catalogFor(c.ruleset)): number {
  const cls = cat.classes.find((k) => k.id === c.classId)
  if (!cls) return 0
  let n = cls.skills.count
  for (let l = 1; l <= targetLevel(c); l++) n += classSkillsAt(cls.name, l, c.ruleset)
  return n
}
/** How many skills get expertise up to the chosen level (a rogue's two at 1 and two more at 6, a bard's, a 2024 ranger's). */
export const expertiseCount = (c: Choices) => {
  const cls = CLASSES.find((k) => k.id === c.classId)
  if (!cls) return 0
  let n = 0
  for (let l = 1; l <= targetLevel(c); l++) n += expertiseAt(cls.name, l, c.ruleset)
  return n
}

/** The choices a level 1 character makes besides class, species, background, scores and skills. */
export function levelOnePicks(c: Choices, cat: Catalog = catalogFor(c.ruleset)): LevelPick[] {
  const out: LevelPick[] = []
  const cls = cat.classes.find((x) => x.id === c.classId)
  const r = c.ruleset
  const subLevel = cls ? subclassLevel(cls.name, r, { die: cls.die, caster: cls.caster, subclassLevel: cls.subclassLevel }) : 99
  if (cls && subLevel <= targetLevel(c)) {
    const what = /cleric/i.test(cls.name) && r === '5e' ? 'divine domain' : /sorcerer/i.test(cls.name) && r === '5e' ? 'sorcerous origin' : /warlock/i.test(cls.name) && r === '5e' ? 'otherworldly patron' : 'subclass'
    const known = SUBCLASSES[r][cls.id] ?? []
    out.push({ id: 'subclass', label: titleWord(what), hint: `A ${cls.name.toLowerCase()} chooses their ${what} at level ${subLevel}. The rules here have ${known.length ? known.join(', ') : 'none'}; type the name of one from another book.`, options: known.map((v) => ({ value: v, label: v })), free: true })
  }
  for (const l of asiLevels(c, cat)) {
    const boon = r === '5e-2024' && l === 19
    const feats = boon ? EPIC_BOONS : GENERAL_FEATS[r]
    out.push({
      id: `asi${l}`, label: boon ? `Level ${l}: Epic Boon` : `Level ${l}: improvement or feat`, default: SCORES_PICK, free: true,
      hint: `${SCORES_PICK}: two points on the class's main scores, then Constitution. Or a ${boon ? 'boon' : 'feat'}; type the name of one from another book.`,
      options: [{ value: SCORES_PICK, label: SCORES_PICK }, ...Object.keys(feats).map((v) => ({ value: v, label: v }))],
    })
  }
  if (c.classId === 'fighter') out.push({ id: 'fightingStyle', label: 'Fighting style', hint: 'A fighting style is your specialty in combat.', options: FIGHTING_STYLES[r], default: 'Defense' })
  if (r === '5e-2024' && c.classId === 'cleric') out.push({ id: 'divineOrder', label: 'Divine order', hint: 'Your role in your faith.', options: DIVINE_ORDERS, default: 'Protector' })
  if (r === '5e-2024' && c.classId === 'druid') out.push({ id: 'primalOrder', label: 'Primal order', hint: 'Your role in the druidic circles.', options: PRIMAL_ORDERS, default: 'Warden' })
  if (r === '5e' && c.classId === 'ranger') {
    out.push({ id: 'favoredEnemy', label: 'Favored enemy', hint: 'A type of creature you know well, or type two humanoid races ("gnolls and orcs").', options: FAVORED_ENEMIES.map((v) => ({ value: v, label: v })), free: true })
    out.push({ id: 'terrain', label: 'Favored terrain', hint: 'The land you know best, for Natural Explorer.', options: TERRAINS.map((v) => ({ value: v, label: v })) })
  }
  // Magic Initiate: the class whose spells it gives (when the feat does not name one), the ability, two cantrips and a level 1 spell
  originFeats(c, cat).forEach((f, i) => {
    if (featName(f) !== 'Magic Initiate') return
    const named = miClassOf(f)
    if (!named) out.push({ id: `mi${i}Class`, label: 'Magic Initiate class', hint: 'Whose spells the feat gives.', options: MI_CLASSES.map((v) => ({ value: v, label: v })), default: 'Wizard' })
    const k = named ?? miClassOf(`(${c.options?.[`mi${i}Class`] || 'Wizard'})`)!
    const list = MI_SPELLS[k]
    const where = named ? `Magic Initiate (${k})` : 'Magic Initiate'
    out.push({ id: `mi${i}Ability`, label: `${where}: spellcasting ability`, hint: 'The ability you cast these spells with.', options: (['int', 'wis', 'cha'] as Ability[]).map((a) => ({ value: a, label: ABILITY_NAMES[a] })), default: list.ability })
    out.push({ id: `mi${i}Cantrip1`, label: `${where}: first cantrip`, hint: `A ${k.toLowerCase()} cantrip you always know.`, options: list.cantrips.map((v) => ({ value: v, label: v })), default: list.defaults[0] })
    out.push({ id: `mi${i}Cantrip2`, label: `${where}: second cantrip`, hint: 'Another one, not the same.', options: list.cantrips.map((v) => ({ value: v, label: v })), default: list.defaults[1] })
    out.push({ id: `mi${i}Spell`, label: `${where}: level 1 spell`, hint: 'Always prepared; cast it once without a slot, back after a long rest.', options: list.spells.map((v) => ({ value: v, label: v })), default: list.defaults[2] })
  })
  if (c.speciesId === 'dragonborn') out.push({ id: 'ancestry', label: 'Draconic ancestry', hint: 'The dragon you descend from sets the damage of your breath weapon and your resistance.', options: DRAGON_ANCESTRIES.map(([d, t]) => ({ value: d, label: `${d} dragon`, text: `${t[0].toUpperCase()}${t.slice(1)} damage` })) })
  if (r === '5e' && c.speciesId === 'elf') out.push({ id: 'cantrip', label: 'High elf cantrip', hint: 'One wizard cantrip, cast with Intelligence.', options: WIZARD_CANTRIPS.map((v) => ({ value: v, label: v })) })
  if (r === '5e-2024') {
    if (c.speciesId === 'elf') out.push({ id: 'lineage', label: 'Elven lineage', hint: 'Your lineage gives a cantrip, and more spells at levels 3 and 5.', options: ELF_LINEAGES })
    if (c.speciesId === 'gnome') out.push({ id: 'lineage', label: 'Gnomish lineage', hint: 'Your lineage gives you its magic.', options: GNOME_LINEAGES })
    if (c.speciesId === 'goliath') out.push({ id: 'lineage', label: 'Giant ancestry', hint: 'A boon of your giant kin, proficiency bonus times per long rest.', options: GIANT_ANCESTRIES })
    if (c.speciesId === 'tiefling') out.push({ id: 'legacy', label: 'Fiendish legacy', hint: 'Your legacy gives a resistance and a cantrip, and more spells at levels 3 and 5.', options: FIENDISH_LEGACIES })
    if (c.speciesId === 'human') out.push({ id: 'originFeat', label: 'Origin feat (Versatile)', hint: 'Humans gain an Origin feat of their choice.', options: Object.entries(ORIGIN_FEATS).map(([v, t]) => ({ value: v, label: v, text: t })) })
  }
  return out
}
const titleWord = (s: string) => s[0].toUpperCase() + s.slice(1)
const ABILITY_NAMES: Record<Ability, string> = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' }

const DIVINE_ORDERS: PickOption[] = [
  { value: 'Protector', label: 'Protector', text: 'Training with martial weapons and heavy armor.' },
  { value: 'Thaumaturge', label: 'Thaumaturge', text: 'One more cleric cantrip, and your Wisdom modifier (at least +1) on Arcana and Religion checks.' },
]
const PRIMAL_ORDERS: PickOption[] = [
  { value: 'Magician', label: 'Magician', text: 'One more druid cantrip, and your Wisdom modifier (at least +1) on Arcana and Nature checks.' },
  { value: 'Warden', label: 'Warden', text: 'Training with martial weapons and medium armor.' },
]
export const FAVORED_ENEMIES = ['Aberrations', 'Beasts', 'Celestials', 'Constructs', 'Dragons', 'Elementals', 'Fey', 'Fiends', 'Giants', 'Monstrosities', 'Oozes', 'Plants', 'Undead']
export const TERRAINS = ['Arctic', 'Coast', 'Desert', 'Forest', 'Grassland', 'Mountain', 'Swamp', 'Underdark']

/** The spells Magic Initiate offers, from the System Reference Document 5.2 lists, with the ones picked when nothing is chosen. */
export const MI_CLASSES = ['Cleric', 'Druid', 'Wizard'] as const
type MiClass = (typeof MI_CLASSES)[number]
export const MI_SPELLS: Record<MiClass, { cantrips: string[]; spells: string[]; defaults: [string, string, string]; ability: Ability }> = {
  Cleric: {
    cantrips: ['Guidance', 'Light', 'Mending', 'Resistance', 'Sacred Flame', 'Spare the Dying', 'Thaumaturgy'],
    spells: ['Bane', 'Bless', 'Command', 'Create or Destroy Water', 'Cure Wounds', 'Detect Evil and Good', 'Detect Magic', 'Detect Poison and Disease', 'Guiding Bolt', 'Healing Word', 'Inflict Wounds', 'Protection from Evil and Good', 'Purify Food and Drink', 'Sanctuary', 'Shield of Faith'],
    defaults: ['Guidance', 'Sacred Flame', 'Healing Word'], ability: 'wis',
  },
  Druid: {
    cantrips: ['Druidcraft', 'Elementalism', 'Guidance', 'Mending', 'Message', 'Poison Spray', 'Produce Flame', 'Resistance', 'Shillelagh', 'Spare the Dying', 'Starry Wisp'],
    spells: ['Animal Friendship', 'Charm Person', 'Create or Destroy Water', 'Cure Wounds', 'Detect Magic', 'Detect Poison and Disease', 'Entangle', 'Faerie Fire', 'Fog Cloud', 'Goodberry', 'Healing Word', 'Ice Knife', 'Jump', 'Longstrider', 'Protection from Evil and Good', 'Purify Food and Drink', 'Speak with Animals', 'Thunderwave'],
    defaults: ['Guidance', 'Produce Flame', 'Goodberry'], ability: 'wis',
  },
  Wizard: {
    cantrips: ['Acid Splash', 'Chill Touch', 'Dancing Lights', 'Elementalism', 'Fire Bolt', 'Light', 'Mage Hand', 'Mending', 'Message', 'Minor Illusion', 'Poison Spray', 'Prestidigitation', 'Ray of Frost', 'Shocking Grasp', 'True Strike'],
    spells: ['Alarm', 'Burning Hands', 'Charm Person', 'Chromatic Orb', 'Color Spray', 'Comprehend Languages', 'Detect Magic', 'Disguise Self', 'Expeditious Retreat', 'False Life', 'Feather Fall', 'Find Familiar', 'Floating Disk', 'Fog Cloud', 'Grease', 'Hideous Laughter', 'Ice Knife', 'Identify', 'Illusory Script', 'Jump', 'Longstrider', 'Mage Armor', 'Magic Missile', 'Protection from Evil and Good', 'Ray of Sickness', 'Shield', 'Silent Image', 'Sleep', 'Thunderwave', 'Unseen Servant'],
    defaults: ['Fire Bolt', 'Mage Hand', 'Shield'], ability: 'int',
  },
}
const miClassOf = (feat: string) => MI_CLASSES.find((k) => new RegExp(`\\(${k}\\)`, 'i').test(feat))

/** The picks a class's level 1 choices belong to, kept when the species or background changes. */
export const CLASS_PICKS = ['subclass', 'fightingStyle', 'divineOrder', 'primalOrder', 'favoredEnemy', 'terrain', ...[4, 6, 8, 10, 12, 14, 16, 19].map((l) => `asi${l}`)]

/** What is still open in the level 1 picks, skills, expertise and languages, as sentences. */
export function pickProblems(c: Choices, cat: Catalog = catalogFor(c.ruleset)): string[] {
  const out: string[] = []
  for (const p of levelOnePicks(c, cat)) if (!p.default && !c.options?.[p.id]?.trim()) out.push(`Choose a ${p.label.toLowerCase()}.`)
  const picks = levelOnePicks(c, cat)
  const val = (id: string) => c.options?.[id]?.trim() || picks.find((p) => p.id === id)?.default
  for (const p of picks) if (/^mi\d+Cantrip1$/.test(p.id) && val(p.id) === val(p.id.replace('1', '2'))) out.push('Choose two different Magic Initiate cantrips.')
  const open = languagesOf(c, cat).open
  if ((c.languages ?? []).length !== open) out.push(`Choose ${open} more language${open === 1 ? '' : 's'}.`)
  return out
}
export function skillProblems(c: Choices, cat: Catalog = catalogFor(c.ruleset)): string[] {
  const out: string[] = []
  const extra = extraSkillCount(c, cat), ex = expertiseCount(c)
  if ((c.extraSkills ?? []).length !== extra) out.push(`Choose ${extra} more skill${extra === 1 ? '' : 's'} of your own.`)
  if ((c.expertise ?? []).length !== ex) out.push(`Choose ${ex} skills for expertise.`)
  return out
}

// ---------- spells to choose at level 1 ----------

/** Cantrips and level 1 spells a class of the rules chooses at level 1; prepared count in 2014 comes from the score. */
const SPELL_START: Record<Ruleset, Record<string, { cantrips: number; spells: number | Ability; prepares: boolean }>> = {
  '5e': {
    bard: { cantrips: 2, spells: 4, prepares: false }, cleric: { cantrips: 3, spells: 'wis', prepares: true }, druid: { cantrips: 2, spells: 'wis', prepares: true },
    sorcerer: { cantrips: 4, spells: 2, prepares: false }, warlock: { cantrips: 2, spells: 2, prepares: false }, wizard: { cantrips: 3, spells: 6, prepares: false },
  },
  '5e-2024': {
    bard: { cantrips: 2, spells: 4, prepares: true }, cleric: { cantrips: 3, spells: 4, prepares: true }, druid: { cantrips: 2, spells: 4, prepares: true },
    paladin: { cantrips: 0, spells: 2, prepares: true }, ranger: { cantrips: 0, spells: 2, prepares: true },
    sorcerer: { cantrips: 4, spells: 2, prepares: true }, warlock: { cantrips: 2, spells: 2, prepares: true }, wizard: { cantrips: 3, spells: 6, prepares: false },
  },
}
export interface SpellPicks {
  cantrips: number
  /** spells known or prepared; a wizard's spellbook */
  spells: number
  prepares: boolean
  book: boolean
  /** the highest spell level the character can choose */
  maxLevel: number
  /** a warlock's Mystic Arcanum: one spell of each of these levels (6 at 11, 7 at 13, 8 at 15, 9 at 17) */
  arcanum: number[]
}

/** The final scores at the chosen level: what the ability score improvements the builder gives (see asiFor) add. */
export function scoresAt(c: Choices, cat: Catalog = catalogFor(c.ruleset)): Record<Ability, number> {
  const cls = cat.classes.find((x) => x.id === c.classId)
  const out = finalScores(c, cat)
  if (!cls) return out
  for (const l of asiLevels(c, cat)) {
    if (asiPick(c, l) !== SCORES_PICK) continue
    for (const [a, n] of Object.entries(asiFor(out, cls)) as [Ability, number][]) out[a] += n
  }
  return out
}

/**
 * How many cantrips and spells the character chooses from their class's list, and up to which spell level, or null when the
 * builder does not know (a class that casts nothing at that level, or a homebrew one). At level 1 from the class's start; above
 * it from the class table (`spellRules`) with the scores at that level. A wizard's spells go into the spellbook (6, and 2 a level
 * after the first) and are prepared there.
 */
export function spellPicks(c: Choices, cat: Catalog = catalogFor(c.ruleset)): SpellPicks | null {
  const cls = cat.classes.find((x) => x.id === c.classId)
  if (!cls || !CLASSES.some((k) => k.id === cls.id)) return null
  const order = c.ruleset === '5e-2024' && ((cls.id === 'cleric' && (c.options?.divineOrder || 'Protector') === 'Thaumaturge') || (cls.id === 'druid' && c.options?.primalOrder === 'Magician')) ? 1 : 0
  const level = targetLevel(c)
  if (level <= 1) {
    const start = SPELL_START[c.ruleset][cls.id]
    if (!start) return null
    const spells = typeof start.spells === 'number' ? start.spells : Math.max(1, abilityMod(finalScores(c, cat)[start.spells]) + 1)
    return { cantrips: start.cantrips + order, spells, prepares: start.prepares, book: cls.id === 'wizard', maxLevel: 1, arcanum: [] }
  }
  const s = emptyCharacter(c.ruleset)
  s.abilities = scoresAt(c, cat)
  const sub = (c.options?.subclass ?? '').trim()
  const subLevel = subclassLevel(cls.name, c.ruleset, { die: cls.die, caster: cls.caster, subclassLevel: cls.subclassLevel })
  s.classes = [{ name: cls.name, level, ...(sub && subLevel <= level ? { subclass: sub } : {}) }]
  const r = spellRules(s)[0]
  if (!r || (r.maxLevel === 0 && !r.cantrips)) return null
  const book = cls.id === 'wizard'
  const arcanum = cls.id === 'warlock' ? [[11, 6], [13, 7], [15, 8], [17, 9]].filter(([l]) => level >= l).map(([, s]) => s) : []
  return { cantrips: (r.cantrips ?? 0) + order, spells: book ? 6 + 2 * (level - 1) : r.spells ?? 0, prepares: r.mode === 'prepared' && !book, book, maxLevel: r.maxLevel, arcanum }
}

// ---------- starting equipment ----------

export interface KitDef {
  id: string; label: string
  ac: (m: Record<Ability, number>) => { value: number; note: string }
  kit: ClassDef['kit']
  attacks: ClassDef['attacks']
  /** the gold that comes with it (the 2024 kits) */
  gold?: number
}
const leather = (m: Record<Ability, number>) => ({ value: 11 + m.dex, note: 'leather armor' })
/** Other kits a class may start with, besides its first one. */
export const OTHER_KITS: Record<string, KitDef[]> = {
  fighter: [
    { id: 'archer', label: 'Archer: leather armor, longbow and two shortswords', ac: leather,
      kit: [{ name: 'Leather armor', weight: 10, equipped: true }, { name: 'Longbow', weight: 2, equipped: true }, { name: 'Arrows', qty: 20, weight: 0.05 }, { name: 'Shortsword', qty: 2, weight: 2 }, { name: "Dungeoneer's pack", weight: 61.5 }],
      attacks: [{ name: 'Longbow', ability: 'dex', damage: '1d8', note: 'piercing, range 150/600, heavy, two-handed' }, { name: 'Shortsword', ability: 'finesse', damage: '1d6', note: 'piercing, finesse, light' }] },
    { id: 'greatsword', label: 'Greatsword: chain mail and a greatsword', ac: () => ({ value: 16, note: 'chain mail' }),
      kit: [{ name: 'Chain mail', weight: 55, equipped: true }, { name: 'Greatsword', weight: 6, equipped: true }, { name: 'Javelin', qty: 4, weight: 2 }, { name: "Dungeoneer's pack", weight: 61.5 }],
      attacks: [{ name: 'Greatsword', ability: 'str', damage: '2d6', note: 'slashing, heavy, two-handed' }, { name: 'Javelin', ability: 'str', damage: '1d6', note: 'piercing, thrown 30/120' }] },
  ],
  paladin: [
    { id: 'greatsword', label: 'Greatsword: chain mail and a greatsword, no shield', ac: () => ({ value: 16, note: 'chain mail' }),
      kit: [{ name: 'Chain mail', weight: 55, equipped: true }, { name: 'Greatsword', weight: 6, equipped: true }, { name: 'Javelin', qty: 5, weight: 2 }, { name: 'Holy symbol', weight: 1 }, { name: "Priest's pack", weight: 24 }],
      attacks: [{ name: 'Greatsword', ability: 'str', damage: '2d6', note: 'slashing, heavy, two-handed' }, { name: 'Javelin', ability: 'str', damage: '1d6', note: 'piercing, thrown 30/120' }] },
  ],
  cleric: [
    { id: 'light', label: 'Light: leather armor and a shield, for a nimble cleric', ac: (m) => ({ value: 13 + m.dex, note: 'leather armor and shield' }),
      kit: [{ name: 'Leather armor', weight: 10, equipped: true }, { name: 'Shield', weight: 6, equipped: true, note: '+2 armor class' }, { name: 'Mace', weight: 4, equipped: true }, { name: 'Light crossbow', weight: 5 }, { name: 'Crossbow bolts', qty: 20, weight: 0.075 }, { name: 'Holy symbol', weight: 1 }, { name: "Priest's pack", weight: 24 }],
      attacks: [{ name: 'Mace', ability: 'str', damage: '1d6', note: 'bludgeoning' }, { name: 'Light crossbow', ability: 'dex', damage: '1d8', note: 'piercing, range 80/320, loading' }] },
  ],
  ranger: [
    { id: 'light', label: 'Light: leather armor, for a stealthy ranger', ac: leather,
      kit: [{ name: 'Leather armor', weight: 10, equipped: true }, { name: 'Shortsword', qty: 2, weight: 2, equipped: true }, { name: 'Longbow', weight: 2 }, { name: 'Arrows', qty: 20, weight: 0.05 }, { name: "Explorer's pack", weight: 59 }],
      attacks: [{ name: 'Longbow', ability: 'dex', damage: '1d8', note: 'piercing, range 150/600, heavy, two-handed' }, { name: 'Shortsword', ability: 'finesse', damage: '1d6', note: 'piercing, finesse, light' }] },
  ],
}
/**
 * Gold to buy your own equipment instead of a kit. 2014: the average of the class's starting wealth (it replaces the background's
 * equipment too); 2024: the class's gold plus the background's 50.
 */
const STARTING_GOLD: Record<Ruleset, Record<string, number>> = {
  '5e': { barbarian: 50, bard: 125, cleric: 125, druid: 50, fighter: 125, monk: 12, paladin: 125, ranger: 125, rogue: 100, sorcerer: 75, warlock: 100, wizard: 100 },
  '5e-2024': { barbarian: 125, bard: 140, cleric: 160, druid: 100, fighter: 205, monk: 100, paladin: 200, ranger: 200, rogue: 150, sorcerer: 100, warlock: 150, wizard: 105 },
}
/** The gold a character buys their own equipment with: the class's, or 4d4 × 10 on average for a homebrew class. */
export const startingGold = (c: Pick2<'ruleset' | 'classId'>) => STARTING_GOLD[c.ruleset][c.classId] ?? (c.ruleset === '5e-2024' ? 150 : 100)
// the weapons of the 2024 kits
const W = {
  greataxe: { name: 'Greataxe', ability: 'str', damage: '1d12', note: 'slashing, heavy, two-handed' },
  handaxe: { name: 'Handaxe', ability: 'str', damage: '1d6', note: 'slashing, light, thrown 20/60' },
  dagger: { name: 'Dagger', ability: 'finesse', damage: '1d4', note: 'piercing, finesse, light, thrown 20/60' },
  mace: { name: 'Mace', ability: 'str', damage: '1d6', note: 'bludgeoning' },
  sickle: { name: 'Sickle', ability: 'str', damage: '1d4', note: 'slashing, light' },
  quarterstaff: { name: 'Quarterstaff', ability: 'str', damage: '1d6', note: 'bludgeoning, versatile (1d8)' },
  greatsword: { name: 'Greatsword', ability: 'str', damage: '2d6', note: 'slashing, heavy, two-handed' },
  flail: { name: 'Flail', ability: 'str', damage: '1d8', note: 'bludgeoning' },
  javelin: { name: 'Javelin', ability: 'str', damage: '1d6', note: 'piercing, thrown 30/120' },
  longbow: { name: 'Longbow', ability: 'dex', damage: '1d8', note: 'piercing, range 150/600, heavy, two-handed' },
  scimitar: { name: 'Scimitar', ability: 'finesse', damage: '1d6', note: 'slashing, finesse, light' },
  shortsword: { name: 'Shortsword', ability: 'finesse', damage: '1d6', note: 'piercing, finesse, light' },
  shortbow: { name: 'Shortbow', ability: 'dex', damage: '1d6', note: 'piercing, range 80/320, two-handed' },
  longsword: { name: 'Longsword', ability: 'str', damage: '1d8', note: 'slashing, versatile (1d10)' },
  spear: { name: 'Spear', ability: 'str', damage: '1d6', note: 'piercing, thrown 20/60, versatile (1d8)' },
} satisfies Record<string, ClassDef['attacks'][number]>
const EXPLORER = { name: "Explorer's pack", weight: 55 }, DUNGEONEER = { name: "Dungeoneer's pack", weight: 55 }, PRIEST = { name: "Priest's pack", weight: 29 }
const SCHOLAR = { name: "Scholar's pack", weight: 22 }, ARROWS = [{ name: 'Arrows', qty: 20, weight: 0.05 }, { name: 'Quiver', weight: 1 }]
/** The starting equipment of the 2024 classes (their option A), with the gold that comes with it. */
export const KITS_2024: Record<string, KitDef[]> = {
  barbarian: [{ id: 'kit', label: 'The usual kit', ac: (m) => ({ value: 10 + m.dex + m.con, note: 'Unarmored Defense' }), gold: 15,
    kit: [{ name: 'Greataxe', weight: 7, equipped: true }, { name: 'Handaxe', qty: 4, weight: 2 }, EXPLORER], attacks: [W.greataxe, W.handaxe] }],
  bard: [{ id: 'kit', label: 'The usual kit', ac: (m) => ({ value: 11 + m.dex, note: 'leather armor' }), gold: 19,
    kit: [{ name: 'Leather armor', weight: 10, equipped: true }, { name: 'Dagger', qty: 2, weight: 1, equipped: true }, { name: 'Lute', weight: 2 }, { name: "Entertainer's pack", weight: 58.5 }], attacks: [W.dagger] }],
  cleric: [{ id: 'kit', label: 'The usual kit', ac: (m) => ({ value: 15 + Math.min(2, m.dex), note: 'chain shirt and shield' }), gold: 7,
    kit: [{ name: 'Chain shirt', weight: 20, equipped: true }, { name: 'Shield', weight: 6, equipped: true }, { name: 'Mace', weight: 4, equipped: true }, { name: 'Holy symbol', weight: 1 }, PRIEST], attacks: [W.mace] }],
  druid: [{ id: 'kit', label: 'The usual kit', ac: (m) => ({ value: 13 + m.dex, note: 'leather armor and shield' }), gold: 9,
    kit: [{ name: 'Leather armor', weight: 10, equipped: true }, { name: 'Shield', weight: 6, equipped: true }, { name: 'Sickle', weight: 2, equipped: true }, { name: 'Quarterstaff (druidic focus)', weight: 4 }, EXPLORER, { name: 'Herbalism kit', weight: 3 }], attacks: [W.sickle, W.quarterstaff] }],
  fighter: [
    { id: 'kit', label: 'The usual kit', ac: () => ({ value: 16, note: 'chain mail' }), gold: 4,
      kit: [{ name: 'Chain mail', weight: 55, equipped: true }, { name: 'Greatsword', weight: 6, equipped: true }, { name: 'Flail', weight: 2 }, { name: 'Javelin', qty: 8, weight: 2 }, DUNGEONEER], attacks: [W.greatsword, W.flail, W.javelin] },
    { id: 'archer', label: 'Archer: studded leather, longbow, scimitar and shortsword', ac: (m) => ({ value: 12 + m.dex, note: 'studded leather armor' }), gold: 11,
      kit: [{ name: 'Studded leather armor', weight: 13, equipped: true }, { name: 'Scimitar', weight: 3, equipped: true }, { name: 'Shortsword', weight: 2 }, { name: 'Longbow', weight: 2, equipped: true }, ...ARROWS, DUNGEONEER], attacks: [W.longbow, W.scimitar, W.shortsword] },
  ],
  monk: [{ id: 'kit', label: 'The usual kit', ac: (m) => ({ value: 10 + m.dex + m.wis, note: 'Unarmored Defense' }), gold: 11,
    kit: [{ name: 'Spear', weight: 3, equipped: true }, { name: 'Dagger', qty: 5, weight: 1 }, { name: "Artisan's tools", weight: 5 }, EXPLORER],
    attacks: [{ ...W.spear, ability: 'finesse' }, W.dagger, { name: 'Unarmed strike', ability: 'finesse', damage: '1d6', note: 'bludgeoning' }] }],
  paladin: [{ id: 'kit', label: 'The usual kit', ac: () => ({ value: 18, note: 'chain mail and shield' }), gold: 9,
    kit: [{ name: 'Chain mail', weight: 55, equipped: true }, { name: 'Shield', weight: 6, equipped: true }, { name: 'Longsword', weight: 3, equipped: true }, { name: 'Javelin', qty: 6, weight: 2 }, { name: 'Holy symbol', weight: 1 }, PRIEST], attacks: [W.longsword, W.javelin] }],
  ranger: [{ id: 'kit', label: 'The usual kit', ac: (m) => ({ value: 12 + m.dex, note: 'studded leather armor' }), gold: 7,
    kit: [{ name: 'Studded leather armor', weight: 13, equipped: true }, { name: 'Scimitar', weight: 3, equipped: true }, { name: 'Shortsword', weight: 2 }, { name: 'Longbow', weight: 2, equipped: true }, ...ARROWS, { name: 'Druidic focus', weight: 0 }, EXPLORER], attacks: [W.longbow, W.scimitar, W.shortsword] }],
  rogue: [{ id: 'kit', label: 'The usual kit', ac: (m) => ({ value: 11 + m.dex, note: 'leather armor' }), gold: 8,
    kit: [{ name: 'Leather armor', weight: 10, equipped: true }, { name: 'Dagger', qty: 2, weight: 1 }, { name: 'Shortsword', weight: 2, equipped: true }, { name: 'Shortbow', weight: 2 }, ...ARROWS, { name: "Thieves' tools", weight: 1 }, { name: "Burglar's pack", weight: 42 }], attacks: [W.shortsword, W.dagger, W.shortbow] }],
  sorcerer: [{ id: 'kit', label: 'The usual kit', ac: unarmored, gold: 28,
    kit: [{ name: 'Spear', weight: 3, equipped: true }, { name: 'Dagger', qty: 2, weight: 1 }, { name: 'Arcane focus (crystal)', weight: 1 }, DUNGEONEER], attacks: [W.spear, W.dagger] }],
  warlock: [{ id: 'kit', label: 'The usual kit', ac: (m) => ({ value: 11 + m.dex, note: 'leather armor' }), gold: 15,
    kit: [{ name: 'Leather armor', weight: 10, equipped: true }, { name: 'Sickle', weight: 2, equipped: true }, { name: 'Dagger', qty: 2, weight: 1 }, { name: 'Arcane focus (orb)', weight: 3 }, { name: 'Book (occult lore)', weight: 5 }, SCHOLAR], attacks: [W.sickle, W.dagger] }],
  wizard: [{ id: 'kit', label: 'The usual kit', ac: unarmored, gold: 5,
    kit: [{ name: 'Dagger', qty: 2, weight: 1 }, { name: 'Quarterstaff (arcane focus)', weight: 4, equipped: true }, { name: 'Robe', weight: 4 }, { name: 'Spellbook', weight: 3 }, SCHOLAR], attacks: [W.quarterstaff, W.dagger] }],
}
/** The kits to choose from for the class: its own first; the 2024 rules have kits of their own. */
export const kitsOf = (cls: ClassDef, ruleset: Ruleset = '5e'): KitDef[] => (ruleset === '5e-2024' && KITS_2024[cls.id])
  || [{ id: 'kit', label: 'The usual kit', ac: cls.ac, kit: cls.kit, attacks: cls.attacks }, ...(OTHER_KITS[cls.id] ?? [])]
/** How many weapons a 2024 class masters at level 1. */
const MASTERIES_2024: Record<string, number> = { barbarian: 2, fighter: 3, paladin: 2, ranger: 2, rogue: 2 }
/** The two scores an ability score improvement raises when the builder levels a character up: the class's main ones, then Constitution. */
export function asiFor(scores: Record<Ability, number>, cls: Pick<ClassDef, 'primary'>): Partial<Record<Ability, number>> {
  const out: Partial<Record<Ability, number>> = {}
  let left = 2
  for (const a of [...new Set<Ability>([...cls.primary, 'con', 'dex', ...ABILITIES])]) {
    while (left > 0 && (out[a] ?? 0) < 2 && scores[a] + (out[a] ?? 0) < 20) { out[a] = (out[a] ?? 0) + 1; left-- }
    if (!left) break
  }
  return out
}

/** The final scores: the base, plus what the species (2014) or the background (2024) adds. Never above 20. */
export function finalScores(c: Choices, cat: Catalog = catalogFor(c.ruleset)): Record<Ability, number> {
  const out = { ...c.base }
  const add = (a: Ability, n: number) => { out[a] = Math.min(20, out[a] + n) }
  if (c.ruleset === '5e-2024') {
    const bg = cat.backgrounds.find((b) => b.id === c.backgroundId)
    if (bg?.abilities) {
      if (c.bonus.spread) bg.abilities.forEach((a) => add(a, 1))
      else {
        if (c.bonus.plus2 && bg.abilities.includes(c.bonus.plus2)) add(c.bonus.plus2, 2)
        if (c.bonus.plus1 && c.bonus.plus1 !== c.bonus.plus2 && bg.abilities.includes(c.bonus.plus1)) add(c.bonus.plus1, 1)
      }
    }
  } else {
    const sp = cat.species.find((s) => s.id === c.speciesId)
    for (const [a, n] of Object.entries(sp?.asi ?? {})) add(a as Ability, n)
    for (const a of (c.bonus.free ?? []).slice(0, sp?.freeAsi ?? 0)) if (!sp?.asi?.[a]) add(a, 1)
  }
  return out
}

/** Skills a character gets without choosing: from the background and the species. */
export function grantedSkills(c: Pick<Choices, 'ruleset' | 'speciesId' | 'backgroundId'>, cat: Catalog = catalogFor(c.ruleset)): string[] {
  const bg = cat.backgrounds.find((b) => b.id === c.backgroundId)
  const sp = cat.species.find((s) => s.id === c.speciesId)
  return [...new Set([...(bg?.skills ?? []), ...(sp?.skills ?? [])])]
}

/** What is still wrong with the choices, as sentences for the person making the character. Empty when it can be made. */
export function problems(c: Choices, cat: Catalog = catalogFor(c.ruleset)): string[] {
  const out: string[] = []
  const cls = cat.classes.find((x) => x.id === c.classId)
  const bg = cat.backgrounds.find((b) => b.id === c.backgroundId)
  if (!c.name.trim()) out.push('Give the character a name.')
  if (!cls) out.push('Choose a class.')
  if (!cat.species.some((s) => s.id === c.speciesId)) out.push('Choose a species.')
  if (!bg) out.push('Choose a background.')
  if (ABILITIES.some((a) => !(c.base[a] >= 3 && c.base[a] <= 20))) out.push('Every ability score is between 3 and 20.')
  const count = classSkillCount(c, cat)
  if (cls && c.skills.length !== count) out.push(`Choose ${count} skills from the ${cls.name.toLowerCase()} list (${c.skills.length} chosen).`)
  if (c.ruleset === '5e-2024' && bg?.abilities?.length && !c.bonus.spread && (!c.bonus.plus2 || !c.bonus.plus1 || c.bonus.plus1 === c.bonus.plus2)) out.push('Choose which scores the background raises.')
  if (cls && bg && cat.species.some((x) => x.id === c.speciesId)) out.push(...skillProblems(c, cat), ...pickProblems(c, cat))
  return out
}

const attackBonus = (a: 'str' | 'dex' | 'finesse', m: Record<Ability, number>) => (a === 'finesse' ? Math.max(m.str, m.dex) : m[a])
const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`)

/** The level 1 character the choices describe, as a sheet. */
/**
 * The starting spells of a class as the sheet's spell list. The classes here write their lines ("Cantrips (2): …", "Level 1 (4): …",
 * "Prepared: …", "Spellbook: …"); at level 1 every spell that is not a cantrip is of level 1. A homebrew class's own text keeps
 * whatever has no level on its line.
 */
function startingSpells(cls: { name: string; spells?: string }): { spells: string; spellList?: SpellEntry[] } {
  const builtIn = CLASSES.some((k) => k.name === cls.name)
  const { list, rest } = spellsFromText(cls.spells ?? '', () => (builtIn ? { level: 1 } : null))
  return list.length ? { spells: rest, spellList: list } : { spells: cls.spells ?? '' }
}

/** Class features for the levels above 1, found by the caller (the library's class entry): by class level, with the subclass's from its level. */
export type FeaturesAt = (level: number, subclass: string) => { name: string; text: string }[]

export function buildCharacter(c: Choices, cat: Catalog = catalogFor(c.ruleset), featuresAt?: FeaturesAt): Sheet {
  const cls = cat.classes.find((x) => x.id === c.classId)!
  const species = cat.species.find((s) => s.id === c.speciesId)!
  const bg = cat.backgrounds.find((b) => b.id === c.backgroundId)!
  const scores = finalScores(c, cat)
  const mods = Object.fromEntries(ABILITIES.map((a) => [a, abilityMod(scores[a])])) as Record<Ability, number>
  const pb = 2
  const opt = c.options ?? {}
  const picks = levelOnePicks(c, cat)
  const picked = (id: string) => { const p = picks.find((x) => x.id === id); return p ? (opt[id]?.trim() || p.default || '') : '' }
  const feats = originFeats(c, cat)
  const hasFeat = (n: string) => feats.some((f) => featName(f) === n)
  // Magic Initiate: two cantrips and a level 1 spell, always prepared and not counted against the class's
  const mi = feats.map((f, i) => {
    if (featName(f) !== 'Magic Initiate') return null
    const k = miClassOf(f) ?? miClassOf(`(${picked(`mi${i}Class`) || 'Wizard'})`)!
    return { k, ability: (picked(`mi${i}Ability`) || MI_SPELLS[k].ability) as Ability, spells: [picked(`mi${i}Cantrip1`), picked(`mi${i}Cantrip2`), picked(`mi${i}Spell`)] }
  })
  function miText(i: number) {
    const m = mi[i]
    return m ? `${m.spells[0]} and ${m.spells[1]} (cantrips) and ${m.spells[2]} from the ${m.k.toLowerCase()} list, cast with ${ABILITY_NAMES[m.ability]}. ${m.spells[2]} is always prepared and can be cast once without a spell slot, back after a long rest.` : undefined
  }
  const tough = (species.hpPerLevel ?? 0) + (hasFeat('Tough') ? 2 : 0)
  // a draconic sorcerer's Draconic Resilience: a hit point for every sorcerer level, and 13 + Dexterity without armor
  const draconic = /sorcerer/i.test(cls.name) && /draconic/i.test(picked('subclass'))
  const hp = Math.max(1, cls.die + mods.con) + tough + (draconic ? 1 : 0)
  const skills: Record<string, Proficiency> = {}
  for (const s of [...grantedSkills(c, cat), ...c.skills, ...(c.extraSkills ?? [])]) skills[s] = 'p'
  for (const s of c.expertise ?? []) if (skills[s]) skills[s] = 'e'

  // the equipment: the class's kit, another of its kits, or gold and nothing but what the class needs no money for
  const gold = c.kit === 'gold'
  const kits = kitsOf(cls, c.ruleset)
  const kitDef = gold ? undefined : kits.find((k) => k.id === (c.kit || 'kit')) ?? kits[0]
  const kitWeapons = kitDef ? kitDef.attacks : cls.attacks.filter((w) => /unarmed/i.test(w.name)).concat(cls.attacks.some((w) => /unarmed/i.test(w.name)) ? [] : [{ name: 'Unarmed strike', ability: 'str', damage: '1', note: 'bludgeoning' }])
  // a weapon of the kit the kit names no attack for (a rogue's daggers) gets one too
  const weapons = [...kitWeapons, ...(kitDef?.kit ?? []).map((k) => (W as Record<string, ClassDef['attacks'][number]>)[k.name.trim().toLowerCase()]).filter((w, i, all) => w && !kitWeapons.some((x) => x.name === w.name) && all.indexOf(w) === i)]
  const style = picked('fightingStyle')
  // the attacks keep their numbers, so their text follows the proficiency bonus and the scores later (derived.ts)
  const attacks: Feature[] = weapons.map((w) => {
    const ranged = /\brange\b/.test(w.note ?? '') && w.ability === 'dex'
    const dueling = style === 'Dueling' && !ranged && !/two-handed|thrown/.test(w.note ?? '') && !/unarmed/i.test(w.name)
    const attack: AttackData = { ability: w.ability, damage: w.damage, ...(w.note ? { note: w.note } : {}), ...(style === 'Archery' && ranged ? { toHit: 2 } : {}), ...(dueling ? { toDamage: 2 } : {}) }
    return { name: w.name, text: '', attack }
  })
  // 2024 Weapon Mastery: the first weapons of the kit that have a mastery property, as many as the class masters
  const masteries = c.ruleset === '5e-2024' ? MASTERIES_2024[cls.id] ?? 0 : 0
  const mastered: string[] = []
  for (const a of attacks) {
    const m = WEAPON_MASTERY[a.name.toLowerCase()]
    if (m && mastered.length < masteries && !mastered.includes(a.name)) { mastered.push(a.name); a.attack!.mastery = m }
  }

  // what the level 1 picks add: a style, an ancestry, a lineage and its cantrip, a resistance
  const choiceOf = (id: string) => { const v = picked(id); return v ? picks.find((p) => p.id === id)?.options.find((o) => o.value === v) as Lineage | undefined : undefined }
  const ancestry = DRAGON_ANCESTRIES.find(([d]) => d === picked('ancestry'))
  const lineage = choiceOf('lineage') ?? choiceOf('legacy')
  const resist = [ancestry?.[1], lineage?.resistance].filter(Boolean)
  // the classes of the rules take their level 1 features from the rules they follow (a 2024 cleric chooses its domain at 3)
  const firstSub = subclassLevel(cls.name, c.ruleset, { die: cls.die, caster: cls.caster, subclassLevel: cls.subclassLevel }) <= 1 ? picked('subclass') : ''
  const levelOne = knowsClass(cls.name) && CLASSES.some((k) => k.id === cls.id) ? classFeaturesGained(cls.name, 1, c.ruleset, firstSub) : cls.features
  const classFeatures = levelOne.map((f) => (f.name === 'Fighting Style' && style
    ? { name: `Fighting Style: ${style}`, text: FIGHTING_STYLES[c.ruleset].find((s) => s.value === style)?.text ?? f.text }
    : f.name === 'Favored Enemy' && picked('favoredEnemy') ? { name: `Favored Enemy: ${picked('favoredEnemy')}`, text: f.text }
      : f.name === 'Natural Explorer' && picked('terrain') ? { name: `Natural Explorer: ${picked('terrain')}`, text: f.text }
        : { name: f.name, text: f.text }))
  const divine = picked('divineOrder'), primal = picked('primalOrder')
  if (divine) classFeatures.push({ name: `Divine Order: ${divine}`, text: DIVINE_ORDERS.find((o) => o.value === divine)?.text ?? '' })
  if (primal) classFeatures.push({ name: `Primal Order: ${primal}`, text: PRIMAL_ORDERS.find((o) => o.value === primal)?.text ?? '' })
  if (mastered.length) classFeatures.push({ name: 'Weapon Mastery', text: `${mastered.map((n) => `${WEAPON_MASTERY[n.toLowerCase()]} with the ${n.toLowerCase()}`).join(', ')}. Change one after a long rest.\n${[...new Set(mastered.map((n) => WEAPON_MASTERY[n.toLowerCase()]))].map((m) => `- ${m}: ${MASTERY_TEXT[m]}`).join('\n')}` })
  const speciesTraits = species.traits.map((t) => {
    if (ancestry && (t.name === 'Breath Weapon' || t.name === 'Damage Resistance')) return { name: t.name, text: `${t.text} ${ancestry[0]} dragon: ${ancestry[1]}.` }
    if (lineage && ['Elven Lineage', 'Giant Ancestry', 'Fiendish Legacy'].includes(t.name)) return { name: `${t.name}: ${lineage.value}`, text: lineage.text ?? t.text }
    if (t.name === 'Cantrip' && picked('cantrip')) return { name: t.name, text: `${picked('cantrip')}, cast with Intelligence.` }
    return { name: t.name, text: t.text }
  })
  if (lineage && c.speciesId === 'gnome') speciesTraits.push({ name: lineage.value, text: lineage.text ?? '' })
  const traits: Feature[] = [
    ...classFeatures,
    ...speciesTraits,
    ...feats.map((f, i) => ({ name: `${f} (feat)`, text: miText(i) ?? ORIGIN_FEATS[featName(f)] ?? `Origin feat from the ${bg.name.toLowerCase()} background.` })),
  ]
  const kit: InventoryItem[] = (kitDef?.kit ?? []).map((k) => ({ name: k.name, qty: k.qty ?? 1, equipped: !!k.equipped, note: k.note ?? '', ...(k.weight ? { weight: k.weight } : {}) }))
  const infos = { [cls.name.trim().toLowerCase()]: { die: cls.die, caster: cls.caster ?? null } }
  const slots = slotsFor([{ name: cls.name, level: 1 }], c.ruleset, infos) ?? []
  const pact = cls.caster === 'pact' || /^warlock$/i.test(cls.name.trim()) ? pactSlots(1) : null

  // spells: the chosen ones (or the class's suggestions), and the cantrips the species gives, which do not count against the class's
  const sp = spellPicks(c, cat)
  const chosen: { spells: string; spellList?: SpellEntry[] } = c.spells && sp
    ? { spells: '', spellList: c.spells.filter((s) => s.level <= sp.maxLevel || sp.arcanum.includes(s.level)).map((s) => ({
      name: s.name, level: s.level, ...(s.key ? { key: s.key } : {}),
      // a Mystic Arcanum spell is cast once a long rest without a slot, and is not counted with the spells known
      ...(s.level > sp.maxLevel ? { always: true } : sp.prepares && s.level > 0 ? { prepared: true } : {}),
    })) }
    : startingSpells(cls)
  const speciesCantrips = [
    picked('cantrip'), lineage?.cantrip, ...(lineage?.value === 'Rock gnome' ? ['Prestidigitation'] : []),
    ...(c.speciesId === 'tiefling' ? ['Thaumaturgy'] : []),
  ].filter((n): n is string => !!n).filter((n) => !(chosen.spellList ?? []).some((s) => s.name === n)).map((name): SpellEntry => ({ name, level: 0, always: true }))
  const miSpells: SpellEntry[] = mi.flatMap((m) => (m ? m.spells.filter(Boolean).map((name, j) => ({ name, level: j < 2 ? 0 : 1, always: true, class: `Magic Initiate (${m.k})` })) : []))
    .filter((s) => ![...speciesCantrips, ...(chosen.spellList ?? [])].some((x) => x.name === s.name))
  // and a 2014 cleric's domain spells of level 1, always prepared (later ones come with the levels)
  const spellList = withSubclassSpells([...speciesCantrips, ...miSpells, ...(chosen.spellList ?? [])], [{ name: cls.name, level: 1, subclass: firstSub }], c.ruleset)
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
  const spellAbility = cls.spell ?? (speciesCantrips.length ? (c.ruleset === '5e' && c.speciesId === 'tiefling' ? 'cha' : 'int') : mi.find(Boolean)?.ability ?? '')

  const langs = languagesOf(c, cat)
  const languages = [...langs.known, ...(c.languages ?? [])].filter((l, i, a) => a.indexOf(l) === i)
  const tools = withoutOpen(bg.tools)
  const subLevel = subclassLevel(cls.name, c.ruleset, { die: cls.die, caster: cls.caster, subclassLevel: cls.subclassLevel })
  const subclass = picked('subclass')
  // armor and weapon training: the class's, and what a 2024 Protector cleric or Warden druid adds
  const training = CLASS_TRAINING[c.ruleset][cls.id] ?? {}
  const armorTraining = joinTraining(training.armor, divine === 'Protector' ? 'heavy armor' : primal === 'Warden' ? 'medium armor' : '')
  const weaponTraining = joinTraining(training.weapons, divine === 'Protector' || primal === 'Warden' ? 'martial weapons' : '')
  const base = emptyCharacter(c.ruleset)
  const sheet: Sheet = {
    ...base,
    name: c.name.trim(),
    player: c.player?.trim() || undefined,
    species: lineage && c.speciesId !== 'goliath' ? `${species.name} (${lineage.value.toLowerCase()})` : ancestry ? `${species.name} (${ancestry[0].toLowerCase()})` : species.name,
    background: bg.name,
    alignment: c.alignment ?? '',
    size: species.size,
    type: 'humanoid',
    abilities: scores,
    // the classes of the rules follow the armor they wear; a homebrew class's kit says its armor class
    ac: CLASSES.some((k) => k.id === cls.id) ? { value: 10, note: '', auto: true } : kitDef ? kitDef.ac(mods) : /unarmored/i.test(cls.ac(mods).note) ? cls.ac(mods) : unarmored(mods),
    hp: { max: hp, formula: '', current: hp, temp: 0, ...(tough ? { perLevel: tough } : {}) },
    speed: { walk: lineage?.speed ?? species.speed },
    senses: (lineage?.darkvision ?? species.darkvision) ? { darkvision: lineage?.darkvision ?? species.darkvision } : {},
    resistances: resist.join(', '),
    languages: languages.join(', ') + (langs.open > (c.languages ?? []).length ? `${languages.length ? ' and ' : ''}${langs.open - (c.languages ?? []).length} more` : ''),
    classes: [{ name: cls.name, level: 1, ...(subclass && subLevel <= 1 ? { subclass } : {}) }],
    hitDice: [{ sides: cls.die, total: 1, used: 0 }],
    profs: { saves: [...cls.saves], skills, tools, ...(armorTraining ? { armor: armorTraining } : {}), ...(weaponTraining ? { weapons: weaponTraining } : {}) },
    spellcasting: { ability: spellAbility, slots: slots.map((n) => ({ total: n, used: 0 })), ...(pact ? { pact: { level: pact.slotLevel, total: pact.count, used: 0 } } : {}) },
    spells: chosen.spells,
    ...(spellList.length ? { spellList } : {}),
    inventory: kit,
    currency: { cp: 0, sp: 0, ep: 0, gp: gold ? startingGold(c) : c.ruleset === '5e-2024' ? 50 + (kitDef?.gold ?? 0) : 10, pp: 0 },
    features: { ...base.features, actions: attacks, traits: withSpeciesUses(withResources(traits, [{ name: cls.name, level: 1 }], scores, c.ruleset), 1, c.ruleset) },
  }
  if (sheet.ac.auto) sheet.ac = { ...sheet.ac, ...acFromGear(sheet) }
  sheet.features.actions = attacks.map((f) => ({ ...f, text: attackText(sheet, f.attack!) }))
  return levelTo(sheet, c, cls, subclass, subLevel, infos, featuresAt)
}

/**
 * The level 1 sheet levelled up to the chosen level in its class: average hit points, the subclass at its level, ability score
 * improvements on the class's main scores (a 2024 Epic Boon is left to choose), and the class features `featuresAt` finds.
 */
function levelTo(sheet: Sheet, c: Choices, cls: ClassDef, subclass: string, subLevel: number, infos: Record<string, { die: number; caster: ClassDef['caster'] | null }>, featuresAt?: FeaturesAt): Sheet {
  let s = sheet
  for (let l = 2; l <= targetLevel(c); l++) {
    // an improvement level: the scores, or the feat (Epic Boon) chosen
    const pick = givesAsi(cls.name, l) ? asiPick(c, l) : ''
    const asi = pick === SCORES_PICK ? asiFor(s.abilities, cls) : undefined
    const feat = pick && pick !== SCORES_PICK ? { name: pick, text: EPIC_BOONS[pick] ?? GENERAL_FEATS[c.ruleset][pick] ?? '' } : undefined
    const r = levelUp(s, cls.name, { infos, ...(l === subLevel && subclass ? { subclass } : {}), ...(asi && Object.keys(asi).length ? { asi } : {}), ...(feat ? { feat } : {}) })
    if ('error' in r) break
    s = patchSheetLocal(s, r.patch)
    // the class's features of this level (one the sheet has gets the new text and keeps its count)
    for (const f of featuresAt?.(l, s.classes?.[0]?.subclass ?? '') ?? []) {
      const traits = s.features.traits
      const i = traits.findIndex((t) => t.name.trim().toLowerCase() === f.name.trim().toLowerCase())
      s.features.traits = i >= 0 ? traits.map((t, j) => (j === i ? { ...t, text: f.text } : t)) : [...traits, { name: f.name, text: f.text }]
    }
  }
  if (s === sheet) return sheet
  s.hp.current = s.hp.max
  if (s.ac.auto) s.ac = { ...s.ac, ...acFromGear(s) }
  s.features.actions = s.features.actions.map((f) => {
    if (!f.attack) return f
    // a monk's unarmed strike and monk weapons with the Martial Arts die of the level
    const die = monkDamage(s, f.name, f.attack.damage)
    const a = die ? { ...f.attack, damage: die } : f.attack
    return { ...f, attack: a, text: attackText(s, a) }
  })
  return s
}
