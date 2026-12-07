import { openPage, openTable } from '../lib/ui'
import { makePng } from '../lib/png'
import { ACCOUNTS } from '../lib/env'
import { expect, grantAccess, test, unique } from '../fixtures'


test('the GM adds a scene and tokens and a player sees them live, hidden ones excepted', { tag: '@feature:table.live' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openTable(app)

  await app.locator('.tt-bar').getByRole('button', { name: 'New scene' }).click()
  await app.getByPlaceholder('The crypt under the chapel').fill('The crypt')
  await app.getByRole('button', { name: 'Create' }).click()
  await expect(app.locator('.tt-bar')).toContainText('The crypt')

  const { page: player } = await as('editor', world.id)
  await player.goto('/')
  await openTable(player)
  await expect(player.locator('.tt-bar')).toContainText('The crypt')

  for (const name of ['Aria', 'Orc']) {
    await app.locator('.tt-rail').getByRole('button', { name: 'New token' }).click()
    await app.getByPlaceholder('Goblin 1').fill(name)
    await app.getByRole('button', { name: 'Add' }).click()
    await expect(app.getByRole('list', { name: 'Tokens on this scene' })).toContainText(name)
  }
  await expect(player.getByRole('list', { name: 'Tokens on this scene' })).toContainText('Aria')
  await expect(player.getByRole('list', { name: 'Tokens on this scene' })).toContainText('Orc')

  // hiding the orc takes it off the player's table
  await app.getByRole('list', { name: 'Tokens on this scene' }).getByRole('button', { name: 'Orc' }).click()
  await app.getByRole('button', { name: 'Hide', exact: true }).click()
  await expect(player.getByRole('list', { name: 'Tokens on this scene' })).not.toContainText('Orc')
  await expect(player.getByRole('list', { name: 'Tokens on this scene' })).toContainText('Aria')
})

test('the GM edits a token from the panel', { tag: '@feature:table.panel' }, async ({ app }) => {
  await openTable(app)
  await app.locator('.tt-bar').getByRole('button', { name: 'New scene' }).click()
  await app.getByPlaceholder('The crypt under the chapel').fill('Tavern')
  await app.getByRole('button', { name: 'Create' }).click()
  await expect(app.locator('.tt-bar')).toContainText('Tavern')
  await app.locator('.tt-rail').getByRole('button', { name: 'New token' }).click()
  await app.getByPlaceholder('Goblin 1').fill('Barkeep')
  await app.getByRole('button', { name: 'Add' }).click()
  await app.getByRole('list', { name: 'Tokens on this scene' }).getByRole('button', { name: 'Barkeep' }).click()
  const name = app.getByLabel('Name')
  await name.fill('Barkeep Bram')
  await name.press('Enter')
  await expect(app.getByRole('button', { name: 'Hide', exact: true })).toBeVisible()
  await app.locator('.tt-canvas canvas').click({ position: { x: 5, y: 5 } })
  await expect(app.getByRole('list', { name: 'Tokens on this scene' })).toContainText('Barkeep Bram')
})

const makeScene = async (page: import('@playwright/test').Page, name: string) => {
  await page.locator('.tt-bar').getByRole('button', { name: 'New scene' }).click()
  await page.getByPlaceholder('The crypt under the chapel').fill(name)
  await page.getByRole('button', { name: 'Create' }).click()
  await expect(page.locator('.tt-bar')).toContainText(name)
  // a failed message shows up as a banner; creating a scene must never leave one
  await expect(page.getByRole('alert')).toHaveCount(0)
}

/** Where cells of the map editor's map are on the page: the editor zooms and pans, and says how in its data-view. */
const mapCells = async (editor: import('@playwright/test').Locator) => {
  const map = editor.getByLabel('Map', { exact: true })
  await expect(map).toHaveAttribute('data-view', /\d/)
  const box = (await map.boundingBox())!
  const [z, ox, oy] = (await map.getAttribute('data-view'))!.split(' ').map(Number)
  return (cx: number, cy: number) => ({ x: box.x + ox + cx * z, y: box.y + oy + cy * z })
}
const dragOn = async (page: import('@playwright/test').Page, a: { x: number; y: number }, b: { x: number; y: number }) => {
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps: 6 })
  await page.mouse.up()
}
const makeToken = async (page: import('@playwright/test').Page, name: string) => {
  await page.locator('.tt-rail').getByRole('button', { name: 'New token' }).click()
  await page.getByPlaceholder('Goblin 1').fill(name)
  await page.getByRole('button', { name: 'Add' }).click()
  await page.locator('.tt-canvas canvas').click({ position: { x: 5, y: 5 } })
  await page.getByRole('list', { name: 'Tokens on this scene' }).getByRole('button', { name: name }).click()
}

test('chat and dice: a roll is shown to everyone, a whisper only to its target', { tag: '@feature:table.chat' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openTable(app)
  const { page: player } = await as('editor', world.id)
  await player.goto('/')
  await openTable(player)
  for (const p of [app, player]) await p.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()

  await app.getByLabel('Chat message').fill('/roll 1d20+5 stealth')
  await app.getByLabel('Chat message').press('Enter')
  for (const p of [app, player]) {
    await expect(p.getByRole('list', { name: 'Chat' })).toContainText('stealth')
    await expect(p.getByRole('list', { name: 'Chat' }).locator('.tt-total')).toBeVisible()
  }
  await player.getByRole('group', { name: 'Quick dice' }).getByRole('button', { name: 'd20' }).click()
  await expect(app.getByRole('list', { name: 'Chat' }).locator('.tt-rollout')).toHaveCount(2)

  await player.getByLabel('Chat message').fill('/w gm the door is trapped')
  await player.getByLabel('Chat message').press('Enter')
  await expect(app.getByRole('list', { name: 'Chat' })).toContainText('the door is trapped')
  await player.getByLabel('Chat message').fill('/roll banana')
  await player.getByLabel('Chat message').press('Enter')
  await expect(player.getByRole('alert')).toContainText('not a roll')
})

test("hit points, damage, healing and conditions on a token", { tag: '@feature:table.stats' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Arena')
  await makeToken(app, 'Ogre')
  await app.getByLabel('Maximum hit points').fill('30')
  await app.getByLabel('Maximum hit points').press('Enter')
  await expect(app.getByLabel('Maximum hit points')).toHaveValue('30')
  await expect(app.locator('.tt-hpbar')).toBeVisible()
  await app.getByLabel('Hit points', { exact: true }).fill('30')
  await app.getByLabel('Hit points', { exact: true }).press('Enter')
  await expect(app.getByLabel('Hit points', { exact: true })).toHaveValue('30')
  await app.getByLabel('Amount of damage or healing').fill('8')
  await app.getByRole('button', { name: 'Damage' }).click()
  await expect(app.getByLabel('Hit points', { exact: true })).toHaveValue('22')
  await app.getByLabel('Amount of damage or healing').fill('50')
  await app.getByRole('button', { name: 'Heal' }).click()
  await expect(app.getByLabel('Hit points', { exact: true })).toHaveValue('30')
  const prone = app.getByRole('group', { name: 'Conditions' }).getByRole('button', { name: 'Prone' })
  await prone.click()
  await expect(prone).toHaveAttribute('aria-pressed', 'true')
  await prone.click()
  await expect(prone).toHaveAttribute('aria-pressed', 'false')
})

test('exhaustion has levels on a token', { tag: '@feature:table.exhaustion' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Wastes')
  await makeToken(app, 'Wanderer')
  const chips = app.getByRole('group', { name: 'Conditions' })
  if (!(await chips.getByRole('button', { name: /^Exhaustion/ }).count())) await chips.getByRole('button', { name: /Add a condition or effect|Conditions and effects/ }).click()
  await chips.getByRole('button', { name: /^Exhaustion/ }).click()
  await expect(chips.getByRole('button', { name: 'Exhaustion 1' })).toHaveAttribute('aria-pressed', 'true')
  await chips.getByRole('button', { name: 'Exhaustion 1' }).click()
  const two = chips.getByRole('button', { name: 'Exhaustion 2' })
  await expect(two).toHaveAttribute('title', /Level 2: disadvantage on ability checks, speed halved/)
})

test('the GM turns on fog and darkness for a scene and the choice is kept', { tag: '@feature:table.fog' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Catacombs')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene' }).click()
  const fog = app.getByLabel(/Fog of war/)
  await expect(fog).not.toBeChecked()
  await fog.click()
  await expect(fog).toBeChecked()
  await expect(app.getByRole('button', { name: 'Forget what players explored' })).toBeVisible()
  await app.reload()
  await openTable(app)
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene' }).click()
  await expect(app.getByLabel(/Fog of war/)).toBeChecked()
  // the wall tools are there for the GM and offer the kinds of wall
  await app.getByRole('button', { name: 'Draw walls' }).click()
  await expect(app.getByRole('group', { name: 'Kind of wall' })).toContainText('Secret door')
})

test('the GM can preview the fog of war as a player or through a token, without a decoy account', { tag: '@feature:table.fog-preview' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Vault')
  await makeToken(app, 'Scout')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene' }).click()
  await app.getByLabel(/^Lighting:/).click()
  await app.getByLabel(/Darkness/).fill('90')
  await app.getByLabel(/Fog of war/).click()
  await expect(app.getByLabel(/Fog of war/)).toBeChecked()
  const canvas = app.locator('.tt-canvas canvas')
  const gmView = await canvas.screenshot()
  const preview = app.getByTitle('See the scene as a player does')
  await expect(async () => {
    await preview.click()
    await expect(app.getByRole('option', { name: 'Through Scout' })).toBeVisible({ timeout: 1500 })
  }).toPass()
  await app.getByRole('option', { name: 'Through Scout' }).click()
  await expect(app.getByRole('button', { name: 'Leave the preview' })).toContainText('Scout')
  // the map now looks the way the token sees it: not the same picture the GM had
  await expect(async () => { expect((await canvas.screenshot()).equals(gmView)).toBe(false) }).toPass()
  await app.getByRole('button', { name: 'Leave the preview' }).click()
  await expect(app.getByRole('button', { name: 'Leave the preview' })).toHaveCount(0)
})

test('the end of a wall can be dragged somewhere else and stays there', { tag: '@feature:table.wall-edit' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Maze')
  const canvas = app.locator('.tt-canvas canvas')
  const box = (await canvas.boundingBox())!
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2
  await app.getByRole('button', { name: 'Draw walls' }).click()
  await app.mouse.click(cx - 100, cy)
  await app.mouse.dblclick(cx + 100, cy)
  await expect(async () => { expect((await canvas.screenshot()).length).toBeGreaterThan(0) }).toPass()
  const before = await canvas.screenshot()
  await app.mouse.move(cx + 100, cy)
  await app.mouse.down()
  await app.mouse.move(cx + 100, cy + 70, { steps: 6 })
  await app.mouse.move(cx + 100, cy + 140, { steps: 6 })
  await app.mouse.up()
  await expect(async () => { expect((await canvas.screenshot()).equals(before)).toBe(false) }).toPass()
  // it was saved: after a reload the wall is not where it started
  await app.waitForTimeout(500)
  await app.reload()
  await openTable(app)
  await app.getByRole('button', { name: 'Draw walls' }).click()
  await expect(async () => { expect((await canvas.screenshot()).equals(before)).toBe(false) }).toPass()
})

test('combat: add tokens, set initiative, start and step through the turns', { tag: '@feature:table.combat' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Brawl')
  await makeToken(app, 'Aria')
  await makeToken(app, 'Orc')
  await app.locator('.tt-tabs').getByRole('button', { name: /Combat/ }).click()
  await app.getByRole('button', { name: /Add all/ }).click()
  await app.getByLabel('Initiative of Aria').fill('15')
  await app.getByLabel('Initiative of Aria').press('Enter')
  await app.getByLabel('Initiative of Orc').fill('9')
  await app.getByLabel('Initiative of Orc').press('Enter')
  await app.getByRole('button', { name: 'Start combat' }).click()
  const order = app.getByRole('list', { name: 'Order of play' })
  await expect(app.getByText('Round 1')).toBeVisible()
  await expect(order.locator('[aria-current=step]')).toContainText('Aria')
  await app.getByRole('button', { name: 'Next turn' }).click()
  await expect(order.locator('[aria-current=step]')).toContainText('Orc')
  const { page: player } = await as('editor', world.id)
  await player.goto('/')
  await openTable(player)
  await player.locator('.tt-tabs').getByRole('button', { name: /Combat/ }).click()
  await expect(player.getByRole('list', { name: 'Order of play' }).locator('[aria-current=step]')).toContainText('Orc')
  await app.getByRole('button', { name: 'Next turn' }).click()
  await expect(app.getByText('Round 2')).toBeVisible()
  await expect(player.getByText('Round 2')).toBeVisible()
  await expect(player.getByRole('button', { name: 'Next turn' })).toHaveCount(0)
  // reactions: spent by hand, back when their turn begins
  const react = app.getByRole('button', { name: /^Reaction of Aria/ })
  await expect(react).toHaveAttribute('aria-label', 'Reaction of Aria, ready')
  await react.click()
  await expect(react).toHaveAttribute('aria-label', 'Reaction of Aria, spent')
  await app.getByRole('button', { name: 'Next turn' }).click()
  await expect(order.locator('[aria-current=step]')).toContainText('Orc')
  await expect(react).toHaveAttribute('aria-label', 'Reaction of Aria, spent')
  await app.getByRole('button', { name: 'Next turn' }).click()
  await expect(order.locator('[aria-current=step]')).toContainText('Aria')
  await expect(react).toHaveAttribute('aria-label', 'Reaction of Aria, ready')
})

test('encounters: build a fight, see how hard it is and place it on the scene', { tag: '@feature:table.encounters' }, async ({ app, makePage }) => {
  const sheet = {
    v: 1, ruleset: '5e', name: 'Goblin', size: 'Small', type: 'humanoid', alignment: 'neutral evil',
    abilities: { str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8 }, ac: { value: 15, note: '' }, hp: { max: 7, formula: '2d6' },
    speed: { walk: 30 }, saves: {}, skills: {}, senses: {}, vulnerabilities: '', resistances: '', immunities: '', conditionImmunities: '', languages: '', cr: 0.25, xp: 50,
    features: { traits: [], actions: [], bonus: [], reactions: [], legendary: [] },
  }
  await makePage('Goblin', { props: { type: 'monster', sheet } })
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Road')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Encounters' }).click()
  await app.getByRole('button', { name: 'New encounter' }).click()
  await app.getByPlaceholder('Goblin ambush on the road').fill('Ambush')
  await app.getByRole('button', { name: 'Create' }).click()
  await app.getByLabel('Party levels').fill('3, 3, 3, 3')
  await app.getByLabel('Party levels').press('Tab')
  await app.getByRole('button', { name: 'Add a creature' }).click()
  await app.getByPlaceholder('Find a monster page…').fill('Goblin')
  await app.getByPlaceholder('Find a monster page…').press('Enter')
  const meter = app.getByRole('group', { name: 'Difficulty' })
  await expect(meter).toContainText('Trivial')
  for (let i = 0; i < 3; i++) await app.getByRole('button', { name: 'One more Goblin' }).click()
  await expect(meter).toContainText('Easy')
  await expect(meter).toContainText('400 adjusted XP')
  await app.getByRole('button', { name: 'Place on this scene' }).click()
  await app.locator('.tt-tabs').getByRole('button', { name: 'Token' }).click()
  await app.locator('.tt-canvas canvas').click({ position: { x: 5, y: 5 } })
  const tokens = app.getByRole('list', { name: 'Tokens on this scene' })
  await expect(tokens).toContainText('Goblin 4')
  await expect(tokens).toContainText('(hidden)')
})

test('canvas tools: drag, measure, ping, draw, walls, and a player under fog', { tag: '@feature:table.canvas' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  const errors: string[] = []
  app.on('pageerror', (e) => errors.push(e.message))
  await openTable(app)
  await makeScene(app, 'Vault')
  await makeToken(app, 'Aria')
  await app.getByLabel('e2e-editor').click()
  await expect(app.getByLabel('e2e-editor')).toBeChecked()
  const canvas = app.locator('.tt-canvas canvas')
  const box = (await canvas.boundingBox())!
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2

  // drag the token, then measure and ping
  await app.mouse.move(cx, cy)
  await app.mouse.down()
  await app.mouse.move(cx + 40, cy + 10, { steps: 4 })
  await app.mouse.move(cx + 120, cy + 40, { steps: 6 })
  await app.mouse.up()
  await app.getByRole('button', { name: 'Ruler' }).click()
  await app.mouse.move(cx - 150, cy - 100)
  await app.mouse.down()
  await app.mouse.move(cx - 60, cy - 60, { steps: 5 })
  await app.mouse.up()
  await app.getByRole('button', { name: 'Select' }).click()
  await app.mouse.move(cx - 100, cy + 100)
  await app.keyboard.down('Alt')
  await app.mouse.down()
  await app.mouse.up()
  await app.keyboard.up('Alt')
  await app.getByRole('button', { name: 'Zoom in' }).click()
  await app.getByRole('button', { name: 'Zoom out' }).click()
  await app.keyboard.press('f')

  // draw: a pen stroke, a box, then take the box away again
  await app.getByRole('button', { name: 'Draw', exact: true }).click()
  await app.mouse.move(cx - 200, cy - 120)
  await app.mouse.down()
  await app.mouse.move(cx - 160, cy - 100, { steps: 5 })
  await app.mouse.move(cx - 120, cy - 130, { steps: 5 })
  await app.mouse.up()
  await app.getByRole('group', { name: 'Tool options' }).getByRole('button', { name: 'Box' }).click()
  await app.getByLabel('Colour #29b6f6').click()
  await app.mouse.move(cx + 80, cy - 140)
  await app.mouse.down()
  await app.mouse.move(cx + 160, cy - 80, { steps: 5 })
  await app.mouse.up()
  await app.getByRole('button', { name: 'Erase', exact: true }).click()
  await app.mouse.click(cx + 120, cy - 140)

  // walls: a closed box around the middle with a door, fog on, then a player's view of it
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene' }).click()
  await app.getByLabel(/Fog of war/).click()
  await expect(app.getByLabel(/Fog of war/)).toBeChecked()
  await app.getByRole('button', { name: 'Draw walls' }).click()
  for (const [dx, dy] of [[-90, -90], [90, -90], [90, 90], [-90, 90], [-90, -90]]) await app.mouse.click(cx + dx, cy + dy)
  await app.mouse.dblclick(cx - 90, cy - 90)
  await app.getByRole('group', { name: 'Kind of wall' }).getByRole('button', { name: 'Door', exact: true }).click()
  await app.mouse.click(cx + 90, cy - 20)
  await app.mouse.dblclick(cx + 90, cy + 20)
  await app.keyboard.press('Escape')

  const { page: player } = await as('editor', world.id)
  const playerErrors: string[] = []
  player.on('pageerror', (e) => playerErrors.push(e.message))
  await player.goto('/')
  await openTable(player)
  await expect(player.getByRole('list', { name: 'Tokens on this scene' })).toContainText('Aria')
  await player.waitForTimeout(1500)
  const pbox = (await player.locator('.tt-canvas canvas').boundingBox())!
  await player.mouse.click(pbox.x + pbox.width / 2 + 90, pbox.y + pbox.height / 2)
  await player.mouse.move(pbox.x + 20, pbox.y + 20)
  await player.mouse.down()
  await player.mouse.move(pbox.x + 60, pbox.y + 40, { steps: 4 })
  await player.mouse.up()
  expect(errors).toEqual([])
  expect(playerErrors).toEqual([])
})

test('layers and templates: place a tile, move it to another layer, and draw a spell area', { tag: '@feature:table.tiles' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Hall')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene' }).click()
  const chooser = app.waitForEvent('filechooser')
  await app.getByRole('button', { name: 'Add a tile' }).click()
  await (await chooser).setFiles({ name: 'table.png', mimeType: 'image/png', buffer: makePng(300, 150) })
  const tiles = app.getByRole('list', { name: 'Tiles on this scene' })
  await expect(tiles).toContainText('Tile 1')
  await tiles.getByRole('button', { name: /Tile 1/ }).click()
  await app.locator('.tt-tabs').getByRole('button', { name: 'Token' }).click()
  await app.getByLabel('Tile width').fill('420')
  await app.getByLabel('Tile width').press('Enter')
  await expect(app.getByLabel('Tile width')).toHaveValue('420')
  await app.getByRole('button', { name: 'Hide', exact: true }).click()
  await expect(app.getByRole('button', { name: 'Reveal' })).toBeVisible()
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene' }).click()
  await expect(tiles).toContainText('hidden')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Token' }).click()
  await app.getByRole('button', { name: 'Delete tile' }).click()
  await app.getByRole('button', { name: 'Delete', exact: true }).click()
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene' }).click()
  await expect(tiles).not.toContainText('Tile 1')

  // a cone and a burst, each as many cells long as it was dragged
  const errors: string[] = []
  app.on('pageerror', (e) => errors.push(e.message))
  const box = (await app.locator('.tt-canvas canvas').boundingBox())!
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2
  await app.getByRole('button', { name: 'Draw', exact: true }).click()
  for (const kind of ['Cone', 'Burst', 'Ray', 'Cube']) {
    await app.getByRole('group', { name: 'Spell areas' }).getByRole('button', { name: kind, exact: true }).click()
    await app.mouse.move(cx - 150, cy)
    await app.mouse.down()
    await app.mouse.move(cx - 60, cy + 10, { steps: 5 })
    await app.mouse.up()
  }
  await app.getByRole('button', { name: 'Erase', exact: true }).click()
  await app.mouse.click(cx - 100, cy + 4)
  expect(errors).toEqual([])
})

test('a world that plays by the 2024 rules rates a fight against a budget', { tag: '@feature:table.rules-2024' }, async ({ app, api, world, makePage }) => {
  const sheet = {
    v: 1, ruleset: '5e-2024', name: 'Ogre', size: 'Large', type: 'giant', alignment: 'chaotic evil',
    abilities: { str: 19, dex: 8, con: 16, int: 5, wis: 7, cha: 7 }, ac: { value: 11, note: '' }, hp: { max: 59, formula: '7d10 + 21' },
    speed: { walk: 40 }, saves: {}, skills: {}, senses: {}, vulnerabilities: '', resistances: '', immunities: '', conditionImmunities: '', languages: '', cr: 2, xp: 450,
    features: { traits: [], actions: [], bonus: [], reactions: [], legendary: [] },
  }
  await makePage('Ogre', { props: { type: 'monster', sheet } })
  await api.json('patch', `/api/workspaces/${world.id}`, { settings: { system: '5e-2024' } })
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Ford')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Encounters' }).click()
  await app.getByRole('button', { name: 'New encounter' }).click()
  await app.getByPlaceholder('Goblin ambush on the road').fill('Ogres')
  await app.getByRole('button', { name: 'Create' }).click()
  await app.getByLabel('Party levels').fill('3, 3, 3, 3')
  await app.getByLabel('Party levels').press('Tab')
  await app.getByRole('button', { name: 'Add a creature' }).click()
  await app.getByPlaceholder('Find a monster page…').fill('Ogre')
  await app.getByPlaceholder('Find a monster page…').press('Enter')
  const meter = app.getByRole('group', { name: 'Difficulty' })
  await expect(meter).toContainText('2024 rules')
  await expect(meter).toContainText('Budget: Low 600 · Moderate 900 · High 1600')
  await expect(meter).toContainText('Low')
  for (let i = 0; i < 2; i++) await app.getByRole('button', { name: 'One more Ogre' }).click()
  // three ogres are 1,350 XP: above the moderate budget of 900, within the high budget of 1,600
  await expect(meter).toContainText('1350 XP of creatures')
  await expect(meter).toContainText('High')
})

test('a Pathfinder 2e character works out its numbers from level and ranks', { tag: '@feature:pf2e.character' }, async ({ app, api, world, makePage }) => {
  await api.json('patch', `/api/workspaces/${world.id}`, { settings: { system: 'pf2e' } })
  await makePage('Valeros', { props: { type: 'pc' } })
  await app.reload()
  await openPage(app, 'Valeros')
  await app.getByRole('button', { name: 'Add a character sheet' }).click()
  await app.getByLabel('Level', { exact: true }).fill('5')
  await app.getByLabel('Strength modifier').fill('4')
  await app.getByLabel('Wisdom modifier').fill('3')
  await app.getByLabel('Dexterity modifier').fill('2')
  await expect(app.getByLabel('Armor class', { exact: true })).toHaveText('12')
  // trained Perception at level 5 is 5 + 2, plus Wisdom 3
  await expect(app.getByRole('button', { name: 'Perception +10' })).toBeVisible()
  await app.getByLabel('Armor bonus').fill('4')
  await app.getByLabel('Dexterity cap').fill('1')
  await app.getByLabel('Armor proficiency: Untrained').click()
  await expect(app.getByLabel('Armor class', { exact: true })).toHaveText('22')
  await app.getByLabel('Athletics proficiency: Untrained').click()
  await app.getByLabel('Athletics proficiency: Trained').click()
  await app.getByLabel('Athletics proficiency: Expert').click()
  await expect(app.getByRole('button', { name: /^Athletics \+15/ })).toBeVisible()
  await app.getByRole('button', { name: 'Strike', exact: true }).click()
  await app.getByLabel('Strike 1').fill('Longsword')
  await expect(app.getByRole('group', { name: 'Longsword attacks' })).toContainText('+11')
  await app.waitForTimeout(1500)
  await app.reload()
  await openPage(app, 'Valeros')
  await expect(app.getByLabel('Armor class', { exact: true })).toHaveText('22')
  await expect(app.getByLabel('Level', { exact: true })).toHaveValue('5')
  await expect(app.getByRole('group', { name: 'Longsword attacks' })).toContainText('+11')
})

