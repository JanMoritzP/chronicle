import { doc, expect, test } from '../fixtures'
import { editorOf, openPage } from '../lib/ui'

test('on a phone the sidebar opens and a page can be read', { tag: '@feature:mobile' }, async ({ app, makePage }) => {
  await makePage('Phone page', { content: doc('Readable on a phone.') })
  await app.reload()
  await app.getByRole('button', { name: 'Toggle sidebar' }).click()
  await expect(app.getByRole('complementary')).toBeVisible()
  await openPage(app, 'Phone page')
  await expect(editorOf(app)).toContainText('Readable on a phone.')
  const overflow = await app.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(1)
})

test('on a phone the main views fit the screen', { tag: '@feature:mobile' }, async ({ app }) => {
  for (const name of ['Maps', 'Timeline', 'Sessions', 'Todos', 'Library']) {
    await app.reload()
    await app.getByRole('button', { name: 'Toggle sidebar' }).click()
    await app.getByRole('complementary').getByRole('button', { name, exact: true }).click()
    const overflow = await app.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow, `${name} overflows`).toBeLessThanOrEqual(1)
  }
})

test('on a phone the settings sections scroll as a strip and fit the screen', { tag: '@feature:mobile' }, async ({ app }) => {
  await app.getByRole('button', { name: 'Toggle sidebar' }).click()
  await app.getByRole('complementary').getByRole('button', { name: 'Settings', exact: true }).click()
  await app.locator('.scrim').click({ position: { x: 360, y: 300 } })
  const menu = app.getByRole('navigation', { name: 'Settings sections' })
  for (const name of ['Appearance', 'Keyboard shortcuts', 'Worlds', 'Backups']) {
    await menu.getByRole('button', { name, exact: true }).click()
    await expect(app.getByRole('region', { name })).toBeVisible()
    const overflow = await app.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow, `${name} overflows`).toBeLessThanOrEqual(1)
    if (process.env.SHOT && name === 'Worlds') await app.screenshot({ path: `${process.env.SHOT}/settings-mobile.png` })
  }
})

test('on a phone the tabletop has a bottom bar, a sheet for chat and dice, and your hit points at hand', { tag: '@feature:mobile.table' }, async ({ app }) => {
  await app.getByRole('button', { name: 'Toggle sidebar' }).click()
  await app.getByRole('complementary').getByRole('button', { name: 'Tabletop', exact: true }).click()
  const nav = app.getByRole('navigation', { name: 'Table sections' })
  await expect(nav).toBeVisible()
  await expect(app.getByRole('complementary', { name: 'Table panel' })).toHaveCount(0)

  await app.locator('.tt-bar').getByRole('button', { name: 'New scene' }).click()
  await app.getByPlaceholder('The crypt under the chapel').fill('Camp')
  await app.getByRole('button', { name: 'Create' }).click()
  await expect(app.locator('.tt-bar')).toContainText('Camp')
  await app.locator('.tt-rail').getByRole('button', { name: 'New token' }).click()
  await app.getByPlaceholder('Goblin 1').fill('Aria')
  await app.getByRole('button', { name: 'Add' }).click()

  // the chat sheet opens over the map and closes again
  await nav.getByRole('button', { name: 'Chat and dice' }).click()
  const sheet = app.getByRole('complementary', { name: 'Table panel' })
  await expect(sheet).toBeVisible()
  await sheet.getByRole('group', { name: 'Quick dice' }).getByRole('button', { name: 'd20' }).click()
  await expect(sheet.getByRole('list', { name: 'Chat' }).locator('.tt-total')).toBeVisible()
  await nav.getByRole('button', { name: 'Map' }).click()
  await expect(sheet).toHaveCount(0)

  // give the token hit points and an owner, then hurt it from the strip under the map
  await nav.getByRole('button', { name: 'Me' }).click()
  await sheet.getByRole('list', { name: 'Tokens on this scene' }).getByRole('button', { name: 'Aria' }).click()
  await sheet.getByLabel('Maximum hit points').fill('20')
  await sheet.getByLabel('Maximum hit points').press('Enter')
  await sheet.getByLabel('Hit points', { exact: true }).fill('20')
  await sheet.getByLabel('Hit points', { exact: true }).press('Enter')
  await expect(sheet.getByLabel('Hit points', { exact: true })).toHaveValue('20')
  await sheet.getByLabel('gm', { exact: true }).click()
  await expect(sheet.getByLabel('gm', { exact: true })).toBeChecked()
  await nav.getByRole('button', { name: 'Map' }).click()
  const strip = app.getByLabel('Aria hit points')
  await expect(strip).toContainText('20/20')
  await strip.getByRole('button', { name: 'Damage' }).click()
  await app.getByPlaceholder('7').fill('7')
  await app.getByRole('button', { name: 'Take damage' }).click()
  await expect(strip).toContainText('13/20')

  const overflow = await app.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(1)
  if (process.env.SHOT) await app.screenshot({ path: `${process.env.SHOT}/table-mobile.png` })
})

