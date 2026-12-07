// Run: npx esbuild scripts/test-pdfsheet.ts --bundle --platform=node --format=esm --outfile=$env:TEMP\test-pdfsheet.mjs; node $env:TEMP\test-pdfsheet.mjs <blank.pdf> [filled.pdf]
// Arguments: <blank.pdf> [filled.pdf]. <blank.pdf> is the fillable 5e character sheet (5E_CharacterSheet_Fillable.pdf, not in the repo:
// it is the publisher's). With it the test fills the real form and reads the fields back, and writes the result to [filled.pdf] when
// given; without it only the mapping and the upload check are tested.
import fs from 'node:fs'
import { PDFDocument } from 'pdf-lib'
import { characterPdf, characterPdfFields, templateProblem } from '../web/src/lib/pdfSheet'
import { emptyCharacter, type Sheet } from '../web/src/lib/sheet'

let failed = 0
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }

const longText = 'You can push yourself beyond your normal limits for a moment. On your turn, you can take one additional action on top of your regular action and a possible bonus action.'
const hero: Sheet = {
  ...emptyCharacter('5e'),
  name: 'Mira Ashveil', player: 'Jan', species: 'Half-Elf', background: 'Sage', alignment: 'Chaotic good', xp: 2900, inspiration: true,
  classes: [{ name: 'Fighter', level: 3, subclass: 'Eldritch Knight' }, { name: 'Warlock', level: 2 }],
  abilities: { str: 16, dex: 14, con: 14, int: 12, wis: 8, cha: 15 },
  hp: { max: 38, formula: '', current: 30, temp: 5 },
  hitDice: [{ sides: 10, total: 3, used: 1 }, { sides: 8, total: 2, used: 0 }],
  deathSaves: { ok: 2, fail: 1 },
  profs: { saves: ['str', 'con'], skills: { athletics: 'p', arcana: 'e', survival: 'p' }, armor: 'All armor, shields', weapons: 'Simple and martial weapons', tools: 'Smith’s tools' },
  languages: 'Common, Elvish, 漢字',
  spellcasting: { ability: 'cha', slots: [{ total: 2, used: 1 }], pact: { level: 1, total: 2, used: 0 } },
  spellList: [
    { name: 'Eldritch Blast', level: 0 }, { name: 'Shield', level: 1, prepared: true }, { name: 'Hex', level: 1 },
    ...Array.from({ length: 14 }, (_, i) => ({ name: `Ritual ${i + 1}`, level: 1 })),
  ],
  inventory: [
    { name: 'Longsword', qty: 1, equipped: true, note: '' }, { name: 'Torch', qty: 10, equipped: false, note: '', in: 'Backpack' },
    ...Array.from({ length: 40 }, (_, i) => ({ name: `Trinket number ${i + 1}`, qty: 1, equipped: false, note: '' })),
  ],
  currency: { cp: 0, sp: 12, ep: 0, gp: 45, pp: 1 },
  details: {
    age: '27', height: '5 ft. 9 in.', eyes: 'Grey', hair: 'Black', faction: 'The Harpers',
    traits: 'I quote old sayings.\nI am always calm.', ideals: 'Knowledge.', bonds: 'My mentor.', flaws: 'Curious to a fault.',
    allies: 'Sister Garaele', backstory: 'Raised in Candlekeep.', features: 'Darkvision 60 ft.', treasure: 'A silver locket',
  },
  features: {
    traits: Array.from({ length: 14 }, (_, i) => ({ name: `Trait ${i + 1}`, text: longText })),
    actions: [
      { name: 'Longsword', text: '', attack: { ability: 'str', damage: '1d8', note: 'slashing, versatile (1d10)' } },
      { name: 'Dagger', text: '', attack: { ability: 'finesse', damage: '1d4', note: 'piercing' } },
      { name: 'Light crossbow', text: '', attack: { ability: 'dex', damage: '1d8', note: 'piercing', magic: 1 } },
      { name: 'Unarmed strike', text: '', attack: { ability: 'str', damage: '1', note: 'bludgeoning', prof: true } },
      { name: 'Action Surge', text: longText, usage: { type: 'rest' } },
    ],
    bonus: [{ name: 'Second Wind', text: 'Regain 1d10 + 3 hit points.', usage: { type: 'rest' } }],
    reactions: [],
    legendary: [],
  },
}