test('a Pathfinder 2e world: a creature sheet, and a threat rating by level', { tag: '@feature:pf2e' }, async ({ app, api, world, makePage }) => {
  await api.json('patch', `/api/workspaces/${world.id}`, { settings: { system: 'pf2e' } })
  await makePage('Orc warrior', { props: { type: 'monster' } })
  await app.reload()
  await openPage(app, 'Orc warrior')
  await app.getByRole('button', { name: 'Use a Pathfinder 2e sheet' }).click()
  await app.getByLabel('Level', { exact: true }).fill('3')
  await app.getByLabel('Perception', { exact: true }).fill('9')
  await app.getByRole('button', { name: 'Add', exact: true }).nth(1).click()
  await app.getByLabel('Name of actions entry 1').fill('Greataxe')
  await app.getByLabel('Attack bonus of Greataxe').fill('12')
  await app.waitForTimeout(1500)
  await app.reload()
  await openPage(app, 'Orc warrior')
  await expect(app.getByLabel('Level', { exact: true })).toHaveValue('3')
  await expect(app.getByLabel('Perception', { exact: true })).toHaveValue('9')
  await expect(app.getByLabel('Attack bonus of Greataxe')).toHaveValue('12')

  await openTable(app)
  await makeScene(app, 'Orc camp')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Encounters' }).click()
  await app.getByRole('button', { name: 'New encounter' }).click()
  await app.getByPlaceholder('Goblin ambush on the road').fill('Patrol')
  await app.getByRole('button', { name: 'Create' }).click()
  await app.getByLabel('Party levels').fill('3, 3, 3, 3')
  await app.getByLabel('Party levels').press('Tab')
  await app.getByRole('button', { name: 'Add a creature' }).click()
  await app.getByPlaceholder('Find a monster page…').fill('Orc')
  await app.getByPlaceholder('Find a monster page…').press('Enter')
  const meter = app.getByRole('group', { name: 'Difficulty' })
  await expect(meter).toContainText('Pathfinder 2e')
  await expect(meter).toContainText('Trivial 40 · Low 60 · Moderate 80 · Severe 120 · Extreme 160')
  await app.getByRole('button', { name: 'One more Orc warrior' }).click()
  await expect(meter).toContainText('80 XP of creatures against party level 3')
  await expect(meter).toContainText('Moderate')
})

test('canvas: hex grids, tiles that can be dragged, doors that open and walls that can be erased', { tag: '@feature:table.canvas-more' }, async ({ app }) => {
  const errors: string[] = []
  app.on('pageerror', (e) => errors.push(e.message))
  await openTable(app)
  await makeScene(app, 'Hexmap')
  await makeToken(app, 'Scout')
  const canvas = app.locator('.tt-canvas canvas')
  const box = (await canvas.boundingBox())!
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2

  // every kind of grid and every rule for counting diagonals
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene' }).click()
  for (const [from, option] of [['Square', 'Hexes, pointy top'], ['Hexes, pointy top', 'Hexes, flat top'], ['Hexes, flat top', 'No grid'], ['No grid', 'Square']] as const) {
    await app.getByRole('combobox').filter({ hasText: from }).first().click()
    await app.getByRole('option', { name: option }).click()
    await expect(app.getByRole('combobox').filter({ hasText: option }).first()).toBeVisible()
  }
  for (const rule of ['Straight line length', 'Across then down', 'Every diagonal counts one cell']) {
    await app.getByRole('combobox').filter({ hasText: /Every second diagonal|Straight line|Across then down|Every diagonal/ }).first().click()
    await app.getByRole('option', { name: new RegExp(rule) }).click()
  }
  await app.getByRole('combobox').filter({ hasText: 'Square' }).first().click()
  await app.getByRole('option', { name: 'Hexes, pointy top' }).click()
  // on a hex grid a token still moves and the ruler still measures
  await app.mouse.move(cx, cy)
  await app.mouse.down()
  await app.mouse.move(cx + 60, cy + 30, { steps: 5 })
  await app.mouse.up()
  await app.getByRole('button', { name: 'Ruler' }).click()
  await app.mouse.move(cx - 120, cy - 60)
  await app.mouse.down()
  await app.mouse.move(cx + 20, cy - 10, { steps: 5 })
  await app.mouse.up()
  await app.getByRole('button', { name: 'Select' }).click()

  // a tile can be picked up and moved, then locked
  const chooser = app.waitForEvent('filechooser')
  await app.getByRole('button', { name: 'Add a tile' }).click()
  await (await chooser).setFiles({ name: 'crate.png', mimeType: 'image/png', buffer: makePng(120, 120) })
  await expect(app.getByRole('list', { name: 'Tiles on this scene' })).toContainText('Tile 1')
  await app.waitForTimeout(600)
  await app.mouse.move(cx - 150, cy + 100)
  await app.mouse.down()
  await app.mouse.up()
  await app.getByRole('list', { name: 'Tiles on this scene' }).getByRole('button', { name: /Tile 1/ }).click()
  await app.locator('.tt-tabs').getByRole('button', { name: 'Token' }).click()
  await app.getByRole('button', { name: 'Lock', exact: true }).click()
  await expect(app.getByRole('button', { name: 'Unlock', exact: true })).toBeVisible()
  await app.getByRole('button', { name: 'Forward', exact: true }).click()
  await app.getByRole('button', { name: 'Back', exact: true }).click()
  await app.getByRole('button', { name: 'Bigger' }).click()
  await app.getByRole('button', { name: 'Smaller' }).click()
  await app.getByRole('button', { name: 'Unlock', exact: true }).click()
  await app.keyboard.press('Delete')

  // a door opens when clicked and a wall goes when erased
  await app.getByRole('button', { name: 'Draw walls' }).click()
  await app.getByRole('group', { name: 'Kind of wall' }).getByRole('button', { name: 'Door', exact: true }).click()
  await app.mouse.click(cx - 100, cy - 100)
  await app.mouse.dblclick(cx + 100, cy - 100)
  await app.getByRole('group', { name: 'Kind of wall' }).getByRole('button', { name: 'Window' }).click()
  await app.mouse.click(cx - 100, cy + 100)
  await app.mouse.dblclick(cx + 100, cy + 100)
  await app.getByRole('group', { name: 'Kind of wall' }).getByRole('button', { name: 'Secret door' }).click()
  await app.mouse.click(cx - 100, cy - 20)
  await app.mouse.dblclick(cx - 100, cy + 40)
  await app.getByRole('button', { name: 'Draw walls' }).click()
  await app.mouse.click(cx, cy - 100)
  await app.mouse.click(cx, cy - 100)
  await app.getByRole('button', { name: 'Erase', exact: true }).click()
  await app.mouse.click(cx - 100, cy + 100)
  await app.getByRole('button', { name: 'Select' }).click()
  await app.keyboard.press('f')
  await app.keyboard.press('Control+a')
  await app.keyboard.press('r')
  await app.keyboard.press('h')
  await app.keyboard.press('l')
  await app.keyboard.press('ArrowRight')
  await app.keyboard.press('Escape')
  expect(errors).toEqual([])
})

test('a token linked to a creature page gets its sheet card with a roll on every number', { tag: '@feature:table.card' }, async ({ app, makePage }) => {
  const sheet = {
    v: 1, ruleset: '5e', name: 'Bandit', size: 'Medium', type: 'humanoid', alignment: 'any non-lawful',
    abilities: { str: 11, dex: 12, con: 12, int: 10, wis: 10, cha: 10 }, ac: { value: 12, note: 'leather armor' }, hp: { max: 11, formula: '2d8 + 2' },
    speed: { walk: 30 }, saves: { dex: 3 }, skills: { stealth: 3 }, senses: {}, vulnerabilities: '', resistances: 'cold', immunities: '', conditionImmunities: '', languages: 'Common', cr: 0.125, xp: 25,
    features: { traits: [], actions: [{ name: 'Scimitar', text: 'Melee Weapon Attack: +3 to hit, reach 5 ft. Hit: 4 (1d6 + 1) slashing damage.', usage: { type: 'recharge', min: 5 } }, { name: 'Light Crossbow', text: 'Ranged Weapon Attack: +3 to hit, range 80/320 ft. DC 12 Dexterity saving throw.', usage: { type: 'perDay', times: 3 } }], bonus: [], reactions: [], legendary: [] },
  }
  await makePage('Bandit', { props: { type: 'monster', sheet } })
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Road')
  await makeToken(app, 'Bandit 1')
  await app.getByRole('button', { name: 'Link a page' }).click()
  await app.getByPlaceholder('Find a monster or character…').fill('Bandit')
  await app.getByPlaceholder('Find a monster or character…').press('Enter')
  const card = app.locator('.tt-sheet')
  await expect(card).toContainText('Medium humanoid')
  await expect(app.getByLabel('Hit points', { exact: true })).toHaveValue('11')
  await card.getByRole('button', { name: /^Initiative/ }).click()
  await card.getByRole('group', { name: 'Ability checks' }).getByRole('button').first().click({ modifiers: ['Shift'] })
  await card.getByRole('button', { name: /^DEX save/ }).click({ modifiers: ['Control'] })
  await card.getByRole('button', { name: /^Stealth/ }).click()
  await card.getByText('Scimitar').click()
  await card.getByRole('button', { name: /^To hit/ }).first().click()
  await card.getByRole('button', { name: /1d6\+1/ }).click()
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  const chat = app.getByRole('list', { name: 'Chat' })
  await expect(chat).toContainText('Bandit 1: Initiative')
  await expect(chat).toContainText('Scimitar, attack')
  await expect(chat).toContainText('Scimitar, slashing damage')
  await expect(chat.locator('.tt-rollout')).toHaveCount(6)
  // conditions toggle on and off
  await app.locator('.tt-tabs').getByRole('button', { name: 'Token' }).click()
  const prone = app.getByRole('group', { name: 'Conditions' }).getByRole('button', { name: 'Prone' })
  await prone.click()
  await expect(prone).toHaveAttribute('aria-pressed', 'true')
  await prone.click()
  await expect(prone).toHaveAttribute('aria-pressed', 'false')
})

test('the GM switches on damage types: resistance halves a hit and it is said in chat; rests and death saves work', { tag: '@feature:table.automation' }, async ({ app, makePage }) => {
  const sheet = {
    v: 1, kind: 'character', ruleset: '5e', name: 'Sister Vey', size: '', type: '', alignment: '',
    abilities: { str: 10, dex: 10, con: 14, int: 10, wis: 14, cha: 10 }, ac: { value: 15, note: '' }, hp: { max: 20, formula: '', current: 20, temp: 0 },
    speed: { walk: 30 }, saves: {}, skills: {}, senses: {}, vulnerabilities: '', resistances: 'fire', immunities: '', conditionImmunities: '', languages: '',
    hitDice: [{ sides: 8, total: 3, used: 2 }], deathSaves: { ok: 0, fail: 0 }, spellcasting: { ability: 'wis', slots: [{ total: 3, used: 2 }] },
    features: { traits: [], actions: [], bonus: [], reactions: [], legendary: [] },
  }
  await makePage('Sister Vey', { props: { type: 'person', sheet } })
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Chapel')
  await makeToken(app, 'Vey')
  await app.getByRole('button', { name: 'Link a page' }).click()
  await app.getByPlaceholder('Find a monster or character…').fill('Sister Vey')
  await app.getByPlaceholder('Find a monster or character…').press('Enter')
  await expect(app.getByLabel('Hit points', { exact: true })).toHaveValue('20')

  // off by default: no damage type to choose
  await expect(app.getByRole('button', { name: 'Select Damage type' })).toHaveCount(0)
  await app.locator('.tt-tabs').getByRole('button', { name: 'Table', exact: true }).click()
  await app.getByLabel('Damage types: resistance, vulnerability and immunity').click()
  await expect(app.getByLabel('Damage types: resistance, vulnerability and immunity')).toBeChecked()
  await app.locator('.tt-tabs').getByRole('button', { name: 'Token', exact: true }).click()
  await app.getByLabel('Amount of damage or healing').fill('10')
  await expect(async () => {
    await app.getByTitle('Damage type').click()
    await app.getByRole('option', { name: 'Fire' }).click({ timeout: 1500 })
    await expect(app.getByTitle('Damage type')).toContainText('Fire', { timeout: 1500 })
  }).toPass()
  await app.getByRole('button', { name: 'Damage', exact: true }).click()
  await expect(app.getByLabel('Hit points', { exact: true })).toHaveValue('15')
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await expect(app.getByRole('list', { name: 'Chat' })).toContainText('takes 5 fire damage (resistant)')

  await app.locator('.tt-tabs').getByRole('button', { name: 'Token', exact: true }).click()
  const ready = app.getByRole('group', { name: 'Spell slots' }).getByRole('button', { name: /ready/ })
  await expect(ready).toHaveCount(1)
  // a long rest brings the hit points back
  await app.getByRole('button', { name: 'Long rest' }).click()
  await expect(app.getByLabel('Hit points', { exact: true })).toHaveValue('20')
  await expect(ready).toHaveCount(3)

  // at 0 hit points a death save is offered
  await app.getByLabel('Amount of damage or healing').fill('99')
  await app.getByRole('button', { name: 'Damage', exact: true }).click()
  await expect(app.getByLabel('Hit points', { exact: true })).toHaveValue('0')
  await app.getByRole('button', { name: 'Death save' }).click()
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await expect(app.getByRole('list', { name: 'Chat' })).toContainText('Death saving throw')
})

test('with attacks switched on, a feature can be rolled against a target and the damage is applied', { tag: '@feature:table.attacks' }, async ({ app, makePage }) => {
  const sheet = {
    v: 1, ruleset: '5e', name: 'Archer', size: 'Medium', type: 'humanoid', alignment: '',
    abilities: { str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 10 }, ac: { value: 13, note: '' }, hp: { max: 11, formula: '' },
    speed: { walk: 30 }, saves: {}, skills: {}, senses: {}, vulnerabilities: '', resistances: '', immunities: '', conditionImmunities: '', languages: '',
    features: { traits: [], actions: [{ name: 'Longbow', text: 'Ranged Weapon Attack: +60 to hit, range 150/600 ft. Hit: 9 (1d4 + 6) piercing damage.' }], bonus: [], reactions: [], legendary: [] },
  }
  await makePage('Archer', { props: { type: 'monster', sheet } })
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Range')
  await makeToken(app, 'Dummy')
  await app.getByLabel('Maximum hit points').fill('50')
  await app.getByLabel('Maximum hit points').press('Enter')
  await app.getByLabel('Hit points', { exact: true }).fill('50')
  await app.getByLabel('Hit points', { exact: true }).press('Enter')
  await app.getByLabel('Armor class').fill('10')
  await app.getByLabel('Armor class').press('Enter')
  await makeToken(app, 'Archer 1')
  await app.getByRole('button', { name: 'Link a page' }).click()
  await app.getByPlaceholder('Find a monster or character…').fill('Archer')
  await app.getByPlaceholder('Find a monster or character…').press('Enter')
  await expect(app.locator('.tt-sheet')).toContainText('Medium humanoid')
  // off by default: there is no target to choose
  await expect(app.getByTitle('Target of attacks')).toHaveCount(0)
  await app.locator('.tt-tabs').getByRole('button', { name: 'Table', exact: true }).click()
  await app.getByLabel('Attacks and saves rolled against targets, with the damage applied').click()
  await expect(app.getByLabel('Attacks and saves rolled against targets, with the damage applied')).toBeChecked()
  await app.locator('.tt-tabs').getByRole('button', { name: 'Token', exact: true }).click()
  await expect(async () => {
    await app.getByTitle('Target of attacks').click()
    await expect(app.getByRole('option', { name: 'Dummy' })).toBeVisible({ timeout: 1500 })
  }).toPass()
  await app.getByRole('option', { name: 'Dummy' }).click()
  await app.locator('.tt-sheet').getByText('Longbow').click()
  await app.getByRole('button', { name: 'Use Longbow on the target' }).click()
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  const chat = app.getByRole('list', { name: 'Chat' })
  await expect(chat).toContainText('Longbow, attack on Dummy')
  await expect(chat).toContainText(/(critically hits|hits) Dummy for \d+ piercing|misses Dummy/)

  // a spell area drawn on the map can be the target: everyone inside it is rolled against
  const box = (await app.locator('.tt-canvas canvas').boundingBox())!
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2
  await app.getByRole('button', { name: 'Draw', exact: true }).click()
  await app.getByRole('group', { name: 'Tool options' }).getByRole('button', { name: 'Burst', exact: true }).click()
  await app.mouse.move(cx, cy)
  await app.mouse.down()
  await app.mouse.move(cx + 150, cy, { steps: 5 })
  await app.mouse.up()
  await app.locator('.tt-tabs').getByRole('button', { name: 'Token', exact: true }).click()
  await expect(async () => {
    await app.getByTitle('Target of attacks').click()
    await expect(app.getByRole('option', { name: /Everyone in the burst 1/ })).toBeVisible({ timeout: 1500 })
  }).toPass()
  await app.getByRole('option', { name: /Everyone in the burst 1/ }).click()
  await app.locator('.tt-sheet').getByText('Longbow').click()
  await app.getByRole('button', { name: 'Use Longbow on the target' }).click()
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await expect(chat.getByText('Longbow, attack on Archer 1')).toBeVisible()
})

test('the table applies a weapon mastery: Sap leaves an effect on the target', { tag: '@feature:table.mastery' }, async ({ app, makePage }) => {
  const sheet = {
    v: 1, ruleset: '5e-2024', kind: 'character', name: 'Brakka', size: 'Medium', type: 'humanoid', alignment: '',
    abilities: { str: 16, dex: 10, con: 14, int: 10, wis: 10, cha: 10 }, ac: { value: 16, note: '' }, hp: { max: 12, formula: '', current: 12, temp: 0 },
    speed: { walk: 30 }, saves: {}, skills: {}, senses: {}, vulnerabilities: '', resistances: '', immunities: '', conditionImmunities: '', languages: '',
    classes: [{ name: 'Fighter', level: 1 }], hitDice: [{ sides: 10, total: 1, used: 0 }], profs: { saves: ['str', 'con'], skills: {} },
    features: { traits: [], actions: [{ name: 'Flail', text: 'Weapon attack: +55 to hit. Hit: 7 (1d8+3) bludgeoning damage. Mastery: Sap.', attack: { ability: 'str', damage: '1d8', note: 'bludgeoning', toHit: 10, mastery: 'Sap' } }], bonus: [], reactions: [], legendary: [] },
  }
  await makePage('Brakka', { props: { type: 'pc', sheet } })
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Yard')
  await makeToken(app, 'Post')
  await app.getByLabel('Maximum hit points').fill('80')
  await app.getByLabel('Maximum hit points').press('Enter')
  await app.getByLabel('Hit points', { exact: true }).fill('80')
  await app.getByLabel('Hit points', { exact: true }).press('Enter')
  await app.getByLabel('Armor class').fill('10')
  await app.getByLabel('Armor class').press('Enter')
  await makeToken(app, 'Brakka')
  await app.getByRole('button', { name: 'Link a page' }).click()
  await app.getByPlaceholder('Find a monster or character…').fill('Brakka')
  await app.getByPlaceholder('Find a monster or character…').press('Enter')
  await expect(app.locator('.tt-sheet')).toContainText('Flail')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Table', exact: true }).click()
  await app.getByLabel('Attacks and saves rolled against targets, with the damage applied').click()
  await expect(app.getByLabel('Attacks and saves rolled against targets, with the damage applied')).toBeChecked()
  await app.locator('.tt-tabs').getByRole('button', { name: 'Token', exact: true }).click()
  await expect(async () => {
    await app.getByTitle('Target of attacks').click()
    await expect(app.getByRole('option', { name: 'Post' })).toBeVisible({ timeout: 1500 })
  }).toPass()
  await app.getByRole('option', { name: 'Post' }).click()
  await app.locator('.tt-sheet').getByText('Flail').click()
  await app.getByRole('button', { name: 'Use Flail on the target' }).click()
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  // +55 hits unless the die shows 1
  await expect(app.getByRole('list', { name: 'Chat' })).toContainText(/Sap: disadvantage on its next attack roll before Brakka's next turn|misses Post/)
})

test('spell effects with a duration go on a token and can be ended', { tag: '@feature:table.effects' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Hall')
  await makeToken(app, 'Cleric')
  await expect(async () => {
    await app.getByTitle('Add a spell effect').click()
    await expect(app.getByRole('option', { name: 'Bless' })).toBeVisible({ timeout: 1500 })
  }).toPass()
  await app.getByRole('option', { name: 'Bless' }).click()
  const effects = app.getByRole('group', { name: 'Effects' })
  await expect(effects).toContainText('Bless (10)')
  await expect(effects).toContainText('+1d4 attacks')
  await app.getByLabel('Spell effect', { exact: true }).fill('Blessing of the hearth')
  await app.getByLabel('Duration in rounds').fill('3')
  await app.getByLabel('Bonus to armor of the effect').fill('2')
  await app.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(effects).toContainText('Blessing of the hearth (3) +2 AC')
  await app.getByRole('button', { name: 'End Bless', exact: true }).click()
  await expect(effects).not.toContainText('Bless (10)')
  await expect(effects).toContainText('Blessing of the hearth')
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await expect(app.getByRole('list', { name: 'Chat' })).toContainText('is under Bless for 10 rounds')
})

test('macros: a saved line asks its questions, reads the selected token and is shared by the GM', { tag: '@feature:table.macros' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Camp')
  await makeToken(app, 'Bram')
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await app.getByRole('button', { name: 'Macros', exact: true }).click()
  await app.getByRole('button', { name: 'New macro' }).click()
  await app.getByLabel('Macro name').fill('Smash')
  await app.getByLabel('Macro text').fill('/roll 1d20+?{Bonus|0} smash\n/me @{selected|name} grins')
  await app.getByLabel('Share with everyone at the table').click()
  await expect(app.getByLabel('Share with everyone at the table')).toBeChecked()
  await app.getByRole('button', { name: 'Save macro' }).click()
  await expect(app.getByRole('group', { name: 'Macros' }).getByRole('button', { name: 'Smash', exact: true })).toBeVisible()

  await app.getByRole('group', { name: 'Macros' }).getByRole('button', { name: 'Smash', exact: true }).click()
  await app.getByRole('dialog').getByRole('textbox').fill('7')
  await app.getByRole('dialog').locator('button[type=submit]').click()
  const chat = app.getByRole('list', { name: 'Chat' })
  await expect(chat).toContainText('smash')
  await expect(chat).toContainText('Bram grins')
  await expect(chat.locator('.tt-rollout')).toHaveCount(1)

  // the player sees the shared macro but cannot change it
  const { page: player } = await as('editor', world.id)
  await player.goto('/')
  await openTable(player)
  await player.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await expect(player.getByRole('group', { name: 'Macros' }).getByRole('button', { name: 'Smash', exact: true })).toBeVisible()
  await player.getByRole('button', { name: 'Macros', exact: true }).click()
  await expect(player.getByRole('button', { name: 'Edit Smash' })).toHaveCount(0)
})

test('handouts: the GM writes one, shows it to a player, and it opens on their screen', { tag: '@feature:table.handouts' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Study')
  const { page: player } = await as('editor', world.id)
  await player.goto('/')
  await openTable(player)

  await app.locator('.tt-tabs').getByRole('button', { name: 'Handouts', exact: true }).click()
  await app.getByRole('button', { name: 'New handout' }).click()
  await app.getByLabel('Handout title').fill('A torn letter')
  await app.getByLabel('Handout text').fill('Meet me under the old bridge at midnight.')
  await app.getByRole('button', { name: 'Save handout' }).click()
  const list = app.getByRole('list', { name: 'Handouts' })
  await expect(list).toContainText('A torn letter')
  await expect(list).toContainText('Hidden from the players')

  await player.locator('.tt-tabs').getByRole('button', { name: 'Handouts', exact: true }).click()
  await expect(player.getByRole('list', { name: 'Handouts' })).toHaveCount(1)
  await expect(player.getByRole('list', { name: 'Handouts' })).not.toContainText('A torn letter')

  await app.getByRole('button', { name: 'Show A torn letter to everyone' }).click()
  await expect(list).toContainText('Shown to everyone')
  const popup = player.getByRole('dialog', { name: 'Handout: A torn letter' })
  await expect(popup).toContainText('Meet me under the old bridge at midnight.')
  await player.getByRole('button', { name: 'Close handout' }).click()
  await expect(popup).toHaveCount(0)
  // it stays in their list and can be opened again
  await player.getByRole('list', { name: 'Handouts' }).getByRole('button', { name: 'A torn letter' }).click()
  await expect(popup).toBeVisible()
  await player.keyboard.press('Escape')
  await expect(popup).toHaveCount(0)

  await app.getByRole('button', { name: 'Hide A torn letter' }).click()
  await expect(player.getByRole('list', { name: 'Handouts' })).not.toContainText('A torn letter')
})

test('roll tables and card decks: the GM makes them, players roll and draw, hands stay private', { tag: '@feature:table.tables-decks' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Market')
  const { page: player } = await as('editor', world.id)
  await player.goto('/')
  await openTable(player)
  const tab = (p: import('@playwright/test').Page, name: string | RegExp) => p.locator('.tt-tabs').getByRole('button', { name })

  await tab(app, 'Tables and decks').click()
  await app.getByRole('button', { name: 'New table' }).click()
  await app.getByLabel('Table name').fill('Pocket finds')
  await app.getByLabel('Table entries').fill('A bent brass key')
  await app.getByRole('button', { name: 'Save table' }).click()
  await expect(app.getByRole('list', { name: 'Tables' })).toContainText('Pocket finds')

  await tab(player, 'Tables and decks').click()
  await player.getByRole('button', { name: 'Roll on Pocket finds' }).click()
  await tab(player, /Chat/).click()
  await expect(player.getByRole('list', { name: 'Chat' })).toContainText('A bent brass key')
  await player.getByLabel('Chat message').fill('/table pocket')
  await player.getByLabel('Chat message').press('Enter')
  await expect(player.getByRole('list', { name: 'Chat' }).locator('.tt-rollout')).toHaveCount(2)

  await app.getByRole('button', { name: 'New deck' }).click()
  await app.getByLabel('Deck name').fill('Omens')
  await app.getByLabel('Deck cards').fill('2x Raven | A bad sign')
  await app.getByRole('button', { name: 'Save deck' }).click()
  const deck = app.getByRole('group', { name: 'Deck Omens' })
  await expect(deck).toContainText('2 of 2 to draw')

  await tab(player, 'Tables and decks').click()
  await player.getByRole('button', { name: 'Draw a card from Omens to your hand' }).click()
  await expect(player.getByRole('list', { name: 'Your hand from Omens' })).toContainText('Raven')
  await expect(deck).toContainText('1 of 2 to draw')
  await expect(app.getByRole('list', { name: 'Your hand from Omens' })).toHaveCount(0)
  await expect(deck).toContainText('Holding:')
  await player.getByRole('button', { name: 'Play Raven' }).click()
  await expect(player.getByRole('list', { name: 'Your hand from Omens' })).toHaveCount(0)
  await expect(app.getByLabel('Discard pile of Omens')).toContainText('Raven')
  await app.getByRole('button', { name: 'Shuffle Omens' }).click()
  await expect(deck).toContainText('2 of 2 to draw')
})

test('Pathfinder 2e: three actions a turn that come back when the turn begins', { tag: '@feature:pf2e.actions' }, async ({ app, api, world }) => {
  await api.json('patch', `/api/workspaces/${world.id}`, { settings: { system: 'pf2e' } })
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Duel')
  await makeToken(app, 'Fighter')
  await app.locator('.tt-tabs').getByRole('button', { name: /Combat/ }).click()
  await app.getByRole('button', { name: /Add all/ }).click()
  await app.getByLabel('Initiative of Fighter').fill('12')
  await app.getByLabel('Initiative of Fighter').press('Enter')
  await app.getByRole('button', { name: 'Start combat' }).click()
  const second = app.getByRole('button', { name: 'Action 2 of Fighter, ready' })
  await expect(second).toBeVisible()
  await second.click()
  await expect(app.getByRole('button', { name: 'Action 2 of Fighter, spent' })).toBeVisible()
  await expect(app.getByRole('button', { name: 'Action 3 of Fighter, spent' })).toBeVisible()
  await expect(app.getByRole('button', { name: 'Action 1 of Fighter, ready' })).toBeVisible()
  await app.getByRole('button', { name: 'Next turn' }).click()
  await expect(app.getByRole('button', { name: 'Action 3 of Fighter, ready' })).toBeVisible()
})

test('the GM saves a view of the map to come back to, and brings everyone to look at a place', { tag: '@feature:table.views' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Keep')
  const { page: player } = await as('editor', world.id)
  await player.goto('/')
  await openTable(player)
  const views = app.getByTitle('Saved views')
  await expect(async () => {
    await views.click()
    await app.getByRole('option', { name: 'Save this view…' }).click({ timeout: 1500 })
    await expect(app.getByRole('dialog')).toBeVisible({ timeout: 1500 })
  }).toPass()
  await app.getByRole('dialog').getByRole('textbox').fill('The stairs')
  await app.getByRole('dialog').locator('button[type=submit]').click()
  await app.reload()
  await openTable(app)
  await expect(async () => {
    await views.click()
    await expect(app.getByRole('option', { name: 'The stairs', exact: true })).toBeVisible({ timeout: 1500 })
  }).toPass()
  await app.keyboard.press('Escape')
  const before = await player.locator('.tt-canvas canvas').screenshot()
  await app.getByRole('button', { name: 'Zoom in' }).click()
  await app.getByRole('button', { name: 'Zoom in' }).click()
  await app.getByRole('button', { name: 'Bring everyone here' }).click()
  await expect(async () => { expect((await player.locator('.tt-canvas canvas').screenshot()).equals(before)).toBe(false) }).toPass()
  await expect(player.getByRole('button', { name: 'Bring everyone here' })).toHaveCount(0)
})

test('a light can have a colour that is kept, and the GM can let players see through each other', { tag: '@feature:table.light-colour' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Hall')
  await makeToken(app, 'Lantern')
  await app.getByLabel('Bright light').fill('20')
  await app.getByLabel('Bright light').press('Enter')
  await app.getByLabel('Light colour').fill('#ff8800')
  await expect(app.getByRole('button', { name: 'White light' })).toBeVisible()
  await app.waitForTimeout(400)
  await app.reload()
  await openTable(app)
  await app.getByRole('list', { name: 'Tokens on this scene' }).getByRole('button', { name: 'Lantern' }).click()
  await expect(app.getByLabel('Light colour')).toHaveValue('#ff8800')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Table', exact: true }).click()
  await app.getByLabel('Players see through each other’s tokens').click()
  await expect(app.getByLabel('Players see through each other’s tokens')).toBeChecked()
})

test('a lit scene is drawn with soft, moving light', { tag: '@feature:table.atmosphere' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Cellar')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await app.getByLabel(/^Lighting:/).click()
  const canvas = app.locator('.tt-canvas canvas')
  await app.waitForTimeout(400)
  const dark = await canvas.screenshot()
  // a torch lights the middle of the dark map
  await app.getByRole('button', { name: 'Place a light' }).first().click()
  const box = (await canvas.boundingBox())!
  await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } })
  await expect(app.getByRole('group', { name: 'Lights on this scene' })).toContainText('Torch')
  await expect(async () => { expect((await canvas.screenshot()).equals(dark)).toBe(false) }).toPass()
  // a torch flickers: the picture keeps changing on its own
  await expect(async () => {
    const a = await canvas.screenshot()
    await app.waitForTimeout(250)
    expect((await canvas.screenshot()).equals(a)).toBe(false)
  }).toPass()
})

