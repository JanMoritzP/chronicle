// npx esbuild scripts/test-creature.ts --bundle --platform=node --outfile=<tmp>/test-creature.js && node <tmp>/test-creature.js
import { creatureSheet, legendaryIntro, weaponAction } from '../web/src/lib/creature'
import { emptySheet, featureText, sheetFromCreature, sheetOf, type Sheet } from '../web/src/lib/sheet'
import { creatureToStatBlock } from '../web/src/lib/open5e'

let failed = 0
const check = (name: string, ok: boolean, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) failed++ }

const ogre = (over: Partial<Sheet> = {}): Sheet => ({ ...emptySheet('5e'), name: 'Ogre', cr: 2, abilities: { str: 19, dex: 8, con: 16, int: 5, wis: 7, cha: 7 }, ...over })
const weapon = (name: string, dice: string, type: string, props: [string, string | null][]) =>
  ({ name, weapon: { damage_dice: dice, damage_type: { name: type }, properties: props.map(([n, d]) => ({ property: { name: n }, detail: d })) } })

// weapons from the library become actions with the creature's own numbers
const longsword = weapon('Longsword', '1d8', 'Slashing', [['Versatile', '1d10']])
const a = weaponAction(ogre(), longsword)!
check('a melee weapon uses Strength and the proficiency of its challenge', a.text === 'Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) slashing damage, or 9 (1d10 + 4) slashing damage if used with two hands.', a.text)
const a24 = weaponAction(ogre({ ruleset: '5e-2024' }), longsword)!
check('the 2024 wording', a24.text === 'Melee Attack Roll: +6, reach 5 ft. Hit: 8 (1d8 + 4) Slashing damage, or 9 (1d10 + 4) Slashing damage if used with two hands.', a24.text)
const scout = ogre({ name: 'Scout', cr: 0.5, abilities: { str: 11, dex: 14, con: 12, int: 11, wis: 13, cha: 11 } })
const dagger = weaponAction(scout, weapon('Dagger', '1d4', 'Piercing', [['Finesse', null], ['Light', null], ['Thrown', 'range 20/60']]))!
check('a finesse weapon takes the better of Strength and Dexterity, a thrown one has both reach and range', dagger.text === 'Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage.', dagger.text)
const bow = weaponAction(scout, weapon('Longbow', '1d8', 'Piercing', [['Ammunition', 'range 150/600'], ['Two-Handed', null]]))!
check('a weapon with ammunition is ranged and uses Dexterity', bow.text === 'Ranged Weapon Attack: +4 to hit, range 150/600 ft., one target. Hit: 6 (1d8 + 2) piercing damage.', bow.text)
const pike = weaponAction(ogre(), weapon('Pike', '1d10', 'Piercing', [['Reach', null], ['Heavy', null]]))!
check('a reach weapon reaches 10 ft.', pike.text.includes('reach 10 ft.'))
const weak = weaponAction(ogre({ abilities: { str: 6, dex: 6, con: 10, int: 10, wis: 10, cha: 10 } }), weapon('Club', '1d4', 'Bludgeoning', []))!
check('a negative modifier is written with a minus and never drops damage below 1', weak.text.includes('Hit: 1 (1d4 − 2)'), weak.text)
check('anything but a weapon gives nothing', weaponAction(ogre(), { name: 'Rope' }) === null && weaponAction(ogre(), { weapon: { damage_dice: '' } }) === null)

// legendary actions
check('the 2014 opening of legendary actions', legendaryIntro(ogre({ name: 'Adult Red Dragon' })).startsWith('The adult red dragon can take 3 legendary actions'))
check('the number of legendary actions can be changed', legendaryIntro(ogre({ name: 'Lich', legendaryUses: 4 })).includes('can take 4 legendary actions'))
check('the 2024 opening', legendaryIntro(ogre({ name: 'Lich', ruleset: '5e-2024' })).startsWith('Legendary Action Uses: 3. Immediately after another creature'))

// the text of traits and actions
check('wrapped lines are joined', featureText('The lich casts\na cantrip.') === 'The lich casts a cantrip.')
check('list items keep their line', featureText('It casts:\n\n- **At Will:** Command\n* 1/Day: Fireball') === 'It casts:\n- **At Will:** Command\n- 1/Day: Fireball', JSON.stringify(featureText('It casts:\n\n- **At Will:** Command\n* 1/Day: Fireball')))
check('paragraphs keep their line', featureText('First.\n\nSecond.') === 'First.\nSecond.')

