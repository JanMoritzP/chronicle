import { openPage, openTable } from '../lib/ui'
import { expect, grantAccess, test, unique } from '../fixtures'

// Light, walls that stop tokens, the character builder and who plays a character.

const makeScene = async (page: import('@playwright/test').Page, name: string) => {
  await page.locator('.tt-bar').getByRole('button', { name: 'New scene' }).click()
  await page.getByPlaceholder('The crypt under the chapel').fill(name)
  await page.getByRole('button', { name: 'Create' }).click()
  await expect(page.locator('.tt-bar')).toContainText(name)
}

test('lighting is switched on for a scene, a light is placed and set up in its panel', { tag: '@feature:table.lighting' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Cellar')
  await app.getByRole('button', { name: 'Scene', exact: true }).click()
  const lighting = app.getByLabel(/^Lighting:/)
  await expect(lighting).not.toBeChecked()
  await expect(app.getByText('Off: the whole map is in daylight')).toBeVisible()
  await lighting.click()
  await expect(lighting).toBeChecked()
  await expect(app.getByText(/^Darkness \(70 %\)/)).toBeVisible()
  await expect(app.getByRole('button', { name: 'Show the light on my screen' })).toHaveAttribute('aria-pressed', 'true')

  // the light tool places a lamp where the map is clicked
  await app.getByRole('button', { name: 'Place a light', exact: true }).first().click()
  await expect(app.getByRole('group', { name: 'Tool options' })).toContainText('Place')
  await app.locator('.tt-canvas canvas').click({ position: { x: 400, y: 300 } })
  const lights = app.getByRole('group', { name: 'Lights on this scene' })
  await expect(lights).toContainText('Torch 1')

  // its panel sets it up; putting it out keeps it on the list
  await lights.getByRole('button', { name: /^Torch 1/ }).click()
  await app.getByRole('button', { name: 'Token', exact: true }).click()
  await expect(app.locator('.tt-panel-title')).toHaveText('Light')
  const bright = app.getByLabel('Bright light')
  await bright.fill('30')
  await bright.press('Enter')
  await app.getByLabel('Shines in a cone').click()
  await expect(app.getByLabel('Light angle')).toHaveValue('60')
  await app.getByRole('button', { name: 'Put it out' }).click()
  await expect(app.getByRole('button', { name: 'Light it' })).toBeVisible()
  await app.getByRole('button', { name: 'Scene', exact: true }).click()
  await expect(lights).toContainText('30/40 ft')
  await expect(lights.getByRole('button', { name: 'Light Torch 1' })).toBeVisible()

  // switching lighting off leaves the darkness for later
  await lighting.click()
  await expect(lighting).not.toBeChecked()
  await expect(app.getByRole('button', { name: 'Show the light on my screen' })).toHaveCount(0)
  await lighting.click()
  await expect(app.getByText(/^Darkness \(70 %\)/)).toBeVisible()
})