test('a storm or rolling fog over a scene is kept', { tag: '@feature:table.weather' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Coast')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  for (const label of ['Storm with lightning', 'Rolling fog']) {
    await expect(async () => {
      await app.getByTitle('Weather over the scene').click()
      await app.getByRole('option', { name: label }).click({ timeout: 5000 })
      await expect(app.getByTitle('Weather over the scene')).toContainText(label, { timeout: 1500 })
    }).toPass()
  }
  await app.waitForTimeout(400)
  await app.reload()
  await openTable(app)
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await expect(app.getByTitle('Weather over the scene')).toContainText('Rolling fog')
})

test('a Universal VTT map becomes a scene with walls, doors and lights, and a scene can be exported as one', { tag: '@feature:table.uvtt' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Start')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  const png = makePng(40, 40)
  const file = {
    format: 0.3,
    resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 20, y: 12 }, pixels_per_grid: 70 },
    line_of_sight: [[{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 4 }]],
    portals: [{ position: { x: 3, y: 1 }, bounds: [{ x: 2.5, y: 1 }, { x: 3.5, y: 1 }], rotation: 0, closed: true, freestanding: false }],
    lights: [{ position: { x: 2, y: 3 }, range: 6, intensity: 1, color: 'ffffcc88', shadows: true }],
    image: png.toString('base64'),
  }
  const chooser = app.waitForEvent('filechooser')
  await app.getByRole('button', { name: 'Import a Universal VTT map' }).click()
  await (await chooser).setFiles({ name: 'Old crypt.dd2vtt', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) })
  await expect(app.locator('.tt-bar')).toContainText('Old crypt')
  // the map's lights are light sources of the scene, listed with its lighting
  await app.getByLabel(/^Lighting:/).click()
  await expect(app.getByRole('group', { name: 'Lights on this scene' })).toContainText('Light')
  await expect(async () => {
    const download = app.waitForEvent('download', { timeout: 10_000 })
    await app.getByRole('button', { name: 'Export as Universal VTT' }).click()
    const path = await (await download).path()
    const out = JSON.parse((await import('node:fs')).readFileSync(path, 'utf8'))
    expect(out.resolution.pixels_per_grid).toBe(70)
    expect(out.line_of_sight).toHaveLength(2)
    expect(out.portals).toHaveLength(1)
    expect(out.lights).toHaveLength(1)
    expect(out.image.length).toBeGreaterThan(20)
  }).toPass()
})

test('the table chat becomes a recap page, and a page can be handed out', { tag: '@feature:table.recap' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Tavern')
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await app.getByLabel('Chat message').fill('We meet the innkeeper.')
  await app.getByLabel('Chat message').press('Enter')
  await expect(app.getByRole('list', { name: 'Chat' })).toContainText('We meet the innkeeper.')
  await app.getByRole('button', { name: 'Draft a recap page' }).click()
  await expect(app.getByRole('heading', { name: 'What happened' })).toBeVisible()
  await expect(app.locator('.ProseMirror').first()).toContainText('We meet the innkeeper.')
  await expect(app.locator('.ProseMirror').first()).toContainText('A first draft from the table chat')

  // the page can be handed to the players as a handout
  await app.getByRole('button', { name: 'Tabletop' }).click()
  await expect(app.locator('.tt-canvas canvas')).toBeVisible()
  await app.locator('.tt-tabs').getByRole('button', { name: 'Handouts', exact: true }).click()
  await app.getByRole('button', { name: 'From a page' }).click()
  await app.getByPlaceholder('Find a page to hand out…').fill('Session recap')
  await app.getByPlaceholder('Find a page to hand out…').press('Enter')
  await expect(app.getByLabel('Handout title')).toHaveValue(/Session recap/)
  await expect(app.getByLabel('Handout text')).toHaveValue(/We meet the innkeeper\./)
  await app.getByRole('button', { name: 'Save handout' }).click()
  await expect(app.getByRole('list', { name: 'Handouts' })).toContainText('Session recap')
})

test('the jukebox: the GM adds a sound file and plays it for everyone, who can turn it down', { tag: '@feature:table.jukebox' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Inn')
  const { page: player } = await as('editor', world.id)
  await player.goto('/')
  await openTable(player)
  // half a second of silence (8 kHz, 8 bit): a looping track with no samples at all keeps the browser restarting it and starves the page
  const samples = 4000
  const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.from([(36 + samples) & 255, (36 + samples) >> 8, 0, 0]), Buffer.from('WAVEfmt '), Buffer.from([16, 0, 0, 0, 1, 0, 1, 0, 64, 31, 0, 0, 64, 31, 0, 0, 1, 0, 8, 0]), Buffer.from('data'), Buffer.from([samples & 255, samples >> 8, 0, 0]), Buffer.alloc(samples, 128)])
  await app.locator('.tt-tabs').getByRole('button', { name: 'Tables and decks' }).click()
  const chooser = app.waitForEvent('filechooser')
  await app.getByRole('button', { name: 'Add a sound file' }).click()
  await (await chooser).setFiles({ name: 'tavern.wav', mimeType: 'audio/wav', buffer: wav })
  await app.getByRole('dialog').getByRole('textbox').fill('Tavern chatter')
  await app.getByRole('dialog').locator('button[type=submit]').click()
  const tracks = app.getByRole('list', { name: 'Tracks' })
  await expect(tracks).toContainText('Tavern chatter', { timeout: 20_000 })
  await expect(tracks).toContainText('loops')
  await expect(player.getByRole('group', { name: 'Sound' })).toHaveCount(0, { timeout: 20_000 })
  await app.getByRole('button', { name: 'Play Tavern chatter' }).click()
  await expect(tracks).toContainText('playing', { timeout: 20_000 })
  await expect(player.getByRole('group', { name: 'Sound' })).toBeVisible({ timeout: 20_000 })
  await expect(app.getByRole('group', { name: 'Sound' })).toBeVisible({ timeout: 20_000 })
  await player.getByRole('button', { name: 'Mute' }).click()
  await expect(player.getByRole('button', { name: 'Unmute' })).toBeVisible({ timeout: 20_000 })
  await app.getByRole('button', { name: 'Stop everything' }).click()
  await expect(player.getByRole('group', { name: 'Sound' })).toHaveCount(0, { timeout: 20_000 })
})

test('triggers: something happens by itself when a token goes down', { tag: '@feature:table.triggers' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Forest')
  await makeToken(app, 'Boar')
  await app.getByLabel('Maximum hit points').fill('5')
  await app.getByLabel('Maximum hit points').press('Enter')
  await app.getByLabel('Hit points', { exact: true }).fill('5')
  await app.getByLabel('Hit points', { exact: true }).press('Enter')
  await expect(app.getByLabel('Hit points', { exact: true })).toHaveValue('5')

  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await app.getByRole('button', { name: 'New region' }).click()
  await app.getByLabel('Region name').fill('Squeal')
  await expect(async () => {
    await app.getByTitle('When 1').click()
    await app.getByRole('option', { name: 'A token goes down to 0 hit points' }).click({ timeout: 1500 })
    await expect(app.getByLabel('What is said')).toBeVisible({ timeout: 1500 })
  }).toPass()
  await app.getByLabel('What is said').fill('The boar squeals and falls.')
  await app.getByRole('button', { name: 'Save region' }).click()
  await expect(app.getByRole('list', { name: 'Region list' })).toContainText('Squeal')
  await expect(app.getByRole('list', { name: 'Region list' })).toContainText('a token goes down')

  await app.locator('.tt-tabs').getByRole('button', { name: 'Token', exact: true }).click()
  await app.getByLabel('Amount of damage or healing').fill('5')
  await app.getByRole('button', { name: 'Damage', exact: true }).click()
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await expect(app.getByRole('list', { name: 'Chat' })).toContainText('The boar squeals and falls.')
})

test('weather falls over a scene and is kept', { tag: '@feature:table.weather' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Moor')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  const canvas = app.locator('.tt-canvas canvas')
  const clear = await canvas.screenshot()
  await expect(async () => {
    await app.getByTitle('Weather over the scene').click()
    await app.getByRole('option', { name: 'Rain' }).click({ timeout: 1500 })
    await expect(app.getByTitle('Weather over the scene')).toContainText('Rain', { timeout: 1500 })
  }).toPass()
  await expect(async () => { expect((await canvas.screenshot()).equals(clear)).toBe(false) }).toPass()
  await app.waitForTimeout(400)
  await app.reload()
  await openTable(app)
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await expect(app.getByTitle('Weather over the scene')).toContainText('Rain')
})

test('the map editor: draw a room with a door and a light, and make the scene from it', { tag: '@feature:table.map-editor' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Drawn')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await app.getByRole('button', { name: 'Open the map editor' }).click()
  const editor = app.getByRole('dialog', { name: 'Map editor' })
  await expect(editor).toBeVisible()
  const at = await mapCells(editor)
  // a room, six cells wide and four high
  await editor.getByRole('button', { name: 'Room', exact: true }).click()
  await dragOn(app, at(2.5, 2.5), at(7.5, 5.5))
  await expect(editor).toContainText('24 cells of floor')
  await editor.getByRole('button', { name: 'Doors and windows' }).click()
  const d = at(4.5, 2.07)
  await app.mouse.click(d.x, d.y)
  await expect(editor).toContainText('1 opening ')
  await editor.getByRole('button', { name: 'Light', exact: true }).click()
  const l = at(5.5, 3.5)
  await app.mouse.click(l.x, l.y)
  await expect(editor).toContainText('1 light ')
  // a mistake can be taken back
  await editor.getByRole('button', { name: 'Undo' }).click()
  await expect(editor).toContainText('0 lights')
  await editor.getByRole('button', { name: 'Redo' }).click()
  await expect(editor).toContainText('1 light ')

  await editor.getByRole('button', { name: 'Make the scene' }).click()
  await app.getByRole('dialog').locator('button[type=submit]').click()
  await expect(editor).toHaveCount(0)

  // the scene has the picture, the walls with the door, and the light: seen in what it exports
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await expect(app.getByRole('button', { name: 'Remove image' })).toBeVisible()
  await expect(async () => {
    const download = app.waitForEvent('download', { timeout: 10_000 })
    await app.getByRole('button', { name: 'Export as Universal VTT' }).click()
    const out = JSON.parse((await import('node:fs')).readFileSync(await (await download).path(), 'utf8'))
    expect(out.resolution.pixels_per_grid).toBe(70)
    expect(out.resolution.map_size.x).toBe(30)
    expect(out.line_of_sight).toHaveLength(5)
    expect(out.portals).toHaveLength(1)
    expect(out.lights).toHaveLength(1)
    expect(out.lights[0].range).toBe(8)
  }).toPass()

  // it opens again as it was left
  await app.getByRole('button', { name: 'Open the map editor' }).click()
  await expect(app.getByRole('dialog', { name: 'Map editor' })).toContainText('24 cells of floor')
  await app.getByRole('button', { name: 'Close the map editor' }).click()
})

test('scenes: a folder, notes only the GM sees, a copy, and sending some players to another scene', { tag: '@feature:table.scene-tools' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Cellar')
  const { page: player } = await as('editor', world.id)
  await player.goto('/')
  await openTable(player)
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await app.getByLabel('Scene folder').fill('Act one')
  await app.getByLabel('Scene folder').press('Tab')
  await expect(app.locator('.tt-bar')).toContainText('Act one › Cellar')
  await app.getByLabel('Scene notes').fill('The barrel hides a trapdoor.')
  await app.getByLabel('Scene notes').press('Tab')
  await app.getByLabel('Grid colour').fill('#ff8800')
  await app.waitForTimeout(400)
  await app.reload()
  await openTable(app)
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await expect(app.getByLabel('Scene notes')).toHaveValue('The barrel hides a trapdoor.')
  await expect(app.getByLabel('Grid colour')).toHaveValue('#ff8800')

  await app.getByRole('button', { name: 'Duplicate this scene' }).click()
  await expect(async () => {
    await app.locator('.tt-scene').click()
    await app.getByRole('option', { name: /Cellar copy/ }).click({ timeout: 1500 })
    await expect(app.locator('.tt-scene')).toContainText('Cellar copy', { timeout: 1500 })
  }).toPass()
  // the player is sent to the copy while the table stays on the original
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  const send = app.getByRole('group', { name: 'Send players to this scene' })
  await expect(send).toBeVisible()
  await send.getByRole('checkbox').first().check()
  await send.getByRole('button', { name: /Send them to/ }).click()
  await expect(player.locator('.tt-scene, .tt-bar').first()).toContainText('Cellar copy')
  await expect(player.getByText('The barrel hides a trapdoor.')).toHaveCount(0)
})

test('tokens: a look of their own, extra bars, markers, and buttons that run a macro', { tag: '@feature:table.token-look' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Lair')
  await makeToken(app, 'Wyrm')
  const look = app.getByRole('group', { name: 'Token look' })
  await expect(async () => {
    await look.getByTitle('Shape of the token').click()
    await app.getByRole('option', { name: 'Hexagon' }).click({ timeout: 1500 })
    await expect(look.getByTitle('Shape of the token')).toContainText('Hexagon', { timeout: 1500 })
  }).toPass()
  await look.getByLabel('Elevation').fill('30')
  await look.getByLabel('Elevation').press('Tab')
  // two auras, one of them the GM's own
  const auras = look.getByRole('group', { name: 'Auras' })
  await auras.getByRole('button', { name: 'New aura' }).click()
  await auras.getByLabel('Aura 1 name').fill('Protection')
  await auras.getByLabel('Aura 1 name').press('Tab')
  await expect(auras.getByLabel('Protection radius')).toBeVisible()
  await auras.getByLabel('Protection radius').fill('15')
  await auras.getByLabel('Protection radius').press('Tab')
  await expect(auras.getByLabel('Protection radius')).toHaveValue('15')
  await auras.getByRole('button', { name: 'New aura' }).click()
  await expect(auras.getByLabel('Aura 2 name')).toBeVisible()
  await auras.getByRole('checkbox', { name: 'GM only' }).nth(1).check()
  await expect(auras.getByRole('checkbox', { name: 'GM only' }).nth(1)).toBeChecked()
  await auras.getByRole('button', { name: 'Remove aura' }).click()
  await expect(auras.getByLabel('Aura 2 name')).toHaveCount(0)

  // an extra bar
  const bars = app.getByRole('group', { name: 'More bars' })
  await bars.getByRole('button', { name: 'New bar' }).click()
  await expect(bars.getByLabel('Mana value')).toHaveValue('10')
  await bars.getByLabel('Mana value').fill('4')
  await bars.getByLabel('Mana value').press('Tab')

  // a marker of their own
  await app.getByLabel('Custom marker').fill('Marked for death')
  await app.getByLabel('Custom marker').press('Enter')
  await expect(app.getByRole('group', { name: 'Conditions' }).getByRole('button', { name: 'Marked for death' })).toHaveAttribute('aria-pressed', 'true')

  // a button on the token that rolls
  const actions = app.getByRole('group', { name: 'Token actions' })
  await actions.getByLabel('Button label').fill('Bite')
  await actions.getByLabel('Button macro').fill('/roll 1d20+9 bite')
  await actions.getByRole('button', { name: 'Make the button' }).click()
  await actions.getByRole('button', { name: 'Bite', exact: true }).click()
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await expect(app.getByRole('list', { name: 'Chat' })).toContainText('bite')

  // all of it is kept
  await app.waitForTimeout(400)
  await app.reload()
  await openTable(app)
  await app.getByRole('list', { name: 'Tokens on this scene' }).getByRole('button', { name: 'Wyrm' }).click()
  await expect(app.getByRole('group', { name: 'More bars' }).getByLabel('Mana value')).toHaveValue('4')
  await expect(app.getByRole('group', { name: 'Token look' }).getByLabel('Elevation')).toHaveValue('30')
})

test('walls: a rectangle in one drag, one-way walls, shown areas, and light that moves', { tag: '@feature:table.walls-more' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Fort')
  const canvas = app.locator('.tt-canvas canvas')
  const box = (await canvas.boundingBox())!
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2
  await app.getByRole('button', { name: 'Draw walls' }).click()
  const kinds = app.getByRole('group', { name: 'Kind of wall' })
  await expect(kinds).toContainText('One-way')
  await app.getByRole('group', { name: 'Shape of wall drawing' }).getByRole('button', { name: 'Rectangle' }).click()
  await app.mouse.move(cx - 120, cy - 80)
  await app.mouse.down()
  await app.mouse.move(cx + 120, cy + 80, { steps: 6 })
  await app.mouse.up()
  await app.getByRole('button', { name: 'Draw walls' }).click()
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  const chooser = app.waitForEvent('filechooser')
  await app.getByRole('button', { name: 'Set map image' }).click()
  await (await chooser).setFiles({ name: 'fort.png', mimeType: 'image/png', buffer: makePng(300, 150) })
  // the export needs the map image; before the upload is in, it says so in a message instead of downloading
  await expect(app.getByRole('button', { name: 'Remove image' })).toBeVisible()
  await expect(async () => {
    const download = app.waitForEvent('download', { timeout: 10_000 })
    await app.getByRole('button', { name: 'Export as Universal VTT' }).click()
    const path = await (await download).path()
    expect(JSON.parse((await import('node:fs')).readFileSync(path, 'utf8')).line_of_sight).toHaveLength(4)
  }).toPass()

  // areas shown to the players
  const show = app.getByRole('button', { name: 'Show an area' })
  await show.click()
  await expect(show).toHaveClass(/on/)
  await app.mouse.move(cx - 50, cy - 50)
  await app.mouse.down()
  await app.mouse.move(cx + 50, cy + 50, { steps: 4 })
  await app.mouse.up()
  await show.click()
  await expect(app.getByRole('button', { name: 'Hide a shown area' })).toBeVisible()

  // a token that sees in other ways, and a light that flickers
  await app.locator('.tt-tabs').getByRole('button', { name: 'Token', exact: true }).click()
  await makeToken(app, 'Lantern bearer')
  await expect(app.getByLabel('Blindsight')).toBeVisible()
  await expect(app.getByLabel('Truesight')).toBeVisible()
  await app.getByLabel('Bright light').fill('15')
  await app.getByLabel('Bright light').press('Enter')
  await expect(async () => {
    await app.getByTitle('How the light moves').click()
    await app.getByRole('option', { name: /Flickers/ }).click({ timeout: 1500 })
    await expect(app.getByTitle('How the light moves')).toContainText('Flickers', { timeout: 1500 })
  }).toPass()
})