const plan = characterPdfFields(hero)
const t = plan.text
check('who the character is', t.CharacterName === 'Mira Ashveil' && t['CharacterName 2'] === 'Mira Ashveil' && t['Race '] === 'Half-Elf' && t.PlayerName === 'Jan' && t.XP === '2900' && t.Inspiration === 'X')
check('classes with their levels and subclass', t.ClassLevel === 'Fighter 3 (Eldritch Knight) / Warlock 2', t.ClassLevel)
check('scores, modifiers and the proficiency bonus', t.STR === '+3' && t.STRmod === '16' && t.DEX === '+2' && t['DEXmod '] === '14' && t.WIS === '−1' && t.ProfBonus === '+3')
check('saving throws and their marks', t['ST Strength'] === '+6' && t['ST Dexterity'] === '+2' && plan.checks.includes('Check Box 11') && plan.checks.includes('Check Box 19') && !plan.checks.includes('Check Box 18'))
check('skills, expertise and their marks', t.Athletics === '+6' && t.Arcana === '+7' && t['Stealth '] === '+2' && plan.checks.includes('Check Box 26') && plan.checks.includes('Check Box 25') && plan.checks.includes('Check Box 40') && !plan.checks.includes('Check Box 23'))
check('passive perception', t.Passive === '9')
check('combat numbers', t.AC === '10' && t.Initiative === '+2' && t.Speed === '30 ft.' && t.HPMax === '38' && t.HPCurrent === '30' && t.HPTemp === '5')
check('hit dice: total and left', t.HDTotal === '3d10 + 2d8' && t.HD === '2d10, 2d8')
check('death saves', ['Check Box 12', 'Check Box 13', 'Check Box 15'].every((c) => plan.checks.includes(c)) && !plan.checks.includes('Check Box 14') && !plan.checks.includes('Check Box 16'))
check('three weapon rows', t['Wpn Name'] === 'Longsword' && t['Wpn1 AtkBonus'] === '+6' && t['Wpn1 Damage'] === '1d8+3 slashing' && t['Wpn2 Damage '] === '1d4+3 piercing' && t['Wpn3 AtkBonus  '] === '+6' && t['Wpn3 Damage '] === '1d8+3 piercing', `${t['Wpn1 Damage']} ${t['Wpn3 AtkBonus  ']}`)
const attacks = plan.boxes.find((b) => b.field === 'AttacksSpellcasting')!.lines
check('a fourth attack and the spells go in the attacks box', attacks[0] === 'Unarmed strike: +6 to hit, 4 bludgeoning' && attacks.some((l) => l === 'Spells: save DC 13, attack +5.'), attacks.join(' | '))
check('coins', t.GP === '45' && t.SP === '12' && t.PP === '1' && t.CP === undefined)
check('spellcasting header', t['Spellcasting Class 2'] === 'Fighter / Warlock' && t['SpellcastingAbility 2'] === 'Charisma' && t['SpellSaveDC  2'] === '13' && t['SpellAtkBonus 2'] === '+5')
check('pact slots join the slots of their level, the expended ones too', t['SlotsTotal 19'] === '4' && t['SlotsRemaining 19'] === '1' && t['SlotsRemaining 20'] === undefined && t['SlotsTotal 20'] === undefined)
check('cantrips and spells by level, prepared marked', t['Spells 1014'] === 'Eldritch Blast' && t['Spells 1015'] === 'Shield' && t['Spells 1023'] === 'Hex' && plan.checks.includes('Check Box 251') && !plan.checks.includes('Check Box 309'))
check('more spells than rows: the last row lists the rest', t['Spells 1033'] === 'Ritual 10, Ritual 11, Ritual 12, Ritual 13, Ritual 14', t['Spells 1033'])
const feats = plan.boxes.find((b) => b.field === 'Features and Traits')!.lines
check('features: traits, then actions and bonus actions with their uses', feats[0].startsWith('Trait 1. You can push') && feats.includes(`Action Surge (action) (once a short or long rest). ${longText}`) && feats.at(-1) === 'Second Wind (bonus action) (once a short or long rest). Regain 1d10 + 3 hit points.')
check('looks and the faction on the second page', t.Age === '27' && t.Height === '5 ft. 9 in.' && t.Eyes === 'Grey' && t.FactionName === 'The Harpers' && t.Skin === undefined)
const box = (f: string) => plan.boxes.find((b) => b.field === f)?.lines.join(' | ')
check('personality, allies and backstory, a line each', box('PersonalityTraits ') === 'I quote old sayings. | I am always calm.' && box('Bonds') === 'My mentor.' && box('Allies') === 'Sister Garaele' && box('Backstory') === 'Raised in Candlekeep.')
check('an empty sheet has nothing odd in it', (() => { const p = characterPdfFields(emptyCharacter('5e')); return p.text.CharacterName === undefined && p.text.ClassLevel === undefined && p.text['Spellcasting Class 2'] === undefined && p.checks.length === 0 })())