test('fog clouds and magical darkness are placed with the light tool and set up in their panel', { tag: '@feature:table.obscure' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Marsh')
  await app.getByRole('button', { name: 'Place a light', exact: true }).first().click()
  const options = app.getByRole('group', { name: 'Tool options' })
  await options.getByTitle(/What a click places/).click()
  await app.getByRole('option', { name: /^Fog cloud/ }).click()
  await expect(options).toContainText('Switch fog of war or lighting on')
  // with fog of war alone (no lighting) the areas already count, and are listed with the lights
  await app.getByRole('button', { name: 'Scene', exact: true }).click()
  // the box follows the scene, so it turns on once the table has the change: a click, then wait for it
  await app.getByLabel(/^Fog of war/).click()
  await expect(app.getByLabel(/^Fog of war/)).toBeChecked()
  await expect(options).toContainText('It blocks the view of players')
  await app.locator('.tt-canvas canvas').click({ position: { x: 400, y: 300 } })
  const lights = app.getByRole('group', { name: 'Lights on this scene' })
  await expect(lights).toContainText('Fog cloud 1')
  await expect(lights).toContainText('fog, 20 ft')

  // its panel turns it into magical darkness, changes its size and lifts it
  await lights.getByRole('button', { name: /^Fog cloud 1/ }).click()
  await app.getByRole('button', { name: 'Token', exact: true }).click()
  await expect(app.locator('.tt-panel-title')).toHaveText('Fog')
  await app.locator('.tt-light-head').getByTitle('What the area is').click()
  await app.getByRole('option', { name: 'Magical darkness' }).click()
  await expect(app.locator('.tt-panel-title')).toHaveText('Magical darkness')
  await expect(app.getByText('Darkvision and light do not reach into it.')).toBeVisible()
  const radius = app.getByLabel('Radius')
  await radius.fill('15')
  await radius.press('Enter')
  await app.getByRole('button', { name: 'Lift it' }).click()
  await expect(app.getByRole('button', { name: 'Bring it back' })).toBeVisible()
  await app.getByRole('button', { name: 'Scene', exact: true }).click()
  await expect(lights).toContainText('darkness, 15 ft')
  await expect(lights.getByRole('button', { name: 'Bring back Fog cloud 1' })).toBeVisible()
})

test('a token stops at a wall, and the GM passes with Ctrl', { tag: '@feature:table.walls-block' }, async ({ app, world }) => {
  await openTable(app)
  await makeScene(app, 'Corridor')
  // a wall on the grid line at x 420 and a token in the cell just left of it, put there over the table's own socket
  const where = () => app.evaluate(async (worldId) => {
    const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/table/${worldId}`)
    const msgs: any[] = []
    sock.onmessage = (e) => msgs.push(JSON.parse(e.data))
    await new Promise((r) => (sock.onopen = r))
    for (let i = 0; i < 100 && !msgs.some((m) => m.t === 'snapshot'); i++) await new Promise((r) => setTimeout(r, 30))
    const snap = msgs.find((m) => m.t === 'snapshot')
    sock.close()
    return { sceneId: snap.sceneId as string, x: snap.tokens.find((t: any) => t.name === 'Runner')?.x as number | undefined, walls: snap.walls.length as number }
  }, world.id)
  const { sceneId } = await where()
  await app.evaluate(async ({ worldId, sceneId }) => {
    const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/table/${worldId}`)
    await new Promise((r) => (sock.onopen = r))
    sock.send(JSON.stringify({ t: 'wall.add', sceneId, walls: [{ x1: 420, y1: 0, x2: 420, y2: 1400 }] }))
    sock.send(JSON.stringify({ t: 'token.add', sceneId, token: { name: 'Runner', x: 385, y: 245 } }))
    await new Promise((r) => setTimeout(r, 300))
    sock.close()
  }, { worldId: world.id, sceneId })
  await expect(app.getByRole('list', { name: 'Tokens on this scene' })).toContainText('Runner')
  await app.getByRole('list', { name: 'Tokens on this scene' }).getByRole('button', { name: 'Runner' }).click()
  await app.locator('.tt').focus()
  await app.keyboard.press('ArrowRight')
  await app.waitForTimeout(400)
  expect((await where()).x).toBe(385)
  await app.keyboard.press('ArrowLeft')
  await expect.poll(async () => (await where()).x).toBe(315)
  await app.keyboard.press('ArrowRight')
  await expect.poll(async () => (await where()).x).toBe(385)
  await app.keyboard.press('Control+ArrowRight')
  await expect.poll(async () => (await where()).x).toBe(455)
})