test('drawing: arrows, shapes, fading marks and pins on the map', { tag: '@feature:table.draw-more' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Chart')
  const canvas = app.locator('.tt-canvas canvas')
  const box = (await canvas.boundingBox())!
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2
  const blank = await canvas.screenshot()
  await app.getByRole('button', { name: 'Draw', exact: true }).click()
  const kinds = app.getByRole('group', { name: 'Tool options' })
  await expect(kinds).toContainText('Arrow')
  await kinds.getByRole('button', { name: 'Arrow', exact: true }).click()
  await app.mouse.move(cx - 100, cy)
  await app.mouse.down()
  await app.mouse.move(cx + 60, cy - 40, { steps: 5 })
  await app.mouse.up()
  await expect(async () => { expect((await canvas.screenshot()).equals(blank)).toBe(false) }).toPass()
  const withArrow = await canvas.screenshot()

  // a shape: click the corners, double-click to close it
  await kinds.getByRole('button', { name: 'Shape', exact: true }).click()
  await app.getByLabel('Filled').check()
  await expect(app.getByLabel('Fill strength')).toBeVisible()
  await app.mouse.click(cx - 80, cy + 60)
  await app.mouse.click(cx + 20, cy + 60)
  await app.mouse.dblclick(cx - 30, cy + 130)
  await expect(async () => { expect((await canvas.screenshot()).equals(withArrow)).toBe(false) }).toPass()
  await expect(app.getByLabel('Fades away')).toBeVisible()
  await app.getByRole('button', { name: 'Draw', exact: true }).click()

  // a pin with a label
  const before = await canvas.screenshot()
  await app.getByRole('button', { name: 'Pin a note' }).click()
  await app.mouse.click(cx + 150, cy + 100)
  const dialog = app.getByRole('dialog', { name: 'Pin a note' })
  await dialog.getByLabel('Pin label').fill('The old well')
  await dialog.getByRole('button', { name: 'Pin it' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(async () => { expect((await canvas.screenshot()).equals(before)).toBe(false) }).toPass()
})

test('drawing: an area of difficult terrain, and Ctrl+Z takes a drawing back', { tag: '@feature:table.terrain' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Marsh')
  const canvas = app.locator('.tt-canvas canvas')
  const box = (await canvas.boundingBox())!
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2
  await app.getByRole('button', { name: 'Draw', exact: true }).click()
  const kinds = app.getByRole('group', { name: 'Tool options' })
  await kinds.getByRole('button', { name: 'Pen', exact: true }).click()
  await expect(app.getByLabel('Difficult terrain')).toHaveCount(0)
  await kinds.getByRole('button', { name: 'Box', exact: true }).click()
  await app.getByLabel('Difficult terrain').check()
  const blank = await canvas.screenshot()
  await app.mouse.move(cx - 100, cy - 60)
  await app.mouse.down()
  await app.mouse.move(cx + 100, cy + 60, { steps: 5 })
  await app.mouse.up()
  await expect(async () => { expect((await canvas.screenshot()).equals(blank)).toBe(false) }).toPass()
  await app.mouse.move(box.x + 5, box.y + 5)
  const withBox = await canvas.screenshot()
  await app.keyboard.press('ControlOrMeta+z')
  await expect(async () => { expect((await canvas.screenshot()).equals(withBox)).toBe(false) }).toPass()
})

test('combat: waiting, a lair line, legendary actions, reminders and effects that end with a turn', { tag: '@feature:table.combat-more' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Throne room')
  await makeToken(app, 'Knight')
  await makeToken(app, 'Lich')
  await app.locator('.tt-tabs').getByRole('button', { name: /Combat/ }).click()
  await app.getByRole('button', { name: /Add all/ }).click()
  await app.getByLabel('Initiative of Knight').fill('18')
  await app.getByLabel('Initiative of Knight').press('Enter')
  await app.getByLabel('Initiative of Lich').fill('12')
  await app.getByLabel('Initiative of Lich').press('Enter')
  await app.getByRole('button', { name: 'Start combat' }).click()
  const order = app.getByRole('list', { name: 'Order of play' })
  await expect(order.locator('[aria-current=step]')).toContainText('Knight')

  // the knight waits: the lich goes first and the knight comes after
  await app.getByRole('button', { name: 'Knight waits' }).click()
  await expect(order.locator('[aria-current=step]')).toContainText('Lich')
  await expect(order.locator('li').first()).toContainText('Lich')

  // the lair
  await app.getByRole('button', { name: 'Lair actions' }).click()
  await expect(order).toContainText('Lair actions')

  // legendary actions for the lich
  await app.getByRole('button', { name: 'Track legendary actions of Lich' }).click()
  const pips = app.getByRole('group', { name: 'Legendary actions of Lich' })
  await expect(pips.getByRole('button', { name: /ready/ })).toHaveCount(3)
  await pips.getByRole('button', { name: /^Legendary action 2 of Lich/ }).click()
  await expect(pips.getByRole('button', { name: /used/ })).toHaveCount(2)

  // a reminder is said when the turn comes
  await app.getByRole('button', { name: 'Reminder for Knight' }).click()
  await app.getByRole('dialog').getByRole('textbox').fill('The knight remembers the oath.')
  await app.getByRole('dialog').locator('button[type=submit]').click()
  await app.getByRole('button', { name: 'Next turn' }).click()
  await app.getByRole('button', { name: 'Next turn' }).click()
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await expect(app.getByRole('list', { name: 'Chat' })).toContainText('The knight remembers the oath.')

  // an effect that ends with the turn
  await app.locator('.tt-tabs').getByRole('button', { name: 'Token', exact: true }).click()
  await app.getByLabel('Spell effect', { exact: true }).fill('Stunned')
  await app.getByLabel('Until the end of their next turn').check()
  await app.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(app.getByRole('group', { name: 'Effects' })).toContainText('Stunned (until their turn ends)')
})

test('chat: speaking as someone, out of character, and applying a damage roll to the selected tokens', { tag: '@feature:table.chat-more' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Hall')
  await makeToken(app, 'Target')
  await app.getByLabel('Maximum hit points').fill('30')
  await app.getByLabel('Maximum hit points').press('Enter')
  await app.getByLabel('Hit points', { exact: true }).fill('30')
  await app.getByLabel('Hit points', { exact: true }).press('Enter')
  await expect(app.getByLabel('Hit points', { exact: true })).toHaveValue('30')
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  const chat = app.getByRole('list', { name: 'Chat' })
  const say = async (text: string) => { await app.getByLabel('Chat message').fill(text); await app.getByLabel('Chat message').press('Enter') }
  await say('/as "Old Mara" Welcome, travellers.')
  await expect(chat).toContainText('Old Mara')
  await expect(chat).toContainText('Welcome, travellers.')
  await say('/ooc back in two minutes')
  await expect(chat.locator('.tt-msg.ooc')).toContainText('back in two minutes')
  await say('/roll 5 sword slashing damage')
  const apply = chat.getByRole('button', { name: /Apply 5 damage to the selected tokens/ })
  await expect(apply).toBeVisible()
  await apply.click()
  await app.locator('.tt-tabs').getByRole('button', { name: 'Token', exact: true }).click()
  await expect(app.getByLabel('Hit points', { exact: true })).toHaveValue('25')
})

test('the jukebox can play a stream from an address and tie a track to a scene', { tag: '@feature:table.jukebox-more' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Orchard')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Tables and decks' }).click()
  await app.getByRole('button', { name: 'Add a stream' }).click()
  await app.getByRole('dialog').getByRole('textbox').fill('http://example.com/not-secure.ogg')
  await app.getByRole('dialog').locator('button[type=submit]').click()
  await expect(app.getByRole('dialog')).toContainText('must start with https://')
  await app.getByRole('dialog').locator('button[type=submit]').click()
  await app.getByRole('button', { name: 'Add a stream' }).click()
  await app.getByRole('dialog').getByRole('textbox').fill('https://example.com/orchard.ogg')
  await app.getByRole('dialog').locator('button[type=submit]').click()
  await app.getByRole('dialog').getByRole('textbox').fill('Orchard birds')
  await app.getByRole('dialog').locator('button[type=submit]').click()
  const tracks = app.getByRole('list', { name: 'Tracks' })
  await expect(tracks).toContainText('Orchard birds')
  await expect(async () => {
    await app.getByTitle('Scene for Orchard birds').click()
    await app.getByRole('option', { name: 'Orchard' }).click({ timeout: 1500 })
    await expect(app.getByTitle('Scene for Orchard birds')).toContainText('Orchard', { timeout: 1500 })
  }).toPass()
})

test('the GM can ask if everyone is ready, mute a player and send one away', { tag: '@feature:table.people' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Lobby')
  const { page: player } = await as('editor', world.id)
  await player.goto('/')
  await openTable(player)
  await app.locator('.tt-tabs').getByRole('button', { name: 'Table', exact: true }).click()
  await app.getByRole('button', { name: 'Ready check' }).click()
  const banner = player.getByRole('status', { name: 'Ready check' })
  await expect(banner).toBeVisible()
  await banner.getByRole('button', { name: 'I am ready' }).click()
  await expect(app.getByRole('status', { name: 'Ready check' })).toContainText('ready')
  await app.getByRole('button', { name: 'End the check' }).click()
  await expect(banner).toHaveCount(0)

  // mute: the player cannot talk until unmuted
  await app.getByRole('button', { name: /^Mute / }).click()
  await expect(app.getByRole('button', { name: /^Unmute / })).toBeVisible()
  await player.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await player.getByLabel('Chat message').fill('hello')
  await player.getByLabel('Chat message').press('Enter')
  await expect(player.getByRole('alert')).toContainText('muted')
  await app.getByRole('button', { name: /^Unmute / }).click()
  await expect(app.getByRole('button', { name: /^Mute / })).toBeVisible()

  // sent away: the player stays away (no reconnecting by itself) until they sit down again
  await app.getByRole('button', { name: /^Send .* away$/ }).click()
  await expect(player.getByRole('alert')).toContainText('sent you away')
  const sitAgain = player.getByRole('button', { name: 'Sit down again' })
  await expect(sitAgain).toBeVisible()
  await expect(app.getByRole('button', { name: /^Send .* away$/ })).toHaveCount(0)
  await player.waitForTimeout(1500) // longer than the first reconnect delay: they must still be away
  await expect(app.getByRole('button', { name: /^Send .* away$/ })).toHaveCount(0)
  await sitAgain.click()
  await expect(app.getByRole('button', { name: /^Send .* away$/ })).toHaveCount(1)
})

test('the asset library lists every file, searches by name and tag, adds many at once and deletes', { tag: '@feature:table.assets' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Studio')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await app.getByRole('button', { name: 'Asset library' }).click()
  const lib = app.getByRole('dialog', { name: 'Asset library' })
  const chooser = app.waitForEvent('filechooser')
  await lib.getByRole('button', { name: 'Add files' }).click()
  await (await chooser).setFiles([
    { name: 'oak-tree.png', mimeType: 'image/png', buffer: makePng(60, 60) },
    { name: 'goblin-token.png', mimeType: 'image/png', buffer: makePng(40, 40) },
  ])
  const files = lib.getByRole('list', { name: 'Files' })
  await expect(files.locator('li')).toHaveCount(2)
  await lib.getByLabel('Search the files').fill('tree')
  await expect(files.locator('li')).toHaveCount(1)
  await expect(files).toContainText('oak-tree.png')
  await lib.getByRole('button', { name: 'Tags of oak-tree.png' }).click()
  await app.getByRole('dialog').filter({ hasText: 'Tags for' }).getByRole('textbox').fill('forest, Scenery')
  await app.getByRole('dialog').filter({ hasText: 'Tags for' }).locator('button[type=submit]').click()
  await lib.getByLabel('Search the files').fill('scenery')
  await expect(files).toContainText('forest, scenery')
  await lib.getByLabel('Search the files').fill('')
  await lib.getByRole('group', { name: 'Kind of file' }).getByRole('button', { name: 'Sounds' }).click()
  await expect(files.locator('li')).toHaveCount(0)
  await lib.getByRole('group', { name: 'Kind of file' }).getByRole('button', { name: 'All' }).click()
  await lib.getByRole('button', { name: 'Delete goblin-token.png' }).click()
  await app.getByRole('dialog').filter({ hasText: 'Delete the file' }).locator('button[type=submit]').click()
  await expect(files.locator('li')).toHaveCount(1)
  await lib.getByRole('button', { name: 'Close the asset library' }).click()
  await expect(lib).toHaveCount(0)
})

test('the last session can be played back: tokens moving and what was said', { tag: '@feature:table.replay' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Arena')
  await makeToken(app, 'Scout')
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await app.getByLabel('Chat message').fill('We are off.')
  await app.getByLabel('Chat message').press('Enter')
  await expect(app.getByRole('list', { name: 'Chat' })).toContainText('We are off.')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Table', exact: true }).click()
  await app.getByRole('button', { name: 'Replay the last session' }).click()
  const replay = app.getByRole('dialog', { name: 'Session replay' })
  await expect(replay).toContainText('The start of the session')
  const slider = replay.getByLabel('Position in the session')
  await slider.fill(await slider.getAttribute('max') ?? '2')
  await expect(replay.getByRole('status')).toContainText(/Scout|table moves/)
  await expect(replay.getByRole('list', { name: 'What was said' })).toContainText('We are off.')
  await replay.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(replay.getByRole('button', { name: /Play|Pause/ })).toBeVisible()
  await replay.getByRole('button', { name: 'Close the replay' }).click()
  await expect(replay).toHaveCount(0)
})

test('macro folders group macros by a name with a slash, and the panel can go on the left', { tag: '@feature:table.layout-more' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Camp')
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await app.getByRole('button', { name: 'Macros', exact: true }).click()
  await app.getByRole('button', { name: 'New macro' }).click()
  await app.getByLabel('Macro name').fill('Spells/Bless')
  await app.getByLabel('Macro text').fill('/me blesses the party')
  await app.getByRole('button', { name: 'Save macro' }).click()
  const bar = app.getByRole('group', { name: 'Macros' })
  await expect(bar.getByText('Spells', { exact: true })).toBeVisible()
  await expect(bar.getByRole('button', { name: 'Bless', exact: true })).toBeHidden()
  await bar.getByText('Spells', { exact: true }).click()
  await expect(bar.getByRole('button', { name: 'Bless', exact: true })).toBeVisible()
  await app.locator('.tt-tabs').getByRole('button', { name: 'Table', exact: true }).click()
  await app.getByLabel('Panel on the left (for left-handed use)').check()
  await expect(app.locator('html')).toHaveClass(/tt-lefty/)
  const panel = (await app.locator('.tt-panel').boundingBox())!, map = (await app.locator('.tt-canvas').boundingBox())!
  expect(panel.x).toBeLessThan(map.x)
})

test('walking away from a creature offers it an opportunity attack', { tag: '@feature:table.opportunity' }, async ({ app, world }) => {
  await openTable(app)
  await makeScene(app, 'Bridge')
  // the table is driven over its own socket, as the GM, so the test needs no dragging
  const result = await app.evaluate(async (worldId) => {
    const sheet = { v: 1, ruleset: '5e', name: 'Troll', size: 'Large', type: 'giant', alignment: '', abilities: { str: 18, dex: 13, con: 20, int: 7, wis: 9, cha: 7 }, ac: { value: 15, note: '' }, hp: { max: 84, formula: '' }, speed: { walk: 30 }, saves: {}, skills: {}, senses: {}, vulnerabilities: '', resistances: '', immunities: '', conditionImmunities: '', languages: '', features: { traits: [], actions: [{ name: 'Claw', text: 'Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 11 (2d6 + 4) slashing damage.' }], bonus: [], reactions: [], legendary: [] } }
    const page = await (await fetch(`/api/workspaces/${worldId}/pages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Troll', props: { type: 'monster', sheet } }) })).json()
    const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/table/${worldId}`)
    const msgs: any[] = []
    sock.onmessage = (e) => msgs.push(JSON.parse(e.data))
    await new Promise((r) => (sock.onopen = r))
    const send = (m: unknown) => sock.send(JSON.stringify(m))
    const wait = async (f: (m: any) => boolean) => { for (let i = 0; i < 100; i++) { const m = msgs.find(f); if (m) return m; await new Promise((r) => setTimeout(r, 30)) } return null }
    const snap = await wait((m) => m.t === 'snapshot')
    const sceneId = snap.sceneId
    send({ t: 'token.add', sceneId, token: { name: 'Scout', x: 500, y: 500, owners: [snap.you.id] } })
    send({ t: 'token.add', sceneId, token: { name: 'Troll', x: 570, y: 500 } })
    const scout = (await wait((m) => m.t === 'token' && m.token.name === 'Scout')).token
    const troll = (await wait((m) => m.t === 'token' && m.token.name === 'Troll')).token
    send({ t: 'token.update', id: troll.id, patch: { pageId: page.id } })
    send({ t: 'combat.add', tokenIds: [scout.id, troll.id] })
    await new Promise((r) => setTimeout(r, 300))
    const list = [...msgs].reverse().find((m) => m.t === 'combat').combat.list
    send({ t: 'combat.init', id: list.find((x: any) => x.tokenId === scout.id).id, value: 20 })
    send({ t: 'combat.init', id: list.find((x: any) => x.tokenId === troll.id).id, value: 5 })
    send({ t: 'combat.control', action: 'start' })
    await new Promise((r) => setTimeout(r, 300))
    send({ t: 'token.move', moves: [{ id: scout.id, x: 500, y: 780 }] })
    ;(window as any).__oa = sock
    return { ok: true }
  }, world.id)
  expect(result.ok).toBe(true)
  const banner = app.getByRole('alert', { name: 'Opportunity attacks' })
  await expect(banner).toContainText('Troll can attack Scout')
  await banner.getByRole('button', { name: 'Let it go' }).click()
  await expect(banner).toHaveCount(0)
})

test('a token has a walking speed the drag ruler counts against', { tag: '@feature:table.speed' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Road')
  await makeToken(app, 'Courier')
  await app.getByLabel('Walking speed').fill('30')
  await app.getByLabel('Walking speed').press('Enter')
  await expect(app.getByLabel('Walking speed')).toHaveValue('30')
})

test('a roll template shows as a card with its rolls', { tag: '@feature:table.roll-card' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Armory')
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await app.getByLabel('Chat message').fill('/card Longsword | Attack: [[1d20+5]] | Damage: [[1d8+3]] slashing')
  await app.getByLabel('Chat message').press('Enter')
  const card = app.getByRole('group', { name: 'Card: Longsword' })
  await expect(card).toContainText('Attack')
  await expect(card.locator('.tt-total')).toHaveCount(2)
  await expect(card).toContainText('slashing')
})

test('a light can be a cone, and a wall can be terrain', { tag: '@feature:table.cone' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Watchtower')
  await makeToken(app, 'Beacon')
  await app.getByLabel('Bright light').fill('30')
  await app.getByLabel('Bright light').press('Enter')
  // a cone is asked for; its angle and direction appear then
  await app.getByLabel('Shines in a cone').click()
  await app.getByLabel('Light angle').fill('90')
  await app.getByLabel('Light angle').press('Enter')
  await app.getByLabel('Light faces').fill('180')
  await app.getByLabel('Light faces').press('Enter')
  await expect(app.getByLabel('Light angle')).toHaveValue('90')
  await expect(app.getByLabel('Light faces')).toHaveValue('180')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene' }).click()
  await app.getByRole('button', { name: 'Draw walls' }).click()
  const kinds = app.getByRole('group', { name: 'Kind of wall' })
  await kinds.getByRole('button', { name: 'Terrain', exact: true }).click()
  await expect(kinds.getByRole('button', { name: 'Terrain', exact: true })).toHaveClass(/on/)
})

test('the GM can make named layers for props and hide, lock or hand them to the players', { tag: '@feature:table.layers' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Manor')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene' }).click()
  await app.getByRole('button', { name: 'Add a layer' }).click()
  await app.getByRole('dialog').getByRole('textbox').fill('Secrets')
  await app.getByRole('dialog').locator('button[type=submit]').click()
  const layers = app.getByRole('list', { name: 'Layers of this scene' })
  await expect(layers).toContainText('Secrets')
  await layers.getByRole('button', { name: /^Hide Secrets from the players$/ }).click()
  await expect(layers.getByRole('button', { name: /^Show Secrets to the players$/ })).toHaveAttribute('aria-pressed', 'true')
  await layers.getByRole('button', { name: 'Lock Secrets' }).click()
  await expect(layers.getByRole('button', { name: 'Unlock Secrets' })).toHaveAttribute('aria-pressed', 'true')
  await layers.getByRole('button', { name: 'Hide Secrets on my screen' }).click()
  await expect(layers.getByRole('button', { name: 'Show Secrets on my screen' })).toBeVisible()
  await layers.getByRole('button', { name: 'Delete the layer Secrets' }).click()
  await expect(layers).toContainText('Make a layer')
})