test('on a phone a character is played from the phone sheet: rolls, hit points, spells and a long rest', { tag: '@feature:mobile.sheet' }, async ({ app, makePage, api }) => {
  const sheet = {
    v: 1, kind: 'character', ruleset: '5e', name: 'Brienne', size: 'Medium', type: 'humanoid', alignment: '',
    abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 }, ac: { value: 18, note: '' }, hp: { max: 24, formula: '', current: 24, temp: 0 },
    speed: { walk: 30 }, saves: {}, skills: {}, senses: {}, vulnerabilities: '', resistances: '', immunities: '', conditionImmunities: '', languages: '',
    features: { traits: [], actions: [{ name: 'Longsword', text: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 1d8+3 slashing damage.' }], bonus: [], reactions: [], legendary: [] },
    classes: [{ name: 'Paladin', level: 3 }], profs: { saves: ['wis', 'cha'], skills: { athletics: 'p' } }, hitDice: [{ sides: 10, total: 3, used: 0 }],
    deathSaves: { ok: 0, fail: 0 }, spellcasting: { ability: 'cha', slots: [{ total: 3, used: 0 }] }, spellList: [{ name: 'Bless', level: 1, prepared: true }],
    inventory: [{ name: 'Potion of healing', qty: 2, equipped: false, note: '' }], currency: { cp: 0, sp: 4, ep: 0, gp: 15, pp: 0 }, inspiration: false,
  }
  const page = await makePage('Brienne', { props: { type: 'pc', sheet } }) as { id: string }
  await app.reload()
  await app.getByRole('button', { name: 'Toggle sidebar' }).click()
  await openPage(app, 'Brienne')
  const ps = app.getByLabel('Brienne character sheet')
  await expect(ps).toBeVisible()
  await expect(ps).toContainText('Level 3 · Paladin')

  // a check is rolled on the phone, and advantage is a switch that goes back after the roll
  await ps.getByRole('tab', { name: 'Checks' }).click()
  await ps.getByRole('button', { name: /^Athletics/ }).click()
  await expect(ps.getByLabel('Rolls')).toContainText('Athletics check')
  await ps.getByRole('radio', { name: 'Advantage', exact: true }).click()
  await ps.getByRole('button', { name: /save \+2$/ }).first().click()
  await expect(ps.getByLabel('Rolls')).toContainText(/adv \[\d+, not \d+\]/)
  await expect(ps.getByRole('radio', { name: 'Normal' })).toHaveAttribute('aria-checked', 'true')

  // hit points: damage, kept on the page
  await ps.getByRole('button', { name: 'Damage' }).click()
  await app.getByRole('dialog').getByRole('textbox').fill('9')
  await app.getByRole('dialog').locator('button[type=submit]').click()
  await expect(ps.locator('.ps-hp-num')).toContainText('15')

  // an attack from the actions, a spell cast uses a slot
  await ps.getByRole('tab', { name: 'Actions' }).click()
  await ps.getByText('Longsword').click()
  await ps.getByRole('button', { name: 'To hit +5' }).click()
  await expect(ps.getByLabel('Rolls')).toContainText('Longsword, attack')
  await ps.getByRole('tab', { name: 'Spells' }).click()
  await ps.getByRole('button', { name: 'Cast Bless' }).click()
  await expect(ps.getByRole('button', { name: 'Level 1 slot 3, spent' })).toBeVisible()

  // a long rest puts it all back
  await ps.getByRole('tab', { name: 'Rest' }).click()
  await ps.getByRole('button', { name: 'Take a long rest' }).click()
  await expect(ps.locator('.ps-hp-num')).toContainText('24')
  await expect(async () => {
    const stored = await api.json<{ props: { sheet: { hp: { current: number }; spellcasting: { slots: { used: number }[] } } } }>('get', `/api/pages/${page.id}`)
    expect(stored.props.sheet.hp.current).toBe(24)
    expect(stored.props.sheet.spellcasting.slots[0].used).toBe(0)
  }).toPass()

  // the full sheet is a tap away, and it fits the screen
  await ps.getByRole('button', { name: 'Full sheet' }).click()
  await expect(app.getByRole('button', { name: 'Phone sheet' })).toBeVisible()
  const overflow = await app.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(1)
})