test('a character is built step by step with the rules worked out', { tag: '@feature:sheet.builder' }, async ({ app, makePage }) => {
  await makePage('Brann', { props: { type: 'pc' } })
  await app.reload()
  await openPage(app, 'Brann')
  await app.getByRole('button', { name: 'Build a character' }).click()
  const d = app.getByRole('dialog', { name: 'Build a character' })
  await expect(d.getByRole('button', { name: 'Next' })).toBeDisabled()
  await d.getByRole('radio', { name: /^Fighter/ }).click()
  await d.getByRole('button', { name: 'Next' }).click()
  await d.getByRole('radio', { name: /^Hill dwarf/ }).click()
  await d.getByRole('button', { name: 'Next' }).click()
  await d.getByRole('radio', { name: /^Soldier/ }).click()
  await d.getByRole('button', { name: 'Next' }).click()
  // the standard array goes to Strength first for a fighter, the dwarf adds to Constitution
  await expect(d.locator('.cb-score').first()).toContainText('15')
  await d.getByRole('button', { name: 'Next' }).click()
  await expect(d.getByText('choose 2')).toBeVisible()
  await expect(d.getByRole('checkbox', { name: /Athletics/ })).toBeChecked()
  await expect(d.getByRole('checkbox', { name: /Athletics/ })).toBeDisabled()
  await d.getByRole('checkbox', { name: /Perception/ }).check()
  await expect(d.getByRole('button', { name: 'Next' })).toBeDisabled()
  await d.getByRole('checkbox', { name: /Survival/ }).check()
  await expect(d.getByRole('checkbox', { name: /Stealth/ })).toBeDisabled()
  await d.getByRole('button', { name: 'Next' }).click()
  // a fighter's style is Defense unless another is chosen; the usual kit is chain mail and a shield
  await expect(d.getByRole('radio', { name: /^Defense/ })).toHaveAttribute('aria-checked', 'true')
  await d.getByRole('button', { name: 'Next' }).click()
  await expect(d.getByRole('radio', { name: /^The usual kit/ })).toHaveAttribute('aria-checked', 'true')
  await d.getByRole('button', { name: 'Next' }).click()
  const summary = d.getByLabel('The finished character')
  await expect(summary).toContainText('13hit points')
  await expect(summary).toContainText('19armor class')
  await d.getByRole('button', { name: 'Create the character' }).click()
  await expect(d).toHaveCount(0)

  // the sheet opens to play from: the numbers are there, the form is behind Edit sheet
  const sheet = app.getByLabel('Character sheet')
  await expect(sheet).toContainText('Fighter 1')
  await expect(sheet).toContainText('Hill dwarf')
  await expect(app.getByLabel('Current hit points')).toHaveValue('13')
  await expect(app.getByRole('button', { name: /Strength saving throw \+4, proficient/ })).toBeVisible()
  await expect(app.getByRole('button', { name: /^Athletics \+4, proficient/ })).toBeVisible()
  await expect(app.getByLabel('Strength', { exact: true })).toHaveCount(0)
  await app.getByRole('button', { name: 'Edit sheet' }).click()
  await expect(app.getByLabel('Strength', { exact: true })).toHaveValue('15')
  await app.waitForTimeout(1500)
  await app.reload()
  await openPage(app, 'Brann')
  await expect(app.getByLabel('Character sheet')).toContainText('Longsword')
})