const plain = await PDFDocument.create()
plain.addPage()
check('a PDF without a form is refused', (await templateProblem(await plain.save()))?.startsWith('This PDF has no form') === true)
const other = await PDFDocument.create()
other.addPage()
other.getForm().createTextField('CharacterName').addToPage(other.getPage(0))
check('another form is refused, naming missing fields', /fields are missing, such as "CharacterName 2", "ClassLevel"/.test((await templateProblem(await other.save())) ?? ''))
check('a file that is no PDF is refused', (await templateProblem(new TextEncoder().encode('hello'))) === 'This PDF could not be read. It may be damaged or protected with a password.')

const blank = process.argv[2]
if (!blank) {
  console.log('SKIP  filling the real form: give the path of 5E_CharacterSheet_Fillable.pdf')
  console.log(failed ? `\n${failed} FAILED` : '\nall passed')
  process.exit(failed ? 1 : 0)
}
const template = fs.readFileSync(blank)
check('the real sheet is accepted', (await templateProblem(template)) === null)
const out = await characterPdf(hero, template)
const doc = await PDFDocument.load(out)
const form = doc.getForm()
const txt = (n: string) => form.getTextField(n).getText() ?? ''
check('the filled PDF reads back', txt('CharacterName') === 'Mira Ashveil' && txt('Wpn1 Damage') === '1d8+3 slashing' && form.getCheckBox('Check Box 26').isChecked() && !form.getCheckBox('Check Box 23').isChecked())
check('a minus sign and characters the font lacks are replaced', txt('WIS') === '-1' && txt('ProficienciesLang').includes('Languages: Common, Elvish, ??') && txt('ProficienciesLang').includes('Smith’s tools'))
check('long equipment goes on to the treasure box, before the treasure', txt('Equipment').startsWith('Longsword (equipped)\n10 Torch (in Backpack)') && /Trinket number 40\n\nA silver locket$/.test(txt('Treasure')) && !txt('Equipment').includes('Trinket number 40'), JSON.stringify(txt('Treasure').slice(-40)))
check('long features go on to the second page, before the additional ones', txt('Features and Traits').startsWith('Trait 1.') && txt('Feat+Traits').includes('Second Wind') && txt('Feat+Traits').endsWith('Darkvision 60 ft.') && !txt('Features and Traits').includes('Second Wind'))
check('the details fill the second page', txt('Age') === '27' && txt('PersonalityTraits ') === 'I quote old sayings.\nI am always calm.' && txt('Backstory') === 'Raised in Candlekeep.')
const quiet = (await PDFDocument.load(await characterPdf({ ...emptyCharacter('5e'), details: { treasure: 'Only treasure' } }, template))).getForm()
check('treasure alone, with no equipment to spill', quiet.getTextField('Treasure').getText() === 'Only treasure' && !quiet.getTextField('Equipment').getText())
const pixel = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))
check('the portrait and the faction symbol go in their frames', (await characterPdf(hero, template, { portrait: { bytes: pixel, png: true }, symbol: { bytes: pixel, png: true } })).length > out.length)
check('the form stays fillable', form.getFields().length > 300)
check('a sheet with no name and nothing else still fills', (await characterPdf(emptyCharacter('5e'), template)).length > 100000)
if (process.argv[3]) fs.writeFileSync(process.argv[3], out)

console.log(failed ? `\n${failed} FAILED` : '\nall passed')
process.exit(failed ? 1 : 0)