test('a torch carried by a character is lit and put out from the table', { tag: '@feature:table.light-items' }, async ({ app, api, world }) => {
  await openTable(app)
  await makeScene(app, 'Cellar')
  const sheet = { v: 1, kind: 'character', ruleset: '5e', name: 'Mira', size: '', type: '', alignment: '', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, ac: { value: 12, note: '' }, hp: { max: 9, formula: '', current: 9, temp: 0 }, speed: { walk: 30 }, saves: {}, skills: {}, senses: {}, vulnerabilities: '', resistances: '', immunities: '', conditionImmunities: '', languages: '', features: { traits: [], actions: [], bonus: [], reactions: [], legendary: [] }, classes: [{ name: 'Rogue', level: 1 }], inventory: [{ name: 'Torch', qty: 2, equipped: false, note: '' }, { name: 'Rope', qty: 1, equipped: false, note: '' }] }
  const page = await api.json<{ id: string }>('post', `/api/workspaces/${world.id}/pages`, { title: 'Mira', props: { type: 'person', sheet } })
  await app.evaluate(async ({ worldId, pageId }) => {
    const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/table/${worldId}`)
    const msgs: any[] = []
    sock.onmessage = (e) => msgs.push(JSON.parse(e.data))
    await new Promise((r) => (sock.onopen = r))
    for (let i = 0; i < 100 && !msgs.some((m) => m.t === 'snapshot'); i++) await new Promise((r) => setTimeout(r, 30))
    const sceneId = msgs.find((m) => m.t === 'snapshot').sceneId
    sock.send(JSON.stringify({ t: 'token.add', sceneId, token: { name: 'Mira', x: 300, y: 300, pageId } }))
    await new Promise((r) => setTimeout(r, 300))
    sock.close()
  }, { worldId: world.id, pageId: page.id })
  await app.getByRole('list', { name: 'Tokens on this scene' }).getByRole('button', { name: 'Mira' }).click()
  const light = app.getByRole('group', { name: 'Light from what is carried' })
  await expect(light).toContainText('Torch')
  await expect(light).not.toContainText('Rope')
  await light.getByRole('button', { name: 'Light Torch' }).click()
  await expect(light.getByRole('button', { name: 'Put out Torch' })).toBeVisible()
  await expect(app.getByLabel('Bright light')).toHaveValue('20')
  await light.getByRole('button', { name: 'Put out Torch' }).click()
  await expect(light.getByRole('button', { name: 'Light Torch' })).toBeVisible()
})

test('a token can share its sight with the whole party', { tag: '@feature:table.sharedsight' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Ridge')
  await makeToken(app, 'Scout')
  const box = app.getByLabel('The whole party sees through this token')
  // the box follows the token, so it turns on once the table has the change: a click, then wait for it
  await box.click()
  await expect(box).toBeChecked()
})

test('the shortcut keys of the table can be changed', { tag: '@feature:table.keys' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Keys')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Table', exact: true }).click()
  const fit = app.getByLabel('Fit the map to the screen')
  await expect(fit).toHaveValue('F')
  await fit.press('g')
  await expect(fit).toHaveValue('G')
  await fit.press('r')
  await expect(app.getByRole('alert').filter({ hasText: 'already does something' })).toBeVisible()
  await expect(fit).toHaveValue('G')
  await app.reload()
  await openTable(app)
  await app.locator('.tt-tabs').getByRole('button', { name: 'Table', exact: true }).click()
  await expect(app.getByLabel('Fit the map to the screen')).toHaveValue('G')
  await app.getByRole('button', { name: /^Reset to F/ }).click()
  await expect(app.getByLabel('Fit the map to the screen')).toHaveValue('F')
})

test('a chat message can be kept as a macro', { tag: '@feature:table.chat-macro' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Camp')
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await app.getByLabel('Chat message').fill('/roll 1d20+5 stealth')
  await app.getByLabel('Chat message').press('Enter')
  await expect(app.getByRole('list', { name: 'Chat' })).toContainText('stealth')
  await app.getByRole('button', { name: 'Save this message as a macro' }).first().click()
  await app.getByRole('dialog').getByRole('textbox').fill('Sneak')
  await app.getByRole('dialog').locator('button[type=submit]').click()
  await expect(app.getByRole('group', { name: 'Macros' }).getByRole('button', { name: 'Sneak', exact: true })).toBeVisible()
  await expect(app.getByRole('group', { name: 'Macros' }).getByRole('button', { name: 'Sneak', exact: true })).toHaveAttribute('title', '/roll 1d20+5 stealth')
})

test('tracks named Playlist/Track make a playlist the GM plays all at once', { tag: '@feature:table.playlist' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Inn')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Tables and decks' }).click()
  for (const [url, name] of [['https://example.com/fiddle.ogg', 'Tavern/Fiddle'], ['https://example.com/drum.ogg', 'Tavern/Drum']]) {
    await app.getByRole('button', { name: 'Add a stream' }).click()
    await app.getByRole('dialog').getByRole('textbox').fill(url)
    await app.getByRole('dialog').locator('button[type=submit]').click()
    await app.getByRole('dialog').getByRole('textbox').fill(name)
    await app.getByRole('dialog').locator('button[type=submit]').click()
  }
  const list = app.getByRole('list', { name: 'Tracks' })
  await expect(list.getByRole('listitem', { name: 'Playlist Tavern' })).toContainText('playlist of 2')
  await expect(list).toContainText('Fiddle')
  await app.getByRole('button', { name: 'Play the playlist Tavern' }).click()
  await expect(app.getByRole('button', { name: 'Stop the playlist Tavern' })).toBeVisible()
  await app.getByRole('button', { name: 'Stop the playlist Tavern' }).click()
  await expect(app.getByRole('button', { name: 'Play the playlist Tavern' })).toBeVisible()
})

test('options for a slow machine, and the frame rate can be shown', { tag: '@feature:table.perf' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Slow')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Table', exact: true }).click()
  await app.getByLabel('Show frames per second').check()
  await expect(app.getByRole('status', { name: 'Performance' })).toContainText('fps')
  await app.getByLabel('Lighter drawing: coarser fog, no weather, no moving lights or effects').check()
  await app.reload()
  await openTable(app)
  await app.locator('.tt-tabs').getByRole('button', { name: 'Table', exact: true }).click()
  await expect(app.getByLabel('Lighter drawing: coarser fog, no weather, no moving lights or effects')).toBeChecked()
  await expect(app.getByLabel('Show frames per second')).toBeChecked()
  await app.getByLabel('Show frames per second').uncheck()
  await expect(app.getByRole('status', { name: 'Performance' })).toHaveCount(0)
})

test('a trigger can be stairs that take a token to another scene', { tag: '@feature:table.stairs' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Ground floor')
  await app.locator('.tt-bar').getByRole('button', { name: 'New scene' }).click()
  await app.getByPlaceholder('The crypt under the chapel').fill('Loft')
  await app.getByRole('button', { name: 'Create' }).click()
  await expect(app.getByRole('alert')).toHaveCount(0)
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await app.getByRole('button', { name: 'New region' }).click()
  await app.getByLabel('Region name').fill('Ladder')
  await expect(async () => {
    await app.getByTitle('When 1').click()
    await app.getByRole('option', { name: 'A new round of combat begins' }).click({ timeout: 1500 })
    await expect(app.getByTitle('Then 1')).toBeVisible({ timeout: 1500 })
  }).toPass()
  await expect(async () => {
    await app.getByTitle('Then 1').click()
    await app.getByRole('option', { name: /Take the token to another scene/ }).click({ timeout: 1500 })
    await expect(app.getByTitle('Scene to go to')).toBeVisible({ timeout: 1500 })
  }).toPass()
  await expect(async () => {
    await app.getByTitle('Scene to go to').click()
    await app.getByRole('option', { name: 'Loft' }).click({ timeout: 1500 })
    await expect(app.getByRole('button', { name: 'Save region' })).toBeEnabled({ timeout: 1500 })
  }).toPass()
  await app.getByLabel('Arrive in column').fill('4')
  await app.getByRole('button', { name: 'Save region' }).click()
  await expect(app.getByRole('list', { name: 'Region list' })).toContainText('goes to Loft')
})

test('the time of day sets how dark a scene is', { tag: '@feature:table.daylight' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Meadow')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  // the time of day is part of the scene's lighting
  await app.getByLabel(/^Lighting:/).click()
  const group = app.getByRole('group', { name: 'Time of day' })
  await expect(group).toContainText('12:00, Midday')
  await group.getByLabel('This scene follows the time of day').click()
  await expect(group.getByLabel('This scene follows the time of day')).toBeChecked()
  await group.getByRole('button', { name: 'One hour later' }).click()
  await expect(group).toContainText('13:00')
  await group.getByLabel('Hour of the day').fill('0')
  await expect(group).toContainText('Night')
  await expect(app.getByText(/^Darkness \(85 %\)/)).toBeVisible()
  await group.getByLabel('Hour of the day').fill('12')
  await expect(app.getByText(/^Darkness \(0 %\)/)).toBeVisible()
})

test('a looping video can be the map', { tag: '@feature:table.videomap' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Bonfire')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  const chooser = app.waitForEvent('filechooser')
  await app.getByRole('button', { name: 'Set map image or loop' }).click()
  await (await chooser).setFiles({ name: 'fire.webm', mimeType: 'video/webm', buffer: Buffer.from(Array.from({ length: 2000 }, (_, i) => i % 251)) })
  await expect(app.getByRole('button', { name: 'Remove image' })).toBeVisible()
  await expect(app.getByRole('alert')).toHaveCount(0)
})

test('the map editor: a cave brush, windows and secret doors, and a dungeon made by itself', { tag: '@feature:table.map-editor-more' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Hollow')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await app.getByRole('button', { name: 'Open the map editor' }).click()
  const editor = app.getByRole('dialog', { name: 'Map editor' })
  const at = await mapCells(editor)
  await editor.getByRole('button', { name: 'Brush (caves)' }).click()
  await dragOn(app, at(4.5, 6.5), at(12.5, 8.5))
  await expect(editor).not.toContainText(' 0 cells of floor')
  await expect(editor).toContainText('cells of floor')
  await editor.getByRole('button', { name: 'Doors and windows' }).click()
  await editor.getByTitle('Kind of opening').click()
  await app.getByRole('option', { name: 'Window' }).click()
  const edge = at(8.5, 6.03) // the top edge of the brushed floor
  await app.mouse.click(edge.x, edge.y)
  await expect(editor).toContainText('1 opening ')
  await editor.getByRole('tab', { name: 'Dungeon' }).click()
  await editor.getByRole('button', { name: 'Generate a dungeon' }).click()
  await app.locator('.dialog-host button[type=submit]').click()
  await expect(editor.getByLabel('Seed of the dungeon')).not.toHaveValue('')
  await expect(editor).toContainText(/\d{2,} cells of floor/)
  await expect(editor).toContainText(/\d{2,} objects/)
  await editor.getByRole('button', { name: 'Undo' }).click()
  await expect(editor).toContainText('1 opening ')
})

test('a roll tumbles across the map as dice, unless that is switched off', { tag: '@feature:table.dice3d' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Tavern')
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await app.getByLabel('Chat message').fill('/roll 2d6+3 damage')
  await app.getByLabel('Chat message').press('Enter')
  await expect(app.locator('.tt-dice .die')).toHaveCount(2)
  await expect(app.locator('.tt-dice .die').first()).toContainText('d6')
  await expect(app.locator('.tt-dice .die')).toHaveCount(0)
  await app.locator('.tt-tabs').getByRole('button', { name: 'Table', exact: true }).click()
  await app.getByLabel('No tumbling dice when someone rolls').check()
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await app.getByLabel('Chat message').fill('/roll 1d20')
  await app.getByLabel('Chat message').press('Enter')
  await expect(app.getByRole('list', { name: 'Chat' }).locator('.tt-rollout')).toHaveCount(2)
  await expect(app.locator('.tt-dice .die')).toHaveCount(0)
})

// voice and video are on ice for now: the call buttons are hidden (CALLS in Tabletop.tsx)
test.skip('two people at the table can talk and see each other', { tag: '@feature:table.call' }, async ({ app, as, world }) => {
  // two browsers encode and decode a video call: on a busy machine the first picture can take half a minute
  test.setTimeout(90_000)
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Camp fire')
  const { page: player } = await as('editor', world.id)
  await player.goto('/')
  await openTable(player)
  await app.getByRole('region', { name: 'Call' }).getByRole('button', { name: 'Join with video' }).click()
  await expect(app.getByRole('region', { name: 'Call' })).toContainText('You')
  await player.getByRole('region', { name: 'Call' }).getByRole('button', { name: 'Join voice' }).click()
  // the player hears and sees the GM, whose picture arrives from the GM's fake camera
  await expect.poll(() => player.evaluate(() => { const v = [...document.querySelectorAll<HTMLVideoElement>('.tt-call-tile video')].filter((x) => !x.muted)[0]; return !!v?.srcObject && v.videoWidth > 0 }), { timeout: 45_000 }).toBe(true)
  await expect.poll(() => app.evaluate(() => { const v = [...document.querySelectorAll<HTMLVideoElement>('.tt-call-tile video')].filter((x) => !x.muted)[0]; return !!v?.srcObject && ((v.srcObject as MediaStream).getAudioTracks().length > 0) }), { timeout: 45_000 }).toBe(true)
  await app.getByRole('button', { name: 'Mute the microphone' }).click()
  await expect(app.getByRole('button', { name: 'Unmute the microphone' })).toBeVisible()
  await app.getByRole('button', { name: 'Turn the camera off' }).click()
  await expect(app.getByRole('button', { name: 'Turn the camera on' })).toBeVisible()
  await player.getByRole('button', { name: 'Leave the call' }).click()
  await expect(player.getByRole('button', { name: 'Join voice' })).toBeVisible()
  await expect(app.getByRole('region', { name: 'Call' }).locator('.tt-call-tile')).toHaveCount(1)
})

test('a token can be put on a named layer', { tag: '@feature:table.layers' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Crypt')
  await makeToken(app, 'Wisp')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await app.getByRole('button', { name: 'Add a layer' }).click()
  await app.getByRole('dialog').getByRole('textbox').fill('Spirits')
  await app.getByRole('dialog').locator('button[type=submit]').click()
  await expect(app.getByRole('list', { name: 'Layers of this scene' })).toContainText('Spirits')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Token', exact: true }).click()
  await expect(async () => {
    await app.getByTitle('The named layer this token is on').click()
    await app.getByRole('option', { name: 'Spirits' }).click({ timeout: 1500 })
    await expect(app.getByTitle('The named layer this token is on')).toContainText('Spirits', { timeout: 1500 })
  }).toPass()
})

test('a roll button on a sheet can be kept as a macro with a right click', { tag: '@feature:table.chat-macro' }, async ({ app, api, world }) => {
  await openTable(app)
  await makeScene(app, 'Study')
  const sheet = { v: 1, kind: 'character', ruleset: '5e', name: 'Ines', size: '', type: '', alignment: '', abilities: { str: 10, dex: 16, con: 10, int: 10, wis: 10, cha: 10 }, ac: { value: 12, note: '' }, hp: { max: 9, formula: '', current: 9, temp: 0 }, speed: { walk: 30 }, saves: {}, skills: {}, senses: {}, vulnerabilities: '', resistances: '', immunities: '', conditionImmunities: '', languages: '', features: { traits: [], actions: [], bonus: [], reactions: [], legendary: [] }, classes: [{ name: 'Rogue', level: 1 }] }
  const page = await api.json<{ id: string }>('post', `/api/workspaces/${world.id}/pages`, { title: 'Ines', props: { type: 'person', sheet } })
  await app.evaluate(async ({ worldId, pageId }) => {
    const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/table/${worldId}`)
    const msgs: any[] = []
    sock.onmessage = (e) => msgs.push(JSON.parse(e.data))
    await new Promise((r) => (sock.onopen = r))
    for (let i = 0; i < 100 && !msgs.some((m) => m.t === 'snapshot'); i++) await new Promise((r) => setTimeout(r, 30))
    const sceneId = msgs.find((m) => m.t === 'snapshot').sceneId
    sock.send(JSON.stringify({ t: 'token.add', sceneId, token: { name: 'Ines', x: 300, y: 300, pageId } }))
    await new Promise((r) => setTimeout(r, 300))
    sock.close()
  }, { worldId: world.id, pageId: page.id })
  await app.getByRole('list', { name: 'Tokens on this scene' }).getByRole('button', { name: 'Ines' }).click()
  await app.locator('.tt-sheet button.tt-roll').first().click({ button: 'right' })
  await app.getByRole('dialog').getByRole('textbox').fill('Quick check')
  await app.getByRole('dialog').locator('button[type=submit]').click()
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  const macro = app.getByRole('group', { name: 'Macros' }).getByRole('button', { name: 'Quick check', exact: true })
  await expect(macro).toBeVisible()
  await expect(macro).toHaveAttribute('title', /^\/roll 1d20/)
})

test('the map editor: walls drawn by hand and pictures of your own as objects', { tag: '@feature:table.map-editor-more' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Tower')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await app.getByRole('button', { name: 'Open the map editor' }).click()
  const editor = app.getByRole('dialog', { name: 'Map editor' })
  const at = await mapCells(editor)
  await editor.getByRole('button', { name: 'Wall', exact: true }).click()
  const a = at(3, 3), b = at(8, 6)
  await app.mouse.click(a.x, a.y)
  await app.mouse.click(b.x, b.y)
  await app.keyboard.press('Escape')
  await expect(editor).toContainText('1 wall ')
  await editor.getByRole('button', { name: 'Undo' }).click()
  await expect(editor).toContainText('0 walls')
  await editor.getByRole('button', { name: 'Redo' }).click()
  await expect(editor).toContainText('1 wall ')
  // selected and deleted again
  await editor.getByRole('button', { name: 'Select and move' }).click()
  const m = at(5.5, 4.5)
  await app.mouse.click(m.x, m.y)
  await expect(editor.locator('.me-inspector')).toContainText('Wall')
  await app.keyboard.press('Delete')
  await expect(editor).toContainText('0 walls')
  await editor.getByRole('button', { name: 'Your pictures' }).click()
  await expect(editor.getByRole('button', { name: 'Upload a picture' })).toBeVisible()
})

test('the dungeon generator: rooms as asked, the same rooms bare or furnished, and only from the chosen libraries', { tag: ['@feature:table.dungeon-generator', '@feature:table.dungeon-workflow'] }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Keep')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await app.getByRole('button', { name: 'Open the map editor' }).click()
  const editor = app.getByRole('dialog', { name: 'Map editor' })
  await editor.getByRole('tab', { name: 'Dungeon' }).click()
  await editor.getByTitle('Kind of dungeon').click()
  await app.getByRole('option', { name: 'Temple', exact: true }).click()
  await editor.getByLabel('Fewest rooms').fill('5')
  await editor.getByLabel('Most rooms').fill('5')
  await editor.getByRole('button', { name: 'Generate a dungeon' }).click()
  // five rooms, numbered from the entrance, each with what it is for
  const rooms = editor.locator('.me-result li')
  await expect(rooms).toHaveCount(5)
  await expect(rooms.first()).toHaveText('Entrance')
  await expect(rooms.filter({ hasText: 'Temple' })).toHaveCount(1)
  await expect(editor).toContainText(/[1-9]\d* objects/)
  const seed = await editor.getByLabel('Seed of the dungeon').inputValue()
  const floor = (await editor.locator('.me-status').textContent())!.match(/(\d+) cells of floor/)![1]
  // the map was made as big as the rooms need, and a room of the list is shown on the map at a click
  await expect(editor.getByTitle('Size of the map', { exact: true })).toContainText('As big as the rooms need')
  const view = await editor.getByLabel('Map', { exact: true }).getAttribute('data-view')
  await rooms.filter({ hasText: 'Temple' }).getByRole('button').click()
  await expect(editor.getByLabel('Map', { exact: true })).not.toHaveAttribute('data-view', view!)
  // another dungeon replaces one nobody changed without asking
  await editor.getByRole('button', { name: 'Generate a dungeon' }).click()
  await expect(app.locator('.dialog-host [role=dialog]')).toHaveCount(0)
  await expect(rooms).toHaveCount(5)
  await editor.getByLabel('Seed of the dungeon').fill(seed!)
  await editor.getByLabel('Seed of the dungeon').press('Enter')
  await expect(editor).toContainText(`${floor} cells of floor`)

  // the same seed, bare: the same rooms with nothing in them
  // the settings below the rooms are folded away, each summed up
  await expect(editor.locator('.me-section summary').filter({ hasText: 'Furnishing' })).toContainText('furnished')
  await editor.locator('.me-section summary').filter({ hasText: 'Furnishing' }).click()
  await editor.getByTitle('How much is in the rooms').click()
  await app.getByRole('option', { name: /^Bare/ }).click()
  await editor.getByRole('button', { name: 'Same seed again' }).click()
  await expect(editor).toContainText(`${floor} cells of floor`)
  await expect(editor).toContainText(' 0 objects')

  // furnished, but with no library chosen: nothing placed, and it says what it could not find
  await editor.getByTitle('How much is in the rooms').click()
  await app.getByRole('option', { name: 'Furnished' }).click()
  await editor.getByLabel(/Chronicle drawings/).uncheck()
  await editor.getByRole('button', { name: 'Same seed again' }).click()
  await expect(editor).toContainText(' 0 objects')
  await expect(editor.locator('.me-result')).toContainText('Not in the chosen libraries')
  await expect(editor.locator('.me-result')).toContainText('altar')
  // and back
  await editor.getByLabel(/Chronicle drawings/).check()
  await editor.getByRole('button', { name: 'Same seed again' }).click()
  await expect(editor).toContainText(/[1-9]\d* objects/)
  await expect(editor).toContainText(`${floor} cells of floor`)
})

test('maps with edges cut at an angle or smooth: generated dungeons have them, and the Map tab changes them', { tag: '@feature:table.map-edges' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Grotto')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await app.getByRole('button', { name: 'Open the map editor' }).click()
  const editor = app.getByRole('dialog', { name: 'Map editor' })
  await editor.getByRole('tab', { name: 'Dungeon' }).click()
  // a cave comes out in smooth curves
  await editor.getByTitle('Kind of dungeon').click()
  await app.getByRole('option', { name: 'Cave lair', exact: true }).click()
  const smooth = app.waitForRequest((r) => r.url().includes('/map-doc') && r.method() === 'PUT' && (r.postData() ?? '').includes('"edges":"smooth"'))
  await editor.getByRole('button', { name: 'Generate a dungeon' }).click()
  await smooth
  await editor.getByRole('tab', { name: 'Map' }).click()
  const edges = editor.getByTitle('How the edges of floor and terrain run')
  await expect(edges).toContainText('Smooth curves')
  await expect(editor).toContainText('Walls on the table follow the same lines')
  // cut at an angle, then square along the grid
  const cut = app.waitForRequest((r) => r.url().includes('/map-doc') && r.method() === 'PUT' && (r.postData() ?? '').includes('"edges":"cut"'))
  await edges.click()
  await app.getByRole('option', { name: 'Steps and bends cut at an angle' }).click()
  await cut
  const square = app.waitForRequest((r) => r.url().includes('/map-doc') && r.method() === 'PUT' && !(r.postData() ?? '').includes('"edges"'))
  await edges.click()
  await app.getByRole('option', { name: 'Square, along the grid' }).click()
  await square
  await expect(editor).toContainText('Every wall runs along the grid')
})

test('the dungeon generator: rooms a dungeon must have, found by searching, from and to, and 0 is never', { tag: '@feature:table.dungeon-rooms' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Archive')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await app.getByRole('button', { name: 'Open the map editor' }).click()
  const editor = app.getByRole('dialog', { name: 'Map editor' })
  await editor.getByRole('tab', { name: 'Dungeon' }).click()
  await editor.getByLabel('Fewest rooms').fill('6')
  await editor.getByLabel('Most rooms').fill('6')
  // a classic dungeon has guard rooms of its own; left out, they are back to chance
  await editor.getByRole('button', { name: 'Leave out: Guard room' }).click()
  // found by another word for it, and added
  await editor.getByLabel('Find a kind of room').fill('books')
  await editor.getByRole('option', { name: /Library/ }).click()
  await editor.getByLabel('Most: Library').fill('2')
  await editor.getByLabel('Fewest: Library').fill('2')
  // Enter takes the first one found
  await editor.getByLabel('Find a kind of room').fill('jail')
  await app.keyboard.press('Enter')
  await editor.getByLabel('Fewest: Cells').fill('0')
  await editor.getByLabel('Most: Cells').fill('0')
  await expect(editor.getByRole('list', { name: 'Rooms it must have' }).locator('li')).toHaveCount(2)
  await editor.getByRole('button', { name: 'Generate a dungeon' }).click()
  const rooms = editor.locator('.me-result li')
  await expect(rooms).toHaveCount(6)
  await expect(rooms.filter({ hasText: /^Library(:|$)/ })).toHaveCount(2)
  await expect(rooms.filter({ hasText: /^Cells(:|$)/ })).toHaveCount(0)
  // asking for more than there are rooms makes more rooms
  await editor.getByLabel('Most: Library').fill('6')
  await editor.getByLabel('Fewest: Library').fill('6')
  await expect(editor).toContainText('It may get up to 9 rooms to fit them.')
  await editor.getByRole('button', { name: 'Same seed again' }).click()
  await expect(rooms).toHaveCount(9)
  await expect(rooms.filter({ hasText: /^Library(:|$)/ })).toHaveCount(6)
  await expect(editor.locator('.me-result')).toContainText('9 rooms instead of 6')
  // taken out again: back to chance
  await editor.getByRole('button', { name: 'Leave out: Library' }).click()
  await expect(editor.getByRole('list', { name: 'Rooms it must have' }).locator('li')).toHaveCount(1)
})

test('the dungeon generator: kinds of dungeon with their own rooms, from and to, and presets of the GM picked like them', { tag: ['@feature:table.dungeon-presets', '@feature:table.dungeon-preview'] }, async ({ app, api }) => {
  await openTable(app)
  await makeScene(app, 'Hold')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await app.getByRole('button', { name: 'Open the map editor' }).click()
  const editor = app.getByRole('dialog', { name: 'Map editor' })
  await editor.getByRole('tab', { name: 'Dungeon' }).click()
  const choose = async (title: string, option: string | RegExp) => { await editor.getByTitle(title, { exact: true }).click(); await app.getByRole('option', { name: option, exact: true }).click() }
  // the eye beside a kind in the list draws a small sample of it, without choosing it
  await editor.getByTitle('Kind of dungeon', { exact: true }).click()
  await app.getByRole('button', { name: 'Preview: Mine' }).click()
  const preview = app.getByRole('dialog', { name: 'Preview: Mine' })
  await expect(preview.locator('canvas')).toBeVisible()
  await expect(preview).toContainText('Rooms one after another')
  await expect(preview.locator('canvas')).toHaveAttribute('aria-label', /A sample of Mine: .+/)
  await preview.getByRole('button', { name: 'Another sample' }).click()
  await app.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  await app.keyboard.press('Escape')
  await expect(editor.getByTitle('Kind of dungeon', { exact: true })).not.toContainText('Mine')
  // a kind of dungeon brings its own number of rooms and rooms of its own, and says how it is laid out
  await choose('Kind of dungeon', 'Dwarven hold')
  await expect(editor.getByLabel('Fewest rooms')).not.toHaveValue('')
  const lo = Number(await editor.getByLabel('Fewest rooms').inputValue()), hi = Number(await editor.getByLabel('Most rooms').inputValue())
  expect(hi).toBeGreaterThan(lo)
  await expect(editor.getByLabel('About this kind of dungeon')).toContainText('Rooms round a great room in the middle')
  await expect(editor.getByRole('list', { name: 'Rooms it must have' }).locator('li').first()).toBeVisible()
  // the number of rooms is chosen from the range by the seed
  await editor.getByLabel('Fewest rooms').fill('7')
  await editor.getByLabel('Most rooms').fill('9')
  await editor.getByLabel('Seed of the dungeon').fill('77')
  await editor.getByRole('button', { name: 'Same seed again' }).click()
  const rooms = editor.getByRole('list', { name: 'Rooms of the dungeon' }).locator('li')
  await expect(rooms.first()).toBeVisible()
  const n = await rooms.count()
  expect(n).toBeGreaterThanOrEqual(7)
  expect(n).toBeLessThanOrEqual(9 + 3)
  await expect(rooms.filter({ hasText: 'Great hall' }).first()).toBeVisible()
  // a library or two, saved as a preset of the GM's own
  await editor.getByLabel('Find a kind of room').fill('library')
  await app.keyboard.press('Enter')
  await editor.getByLabel('Most: Library').fill('2')
  await editor.getByRole('button', { name: 'Save as a preset' }).click()
  await app.locator('.dialog-host input').fill('Deep archive')
  await app.locator('.dialog-host button[type=submit]').click()
  await expect(editor.getByTitle('Kind of dungeon', { exact: true })).toContainText('Deep archive')
  await expect(editor.getByLabel('About this kind of dungeon')).toContainText('Your preset, built on dwarven hold')
  // presets are kept on the server, for every world
  const saved = (await api.json('get', '/api/dungeon-presets') as { name: string; data: { required: unknown[] } }[]).filter((p) => p.name === 'Deep archive')
  expect(saved).toHaveLength(1)
  expect(saved[0]).toMatchObject({ name: 'Deep archive', data: { kind: 'dwarven', rooms: [7, 9] } })
  expect(saved[0].data.required).toContainEqual({ role: 'library', min: 1, max: 2 })
  // another kind sets its own rooms; the preset brings back the GM's
  await choose('Kind of dungeon', 'Crypt')
  await expect(editor.getByRole('list', { name: 'Rooms it must have' })).not.toContainText('Library')
  await expect(editor.getByLabel('About this kind of dungeon')).toContainText('Rooms one after another')
  await editor.getByTitle('Kind of dungeon', { exact: true }).click()
  await expect(app.locator('.select-group')).toHaveText(['Built in', 'Your presets'])
  await app.getByRole('option', { name: 'Deep archive' }).click()
  await expect(editor.getByLabel('Fewest rooms')).toHaveValue('7')
  await expect(editor.getByLabel('Most rooms')).toHaveValue('9')
  await expect(editor.getByLabel('Most: Library')).toHaveValue('2')
  // and the preset is deleted; the settings stay
  await editor.getByRole('button', { name: 'Delete the preset' }).click()
  await app.locator('.dialog-host button[type=submit]').click()
  await expect(editor.getByTitle('Kind of dungeon', { exact: true })).toContainText('Dwarven hold')
  await expect(editor.getByLabel('Most: Library')).toHaveValue('2')
  expect((await api.json('get', '/api/dungeon-presets') as { name: string }[]).filter((p) => p.name === 'Deep archive')).toHaveLength(0)
})

test('the map editor: floor materials, terrain, a wide double door, objects to place, turn and copy', { tag: '@feature:table.map-editor-pro' }, async ({ app, api }) => {
  await openTable(app)
  await makeScene(app, 'Hall')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  const opened = app.waitForRequest((r) => r.url().endsWith('/map-doc') && r.method() === 'GET')
  await app.getByRole('button', { name: 'Open the map editor' }).click()
  const docUrl = (await opened).url()
  const editor = app.getByRole('dialog', { name: 'Map editor' })
  const at = await mapCells(editor)
  await editor.getByRole('button', { name: 'Room', exact: true }).click()
  await dragOn(app, at(2.5, 2.5), at(9.5, 7.5))
  await expect(editor).toContainText('48 cells of floor')
  // the whole room in marble
  await editor.getByRole('button', { name: 'Fill (paint a whole room)' }).click()
  await editor.getByTitle('Floor material').click()
  await app.getByRole('option', { name: 'Marble' }).click()
  const inside = at(5.5, 5.5)
  await app.mouse.click(inside.x, inside.y)
  // a pool of water
  await editor.getByRole('button', { name: 'Terrain', exact: true }).click()
  await editor.getByRole('button', { name: 'Box' }).click()
  await dragOn(app, at(7.5, 6.5), at(8.5, 7.5))
  // a double door three cells wide, dragged along the top wall
  await editor.getByRole('button', { name: 'Doors and windows' }).click()
  await editor.getByTitle('Kind of opening').click()
  await app.getByRole('option', { name: 'Double door' }).click()
  await dragOn(app, at(4.5, 2.05), at(6.5, 2.1))
  await expect(editor).toContainText('1 opening ')
  // a barrel, found by name among the built-in drawings (asset packs come first when there are any), placed, turned and copied
  await editor.getByRole('button', { name: 'Drawings' }).click()
  await editor.getByLabel('Find an object').fill('barrel')
  await editor.getByRole('option', { name: 'Barrel' }).click()
  const spot = at(3.5, 3.5)
  await app.mouse.click(spot.x, spot.y)
  await expect(editor).toContainText('1 object ')
  await editor.getByRole('button', { name: 'Select and move' }).click()
  await app.mouse.click(spot.x, spot.y)
  await expect(editor.locator('.me-inspector')).toContainText('Barrel')
  await app.keyboard.press('e')
  await expect(editor.locator('.me-inspector').getByLabel('Turn', { exact: true })).toHaveValue('15')
  await app.keyboard.press('Control+d')
  await expect(editor).toContainText('2 objects')

  // what the editor saved by itself
  await expect.poll(async () => {
    const d = (await api.json<{ doc: { floor: string[]; terrain: string[]; openings: { kind: string; len: number }[]; objects: { kind: string; rot: number }[] } | null }>('get', new URL(docUrl).pathname)).doc
    return d && { marble: d.floor.join('').includes('h'), water: d.terrain.join('').includes('w'), door: d.openings.map((o) => `${o.kind}:${o.len}`).join(), objects: d.objects.map((o) => `${o.kind}:${o.rot}`).join() }
  }, { timeout: 10_000 }).toEqual({ marble: true, water: true, door: 'double:3', objects: 'barrel:15,barrel:15' })

  // made into the scene: the double door is two doors
  await editor.getByRole('button', { name: 'Make the scene' }).click()
  await app.getByRole('dialog').locator('button[type=submit]').click()
  await expect(editor).toHaveCount(0)
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await expect(async () => {
    const download = app.waitForEvent('download', { timeout: 10_000 })
    await app.getByRole('button', { name: 'Export as Universal VTT' }).click()
    const out = JSON.parse((await import('node:fs')).readFileSync(await (await download).path(), 'utf8'))
    expect(out.portals).toHaveLength(2)
  }).toPass()
})