test('the builder asks for the level 1 picks, spells from the class list and the equipment', { tag: '@feature:sheet.builder-picks' }, async ({ app, api, makePage }) => {
  // spells of the class come from the library
  const lib = await api.json<{ id: string }>('post', '/api/library/collections', { name: unique('Pact lore') })
  const spell = (name: string, sub: string) => api.json('put', `/api/library/collections/${lib.id}/entries`, { entry: { category: 'spell', name, fields: { main: { template: '5e-spell', data: { name, sub, classes: 'Warlock' } } } } })
  const cantrip = unique('Hex spark'), first = unique('Pact ward')
  await spell(cantrip, 'Evocation cantrip')
  await spell(first, '1st-level abjuration')
  await makePage('Vexa', { props: { type: 'pc' } })
  await app.reload()
  await openPage(app, 'Vexa')
  await app.getByRole('button', { name: 'Build a character' }).click()
  const d = app.getByRole('dialog', { name: 'Build a character' })
  const next = d.getByRole('button', { name: 'Next' })
  await d.getByRole('radio', { name: /^Warlock/ }).click()
  await next.click()
  await d.getByRole('radio', { name: /^Dragonborn/ }).click()
  await next.click()
  await d.getByRole('radio', { name: /^Sage/ }).click()
  await next.click()
  await next.click()
  await d.getByRole('checkbox', { name: /Deception/ }).check()
  await d.getByRole('checkbox', { name: /Intimidation/ }).check()
  await next.click()

  // a 2014 warlock chooses a patron at level 1, a dragonborn an ancestry, a sage two languages
  await expect(d.getByRole('region', { name: 'Otherworldly patron' })).toBeVisible()
  await expect(next).toBeDisabled()
  await d.getByRole('radio', { name: /^The Fiend/ }).click()
  await d.getByRole('radio', { name: /^Gold dragon/ }).click()
  const langs = d.getByRole('region', { name: 'Languages' })
  await langs.getByRole('button', { name: 'Elvish' }).click()
  await expect(next).toBeDisabled()
  await langs.getByRole('button', { name: 'Giant' }).click()
  await expect(langs.getByRole('button', { name: 'Orc' })).toBeDisabled()
  await next.click()

  // the spells: ours are in the list; Next waits until the class's number is chosen
  const cantrips = d.getByRole('region', { name: 'Cantrips' })
  await expect(cantrips.getByRole('checkbox', { name: cantrip })).toBeVisible()
  await expect(next).toBeDisabled()
  for (const g of ['Cantrips', 'Level 1 spells']) {
    const group = d.getByRole('region', { name: g })
    const mine = group.getByRole('checkbox', { name: g === 'Cantrips' ? cantrip : first })
    await mine.click()
    // other tests' libraries may add spells: fill the rest of the count with whatever is offered
    while (await group.locator('input:not(:checked):not(:disabled)').count()) await group.locator('input:not(:checked):not(:disabled)').first().click()
  }
  await next.click()

  // gold in place of the kit
  await d.getByRole('radio', { name: /^Gold: 100 gp/ }).click()
  await next.click()
  const summary = d.getByLabel('The finished character')
  await expect(summary).toContainText('Otherworldly patron: The Fiend')
  await expect(summary).toContainText('Common, Draconic, Elvish, Giant')
  await expect(summary).toContainText('100 gp')
  await expect(summary).toContainText(cantrip)
  await expect(summary).toContainText('Gear: none')
  await d.getByRole('button', { name: 'Create the character' }).click()
  await expect(d).toHaveCount(0)
  const sheet = app.getByLabel('Character sheet')
  await expect(sheet).toContainText(first)
  await api.json('delete', `/api/library/collections/${lib.id}`)
})