// a creature of the library
const entry = (data: any, homebrew?: string) => ({ key: 'creature:x', category: 'creature', name: 'Adult Red Dragon', source: 'srd-2024', sourceName: '', license: '', permalink: '', ...(homebrew ? { homebrew } : {}), data }) as any
const dragon = sheetFromCreature(entry({
  ruleset: '5e-2024', size: { name: 'Huge' }, type: { name: 'Dragon' }, challenge_rating: 17, environments: [{ name: 'Hills' }, { name: 'Mountain' }],
  traits: [{ name: 'Legendary Resistance (3/Day)', desc: 'If the dragon fails a saving throw,\nit succeeds instead.' }],
  actions: [
    { name: 'Rend', action_type: 'ACTION', order_in_statblock: 1, desc: 'Melee Attack Roll: +14, reach 10 ft. 13 (1d10 + 8) Slashing damage.', attacks: [{ to_hit_mod: 14 }] },
    { name: 'Spellcasting', action_type: 'ACTION', order_in_statblock: 2, desc: 'The dragon casts:\n\n- **At Will:** Command\n- **1/Day Each:** Fireball', attacks: [] },
    { name: 'Fire Breath', action_type: 'ACTION', order_in_statblock: 3, usage_limits: { type: 'RECHARGE_ON_ROLL', param: 5 }, desc: 'Dexterity Saving Throw: DC 21.' },
    { name: 'Pounce', action_type: 'LEGENDARY_ACTION', legendary_action_cost: 2, desc: 'The dragon moves.' },
  ],
}))
check('the "Hit:" the 2024 attacks leave out is put back', dragon.features.actions[0].text === 'Melee Attack Roll: +14, reach 10 ft. Hit: 13 (1d10 + 8) Slashing damage.', dragon.features.actions[0].text)
check('a spell list keeps its lines', dragon.features.actions[1].text === 'The dragon casts:\n- **At Will:** Command\n- **1/Day Each:** Fireball')
check('text that is not an attack is not touched', dragon.features.actions[2].text === 'Dexterity Saving Throw: DC 21.' && dragon.features.actions[2].usage?.type === 'recharge')
check('wrapped trait text is joined', dragon.features.traits[0].text === 'If the dragon fails a saving throw, it succeeds instead.')
check('the habitat comes from the environments', dragon.habitat === 'Hills, Mountain')
check('legendary costs are kept', dragon.features.legendary[0].cost === 2)
check('an Open5e creature is a sheet', creatureSheet(entry({ size: { name: 'Small' } }))?.size === 'Small')
const hb = creatureSheet(entry({ sheet: { ...emptySheet('5e'), name: '' } }, 'coast'))
check('a homebrew creature brings its sheet, named after the entry', hb?.name === 'Adult Red Dragon')
check('anything but a creature gives no sheet', creatureSheet({ ...entry({}), category: 'spell' }) === null)

// the old text form keeps a spell list under its entry, and reads back as the same entry
const lich = entry({
  traits: [{ name: 'Spellcasting', desc: 'The lich has these wizard spells prepared:\n\n* Cantrips (at will): mage hand, light\n* 1st level (4 slots): shield' }, { name: 'Turn Resistance', desc: 'Advantage against\nturning.' }],
  actions: [{ name: 'Rend', action_type: 'ACTION', desc: 'Melee Attack Roll: +14, reach 10 ft. 13 (1d10 + 8) Slashing damage.', attacks: [{}] }],
})
const form = creatureToStatBlock(lich).data
check('the text form keeps list lines under their entry', form.traits === '***Spellcasting.*** The lich has these wizard spells prepared:\n- Cantrips (at will): mage hand, light\n- 1st level (4 slots): shield\n***Turn Resistance.*** Advantage against turning.', JSON.stringify(form.traits))
check('the text form puts "Hit:" back too', form.actions === '***Rend.*** Melee Attack Roll: +14, reach 10 ft. Hit: 13 (1d10 + 8) Slashing damage.', JSON.stringify(form.actions))
const back = sheetOf({ data: { main: { template: '5e-monster', data: form } } })!
check('read back, the list stays with its entry', back.features.traits.length === 2 && back.features.traits[0].text.endsWith('\n- 1st level (4 slots): shield'), JSON.stringify(back.features.traits))

console.log(failed ? `\n${failed} FAILED` : '\nall passed')
process.exit(failed ? 1 : 0)