test('a chat line can be added to the session notes page', { tag: '@feature:table.chat-notes' }, async ({ app, api, world }) => {
  await openTable(app)
  await makeScene(app, 'Council')
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await app.getByLabel('Chat message').fill('The duke agrees to open the gates.')
  await app.getByLabel('Chat message').press('Enter')
  await app.getByRole('button', { name: 'Add this message to the session notes' }).first().click()
  await expect(app.getByRole('button', { name: 'Add this message to the session notes' }).first()).toContainText('Noted')
  await app.getByLabel('Chat message').fill('/me nods')
  await app.getByLabel('Chat message').press('Enter')
  await app.getByRole('list', { name: 'Chat' }).getByRole('listitem').filter({ hasText: 'nods' }).getByRole('button', { name: 'Add this message to the session notes' }).click()
  await expect.poll(async () => {
    const pages = (await api.json<{ pages: { id: string; title: string }[] }>('get', `/api/workspaces/${world.id}/bootstrap`)).pages
    const notes = pages.find((p) => p.title.startsWith('Session notes'))
    if (!notes) return ''
    const full = await api.json<{ content: unknown }>('get', `/api/pages/${notes.id}`)
    return JSON.stringify(full.content)
  }, { timeout: 15_000 }).toMatch(/The duke agrees to open the gates\..*nods/s)
})

test('the GM sets a mood over the app, and every player sees it at once', { tag: '@feature:table.mood' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  await app.getByRole('button', { name: 'Tabletop' }).click()
  const { page: player } = await as('editor', world.id)
  await player.goto('/')
  await expect(player.getByText(/unprocessed zettels/)).toBeVisible()
  const mood = (p: import('@playwright/test').Page) => p.evaluate(() => document.documentElement.dataset.mood)
  const choose = (name: string) => expect(async () => {
    await app.getByRole('combobox', { name: /^Mood/ }).click()
    await app.getByRole('option', { name }).click({ timeout: 1500 })
  }).toPass()
  await choose('Storm')
  await expect.poll(() => mood(app)).toBe('storm')
  await expect.poll(() => mood(player)).toBe('storm')
  await expect(player.locator('.mood canvas')).toBeAttached()
  await choose('No mood')
  await expect.poll(() => mood(player)).toBe('none')
  await expect(player.locator('.mood')).toHaveCount(0)
})

test('more tables in a world: the GM adds one, a player sits at it, and it can be taken away', { tag: '@feature:table.tables' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Great hall')
  const pick = (page: import('@playwright/test').Page) => page.getByRole('combobox', { name: 'Which table' })

  const { page: player } = await as('editor', world.id)
  await player.goto('/')
  await openTable(player)
  await expect(player.locator('.tt-bar')).toContainText('Great hall')
  // with one table there is nothing to choose
  await expect(pick(player)).toHaveCount(0)

  await pick(app).click()
  await app.getByRole('option', { name: 'New table…' }).click()
  await app.getByPlaceholder('Thursday group').fill('Thursday group')
  await app.getByRole('button', { name: 'Create' }).click()
  await expect(pick(app)).toContainText('Thursday group')
  // a new table starts empty, with its own scenes
  await expect(app.locator('.tt-bar')).not.toContainText('Great hall')
  await makeScene(app, 'Sunken cave')

  await expect(pick(player)).toBeVisible()
  await pick(player).click()
  await player.getByRole('option', { name: /Thursday group/ }).click()
  await expect(player.locator('.tt-bar')).toContainText('Sunken cave')

  // the GM takes the table away: the player is back at the world's own table
  await pick(app).click()
  await app.getByRole('option', { name: 'Remove this table…' }).click()
  await app.getByRole('dialog').getByRole('button', { name: 'Remove' }).click()
  await expect(pick(app)).toContainText('Main table')
  await expect(player.locator('.tt-bar')).toContainText('Great hall')
  await expect(pick(player)).toHaveCount(0)
})

test('asset packs: a folder on this computer read as a pack, its folders corrected, its pictures placed and used to furnish a dungeon', { tag: '@feature:table.asset-packs' }, async ({ app }) => {
  // a small pack laid out like Forgotten Adventures: sizes in the names, variants, deep folders, small things for tables
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chronicle-pack-'))
  // a name of its own, so that it is told apart from packs other tests add at the same time
  const tag = Array.from({ length: 5 }, () => 'abcdefghijklmnop'[Math.floor(Math.random() * 16)]).join('')
  const pack = path.join(root, `Test_Pack_${tag}_v1.0`), name = `Test Pack ${tag}`
  const put = (rel: string, w: number, h: number) => { const f = path.join(pack, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, makePng(w * 50, h * 50)) }
  put('Assets/Furniture/Seating/Thrones/Throne_Red_A1_1x2.png', 1, 2)
  put('Assets/Furniture/Seating/Thrones/Throne_Red_A2_1x2.png', 1, 2)
  put('Assets/Furniture/Seating/Chairs/Chair_Wood_A1_1x1.png', 1, 1)
  put('Assets/Furniture/Tables/Table_Round_Wood_A_2x2.png', 2, 2)
  put('Assets/Furniture/Altars/Altar_Stone_A_2x1.png', 2, 1)
  put('Assets/Lightsources/Torches_and_Sconces/Sconce_Orange_A_Lit_1x1.png', 1, 1)
  put('Assets/Clutter/Kitchenware/Platter_Metal_A_1x1.png', 1, 1)
  try {
    await openTable(app)
    await makeScene(app, 'Hall')
    await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
    await app.getByRole('button', { name: 'Asset library' }).click()
    const lib = app.getByRole('dialog', { name: 'Asset library' })
    await lib.getByRole('button', { name: 'Asset packs' }).click()
    await lib.getByLabel('Folder of the pack').fill(pack)
    await lib.getByRole('button', { name: 'Add the pack' }).click()
    const packs = lib.getByRole('list', { name: 'Asset packs' })
    // other tests may add packs of their own at the same time: this one is found by its name
    const mine = packs.getByRole('listitem').filter({ hasText: name })
    await expect(mine).toContainText('7 pictures, 5 things, 5 for furnishing dungeons')
    // the scale is read from the pictures: 50 pixels a cell
    await expect(lib.getByLabel(`Pixels per cell of ${name}`)).toHaveValue('50')

    // the review: what each folder was read as; the small things for tables are left out until a folder says otherwise
    await mine.getByRole('button', { name: 'Review' }).click()
    const folders = lib.getByRole('list', { name: 'Folders' })
    await expect(folders).toContainText('Seating2 things, 2 for furnishing: seat 1, throne 1')
    await lib.getByLabel('Find a folder').fill('kitchenware')
    await expect(folders.locator('li')).toHaveCount(1)
    await expect(folders).toContainText('left out')
    await lib.getByTitle('What the things in Kitchenware are').click()
    await app.getByRole('option', { name: 'barrel, crate or sack' }).click()
    await expect(folders).toContainText('1 for furnishing: barrel, crate or sack 1')
    await expect(mine).toContainText('6 for furnishing dungeons')
    // torches and sconces are drawn with the wall on the right; it can be told otherwise
    await lib.getByLabel('Find a folder').fill('sconces')
    await expect(lib.getByTitle('Which side of the pictures in Torches and Sconces is the back (against a wall)')).toContainText('as read (right)')
    await lib.getByRole('button', { name: 'Close the asset library' }).click()

    // the pictures of the pack in the map editor, at their own size, one of their variants each time
    await app.getByRole('button', { name: 'Open the map editor' }).click()
    const editor = app.getByRole('dialog', { name: 'Map editor' })
    // the packs come first; with other packs about, this one is picked from the list of packs
    await editor.getByRole('button', { name: 'Asset packs' }).click()
    const packList = editor.getByRole('group', { name: 'Packs' })
    await expect(packList.or(editor.getByRole('navigation', { name: 'Folder' }))).toBeVisible()
    if (await packList.isVisible()) await packList.getByRole('button', { name: new RegExp(name) }).click()
    await expect(editor.getByRole('navigation', { name: 'Folder' })).toContainText(name)
    const grid = editor.getByRole('listbox', { name: 'Pictures of the pack' })
    await editor.getByRole('group', { name: 'Folders in it' }).getByRole('button', { name: 'Furniture' }).click()
    await editor.getByLabel('Find an object').fill('throne')
    await grid.getByRole('option', { name: /Throne Red/ }).click()
    await expect(editor).toContainText('1 × 2 cells, one of 2 variants each time')
    // a search in a pack can be widened to every pack
    await expect(editor.getByRole('button', { name: 'Look in all packs instead' })).toBeVisible()
    const at = await mapCells(editor)
    const c = at(5, 5)
    await app.mouse.click(c.x, c.y)
    await expect(editor).toContainText(' 1 object ')
    // a preview of a picture is served, and nothing outside the pack is
    const thumb = await grid.getByRole('option', { name: /Throne Red/ }).locator('img').getAttribute('src')
    expect((await app.request.get(thumb!)).headers()['content-type']).toBe('image/webp')
    const id = thumb!.split('/')[3]
    expect((await app.request.get(`/api/asset-packs/${id}/..%2F..%2Fsecret.png`)).status()).toBe(404)

    // the dungeon generator furnishes from the pack alone
    await editor.getByRole('tab', { name: 'Dungeon' }).click()
    await editor.locator('.me-section summary').filter({ hasText: 'Furnishing' }).click()
    await editor.getByLabel(new RegExp(name)).check()
    await editor.getByLabel(/Chronicle drawings/).uncheck()
    await editor.getByRole('button', { name: 'Generate a dungeon' }).click()
    const confirm = app.locator('.dialog-host button[type=submit]')
    if (await confirm.isVisible().catch(() => false)) await confirm.click()
    await expect(editor).toContainText(/[1-9]\d* objects/)
    await expect(editor.locator('.me-result')).toContainText('Not in the chosen libraries')
  } finally {
    const packs = await (await app.request.get('/api/asset-packs')).json() as { id: string; name: string }[]
    for (const p of packs.filter((x) => x.name === name)) await app.request.delete(`/api/asset-packs/${p.id}`)
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('floors and walls from asset packs: proposed for each kind of dungeon, chosen otherwise, and drawn into generated maps', { tag: '@feature:table.pack-looks' }, async ({ app }) => {
  // a pack with floor textures (square, several cells) and wall strips (long, named as paths), not sorted by setting
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chronicle-looks-'))
  const tag = Array.from({ length: 5 }, () => 'abcdefghijklmnop'[Math.floor(Math.random() * 16)]).join('')
  const pack = path.join(root, `Stone_Pack_${tag}`), name = `Stone Pack ${tag}`
  const put = (rel: string, w: number, h: number) => { const f = path.join(pack, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, makePng(w, h)) }
  put('Assets/Furniture/Tables/Table_Wood_A_2x2.png', 100, 100)
  put('Assets/Furniture/Altars/Altar_Stone_A_2x1.png', 100, 50)
  put('Assets/Textures/Stone_Floors/Flat_Stone_Floor_A.png', 150, 150)
  put('Assets/Textures/Marble/Marble_Tiles_A_White.png', 250, 250)
  put('Assets/Textures/Marble/Marble_Tiles_A_Black.png', 250, 250)
  put('Assets/Walls_and_Curbs/Wall_Stone_L/Wall_Path_Stone_Slate_Straight_Path_L1.png', 200, 50)
  put('Assets/Walls_and_Curbs/Wall_Stone_L/Wall_Path_Stone_Sandstone_Straight_Path_L1.png', 200, 50)
  try {
    await openTable(app)
    await makeScene(app, 'Vault')
    await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
    await app.getByRole('button', { name: 'Asset library' }).click()
    const lib = app.getByRole('dialog', { name: 'Asset library' })
    await lib.getByRole('button', { name: 'Asset packs' }).click()
    await lib.getByLabel('Folder of the pack').fill(pack)
    await lib.getByRole('button', { name: 'Add the pack' }).click()
    await expect(lib.getByRole('list', { name: 'Asset packs' }).getByRole('listitem').filter({ hasText: name })).toContainText('7 pictures')

    // the proposal for each kind of dungeon: a plain slate wall for a classic dungeon, sandstone and white marble for a temple
    await lib.getByRole('button', { name: 'Floors and walls', exact: true }).click()
    const rows = lib.getByRole('list', { name: 'Wall and floors' })
    await expect(rows).toContainText('WallsWall Stone Slate')
    await expect(rows).toContainText('FlagstonesFlat Stone Floor A')
    await lib.getByTitle('Kind of dungeon whose floors and walls are shown').click()
    await app.getByRole('option', { name: 'Temple', exact: true }).click()
    await expect(rows).toContainText('WallsWall Stone Sandstone')
    await expect(rows).toContainText('MarbleMarble Tiles A White')
    // the GM chooses otherwise; the choice is kept and marked
    await lib.getByTitle('Floor: Marble').click()
    await app.getByRole('option', { name: 'Marble Tiles A Black' }).click()
    await expect(rows).toContainText('MarbleMarble Tiles A Black')
    await expect(lib.getByTitle('Kind of dungeon whose floors and walls are shown')).toContainText('Temple (chosen)')
    await lib.getByRole('button', { name: 'Close the asset library' }).click()

    // a generated temple is drawn with them
    await app.getByRole('button', { name: 'Open the map editor' }).click()
    const editor = app.getByRole('dialog', { name: 'Map editor' })
    await editor.getByRole('tab', { name: 'Dungeon' }).click()
    await editor.getByTitle('Kind of dungeon', { exact: true }).click()
    await app.getByRole('option', { name: 'Temple', exact: true }).click()
    await expect(editor.getByLabel('Floors and walls from the asset packs')).toBeChecked()
    const saved = app.waitForRequest((r) => r.url().includes('/map-doc') && r.method() === 'PUT' && (r.postData() ?? '').includes('"look"'))
    await editor.getByRole('button', { name: 'Generate a dungeon' }).click()
    const confirm = app.locator('.dialog-host button[type=submit]')
    if (await confirm.isVisible().catch(() => false)) await confirm.click()
    const look = JSON.parse((await saved).postData()!).doc.look
    expect(look.name).toBe('Temple')
    expect(look.wall.image).toContain('Wall_Path_Stone_Sandstone')
    expect(look.wall.cells).toBe(4)
    expect(look.floors.marble.image).toContain('Marble_Tiles_A_Black')
    expect((await app.request.get(look.wall.image)).headers()['content-type']).toBe('image/png')

    // the Map tab shows them, and can go back to Chronicle's own
    await editor.getByRole('tab', { name: 'Map' }).click()
    const pick = editor.getByTitle('Floors and walls of the map')
    await expect(pick).toContainText('From the packs: Temple')
    const plain = app.waitForRequest((r) => r.url().includes('/map-doc') && r.method() === 'PUT')
    await pick.click()
    await app.getByRole('option', { name: 'Drawn by Chronicle' }).click()
    expect(JSON.parse((await plain).postData()!).doc.look).toBeUndefined()
  } finally {
    // the packs and choices are the whole server's: leave them as they were for other tests
    await app.request.put('/api/asset-packs/looks/temple', { data: {} })
    const packs = await (await app.request.get('/api/asset-packs')).json() as { id: string; name: string }[]
    for (const p of packs.filter((x) => x.name === name)) await app.request.delete(`/api/asset-packs/${p.id}`)
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('the encounter generator makes a fight from the library and the world, and saves it as an encounter', { tag: '@feature:table.encounter-generator' }, async ({ app, api, makePage }) => {
  // the library is shared by every test; download it from the stand-in (goblins and wolves) when no other test has yet
  const status = await api.json<{ open5e: number }>('get', '/api/library/status')
  if (!status.open5e) await api.json('post', '/api/library/refresh')
  await expect.poll(async () => (await api.json<{ open5e: number }>('get', '/api/library/status')).open5e, { timeout: 30_000 }).toBeGreaterThan(5)
  const sheet = {
    v: 1, ruleset: '5e', name: 'Ash Warlord', size: 'Medium', type: 'humanoid', alignment: 'chaotic evil',
    abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 12 }, ac: { value: 16, note: '' }, hp: { max: 60, formula: '8d8+24' },
    speed: { walk: 30 }, saves: {}, skills: {}, senses: {}, vulnerabilities: '', resistances: '', immunities: '', conditionImmunities: '', languages: '', cr: 3, xp: 700,
    features: { traits: [], actions: [], bonus: [], reactions: [], legendary: [] },
  }
  await makePage('Ash Warlord', { props: { type: 'monster', sheet } })
  // the world's party: four level 3 characters, whom the generator makes the fight for unless told otherwise
  const pc = (name: string) => ({ ...sheet, kind: 'character', name, cr: undefined, xp: undefined, classes: [{ name: 'Fighter', level: 3 }] })
  for (const n of ['Avra', 'Brin', 'Cole', 'Dace']) await makePage(n, { props: { type: 'pc', sheet: pc(n) } })
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Pass')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Encounters' }).click()
  await app.getByRole('button', { name: 'Generate an encounter' }).click()
  const gen = app.getByRole('region', { name: 'Generate an encounter' })
  const whom = gen.getByRole('group', { name: 'For whom' })
  await expect(whom.getByRole('radio', { name: /The current party/ })).toBeChecked()
  await expect(whom).toContainText('Avra 3, Brin 3, Cole 3, Dace 3')
  await expect(gen.getByLabel('Party levels for the generator')).toHaveCount(0)
  // other levels can be given instead, and the current party chosen again
  await whom.getByRole('radio', { name: 'Other levels' }).check()
  await gen.getByLabel('Party levels for the generator').fill('9, 9')
  await whom.getByRole('radio', { name: /The current party/ }).check()
  const choose = async (title: string, option: string) => { await gen.getByTitle(title, { exact: true }).click(); await app.getByRole('option', { name: option, exact: true }).click() }

  // goblins from the library: an easy fight for four level 3 characters (300 to 599 adjusted XP)
  await choose('Kind of foe', 'Goblins, orcs and kin')
  await choose('Difficulty', 'Easy')
  await gen.getByRole('button', { name: 'Generate' }).click()
  const made = gen.getByRole('list', { name: 'Generated creatures' })
  await expect(made).toContainText(/\d+ × Goblin/)
  await expect(gen).toContainText(/Easy: \d+ creatures, \d+ adjusted XP/)
  await expect(made).not.toContainText('Wolf')

  // the world's own creature: one big foe makes a medium fight on its own
  await choose('Kind of foe', 'Anything')
  await choose('Difficulty', 'Medium')
  await choose('How they come', 'One big foe')
  await gen.getByRole('button', { name: 'Another one' }).click()
  await expect(made).toContainText('1 × Ash Warlord')
  await expect(made).toContainText('in this world')

  // without the world's creatures nothing makes it: it says why
  const sources = gen.getByRole('group', { name: 'Take the creatures from' })
  await sources.getByLabel(/This world's creatures/).uncheck()
  await gen.getByRole('button', { name: 'Another one' }).click()
  await expect(gen.getByRole('status')).toContainText('No mix of anything makes a medium fight')

  // saved: the goblins of the library become a page of the world, and the encounter is rated as it was made
  await choose('How they come', 'Any way')
  await choose('Difficulty', 'Easy')
  await choose('Kind of foe', 'Goblins, orcs and kin')
  await gen.getByRole('button', { name: /Another one|Generate/ }).click()
  await expect(made).toContainText('Goblin')
  await gen.getByRole('button', { name: 'Save as an encounter' }).click()
  await expect(gen).toHaveCount(0)
  await expect(app.getByRole('list', { name: 'Encounters' })).toContainText('Goblins, orcs and kin, easy')
  await expect(app.getByRole('group', { name: 'Difficulty' })).toContainText('Easy')
  await expect(app.locator('.tt-enc-row')).toContainText('Goblin')
})

test('enemies in a generated dungeon: fights for the party where they make sense, made hidden tokens with the scene', { tag: '@feature:table.dungeon-enemies' }, async ({ app, api, makePage }) => {
  // the library is shared by every test; download it from the stand-in (goblins and wolves) when no other test has yet
  const status = await api.json<{ open5e: number }>('get', '/api/library/status')
  if (!status.open5e) await api.json('post', '/api/library/refresh')
  await expect.poll(async () => (await api.json<{ open5e: number }>('get', '/api/library/status')).open5e, { timeout: 30_000 }).toBeGreaterThan(5)
  // the party: four level 3 characters
  const pc = (name: string) => ({
    v: 1, ruleset: '5e', kind: 'character', name, size: 'Medium', type: 'humanoid', alignment: '', abilities: { str: 14, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
    ac: { value: 16, note: '' }, hp: { max: 28, formula: '' }, speed: { walk: 30 }, saves: {}, skills: {}, senses: {}, vulnerabilities: '', resistances: '', immunities: '', conditionImmunities: '', languages: '',
    features: { traits: [], actions: [], bonus: [], reactions: [], legendary: [] }, classes: [{ name: 'Fighter', level: 3 }],
  })
  for (const n of ['Avra', 'Brin', 'Cole', 'Dace']) await makePage(n, { props: { type: 'pc', sheet: pc(n) } })
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Warren')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await app.getByRole('button', { name: 'Open the map editor' }).click()
  const editor = app.getByRole('dialog', { name: 'Map editor' })
  await editor.getByRole('tab', { name: 'Dungeon' }).click()
  const choose = async (title: string, option: string | RegExp) => { await editor.getByTitle(title, { exact: true }).click(); await app.getByRole('option', { name: option }).click() }
  await choose('Kind of dungeon', 'Classic dungeon')
  await editor.getByLabel('Fewest rooms').fill('6')
  await editor.getByLabel('Most rooms').fill('6')
  await editor.getByLabel('Seed of the dungeon').fill('4242')
  await expect(editor.locator('.me-section summary').filter({ hasText: 'Enemies' })).toContainText('some fights, for the party (4)')
  await editor.locator('.me-section summary').filter({ hasText: 'Enemies' }).click()
  await choose('Enemies in the dungeon', 'Many fights')
  // the kind of foe that fits a classic dungeon, for the world's party
  await expect(editor.getByTitle('Kind of foe in the dungeon', { exact: true })).toContainText('Fits the dungeon (Goblins, orcs and kin)')
  await expect(editor.getByRole('group', { name: 'For whom' })).toContainText('Avra 3, Brin 3, Cole 3, Dace 3')
  await editor.getByRole('button', { name: 'Same seed again' }).click()

  // the rooms say who waits in them, of the difficulty that fits the room; the map holds the creatures
  const rooms = editor.getByRole('list', { name: 'Rooms of the dungeon' })
  await expect(rooms).toContainText(/\d+ × Goblin/)
  await expect(rooms).not.toContainText('Wolf')
  await expect(rooms).toContainText(/\((easy|medium|hard)\)/)
  await expect(editor.locator('.me-status')).toContainText(/[1-9]\d* creatures?/)
  const count = async () => Number((await editor.locator('.me-status').textContent())!.match(/(\d+) creatures?/)?.[1] ?? 0)

  // other enemies in the same rooms
  await editor.getByRole('button', { name: 'Other enemies' }).click()
  await expect(rooms).toContainText(/\d+ × Goblin/)
  await expect(editor.locator('.me-status')).toContainText(/[1-9]\d* creatures?/)
  const now = await count()
  expect(now).toBeGreaterThan(0)

  // the creatures layer can be hidden in the editor
  await editor.getByRole('tab', { name: 'Layers' }).click()
  await expect(editor.getByRole('button', { name: 'Hide Creatures' })).toBeVisible()

  // made into the scene: hidden tokens of a Goblin page the library made, numbered
  await editor.getByRole('button', { name: 'Make the scene' }).click()
  const confirm = app.getByRole('dialog').filter({ hasText: 'become hidden tokens' })
  await expect(confirm).toContainText(`The map's ${now} creatures become hidden tokens`)
  await confirm.locator('button[type=submit]').click()
  await expect(editor).toHaveCount(0)
  await app.locator('.tt-tabs').getByRole('button', { name: 'Token' }).click()
  await app.locator('.tt-canvas canvas').click({ position: { x: 5, y: 5 } })
  const tokens = app.getByRole('list', { name: 'Tokens on this scene' })
  await expect(tokens).toContainText('Goblin 1')
  await expect(tokens).toContainText('(hidden)')
  await expect(tokens.locator('li', { hasText: /Goblin/ })).toHaveCount(now)

  // made again: the creatures nobody moved are replaced, not placed twice
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await app.getByRole('button', { name: 'Open the map editor' }).click()
  await editor.getByRole('button', { name: 'Make the scene' }).click()
  await app.getByRole('dialog').filter({ hasText: 'become hidden tokens' }).locator('button[type=submit]').click()
  await expect(editor).toHaveCount(0)
  await app.locator('.tt-tabs').getByRole('button', { name: 'Token' }).click()
  await expect(tokens.locator('li', { hasText: /Goblin/ })).toHaveCount(now)
})

/** The middle of the map on the page, near where a new token is placed. */
const mapMiddle = async (page: import('@playwright/test').Page) => {
  const box = (await page.locator('.tt-canvas canvas').boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box }
}
/** Where the first token of a scene is drawn on the page: the middle of the pixels of its red (the first colour new tokens get). */
const firstTokenAt = async (page: import('@playwright/test').Page) => {
  const canvas = page.locator('.tt-canvas canvas')
  const box = (await canvas.boundingBox())!
  const png = (await canvas.screenshot()).toString('base64')
  const at = await page.evaluate(async (b64) => {
    const img = new Image()
    img.src = `data:image/png;base64,${b64}`
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const g = c.getContext('2d')!
    g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, c.width, c.height).data
    let sx = 0, sy = 0, n = 0
    for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 192) < 24 && Math.abs(d[i + 1] - 57) < 24 && Math.abs(d[i + 2] - 43) < 24) { const p = i / 4; sx += p % c.width; sy += Math.floor(p / c.width); n++ }
    return n ? { x: sx / n, y: sy / n, scale: img.width } : null
  }, png)
  expect(at).not.toBeNull()
  const k = box.width / at!.scale
  return { x: box.x + at!.x * k, y: box.y + at!.y * k }
}

test('a right-click on a token opens its menu, which turns, targets and duplicates it', { tag: '@feature:table.token-menu' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Crossroads')
  await makeToken(app, 'Ogre')
  const { x, y } = await firstTokenAt(app)
  const menu = app.getByRole('menu', { name: 'Ogre: actions' })
  await app.mouse.click(x, y, { button: 'right' })
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: 'Hide from the players' })).toBeVisible()
  await menu.getByRole('menuitem', { name: 'Duplicate' }).click()
  await expect(menu).toHaveCount(0)
  await app.locator('.tt-canvas canvas').click({ position: { x: 5, y: 5 } })
  await expect(app.getByRole('list', { name: 'Tokens on this scene' })).toContainText('Ogre 2')
  // a targeted token offers to stop targeting it
  await app.mouse.click(x, y, { button: 'right' })
  await menu.getByRole('menuitem', { name: 'Target', exact: true }).click()
  await app.mouse.click(x, y, { button: 'right' })
  await expect(menu.getByRole('menuitem', { name: 'Stop targeting' })).toBeVisible()
  await app.keyboard.press('Escape')
})