test('the builder makes a 2024 character above level 1, with its kit, weapon masteries and Magic Initiate', { tag: '@feature:sheet.builder-levels' }, async ({ app, api, world, makePage }) => {
  await api.json('patch', `/api/workspaces/${world.id}`, { settings: { system: '5e-2024' } })
  await makePage('Thora', { props: { type: 'pc' } })
  await app.reload()
  await openPage(app, 'Thora')
  await app.getByRole('button', { name: 'Build a character' }).click()
  const d = app.getByRole('dialog', { name: 'Build a character' })
  const next = d.getByRole('button', { name: 'Next' })
  await d.getByRole('radio', { name: /^Fighter/ }).click()
  await d.getByRole('spinbutton', { name: 'Level' }).fill('5')
  await next.click()
  await d.getByRole('radio', { name: /^Dwarf/ }).click()
  await next.click()
  await d.getByRole('radio', { name: /^Acolyte/ }).click()
  await next.click()
  await d.getByRole('checkbox', { name: 'One point to each of the three' }).check()
  await next.click()
  await d.getByRole('checkbox', { name: /Athletics/ }).check()
  await d.getByRole('checkbox', { name: /Perception/ }).check()
  await next.click()
  // a subclass at level 3, and the acolyte's Magic Initiate (Cleric): two cantrips and a spell
  await d.getByRole('radio', { name: /^Champion/ }).click()
  await d.getByRole('region', { name: 'Magic Initiate (Cleric): level 1 spell' }).getByRole('radio', { name: /^Bless/ }).click()
  // a feat in place of the level 4 improvement
  await d.getByRole('region', { name: 'Level 4: improvement or feat' }).getByRole('radio', { name: /^Tough/ }).click()
  const langs = d.getByRole('region', { name: 'Languages' })
  await langs.getByRole('button', { name: 'Dwarvish' }).click()
  await langs.getByRole('button', { name: 'Elvish' }).click()
  await next.click()
  await expect(d.getByRole('radio', { name: /^The usual kit/ })).toContainText('Flail')
  await next.click()
  const summary = d.getByLabel('The finished character')
  await expect(summary).toContainText('Level 5 dwarf fighter')
  await expect(summary).toContainText('+3proficiency')
  await expect(summary).toContainText('Training: light armor, medium armor, heavy armor, shields; simple weapons, martial weapons')
  await d.getByRole('button', { name: 'Create the character' }).click()
  await expect(d).toHaveCount(0)
  const cs = app.getByLabel('Character sheet')
  await expect(cs).toContainText('Fighter 5 (Champion)')
  await expect(cs).toContainText('Mastery: Graze')
  await expect(cs).toContainText('Attack action: 2 attacks')
  await expect(cs).toContainText('Tough')
  await expect(cs).toContainText('Bless')
  await expect(cs.getByLabel('Combat')).toContainText('Armor class17')
})

test("a character's numbers follow its level: attacks, counted uses, hit points and armor class from items", { tag: '@feature:sheet.level-numbers' }, async ({ app, makePage }) => {
  const traits = [{ name: 'Second Wind', text: 'Regain hit points.', usage: { type: 'rest', times: 1 } }]
  const sword = { ability: 'str', damage: '1d8', note: 'slashing, versatile (1d10)' }
  const sheet = {
    v: 1, ruleset: '5e', kind: 'character', name: 'Brann', size: 'Medium', type: 'humanoid', alignment: '', species: 'Hill dwarf',
    abilities: { str: 16, dex: 10, con: 14, int: 10, wis: 10, cha: 10 }, ac: { value: 18, note: 'chain mail and shield' },
    hp: { max: 40, formula: '', current: 40, temp: 0, perLevel: 1 }, speed: { walk: 25 }, saves: {}, skills: {}, senses: {},
    vulnerabilities: '', resistances: '', immunities: '', conditionImmunities: '', languages: 'Common, Dwarvish',
    features: { traits, actions: [{ name: 'Longsword', text: 'Weapon attack: +5 to hit. Hit: 7 (1d8 + 3) slashing damage. Versatile (1d10).', attack: sword }], bonus: [], reactions: [], legendary: [] },
    classes: [{ name: 'Fighter', level: 4, subclass: 'Champion' }], hitDice: [{ sides: 10, total: 4, used: 0 }], profs: { saves: ['str', 'con'], skills: {} },
    inventory: [{ name: 'Ring of protection', qty: 1, equipped: true, note: '', acBonus: 1 }],
  }
  await makePage('Brann', { props: { type: 'pc', sheet } })
  await app.reload()
  await openPage(app, 'Brann')
  const cs = app.getByLabel('Character sheet')
  // the ring counts in the armor class the sheet and the table show
  await expect(cs.getByLabel('Combat')).toContainText('Armor class19')
  await app.getByRole('button', { name: 'Level up' }).click()
  const panel = app.getByRole('dialog', { name: 'Level up' })
  await expect(panel.getByLabel('What changes')).toContainText('+1 for every level')
  await panel.getByRole('button', { name: 'Level up to 5' }).click()
  // level 5: proficiency +3, so the sword hits at +6; a d10 average, Constitution and the dwarf's hit point
  await expect(cs).toContainText('Weapon attack: +6 to hit. Hit: 7 (1d8 + 3) slashing damage.')
  await expect(app.getByLabel('Current hit points')).toHaveValue('49')
  // Action Surge came at level 2 and is counted; a use is spent with a click
  await expect(cs.getByRole('group', { name: 'Action Surge uses spent' })).toBeVisible()
  await cs.getByRole('button', { name: 'Second Wind uses spent 1' }).click()
  await expect(cs.getByRole('button', { name: 'Second Wind uses spent 1' })).toHaveAttribute('aria-pressed', 'true')
  await app.getByRole('button', { name: /Long rest/ }).click()
  await expect(cs.getByRole('button', { name: 'Second Wind uses spent 1' })).toHaveAttribute('aria-pressed', 'false')
})

test('a warlock keeps Pact Magic slots apart from other slots', { tag: '@feature:sheet.pact-slots' }, async ({ app, makePage }) => {
  const sheet = {
    v: 1, ruleset: '5e', kind: 'character', name: 'Ysolde', size: 'Medium', type: 'humanoid', alignment: '',
    abilities: { str: 8, dex: 14, con: 12, int: 10, wis: 10, cha: 16 }, ac: { value: 12, note: '' }, hp: { max: 17, formula: '', current: 17, temp: 0 },
    speed: { walk: 30 }, saves: {}, skills: {}, senses: {}, vulnerabilities: '', resistances: '', immunities: '', conditionImmunities: '', languages: '',
    features: { traits: [], actions: [], bonus: [], reactions: [], legendary: [] },
    classes: [{ name: 'Warlock', level: 2, subclass: 'The Fiend' }], hitDice: [{ sides: 8, total: 2, used: 0 }], profs: { saves: ['wis', 'cha'], skills: {} },
    // a sheet from before: the two pact slots counted as level 1 slots
    spellcasting: { ability: 'cha', slots: [{ total: 2, used: 0 }] },
  }
  await makePage('Ysolde', { props: { type: 'pc', sheet } })
  await app.reload()
  await openPage(app, 'Ysolde')
  await app.getByRole('button', { name: 'Level up' }).click()
  await app.getByRole('dialog', { name: 'Level up' }).getByRole('button', { name: 'Level up to 3' }).click()
  const cs = app.getByLabel('Character sheet')
  await expect(cs).toContainText('Pact, level 2')
  await expect(cs.getByRole('group', { name: 'Pact Magic slots used' }).getByRole('button')).toHaveCount(2)
  await expect(cs.getByRole('group', { name: 'Level 1 slots used' })).toHaveCount(0)
})

test('a spell is cast with a slot of its level or higher', { tag: '@feature:sheet.casting' }, async ({ app, makePage }) => {
  const sheet = {
    v: 1, ruleset: '5e', kind: 'character', name: 'Mirel', size: 'Medium', type: 'humanoid', alignment: '',
    abilities: { str: 8, dex: 14, con: 12, int: 16, wis: 10, cha: 10 }, ac: { value: 12, note: '' }, hp: { max: 27, formula: '', current: 27, temp: 0 },
    speed: { walk: 30 }, saves: {}, skills: {}, senses: {}, vulnerabilities: '', resistances: '', immunities: '', conditionImmunities: '', languages: '',
    features: { traits: [], actions: [], bonus: [], reactions: [], legendary: [] },
    classes: [{ name: 'Wizard', level: 5 }], hitDice: [{ sides: 6, total: 5, used: 0 }], profs: { saves: ['int', 'wis'], skills: {} },
    spellcasting: { ability: 'int', slots: [{ total: 4, used: 4 }, { total: 3, used: 0 }, { total: 2, used: 0 }] },
    spellList: [{ name: 'Magic Missile', level: 1, prepared: true }, { name: 'Misty Step', level: 2, prepared: true }],
  }
  await makePage('Mirel', { props: { type: 'pc', sheet } })
  await app.reload()
  await openPage(app, 'Mirel')
  const cs = app.getByLabel('Character sheet')
  // every level 1 slot is spent: Magic Missile goes up to a level 2 or 3 slot, chosen from a menu
  await cs.getByRole('button', { name: 'Cast Magic Missile' }).click()
  const menu = app.getByRole('menu', { name: 'Cast Magic Missile with' })
  await expect(menu.getByRole('menuitem')).toHaveCount(2)
  await menu.getByRole('menuitem', { name: /Level 3 slot \(2 left\)/ }).click()
  await expect(cs.getByRole('group', { name: 'Level 3 slots used' }).getByRole('button', { pressed: true })).toHaveCount(1)
  await expect(cs.getByRole('group', { name: 'Level 2 slots used' }).getByRole('button', { pressed: true })).toHaveCount(0)
})