test('a target shows a ring on the map for everyone at the table', { tag: '@feature:table.targets' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Range')
  await makeToken(app, 'Dummy')
  const canvas = app.locator('.tt-canvas canvas')
  await canvas.click({ position: { x: 5, y: 5 } })
  const { x, y } = await firstTokenAt(app)
  await app.mouse.move(x, y)
  await app.waitForTimeout(300)
  const before = await canvas.screenshot()
  await app.keyboard.press('t')
  await expect(async () => { expect((await canvas.screenshot()).equals(before)).toBe(false) }).toPass()
  await app.mouse.click(x, y, { button: 'right' })
  await expect(app.getByRole('menu', { name: 'Dummy: actions' }).getByRole('menuitem', { name: 'Stop targeting' })).toBeVisible()
})

test('the GM takes back a new token with Undo and makes it again with Redo', { tag: '@feature:table.undo' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Workshop')
  const rail = app.locator('.tt-rail')
  await expect(rail.getByRole('button', { name: 'Undo' })).toBeDisabled()
  await makeToken(app, 'Golem')
  await app.locator('.tt-canvas canvas').click({ position: { x: 5, y: 5 } })
  const list = app.getByRole('list', { name: 'Tokens on this scene' })
  await expect(list).toContainText('Golem')
  await rail.getByRole('button', { name: 'Undo' }).click()
  await expect(list.getByRole('button', { name: 'Golem' })).toHaveCount(0)
  await rail.getByRole('button', { name: 'Redo' }).click()
  await expect(list).toContainText('Golem')
  await app.locator('.tt-canvas canvas').click({ position: { x: 5, y: 5 } })
  await app.keyboard.press('Control+z')
  await expect(list.getByRole('button', { name: 'Golem' })).toHaveCount(0)
})

test('a page dragged onto the map becomes its token, which can be kept as the page’s token', { tag: '@feature:table.drop-page' }, async ({ app, world }) => {
  await openTable(app)
  await makeScene(app, 'Lair')
  const pageId = await app.evaluate(async (worldId) => {
    const sheet = { v: 1, ruleset: '5e', name: 'Wyvern', size: 'Large', type: 'dragon', alignment: '', abilities: { str: 19, dex: 10, con: 16, int: 5, wis: 12, cha: 6 }, ac: { value: 13, note: '' }, hp: { max: 110, formula: '' }, speed: { walk: 20 }, saves: {}, skills: {}, senses: {}, vulnerabilities: '', resistances: '', immunities: '', conditionImmunities: '', languages: '', features: { traits: [], actions: [], bonus: [], reactions: [], legendary: [] } }
    const page = await (await fetch(`/api/workspaces/${worldId}/pages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Wyvern', props: { type: 'monster', sheet } }) })).json()
    return page.id as string
  }, world.id)
  const { x, y } = await mapMiddle(app)
  const dt = await app.evaluateHandle((id) => { const d = new DataTransfer(); d.setData('page', id); return d }, pageId)
  await app.locator('.tt-canvas').dispatchEvent('dragover', { dataTransfer: dt, clientX: x, clientY: y })
  await app.locator('.tt-canvas').dispatchEvent('drop', { dataTransfer: dt, clientX: x, clientY: y })
  const list = app.getByRole('list', { name: 'Tokens on this scene' })
  await expect(list).toContainText('Wyvern')
  await list.getByRole('button', { name: /Wyvern/ }).first().click()
  await expect(app.getByLabel('Maximum hit points')).toHaveValue('110')
  await app.getByRole('button', { name: 'Keep as the page\'s token' }).click()
  await expect(app.getByRole('status').filter({ hasText: 'Kept as the default token' })).toBeVisible()
  await app.locator('.tt-canvas canvas').click({ position: { x: 5, y: 5 } })
  // a second drop is numbered after the first
  await app.locator('.tt-canvas').dispatchEvent('drop', { dataTransfer: dt, clientX: x + 80, clientY: y })
  await expect(list).toContainText('Wyvern 2')
})

test('the grid can start somewhere else than the corner of the map', { tag: '@feature:table.grid-align' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Old map')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene' }).click()
  const gx = app.getByLabel('Grid starts at x')
  await gx.fill('17')
  await gx.blur()
  await app.waitForTimeout(400)
  await app.reload()
  await openTable(app)
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene' }).click()
  await expect(app.getByLabel('Grid starts at x')).toHaveValue('17')
  await expect(app.locator('.tt-rail').getByRole('button', { name: 'Line up the grid' })).toBeVisible()
})

test('a drawing clicked with the Select tool can be changed in the side panel', { tag: '@feature:table.edit-drawings' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Sketch')
  const { x, y } = await mapMiddle(app)
  await app.getByRole('button', { name: 'Draw', exact: true }).click()
  await app.getByRole('group', { name: 'Tool options' }).getByRole('button', { name: 'Box' }).click()
  await dragOn(app, { x: x - 150, y: y - 120 }, { x: x - 40, y: y - 40 })
  await app.getByRole('button', { name: 'Select' }).click()
  await app.mouse.click(x - 150, y - 80)
  const panel = app.getByRole('group', { name: 'Change the drawing' })
  await expect(panel).toBeVisible()
  await panel.getByLabel('Colour #66bb6a').click()
  await expect(panel.getByLabel('Colour #66bb6a')).toHaveClass(/on/)
  await panel.getByLabel('Filled').check()
  await expect(panel.getByLabel('Filled')).toBeChecked()
})

test('players see how hurt a creature looks when its hit points are hidden', { tag: '@feature:table.health-words' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Pit')
  await makeToken(app, 'Ghoul')
  await app.getByLabel('Maximum hit points').fill('30')
  await app.getByLabel('Maximum hit points').press('Enter')
  await expect(app.getByLabel('Maximum hit points')).toHaveValue('30')
  await app.getByLabel('Hit points', { exact: true }).fill('10')
  await app.getByLabel('Hit points', { exact: true }).press('Enter')
  await expect(app.getByLabel('Hit points', { exact: true })).toHaveValue('10')
  await app.getByLabel('Hide hit points from other players').check()
  await app.locator('.tt-tabs').getByRole('button', { name: 'Table', exact: true }).click()
  await app.getByLabel(/Players see how hurt a creature looks/).check()
  await expect(app.getByLabel(/Players see how hurt a creature looks/)).toBeChecked()

  const { page: player } = await as('editor', world.id)
  await player.goto('/')
  await openTable(player)
  await player.getByRole('list', { name: 'Tokens on this scene' }).getByRole('button', { name: 'Ghoul' }).click()
  await expect(player.locator('.tt-health')).toContainText('bloodied')
  await expect(player.getByLabel('Hit points', { exact: true })).toHaveCount(0)
})

test('an assistant GM runs the table but not its rules', { tag: '@feature:table.assistant-gm' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Keep')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Table', exact: true }).click()
  // the second e2e-editor box is the one under Assistant GMs
  const box = app.getByLabel('e2e-editor').nth(1)
  await box.click()
  await expect(box).toBeChecked()

  const { page: helper } = await as('editor', world.id)
  await helper.goto('/')
  await openTable(helper)
  await expect(helper.locator('.tt-rail').getByRole('button', { name: 'Undo' })).toBeVisible()
  await makeToken(helper, 'Guard')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Token' }).click()
  await expect(app.getByRole('list', { name: 'Tokens on this scene' })).toContainText('Guard')
  await helper.locator('.tt-tabs').getByRole('button', { name: 'Table', exact: true }).click()
  await expect(helper.getByText('Assistant GMs')).toHaveCount(0)
  await expect(helper.getByLabel(/Players move their own tokens/)).toHaveCount(0)
})

test('dice with rerolls and successes, a blind roll and taking a message back', { tag: '@feature:table.chat-extras' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openTable(app)
  const { page: player } = await as('editor', world.id)
  await player.goto('/')
  await openTable(player)
  for (const p of [app, player]) await p.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  const say = async (p: import('@playwright/test').Page, text: string) => { await p.getByLabel('Chat message').fill(text); await p.getByLabel('Chat message').press('Enter') }

  await say(app, '/roll 8d10>=7 hunt')
  await expect(player.getByRole('list', { name: 'Chat' })).toContainText('hunt')
  await say(app, '/roll 2d6r1 axe')
  await expect(player.getByRole('list', { name: 'Chat' })).toContainText('axe')

  await say(player, '/br 1d20 sneak')
  await expect(app.getByRole('list', { name: 'Chat' }).locator('li', { hasText: 'sneak' }).locator('.tt-total')).toBeVisible()
  await expect(player.getByRole('list', { name: 'Chat' }).locator('li', { hasText: 'rolls blind' })).toBeVisible()
  await expect(player.getByRole('list', { name: 'Chat' }).locator('li', { hasText: 'rolls blind' }).locator('.tt-total')).toHaveCount(0)

  await say(player, 'oops wrong window')
  const line = player.getByRole('list', { name: 'Chat' }).locator('li', { hasText: 'oops wrong window' })
  await line.getByRole('button', { name: 'Take this message back' }).click()
  await player.getByRole('dialog').getByRole('button', { name: 'Remove' }).click()
  await expect(app.getByRole('list', { name: 'Chat' })).not.toContainText('oops wrong window')
})

test('resting the mouse on a token shows its card, which closes when the mouse moves off', { tag: '@feature:table.hover-card' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Bridge')
  await makeToken(app, 'Troll')
  await app.getByLabel('Maximum hit points').fill('40')
  await app.getByLabel('Maximum hit points').press('Enter')
  await expect(app.getByLabel('Maximum hit points')).toHaveValue('40')
  await app.getByLabel('Hit points', { exact: true }).fill('40')
  await app.getByLabel('Hit points', { exact: true }).press('Enter')
  await expect(app.getByLabel('Hit points', { exact: true })).toHaveValue('40')
  await app.locator('.tt-canvas canvas').click({ position: { x: 5, y: 5 } })
  const { x, y } = await firstTokenAt(app)
  await app.mouse.move(x - 2, y - 2)
  await app.mouse.move(x, y, { steps: 3 })
  const card = app.getByRole('tooltip')
  await expect(card).toContainText('Troll')
  await expect(card).toContainText('40 of 40')
  await app.mouse.move(x + 300, y + 200, { steps: 3 })
  await expect(card).toHaveCount(0)
})

test('a creature at 0 hit points fades, lies under the others and leaves the fight when the table says so', { tag: '@feature:table.downed' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Ambush')
  await makeToken(app, 'Bandit')
  await app.getByLabel('Maximum hit points').fill('10')
  await app.getByLabel('Maximum hit points').press('Enter')
  await expect(app.getByLabel('Maximum hit points')).toHaveValue('10')
  await app.getByLabel('Hit points', { exact: true }).fill('10')
  await app.getByLabel('Hit points', { exact: true }).press('Enter')
  await expect(app.getByLabel('Hit points', { exact: true })).toHaveValue('10')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Table', exact: true }).click()
  await expect(app.getByLabel('A token at 0 hit points fades')).toBeChecked()
  await expect(app.getByLabel('A token at 0 hit points lies under the others')).toBeChecked()
  await app.getByLabel('A creature nobody plays leaves the fight at 0 hit points').click()
  await expect(app.getByLabel('A creature nobody plays leaves the fight at 0 hit points')).toBeChecked()
  const { x, y } = await firstTokenAt(app)
  await app.mouse.click(x, y, { button: 'right' })
  await app.getByRole('menu', { name: 'Bandit: actions' }).getByRole('menuitem', { name: 'Add to the fight' }).click()
  // the menu left the bandit selected
  await app.locator('.tt-tabs').getByRole('button', { name: 'Token', exact: true }).click()
  await app.getByLabel('Amount of damage or healing').fill('12')
  await app.getByRole('button', { name: 'Damage', exact: true }).click()
  await expect(app.getByLabel('Hit points', { exact: true })).toHaveValue('0')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Combat', exact: true }).click()
  await expect(app.getByRole('list', { name: 'Order of play' }).getByRole('button', { name: 'Back in the fight' })).toBeVisible()
})

test('damage rises off a token as a number that fades away', { tag: '@feature:table.token-feel' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Pit fight')
  await makeToken(app, 'Gladiator')
  await app.getByLabel('Maximum hit points').fill('20')
  await app.getByLabel('Maximum hit points').press('Enter')
  await expect(app.getByLabel('Maximum hit points')).toHaveValue('20')
  await app.getByLabel('Hit points', { exact: true }).fill('20')
  await app.getByLabel('Hit points', { exact: true }).press('Enter')
  await expect(app.getByLabel('Hit points', { exact: true })).toHaveValue('20')
  const { x, y } = await firstTokenAt(app)
  // the patch of map just above the token, where the number rises (the bar under it changes too, so it is left out)
  const above = { x: x - 40, y: y - 70, width: 80, height: 45 }
  await app.waitForTimeout(800)
  const before = await app.screenshot({ clip: above })
  await app.getByLabel('Amount of damage or healing').fill('7')
  await app.getByRole('button', { name: 'Damage', exact: true }).click()
  await expect(async () => { expect((await app.screenshot({ clip: above })).equals(before)).toBe(false) }).toPass({ timeout: 1500, intervals: [50] })
  // and it is gone again a moment later
  await expect(async () => { expect((await app.screenshot({ clip: above })).equals(before)).toBe(true) }).toPass({ timeout: 4000 })
})

test('the GM shows a room in one click, a shape or a brush stroke through the fog, and takes each back', { tag: '@feature:table.fog-shapes' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  const errors: string[] = []
  app.on('pageerror', (e) => errors.push(e.message))
  await openTable(app)
  await makeScene(app, 'Cellars')
  await makeToken(app, 'Rat')
  const rat = await firstTokenAt(app)
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene' }).click()
  await app.getByLabel(/Fog of war/).click()
  await expect(app.getByLabel(/Fog of war/)).toBeChecked()
  // a closed room round the rat
  await app.getByRole('button', { name: 'Draw walls' }).click()
  for (const [dx, dy] of [[-90, -90], [90, -90], [90, 90], [-90, 90], [-90, -90]]) await app.mouse.click(rat.x + dx, rat.y + dy)
  await app.mouse.dblclick(rat.x - 90, rat.y - 90)
  await app.keyboard.press('Escape')

  const { page: player } = await as('editor', world.id)
  await player.goto('/')
  await openTable(player)
  // a player with no token there is told of no token at all until the rat is in a shown area
  const seen = player.getByRole('list', { name: 'Tokens on this scene' }).getByRole('button', { name: /Rat/ })
  await player.waitForTimeout(800)
  await expect(seen).toHaveCount(0)

  const opts = app.getByRole('group', { name: 'How to mark the area' })
  const show = async () => { await app.getByRole('button', { name: 'Show an area' }).click() }
  const hide = async () => {
    await app.getByRole('button', { name: 'Hide a shown area' }).click()
    await app.mouse.click(rat.x, rat.y)
    await expect(seen).toHaveCount(0)
  }

  // the room: one click inside it
  await show()
  await opts.getByRole('button', { name: 'Room' }).click()
  await app.mouse.click(rat.x + 40, rat.y + 30)
  await expect(seen).toHaveCount(1)
  await hide()

  // outside the walls nothing closes the room in: the GM is told so
  await show()
  await opts.getByRole('button', { name: 'Room' }).click()
  await app.mouse.click(rat.x + 160, rat.y + 160)
  await expect(app.getByRole('dialog')).toContainText('The walls do not close this room in')
  await app.getByRole('dialog').getByRole('button', { name: 'OK' }).click()

  // a shape clicked out corner by corner, closed with Enter
  await opts.getByRole('button', { name: 'Shape' }).click()
  for (const [dx, dy] of [[-40, -40], [50, -30], [0, 50]]) await app.mouse.click(rat.x + dx, rat.y + dy)
  await app.keyboard.press('Enter')
  await expect(seen).toHaveCount(1)
  await hide()

  // a stroke of the brush over the rat
  await show()
  await opts.getByRole('button', { name: 'Brush' }).click()
  await app.mouse.move(rat.x - 60, rat.y)
  await app.mouse.down()
  await app.mouse.move(rat.x, rat.y + 2, { steps: 6 })
  await app.mouse.move(rat.x + 60, rat.y, { steps: 6 })
  await app.mouse.up()
  await expect(seen).toHaveCount(1)
  await hide()

  // putting the fog back, and forgetting one player's map, go through without a fuss
  await app.getByRole('button', { name: 'Put the fog back' }).click()
  await app.getByRole('group', { name: 'How to mark the area' }).getByRole('button', { name: 'Rectangle' }).click()
  await app.mouse.move(rat.x - 50, rat.y - 50)
  await app.mouse.down()
  await app.mouse.move(rat.x + 50, rat.y + 50, { steps: 5 })
  await app.mouse.up()
  await app.keyboard.press('Escape')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene' }).click()
  await app.getByTitle('Whose explored map to forget').click()
  await app.getByRole('option', { name: 'e2e-editor' }).click()
  await app.getByRole('button', { name: 'Forget what they explored' }).click()
  await expect(app.getByRole('alert')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('a spell area is given to a token to move with it, centred on it when it is a burst', { tag: '@feature:table.area-carried' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Chapel')
  await makeToken(app, 'Cleric')
  const at = await firstTokenAt(app)
  await app.getByRole('button', { name: 'Draw', exact: true }).click()
  await app.getByRole('group', { name: 'Tool options' }).getByRole('button', { name: 'Burst', exact: true }).click()
  await app.mouse.move(at.x + 220, at.y)
  await app.mouse.down()
  await app.mouse.move(at.x + 300, at.y, { steps: 5 })
  await app.mouse.up()
  await app.getByRole('button', { name: 'Select' }).click()
  await app.mouse.click(at.x + 220, at.y)
  const panel = app.getByRole('group', { name: 'Change the drawing' })
  await expect(panel).toBeVisible()
  await panel.getByTitle('The token this area moves with').click()
  await app.getByRole('option', { name: 'Cleric' }).click()
  await expect(panel.getByTitle('The token this area moves with')).toContainText('Cleric')
  // centred on the cleric now: where it was drawn, there is nothing to pick any more
  await app.keyboard.press('Escape')
  await app.getByRole('button', { name: 'Select' }).click()
  await app.mouse.click(at.x + 220, at.y)
  await expect(panel).toHaveCount(0)
})

test('a region is clicked out on the map, is difficult terrain, and does several things when a token comes in or goes out', { tag: '@feature:table.regions' }, async ({ app }) => {
  const errors: string[] = []
  app.on('pageerror', (e) => errors.push(e.message))
  await openTable(app)
  await makeScene(app, 'Marsh')
  const box = (await app.locator('.tt-canvas canvas').boundingBox())!
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await app.getByRole('button', { name: 'New region' }).click()
  await app.getByLabel('Region name').fill('Bog')
  await app.getByRole('button', { name: 'Draw the outline on the map' }).click()
  for (const [dx, dy] of [[-80, -60], [80, -60], [60, 70], [-70, 60]]) await app.mouse.click(cx + dx, cy + dy)
  await app.keyboard.press('Enter')
  const regions = app.getByRole('region', { name: 'Regions' })
  await expect(regions).toContainText('An outline with 4 corners')
  await regions.getByLabel(/Difficult terrain/).check()
  // a token that comes in is hurt; one that goes out is told about it
  await expect(async () => {
    await regions.getByTitle('Then 1').click()
    await app.getByRole('option', { name: 'Hurt the token' }).click({ timeout: 1500 })
    await expect(regions.getByLabel('Damage')).toBeVisible({ timeout: 1500 })
  }).toPass()
  await regions.getByLabel('Damage').fill('1d6 acid')
  await regions.getByRole('button', { name: 'Something else that happens' }).click()
  await expect(async () => {
    await regions.getByTitle('When 2').click()
    await app.getByRole('option', { name: 'A player token goes out' }).click({ timeout: 1500 })
    await expect(regions.getByTitle('When 2')).toContainText('goes out', { timeout: 1500 })
  }).toPass()
  await regions.getByLabel('What is said').fill('{name} shakes off the mud.')
  await regions.getByRole('button', { name: 'Save region' }).click()
  const list = regions.getByRole('list', { name: 'Region list' })
  await expect(list).toContainText('Bog')
  await expect(list).toContainText('deals 1d6 acid')
  await expect(list).toContainText('a player token goes out: says')
  await expect(list).toContainText('difficult terrain')
  // and it can be changed again: the outline is kept
  await regions.getByRole('button', { name: 'Edit Bog' }).click()
  await expect(regions).toContainText('An outline with 4 corners')
  await regions.getByLabel(/No weather/).check()
  await regions.getByRole('button', { name: 'Save region' }).click()
  await expect(list).toContainText('no weather')
  // with rain over the scene, none falls inside the bog, and it still falls beside it
  await expect(async () => {
    await app.getByTitle('Weather over the scene').click()
    await app.getByRole('option', { name: 'Rain' }).click({ timeout: 1500 })
    await expect(app.getByTitle('Weather over the scene')).toContainText('Rain', { timeout: 1500 })
  }).toPass()
  const inside = { x: cx - 45, y: cy - 35, width: 90, height: 70 }, beside = { x: cx + 120, y: cy - 120, width: 200, height: 240 }
  await app.waitForTimeout(500)
  const [a1, b1] = [await app.screenshot({ clip: inside }), await app.screenshot({ clip: beside })]
  await app.waitForTimeout(300)
  const [a2, b2] = [await app.screenshot({ clip: inside }), await app.screenshot({ clip: beside })]
  expect(a1.equals(a2)).toBe(true)
  expect(b1.equals(b2)).toBe(false)
  expect(errors).toEqual([])
})

test('the GM sees every scene as a card, drags them into order and sees who is on which', { tag: '@feature:table.scene-strip' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Gate')
  await app.locator('.tt-bar').getByRole('button', { name: 'Scene cards' }).click()
  const strip = app.getByRole('list', { name: 'Scenes' })
  for (const [i, n] of ['Hall', 'Vault'].entries()) {
    await app.locator('.tt-bar').getByRole('button', { name: 'New scene' }).click()
    await app.getByPlaceholder('The crypt under the chapel').fill(n)
    await app.getByRole('button', { name: 'Create' }).click()
    await expect(strip.getByRole('listitem')).toHaveCount(i + 2)
  }
  await expect(strip.getByRole('listitem').first()).toContainText('Gate')
  // the vault dragged onto the gate goes before it
  await strip.getByRole('listitem').filter({ hasText: 'Vault' }).dragTo(strip.getByRole('listitem').filter({ hasText: 'Gate' }))
  await expect(strip.getByRole('listitem').first()).toContainText('Vault')
  await expect(strip.getByRole('listitem').nth(1)).toContainText('Gate')
  // the order is kept on the server
  await app.reload()
  await openTable(app)
  await expect(app.getByRole('list', { name: 'Scenes' }).getByRole('listitem').first()).toContainText('Vault')
  // a card is clicked to look at its scene; the players are brought there from it
  await app.getByRole('button', { name: 'Look at Hall' }).click()
  await expect(app.locator('.tt-bar')).toContainText('Hall')
  await app.getByRole('button', { name: 'Move the players to Hall' }).click()
  await expect(app.getByRole('list', { name: 'Scenes' }).getByRole('listitem').filter({ hasText: 'Hall' })).toContainText('Players')
  const { page: player } = await as('editor', world.id)
  await player.goto('/')
  await openTable(player)
  await expect(player.locator('.tt-bar')).toContainText('Hall')
  await expect(app.getByRole('list', { name: 'Scenes' }).getByRole('listitem').filter({ hasText: 'Hall' }).getByLabel(/On this scene: /)).toBeVisible()
  // players have no strip
  await expect(player.getByRole('button', { name: 'Scene cards' })).toHaveCount(0)
})

test('the chat loads older messages, finds words, shows rolls or talk apart, and links pages by title', { tag: '@feature:table.chat-history' }, async ({ app, makePage }) => {
  const title = unique('The drowned bell')
  await makePage(title)
  await app.reload()
  await openTable(app)
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  const box = app.getByLabel('Chat message')
  for (let i = 1; i <= 104; i++) { await box.fill(`line ${i}`); await box.press('Enter') }
  await box.fill('/roll 1d20 for the gate')
  await box.press('Enter')
  await box.fill(`/ooc pizza is here`)
  await box.press('Enter')
  await box.fill(`We ring {{${title}}} at dawn`)
  await box.press('Enter')
  const chat = app.getByRole('list', { name: 'Chat' })
  await expect(chat).toContainText('at dawn')
  // after a reload only the latest hundred come; the rest are loaded on asking
  await app.reload()
  await openTable(app)
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await expect(chat).toContainText('at dawn')
  await expect(chat.getByText('line 3', { exact: true })).toHaveCount(0)
  await chat.getByRole('button', { name: 'Load older messages' }).click()
  await expect(chat.getByText('line 3', { exact: true })).toHaveCount(1)
  await expect(chat.getByRole('button', { name: 'Load older messages' })).toHaveCount(0)
  // tabs
  const tabs = app.getByRole('group', { name: 'Which messages' })
  await tabs.getByRole('button', { name: 'Rolls' }).click()
  await expect(chat).toContainText('for the gate')
  await expect(chat).not.toContainText('line 50')
  await tabs.getByRole('button', { name: 'Out of character' }).click()
  await expect(chat).toContainText('pizza')
  await expect(chat).not.toContainText('for the gate')
  await tabs.getByRole('button', { name: 'All' }).click()
  // search
  await app.getByLabel('Search the chat').fill('line 7')
  await app.getByLabel('Search the chat').press('Enter')
  await expect(chat).toContainText('Messages with “line 7”')
  await expect(chat.getByText('line 70', { exact: true })).toBeVisible()
  await expect(chat).not.toContainText('line 50')
  await app.getByRole('button', { name: 'Back to the chat' }).click()
  await expect(chat).toContainText('line 50')
  // a page named in double braces is a link to it
  await chat.getByRole('link', { name: title }).click()
  await expect(app.getByRole('navigation', { name: 'Where this page is' })).toContainText(title)
})

test('a creature of the Library is found from the table and put on the map, as a page of the world', { tag: '@feature:table.library-drop' }, async ({ app, api }) => {
  const lib = await api.json<{ id: string }>('post', '/api/library/collections', { name: unique('Marsh beasts') })
  const name = unique('Fen lurker')
  const sheet = {
    v: 1, ruleset: '5e', name, size: 'Medium', type: 'monstrosity', alignment: 'unaligned',
    abilities: { str: 14, dex: 12, con: 14, int: 3, wis: 10, cha: 5 }, ac: { value: 13, note: '' }, hp: { max: 22, formula: '4d8 + 4' },
    speed: { walk: 30 }, saves: {}, skills: {}, senses: {}, vulnerabilities: '', resistances: '', immunities: '', conditionImmunities: '', languages: '', cr: 1, xp: 200,
    features: { traits: [], actions: [{ name: 'Bite', text: 'Melee Weapon Attack: +4 to hit.' }], bonus: [], reactions: [], legendary: [] },
  }
  await api.json('put', `/api/library/collections/${lib.id}/entries`, { entry: { category: 'creature', name, sheet } })
  try {
    await app.reload()
    await openTable(app)
    await makeScene(app, 'Fen')
    await app.getByLabel('Find a creature in the Library').fill(name.split(' ').slice(0, 2).join(' '))
    const hits = app.getByRole('list', { name: 'Creatures from the Library' })
    const key = await hits.getByRole('listitem').first().evaluate((li) => li.getAttribute('data-key'))
    expect(key).toBeTruthy()
    await hits.getByRole('button', { name: new RegExp(name) }).click()
    const tokens = app.getByRole('list', { name: 'Tokens on this scene' })
    await expect(tokens).toContainText(name)
    // the token carries the creature's numbers, from the page it was made of
    await tokens.getByRole('button', { name: new RegExp(name) }).first().click()
    await expect(app.getByRole('button', { name: 'Open page' })).toBeVisible()
    await app.locator('.tt-canvas canvas').click({ position: { x: 5, y: 5 } })
    // dropped on the map, the second one uses the same page
    const dt = await app.evaluateHandle((k) => { const d = new DataTransfer(); d.setData('library', k!); return d }, key)
    const c = (await app.locator('.tt-canvas').boundingBox())!
    await app.locator('.tt-canvas').dispatchEvent('drop', { dataTransfer: dt, clientX: c.x + c.width / 2, clientY: c.y + c.height / 2 })
    await expect(tokens.getByRole('button', { name: new RegExp(name) })).toHaveCount(2)
    // one page for both: the sidebar lists it once
    await expect(app.locator('.sidebar, nav').getByText(name, { exact: true })).toHaveCount(1)
  } finally {
    await api.json('delete', `/api/library/collections/${lib.id}`)
  }
})

test('macros sit in a hotbar on the map and the number keys run them', { tag: '@feature:table.hotbar' }, async ({ app, api, world }) => {
  await api.json('post', `/api/workspaces/${world.id}/macros`, { name: 'Torch', text: '/me lights a torch', shared: false })
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Cellar')
  const bar = app.getByRole('toolbar', { name: 'Hotbar' })
  await bar.getByRole('button', { name: 'Put a macro in slot 2' }).click()
  await app.getByRole('menu', { name: 'Macros for slot 2' }).getByRole('menuitem', { name: 'Torch' }).click()
  await expect(bar.getByRole('button', { name: 'Run Torch' })).toBeVisible()
  await app.locator('.tt-canvas canvas').click({ position: { x: 5, y: 5 } })
  await app.keyboard.press('2')
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await expect(app.getByRole('list', { name: 'Chat' })).toContainText('lights a torch')
  // it stays after a reload, and is taken off again
  await app.reload()
  await openTable(app)
  await expect(app.getByRole('toolbar', { name: 'Hotbar' }).getByRole('button', { name: 'Run Torch' })).toBeVisible()
  await app.getByRole('button', { name: 'Take Torch off the hotbar' }).click()
  await expect(app.getByRole('toolbar', { name: 'Hotbar' }).getByRole('button', { name: 'Run Torch' })).toHaveCount(0)
})

test('a sound of the board is heard once by everyone, tracks have their own loudness and fade in and out', { tag: '@feature:table.sound-board' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Storm')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Tables and decks' }).click()
  await app.getByRole('button', { name: 'Add a stream' }).click()
  await app.getByRole('dialog').getByRole('textbox').fill('https://example.com/thunder.ogg')
  await app.getByRole('dialog').locator('button[type=submit]').click()
  await app.getByRole('dialog').getByRole('textbox').fill('Thunder')
  await app.getByRole('dialog').locator('button[type=submit]').click()
  await expect(app.getByRole('list', { name: 'Tracks' })).toContainText('Thunder')
  await app.getByRole('button', { name: 'Thunder on the sound board' }).click()
  const board = app.getByRole('region', { name: 'Sound board' })
  await expect(board.getByRole('button', { name: /Thunder/ })).toBeVisible()
  // a sound of the board is not played as a track
  await expect(app.getByRole('button', { name: 'Play Thunder' })).toHaveCount(0)
  const { page: player } = await as('editor', world.id)
  await player.route('https://example.com/thunder.ogg', (r) => r.fulfill({ status: 200, contentType: 'audio/ogg', body: '' }))
  await player.goto('/')
  await openTable(player)
  // the player has no board, and the board sound is not in the player's list
  await player.locator('.tt-tabs').getByRole('button', { name: 'Tables and decks' }).click()
  await expect(player.getByRole('region', { name: 'Sound board' })).toHaveCount(0)
  const heard = player.waitForRequest(/thunder\.ogg/)
  await board.getByRole('button', { name: /Thunder/ }).click()
  await heard
  // the fade is kept, and the loudness of a track is set for everyone
  await expect(async () => {
    await app.getByRole('combobox').filter({ hasText: /seconds|None/ }).click()
    await app.getByRole('option', { name: '5 seconds' }).click({ timeout: 1500 })
  }).toPass()
  await app.reload()
  await openTable(app)
  await app.locator('.tt-tabs').getByRole('button', { name: 'Tables and decks' }).click()
  await expect(app.getByRole('combobox').filter({ hasText: '5 seconds' })).toBeVisible()
  await expect(app.getByLabel('Volume of Thunder')).toHaveValue('100')
})

test('a panel opens in a window of its own and goes back when the window closes', { tag: '@feature:table.popout' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Watchtower')
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  const [win] = await Promise.all([app.waitForEvent('popup'), app.getByRole('button', { name: 'Open Chat and dice in its own window' }).click()])
  await expect(app.getByText('This panel is open in a window of its own.')).toBeVisible()
  // the window is the same table, live: what is said there reaches the chat
  await win.getByLabel('Chat message').fill('from the second screen')
  await win.getByLabel('Chat message').press('Enter')
  await expect(win.getByRole('list', { name: 'Chat' })).toContainText('from the second screen')
  // the page's looks come along
  expect(await win.evaluate(() => getComputedStyle(document.querySelector('.popout')!).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)')
  await win.close()
  await expect(app.getByRole('list', { name: 'Chat' })).toContainText('from the second screen')
  await expect(app.getByText('This panel is open in a window of its own.')).toHaveCount(0)
})

test('the order of play is dragged into shape, the surprised lose a turn, an action is readied and a timer counts the turn', { tag: '@feature:table.combat-extras' }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Ambush')
  for (const n of ['Scout', 'Bandit', 'Hawk']) await makeToken(app, n)
  await app.locator('.tt-canvas canvas').click({ position: { x: 5, y: 5 } })
  await app.locator('.tt-tabs').getByRole('button', { name: 'Combat', exact: true }).click()
  await app.getByRole('button', { name: /Add all/ }).click()
  const order = app.getByRole('list', { name: 'Order of play' })
  await expect(order.getByRole('listitem')).toHaveCount(3)
  for (const [n, v] of [['Scout', '16'], ['Bandit', '12'], ['Hawk', '7']]) { await app.getByLabel(`Initiative of ${n}`).fill(v); await app.getByLabel(`Initiative of ${n}`).press('Enter') }
  await expect(order.getByRole('listitem').first()).toContainText('Scout')
  await expect(order.getByRole('listitem').last()).toContainText('Hawk')
  // the hawk is dragged to the top
  await order.getByRole('listitem').filter({ hasText: 'Hawk' }).dragTo(order.getByRole('listitem').filter({ hasText: 'Scout' }))
  await expect(order.getByRole('listitem').first()).toContainText('Hawk')
  await expect(app.getByLabel('Initiative of Hawk')).toHaveValue('16')
  // the hawk is caught unawares and loses its first turn
  await app.getByRole('button', { name: 'Hawk is surprised' }).click()
  await expect(order.getByRole('listitem').filter({ hasText: 'Hawk' })).toContainText('surprised')
  // a timer of a minute a turn
  await app.locator('.tt-tabs').getByRole('button', { name: 'Table', exact: true }).click()
  await expect(async () => {
    await app.getByRole('combobox').filter({ hasText: 'None' }).first().click()
    await app.getByRole('option', { name: '1 minute', exact: true }).click({ timeout: 1500 })
  }).toPass()
  await app.locator('.tt-tabs').getByRole('button', { name: 'Combat', exact: true }).click()
  await app.getByRole('button', { name: 'Start combat' }).click()
  await expect(order.locator('[aria-current=step]')).toContainText('Scout')
  await expect(app.locator('.tt-canvas').getByRole('timer')).toContainText(/Scout: 0:(5\d|60)|1:00/)
  // the scout readies an action, then uses it
  await app.getByRole('button', { name: 'Scout readies an action' }).click()
  await app.getByRole('dialog').getByRole('textbox').fill('When the bandit moves, I shoot')
  await app.getByRole('dialog').locator('button[type=submit]').click()
  await expect(order.getByRole('listitem').filter({ hasText: 'Scout' })).toContainText('Ready: When the bandit moves')
  await app.getByRole('button', { name: 'Scout uses the readied action' }).click()
  await expect(order.getByRole('listitem').filter({ hasText: 'Scout' })).not.toContainText('Ready:')
  await expect(app.getByRole('button', { name: 'Reaction of Scout, spent' })).toBeVisible()
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await expect(app.getByRole('list', { name: 'Chat' })).toContainText('surprised and loses this turn')
  await expect(app.getByRole('list', { name: 'Chat' })).toContainText('uses the readied action')
})

test('walls are picked in a box and changed together, cut and joined, and a lamp follows the hour', { tag: ['@feature:table.walls-pick', '@feature:table.light-switch'] }, async ({ app }) => {
  await openTable(app)
  await makeScene(app, 'Gatehouse')
  const canvas = app.locator('.tt-canvas canvas')
  const box = (await canvas.boundingBox())!
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2
  await app.getByRole('button', { name: 'Draw walls' }).click()
  const shapes = app.getByRole('group', { name: 'Shape of wall drawing' })
  await shapes.getByRole('button', { name: 'Rectangle' }).click()
  await app.mouse.move(cx - 120, cy - 80)
  await app.mouse.down()
  await app.mouse.move(cx + 120, cy + 80, { steps: 6 })
  await app.mouse.up()
  await app.waitForTimeout(300)

  // a box around everything picks all four walls; their height is set at once
  await shapes.getByRole('button', { name: 'Select' }).click()
  await app.mouse.move(cx - 200, cy - 150)
  await app.mouse.down()
  await app.mouse.move(cx + 200, cy + 150, { steps: 6 })
  await app.mouse.up()
  await expect(app.getByText('4 walls')).toBeVisible()
  await app.getByLabel('Height of the picked walls').fill('10')
  await app.getByLabel('Height of the picked walls').press('Enter')
  await expect(app.getByLabel('Height of the picked walls')).toHaveValue('10')

  // one wall, clicked, is cut in two; the two halves are joined again
  await app.mouse.click(cx - 40, cy - 80)
  await expect(app.getByText('1 wall', { exact: true })).toBeVisible()
  await app.getByRole('button', { name: 'Split' }).click()
  await app.mouse.move(cx - 200, cy - 150)
  await app.mouse.down()
  await app.mouse.move(cx + 200, cy + 150, { steps: 6 })
  await app.mouse.up()
  await expect(app.getByText('5 walls')).toBeVisible()
  await expect(app.getByLabel('Height of the picked walls')).toHaveValue('10')
  await app.mouse.click(box.x + 5, box.y + 5)
  await app.mouse.click(cx - 100, cy - 80)
  await app.keyboard.down('Shift')
  await app.mouse.click(cx + 100, cy - 80)
  await app.keyboard.up('Shift')
  await expect(app.getByText('2 walls')).toBeVisible()
  await app.getByRole('button', { name: 'Join' }).click()
  await app.mouse.move(cx - 200, cy - 150)
  await app.mouse.down()
  await app.mouse.move(cx + 200, cy + 150, { steps: 6 })
  await app.mouse.up()
  await expect(app.getByText('4 walls')).toBeVisible()
  await app.getByRole('button', { name: 'Draw walls' }).click()

  // a lamp lit from dusk to dawn goes out at noon and lights at night
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await app.getByLabel(/^Lighting:/).click()
  await app.getByRole('button', { name: 'Place a light' }).first().click()
  await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } })
  const tokenTab = app.locator('.tt-tabs').getByRole('button', { name: 'Token', exact: true })
  const lights = app.getByRole('group', { name: 'Lights on this scene' })
  await expect(lights).toContainText('Torch')
  await lights.getByRole('button', { name: /Torch/ }).first().click()
  await tokenTab.click()
  await app.getByTitle('What lights it and puts it out').click()
  await app.getByRole('option', { name: 'The hour of the day' }).click()
  await expect(app.getByText('The light follows the time of day')).toBeVisible()
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await app.getByLabel('Hour of the day').fill('12')
  await tokenTab.click()
  await expect(app.getByRole('button', { name: 'Light it' })).toBeVisible()
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await app.getByLabel('Hour of the day').fill('21')
  await tokenTab.click()
  await expect(app.getByRole('button', { name: 'Put it out' })).toBeVisible()
})

test('an attack shows how far the target is and its cover from the walls, rolls at long range with disadvantage and asks before one out of range', { tag: '@feature:table.cover-range' }, async ({ app, makePage }) => {
  const sheet = {
    v: 1, ruleset: '5e', name: 'Scout', size: 'Medium', type: 'humanoid', alignment: '',
    abilities: { str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 10 }, ac: { value: 13, note: '' }, hp: { max: 11, formula: '' },
    speed: { walk: 30 }, saves: {}, skills: {}, senses: {}, vulnerabilities: '', resistances: '', immunities: '', conditionImmunities: '', languages: '',
    features: { traits: [], actions: [
      { name: 'Dagger', text: 'Melee Weapon Attack: +60 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) piercing damage.' },
      { name: 'Shortbow', text: 'Ranged Weapon Attack: +60 to hit, range 20/40 ft., one target. Hit: 5 (1d6 + 2) piercing damage.' },
    ], bonus: [], reactions: [], legendary: [] },
  }
  await makePage('Scout', { props: { type: 'monster', sheet } })
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Butts')
  await makeToken(app, 'Straw man')
  await app.getByLabel('Armor class').fill('10')
  await app.getByLabel('Armor class').press('Enter')
  await makeToken(app, 'Scout 1')
  await app.getByRole('button', { name: 'Link a page' }).click()
  await app.getByPlaceholder('Find a monster or character…').fill('Scout')
  await app.getByPlaceholder('Find a monster or character…').press('Enter')
  await expect(app.locator('.tt-sheet')).toContainText('Medium humanoid')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Table', exact: true }).click()
  await app.getByLabel('Attacks and saves rolled against targets, with the damage applied').click()
  await app.locator('.tt-tabs').getByRole('button', { name: 'Token', exact: true }).click()
  await expect(async () => {
    await app.getByTitle('Target of attacks').click()
    await expect(app.getByRole('option', { name: 'Straw man' })).toBeVisible({ timeout: 1500 })
  }).toPass()
  await app.getByRole('option', { name: 'Straw man' }).click()
  const away = app.getByLabel('Distance to the target')
  await expect(away).toContainText('ft away')
  // walk the scout away until the target is 30 ft off: past the bow's normal range, inside its long range
  const feet = async () => Number((await away.innerText()).split(' ')[0])
  const start = await feet()
  for (let i = 0; i < 12 && (await feet()) < 30; i++) {
    await app.keyboard.press((await feet()) >= start ? 'ArrowRight' : 'ArrowLeft')
    await app.waitForTimeout(150)
  }
  await expect.poll(feet).toBeGreaterThanOrEqual(25)
  await expect.poll(feet).toBeLessThanOrEqual(40)
  const sheetCard = app.locator('.tt-sheet')
  await sheetCard.getByText('Shortbow').click()
  await expect(app.getByRole('button', { name: 'Use Shortbow on the target' })).toHaveText('Roll on target, long range')
  await sheetCard.getByText('Dagger').click()
  await expect(app.getByRole('button', { name: 'Use Dagger on the target' })).toHaveText('Roll on target, out of range')
  await app.getByRole('button', { name: 'Use Dagger on the target' }).click()
  await expect(app.getByRole('dialog')).toContainText('beyond the reach of Dagger')
  await app.getByRole('button', { name: 'Cancel' }).click()

  // the bow at long range is rolled with disadvantage, and cover chosen by hand raises the armor class
  await app.getByTitle(/Cover of the target|from the map|The map gives/).click()
  await app.getByRole('option', { name: /^Three-quarters cover/ }).click()
  await app.getByRole('button', { name: 'Use Shortbow on the target' }).click()
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  const chat = app.getByRole('list', { name: 'Chat' })
  await expect(chat).toContainText('Shortbow, attack on Straw man')
  await expect(chat).toContainText('with three-quarters cover')
})

test('a player calls a familiar beside their own token and dismisses it again', { tag: '@feature:table.summons' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Tower')
  await makeToken(app, 'Wizard')
  if (!(await app.locator('.tt-owners').isVisible())) await app.getByText('Character and control').click()
  await app.locator('.tt-owners').getByLabel(ACCOUNTS.editor.username).click()
  await expect(app.locator('.tt-owners').getByLabel(ACCOUNTS.editor.username)).toBeChecked()

  const { page: player } = await as('editor', world.id)
  await player.goto('/')
  await openTable(player)
  await player.locator('.tt-tabs').getByRole('button', { name: 'Token', exact: true }).click()
  await player.getByRole('list', { name: 'Tokens on this scene' }).getByRole('button', { name: 'Wizard' }).click()
  await player.getByLabel('Name of the summon').fill('Owl familiar')
  await player.getByRole('button', { name: 'Call it' }).click()
  const called = player.getByRole('list', { name: 'Called by this token' })
  await expect(called).toContainText('Owl familiar')
  await player.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await expect(player.getByRole('list', { name: 'Chat' })).toContainText('calls Owl familiar')
  await player.locator('.tt-tabs').getByRole('button', { name: 'Token', exact: true }).click()
  await player.getByRole('button', { name: 'Dismiss Owl familiar' }).click()
  await expect(called).toHaveCount(0)
})

test('a spectator sees what the party sees under the fog, or the whole map when the GM allows it', { tag: '@feature:table.observer' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'editor')
  await grantAccess(world.id, 'viewer')
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Crossing')
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await app.getByLabel(/Fog of war/).click()
  await expect(app.getByLabel(/Fog of war/)).toBeChecked()
  // a wall down the middle, the party's scout on one side and a lurker on the other, set up over the table's own socket
  await app.evaluate(async ({ worldId, player }) => {
    const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/table/${worldId}`)
    const msgs: any[] = []
    sock.onmessage = (e) => msgs.push(JSON.parse(e.data))
    await new Promise((r) => (sock.onopen = r))
    const wait = async (f: (m: any) => boolean) => { for (let i = 0; i < 100; i++) { const m = msgs.find(f); if (m) return m; await new Promise((r) => setTimeout(r, 30)) } return null }
    const snap = await wait((m) => m.t === 'snapshot')
    const editor = snap.members.find((m: any) => m.username === player)
    const send = (m: unknown) => sock.send(JSON.stringify(m))
    send({ t: 'wall.add', sceneId: snap.sceneId, walls: [{ x1: 700, y1: 0, x2: 700, y2: 1400 }] })
    send({ t: 'token.add', sceneId: snap.sceneId, token: { name: 'Scout', x: 300, y: 700, owners: [editor.id] } })
    send({ t: 'token.add', sceneId: snap.sceneId, token: { name: 'Lurker', x: 1100, y: 700 } })
    await wait((m) => m.t === 'token' && m.token.name === 'Lurker')
    sock.close()
  }, { worldId: world.id, player: ACCOUNTS.editor.username })
  await app.locator('.tt-tabs').getByRole('button', { name: 'Token', exact: true }).click()
  await expect(app.getByRole('list', { name: 'Tokens on this scene' })).toContainText('Lurker')

  const { page: watcher } = await as('viewer', world.id)
  await watcher.goto('/')
  await openTable(watcher)
  await watcher.locator('.tt-tabs').getByRole('button', { name: 'Token', exact: true }).click()
  const list = watcher.getByRole('list', { name: 'Tokens on this scene' })
  await expect(list).toContainText('Scout')
  await expect(list).not.toContainText('Lurker')

  await app.locator('.tt-tabs').getByRole('button', { name: 'Table', exact: true }).click()
  await app.getByLabel('Spectators see what the party sees, not the whole map').click()
  await expect(app.getByLabel('Spectators see what the party sees, not the whole map')).not.toBeChecked()
  await expect(list).toContainText('Lurker')
})

test('chat written while the connection is down waits and is sent when the table is back', { tag: '@feature:table.offline' }, async ({ app }) => {
  // the table's socket goes through the test, which can cut it and refuse it for a while
  let down = false
  const live: import('@playwright/test').WebSocketRoute[] = []
  await app.routeWebSocket(/\/api\/table\//, (ws) => {
    if (down) { void ws.close({ code: 1001, reason: 'away' }); return }
    ws.connectToServer()
    live.push(ws)
  })
  await app.reload()
  await openTable(app)
  await makeScene(app, 'Ferry')
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  down = true
  for (const ws of live.splice(0)) await ws.close({ code: 1001, reason: 'cut' })
  await expect(app.locator('.tt-conn')).toContainText('reconnecting')
  await app.getByLabel('Chat message').fill('Sent from the ferry')
  await app.getByLabel('Chat message').press('Enter')
  await expect(app.getByLabel('Chat message')).toHaveValue('')
  await expect(app.locator('.tt-conn')).toContainText('1 thing waits to be sent')
  down = false
  await expect(app.getByRole('list', { name: 'Chat' })).toContainText('Sent from the ferry', { timeout: 20_000 })
  await expect(app.locator('.tt-conn')).not.toContainText('waits')
})