test('armor class from the armor worn, speeds, experience and class bonuses', { tag: '@feature:sheet.derived-rules' }, async ({ app, makePage }) => {
  // a monk 6 and bard 2: Unarmored Defense and Movement, and Jack of All Trades on skills without proficiency
  const sheet = {
    v: 1, ruleset: '5e', kind: 'character', name: 'Kenji', size: 'Medium', type: 'humanoid', alignment: '',
    abilities: { str: 10, dex: 16, con: 12, int: 10, wis: 14, cha: 12 }, ac: { value: 10, note: '', auto: true }, hp: { max: 50, formula: '', current: 50, temp: 0 },
    speed: { walk: 30 }, saves: {}, skills: {}, senses: {}, vulnerabilities: '', resistances: '', immunities: '', conditionImmunities: '', languages: '',
    features: { traits: [], actions: [], bonus: [], reactions: [], legendary: [] }, xp: 40000,
    classes: [{ name: 'Monk', level: 6 }, { name: 'Bard', level: 2 }], hitDice: [{ sides: 8, total: 8, used: 0 }], profs: { saves: ['str', 'dex'], skills: { acrobatics: 'p' } },
    inventory: [{ name: 'Chain mail', qty: 1, equipped: false, note: '' }],
  }
  await makePage('Kenji', { props: { type: 'pc', sheet } })
  await app.reload()
  await openPage(app, 'Kenji')
  const cs = app.getByLabel('Character sheet')
  const combat = cs.getByLabel('Combat')
  await expect(combat).toContainText('Armor class15')
  await expect(combat).toContainText('45 ft.')
  await expect(cs.getByRole('button', { name: 'Arcana +1' })).toBeVisible()
  await expect(cs.getByRole('button', { name: 'Acrobatics +6, proficient' })).toBeVisible()
  // level 8: level 9 starts at 48,000 XP
  await expect(cs).toContainText('of 48,000')
  await app.getByLabel('Experience points').fill('50000')
  await expect(cs.getByRole('status')).toHaveText('Enough XP for level 9')
  // putting the chain mail on: armor class 16 and no Unarmored Movement
  await app.getByRole('button', { name: 'Edit sheet' }).click()
  await expect(cs.getByLabel('Armor class', { exact: true })).toHaveCount(0)
  await cs.getByRole('checkbox', { name: /Equipped: Chain mail|Chain mail equipped/ }).check()
  await app.getByRole('button', { name: 'Done editing' }).click()
  await expect(combat).toContainText('Armor class16')
  await expect(combat).toContainText('30 ft.')
})

test('a page names who plays it, and a reader who plays it may change its sheet', { tag: '@feature:sheet.players' }, async ({ app, as, makePage, world, api }) => {
  await grantAccess(world.id, 'viewer')
  const page = await makePage('Hero', { props: { type: 'pc' } })
  await app.reload()
  await openPage(app, 'Hero')
  await app.getByRole('button', { name: 'Add a character sheet' }).click()
  await app.getByLabel('Character name').fill('Hero')
  await app.waitForTimeout(1200)

  const { page: reader } = await as('viewer', world.id)
  await reader.goto('/')
  await openPage(reader, 'Hero')
  await expect(reader.getByText('Read-only')).toBeVisible()
  await expect(reader.getByLabel('Current hit points')).toHaveCount(0)

  // the GM names the reader as the player
  await app.locator('.played-by').getByRole('combobox').click()
  await app.getByRole('option', { name: /e2e-viewer/ }).click()
  await expect(app.locator('.played-by')).toContainText('e2e-viewer')
  await app.waitForTimeout(800)
  const stored = await api.json<{ props: { players?: string[] } }>('get', `/api/pages/${page.id}`)
  expect(stored.props.players?.length).toBe(1)

  await reader.reload()
  await openPage(reader, 'Hero')
  await expect(reader.getByText('You play this character')).toBeVisible()
  const hp = reader.getByLabel('Current hit points')
  await hp.fill('4')
  await reader.waitForTimeout(1200)
  const after = await api.json<{ props: { sheet: { hp: { current: number } } } }>('get', `/api/pages/${page.id}`)
  expect(after.props.sheet.hp.current).toBe(4)
  // their place in the world stays the GM's
  await expect(reader.getByLabel('Add tags')).toHaveCount(0)
})

test('the party overview: hit points, inspiration and a long rest for everyone', { tag: '@feature:party' }, async ({ app, makePage, api }) => {
  const sheet = (name: string, hp: number) => ({
    v: 1, kind: 'character', ruleset: '5e', name, size: 'Medium', type: 'humanoid', alignment: '', abilities: { str: 10, dex: 14, con: 12, int: 10, wis: 14, cha: 10 },
    ac: { value: 15, note: '' }, hp: { max: hp, formula: '', current: hp, temp: 0 }, speed: { walk: 30 }, saves: {}, skills: {}, senses: {}, vulnerabilities: '', resistances: '', immunities: '', conditionImmunities: '', languages: '',
    features: { traits: [], actions: [], bonus: [], reactions: [], legendary: [] }, classes: [{ name: 'Ranger', level: 2 }], profs: { saves: [], skills: { perception: 'p' } },
    spellcasting: { ability: 'wis', slots: [{ total: 2, used: 1 }] },
  })
  const arwen = await makePage('Arwen', { props: { type: 'pc', sheet: sheet('Arwen', 20) } }) as { id: string }
  await makePage('Borin', { props: { type: 'pc', sheet: sheet('Borin', 30) } })
  await app.reload()
  await app.getByRole('navigation', { name: 'Play' }).getByRole('button', { name: 'Party' }).click()
  const card = app.getByRole('article', { name: 'Arwen' })
  await expect(card).toContainText('Level 2 · Ranger')
  await expect(card).toContainText('Perception14')
  await expect(app.getByRole('article', { name: 'Borin' })).toBeVisible()

  await card.getByRole('button', { name: 'Damage Arwen' }).click()
  await app.getByRole('dialog').getByRole('textbox').fill('6')
  await app.getByRole('dialog').locator('button[type=submit]').click()
  await expect(card.locator('.party-hp b')).toHaveText('14')
  await app.getByRole('radio', { name: 'Most hurt first' }).click()
  await expect(app.locator('.party-card').first()).toHaveAttribute('aria-label', 'Arwen')

  await card.getByRole('button', { name: 'Inspiration for Arwen' }).click()
  await expect(card.getByRole('button', { name: 'Inspiration for Arwen' })).toHaveAttribute('aria-pressed', 'true')

  await app.getByRole('button', { name: 'Long rest for everyone' }).click()
  await app.getByRole('dialog').getByRole('button', { name: 'Rest' }).click()
  await expect(card.locator('.party-hp b')).toHaveText('20')
  await expect(async () => {
    const p = await api.json<{ props: { sheet: { hp: { current: number }; inspiration: boolean; spellcasting: { slots: { used: number }[] } } } }>('get', `/api/pages/${arwen.id}`)
    expect(p.props.sheet.hp.current).toBe(20)
    expect(p.props.sheet.inspiration).toBe(true)
    expect(p.props.sheet.spellcasting.slots[0].used).toBe(0)
  }).toPass()
})