test('the table for everyone: the map is named for a screen reader, a moved token and the turns are said, the map holds still for less motion, and the text can be larger', { tag: '@feature:table.access' }, async ({ app }) => {
  await app.emulateMedia({ reducedMotion: 'reduce' })
  await openTable(app)
  await makeScene(app, 'Belfry')
  const canvas = app.locator('.tt-canvas canvas')
  await expect(canvas).toHaveAttribute('role', 'img')
  await expect(canvas).toHaveAttribute('aria-label', /Map of Belfry/)
  await makeToken(app, 'Bellringer')
  await expect(canvas).toHaveAttribute('aria-label', /one token/)
  // the selected token moved with the arrow keys is said where it is (the keys belong to the table while the focus is in it)
  await app.getByRole('button', { name: 'Open Bellringer in its own window' }).focus()
  await app.keyboard.press('ArrowRight')
  await expect(app.getByRole('status').filter({ hasText: 'Bellringer is at column' })).toHaveCount(1)
  // and whose turn it is
  await app.locator('.tt-tabs').getByRole('button', { name: /Combat/ }).click()
  await app.getByRole('button', { name: /Add all/ }).click()
  await app.getByLabel('Initiative of Bellringer').fill('12')
  await app.getByLabel('Initiative of Bellringer').press('Enter')
  await app.getByRole('button', { name: 'Start combat' }).click()
  await expect(app.getByRole('status').filter({ hasText: "Round 1. Bellringer's turn." })).toHaveCount(1)

  // rain does not fall for someone who asked for less motion, and falls once they no longer do
  await app.locator('.tt-tabs').getByRole('button', { name: 'Scene', exact: true }).click()
  await expect(async () => {
    await app.getByTitle('Weather over the scene').click()
    await app.getByRole('option', { name: 'Rain' }).click({ timeout: 1500 })
    await expect(app.getByTitle('Weather over the scene')).toContainText('Rain', { timeout: 1500 })
  }).toPass()
  await app.waitForTimeout(500)
  const a = await canvas.screenshot()
  await app.waitForTimeout(400)
  expect((await canvas.screenshot()).equals(a)).toBe(true)
  await app.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(async () => {
    const b = await canvas.screenshot()
    await app.waitForTimeout(250)
    expect((await canvas.screenshot()).equals(b)).toBe(false)
  }).toPass()

  // larger text, kept in this browser
  await app.locator('.tt-tabs').getByRole('button', { name: 'Table', exact: true }).click()
  const narrow = (await app.locator('.tt-panel').boundingBox())!.width
  await app.getByLabel(/^Larger text/).check()
  await expect(app.locator('html')).toHaveClass(/tt-large/)
  expect((await app.locator('.tt-panel').boundingBox())!.width).toBeGreaterThan(narrow)
  await app.reload()
  await openTable(app)
  await expect(app.locator('html')).toHaveClass(/tt-large/)
})
