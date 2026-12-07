import { expect, grantAccess, test, unique } from '../fixtures'
import { answerPrompt, confirmDialog, dialog, editorOf, focusEnd, openPage, openSettings, openView, sidebar } from '../lib/ui'

const THEMES = ['Parchment', 'Linen', 'Sage', 'Tide', 'Rosewood', 'Feywild', 'Sepia', 'Clear', 'Tavern', 'Ink', 'Forest', 'Dusk', 'Slate', 'Crypt', 'Underdark', 'Void', 'High contrast']
const DARK = ['Tavern', 'Ink', 'Forest', 'Dusk', 'Slate', 'Crypt', 'Underdark', 'Void', 'High contrast']

/** The contrast of two #rrggbb colours, as WCAG counts it. */
function contrast(a: string, b: string) {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
const full = (hex: string) => (hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex)

test('every theme can be picked and is remembered', { tag: '@feature:settings.themes' }, async ({ app }) => {
  await openSettings(app, 'Appearance')
  for (const name of THEMES) {
    // Parchment is the one chosen at the start
    if (name !== 'Parchment') await app.getByRole('button', { name: `Switch to ${name} theme` }).click()
    await expect(app.getByRole('button', { name: `Selected: ${name}` })).toBeVisible()
    // the browser draws its own controls (checkboxes, scroll bars) light or dark with the theme, and text on the accent is readable
    const v = await app.evaluate(() => { const cs = getComputedStyle(document.documentElement); return { scheme: cs.colorScheme, accent: cs.getPropertyValue('--accent').trim(), fg: cs.getPropertyValue('--accent-fg').trim() } })
    expect(v.scheme, name).toBe(DARK.includes(name) ? 'dark' : 'light')
    expect(contrast(full(v.accent), full(v.fg)), `${name}: ${v.accent} on ${v.fg}`).toBeGreaterThanOrEqual(4.5)
    // secondary text stays readable on the background and on a hovered row
    const t = await app.evaluate(() => { const cs = getComputedStyle(document.documentElement); return ['--muted', '--bg', '--bg-hover', '--text'].map((k) => cs.getPropertyValue(k).trim()) })
    expect(contrast(full(t[0]), full(t[1])), `${name}: muted on bg`).toBeGreaterThanOrEqual(4.5)
    expect(contrast(full(t[0]), full(t[2])), `${name}: muted on hover`).toBeGreaterThanOrEqual(4.5)
    expect(contrast(full(t[3]), full(t[1])), `${name}: text on bg`).toBeGreaterThanOrEqual(7)
    // each card shows a small page in its own theme
    await expect(app.locator(`.theme-card[aria-pressed="true"] .theme-preview`)).toBeVisible()
  }
  await app.reload()
  await expect(app.getByRole('button', { name: 'Selected: High contrast' })).toBeVisible()
})

test('Auto follows the device between a light and a dark theme', { tag: '@feature:settings.theme-auto' }, async ({ app }) => {
  const theme = () => app.evaluate(() => document.documentElement.dataset.theme)
  await app.emulateMedia({ colorScheme: 'light' })
  await openSettings(app, 'Appearance')
  await app.getByRole('button', { name: 'Switch to Auto theme' }).click()
  await expect.poll(theme).toBe('parchment')
  await app.emulateMedia({ colorScheme: 'dark' })
  await expect.poll(theme).toBe('tavern')
  await app.getByRole('combobox', { name: 'Theme in dark mode' }).click()
  await app.getByRole('option', { name: 'Crypt' }).click()
  await expect.poll(theme).toBe('crypt')
  // the right one from the first paint on
  await app.reload()
  await expect.poll(theme).toBe('crypt')
  await app.emulateMedia({ colorScheme: 'light' })
  await expect.poll(theme).toBe('parchment')
})

test('a person makes a theme of their own colours', { tag: '@feature:settings.theme-editor' }, async ({ app }) => {
  await openSettings(app, 'Appearance')
  await app.getByRole('button', { name: 'New theme' }).click()
  const ed = app.getByRole('dialog', { name: 'New theme' })
  await ed.getByLabel('Name').fill('Sea witch')
  await ed.getByLabel('Background colour code').fill('#10202a')
  await ed.getByLabel('Text colour code').fill('#e6f0f2')
  await ed.getByLabel('Accent colour code').fill('#4fd1a5')
  await expect(ed).toContainText('easy to read')
  await ed.getByLabel('Text colour code').fill('#1a2a33')
  await expect(ed).toContainText('too faint')
  await ed.getByLabel('Text colour code').fill('#e6f0f2')
  await ed.getByRole('button', { name: 'Save theme' }).click()
  await expect(app.getByRole('button', { name: 'Selected: Sea witch' })).toBeVisible()
  const vars = () => app.evaluate(() => { const cs = getComputedStyle(document.documentElement); return [cs.getPropertyValue('--bg').trim(), cs.colorScheme] })
  await expect.poll(vars).toEqual(['#10202a', 'dark'])
  await app.reload()
  await expect.poll(vars).toEqual(['#10202a', 'dark'])
  await openSettings(app, 'Appearance')
  await app.getByRole('button', { name: 'Delete Sea witch' }).click()
  await confirmDialog(app)
  await expect(app.getByRole('button', { name: /Sea witch/ })).toHaveCount(0)
  await expect(app.getByRole('button', { name: 'Selected: Parchment' })).toBeVisible()
})

test('a GM gives the world its own colours and fonts', { tag: '@feature:settings.world-fonts' }, async ({ app }) => {
  await openSettings(app, 'Worlds')
  await expect(async () => {
    await app.getByRole('combobox', { name: 'Look of this world' }).click()
    await app.getByRole('option', { name: "Make the world's own colours…" }).click({ timeout: 1500 })
  }).toPass()
  const ed = app.getByRole('dialog', { name: "The world's colours" })
  await ed.getByLabel('Name').fill('Stormreach')
  await ed.getByLabel('Background colour code').fill('#1b1530')
  await ed.getByLabel('Text colour code').fill('#efe9ff')
  await ed.getByLabel('Accent colour code').fill('#ff9a4a')
  await ed.getByRole('button', { name: 'Save theme' }).click()
  await expect.poll(() => app.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()])).toEqual(['world-custom', '#1b1530'])
  await app.getByRole('combobox', { name: 'Font of the page text' }).click()
  await app.getByRole('option', { name: 'Lora' }).click()
  await app.getByRole('combobox', { name: 'Font of titles and headings' }).click()
  await app.getByRole('option', { name: 'Cinzel', exact: true }).click()
  const fonts = () => app.evaluate(() => { const cs = getComputedStyle(document.documentElement); return [cs.getPropertyValue('--font-body'), cs.getPropertyValue('--font-display')].join(' | ') })
  await expect.poll(fonts).toMatch(/"Lora".*\|.*"Cinzel"/)
  // a person's own page text font wins
  await openSettings(app, 'Appearance')
  await app.getByRole('combobox', { name: 'Page text' }).click()
  await app.getByRole('option', { name: 'Merriweather' }).click()
  await expect.poll(fonts).toMatch(/"Merriweather".*\|.*"Merriweather"/)
})

test('a GM gives one page a mood of its own', { tag: '@feature:settings.page-mood' }, async ({ app, makePage }) => {
  await makePage('Crypt entrance')
  await makePage('Market')
  await app.reload()
  await openPage(app, 'Crypt entrance')
  const mood = () => app.evaluate(() => document.documentElement.dataset.mood)
  await expect.poll(mood).toBe('none')
  await app.getByTitle('More actions').click()
  await app.getByRole('button', { name: 'Mist' }).click()
  await expect.poll(mood).toBe('mist')
  await openPage(app, 'Market')
  await expect.poll(mood).toBe('none')
  await openPage(app, 'Crypt entrance')
  await expect.poll(mood).toBe('mist')
})

test('every theme has an atmosphere, which can be stilled or turned off', { tag: '@feature:settings.atmosphere' }, async ({ app }) => {
  const look = () => app.evaluate(() => ({ ...document.documentElement.dataset }))
  await openSettings(app, 'Appearance')
  await app.getByRole('button', { name: 'Switch to Tavern theme' }).click()
  await expect.poll(look).toMatchObject({ material: 'leather', ornament: 'flourish', ambience: 'embers' })
  await expect(app.locator('.ambience canvas')).toBeAttached()
  const atmosphere = app.getByRole('group', { name: 'Atmosphere' })
  await atmosphere.getByRole('button', { name: 'Still' }).click()
  await expect.poll(look).toMatchObject({ material: 'leather', ambience: 'embers still' })
  await atmosphere.getByRole('button', { name: 'Off' }).click()
  await expect.poll(look).toMatchObject({ material: 'plain', ornament: 'none', ambience: 'none' })
  await expect(app.locator('.ambience')).toHaveCount(0)
  await atmosphere.getByRole('button', { name: 'Full' }).click()
  await app.getByRole('button', { name: 'Switch to Dusk theme' }).click()
  await app.reload()
  await expect.poll(look).toMatchObject({ theme: 'dusk', material: 'vellum', ambience: 'stars' })
  await openSettings(app, 'Appearance')
  const looks: [string, string, string][] = [
    ['Parchment', 'paper', 'dust'], ['Linen', 'cloth', 'dust'], ['Sage', 'paper', 'leaves'], ['Tide', 'paper', 'fog'], ['Rosewood', 'paper', 'petals'],
    ['Ink', 'wash', 'ink'], ['Forest', 'moss', 'fireflies'], ['Slate', 'stone', 'rain'],
  ]
  for (const [name, material, ambience] of looks) {
    await app.getByRole('button', { name: `Switch to ${name} theme` }).click()
    await expect.poll(look).toMatchObject({ material, ornament: 'flourish', ambience })
    await expect(app.locator('.ambience canvas')).toBeAttached()
  }
})

test('a GM gives the world its own look, and a person can keep their own theme there', { tag: '@feature:settings.world-look' }, async ({ app }) => {
  const theme = () => app.evaluate(() => document.documentElement.dataset.theme)
  await openSettings(app, 'Worlds')
  // the page may still redraw and close the list right after it opens: open it again until the pick goes through
  await expect(async () => {
    await app.getByRole('combobox', { name: 'Look of this world' }).click()
    await app.getByRole('option', { name: 'Forest' }).click({ timeout: 1500 })
  }).toPass()
  await expect.poll(theme).toBe('forest')
  await openSettings(app, 'Appearance')
  await expect(app.locator('.world-look-note')).toContainText('Forest')
  await app.getByRole('button', { name: 'Use my own theme here' }).click()
  await expect.poll(theme).toBe('parchment')
  await app.getByRole('button', { name: "Use the world's look" }).click()
  await expect.poll(theme).toBe('forest')
})

test('text size slider changes the preview', { tag: '@feature:settings.font' }, async ({ app }) => {
  await openSettings(app, 'Appearance')
  const slider = app.getByRole('slider')
  await slider.focus()
  await app.keyboard.press('ArrowRight')
  await expect(app.getByText(/Text size: 1\d\d%/)).toBeVisible()
})

test('fonts: pick another interface font', { tag: '@feature:settings.font' }, async ({ app }) => {
  await openSettings(app, 'Appearance')
  await app.getByRole('combobox', { name: 'Interface' }).click()
  const option = app.getByRole('option').nth(1)
  await option.click()
  await expect(app.getByRole('combobox', { name: 'Interface' })).not.toHaveText('System sans')
})

test('create a new world and switch between worlds', { tag: '@feature:worlds' }, async ({ app, world }) => {
  await openSettings(app, 'Worlds')
  const name = unique('Second world')
  await app.getByRole('button', { name: '+ New world' }).click()
  await answerPrompt(app, name)
  await expect(app.getByRole('heading', { level: 1, name })).toBeVisible()
  await openSettings(app, 'Worlds')
  await app.locator('main').getByRole('button', { name: world.name }).click()
  await expect.poll(() => app.evaluate(() => localStorage.getItem('workspace'))).toBe(world.id)
})

test('delete a world after confirming', { tag: '@feature:worlds' }, async ({ app }) => {
  await openSettings(app, 'Worlds')
  await app.getByRole('button', { name: 'Delete this world' }).click()
  await expect(dialog(app)).toBeVisible()
  await confirmDialog(app)
  await expect(dialog(app)).toBeHidden()
})

test('the todo every new page starts with can be changed', { tag: '@feature:settings.starter-todo' }, async ({ app }) => {
  await openSettings(app, 'Worlds')
  const box = app.getByRole('textbox', { name: 'Todo every new page starts with' })
  await box.fill('Add a hook')
  await box.blur()
  await app.getByRole('button', { name: 'New page', exact: true }).click()
  await expect(app.locator('.ProseMirror').first()).toBeVisible()
  await expect(app.getByPlaceholder('What needs doing?').first()).toHaveValue('Add a hook')
})

test('shortcuts can be removed and added again', { tag: '@feature:settings.shortcuts' }, async ({ app }) => {
  await openSettings(app, 'Keyboard shortcuts')
  const row = app.getByRole('row', { name: /Open graph/ })
  await row.getByRole('button', { name: '×' }).first().click()
  await expect(row).toContainText('+ Add')
  await app.keyboard.press('Alt+g')
  await expect(app.locator('.tab.active')).toContainText('Settings')
  await row.getByRole('button', { name: '+ Add' }).click()
  await app.keyboard.press('Alt+h')
  await expect(row).toContainText('Alt + H')
  await app.keyboard.press('Alt+h')
  await expect(app.locator('.tab.active')).toContainText('Graph')
})

test('accounts: add, set a password and remove', { tag: '@feature:settings.accounts' }, async ({ app }) => {
  await openSettings(app, 'Accounts')
  const name = 'guest' + Date.now().toString(36).slice(-6)
  await app.getByRole('textbox', { name: 'Username' }).fill(name)
  await app.getByRole('textbox', { name: 'Password', exact: true }).fill('guest-password-1')
  await app.getByRole('button', { name: 'Add account' }).click()
  const row = app.getByRole('row', { name: new RegExp(name) })
  await expect(row).toBeVisible()
  await row.getByRole('button', { name: 'Set password' }).click()
  await answerPrompt(app, 'another-password-2')
  await expect(dialog(app)).toContainText(/password/i)
  await confirmDialog(app)
  await expect(dialog(app)).toBeHidden()
  await row.getByRole('button', { name: 'Remove' }).click()
  await confirmDialog(app)
  await expect(row).toHaveCount(0)
})

test('change my password needs matching fields', { tag: '@feature:settings.password' }, async ({ app }) => {
  await openSettings(app, 'My account')
  const change = app.getByRole('button', { name: 'Change', exact: true })
  await expect(change).toBeDisabled()
  await app.getByRole('textbox', { name: 'Current password' }).fill('wrong-current-pass')
  await app.getByRole('textbox', { name: 'New password', exact: true }).fill('a-new-password-1')
  await app.getByRole('textbox', { name: 'New password confirmation' }).fill('a-new-password-1')
  await change.click()
  await expect(dialog(app).or(app.locator('.error')).first()).toBeVisible()
})

test('backups: back up now lists a snapshot', { tag: '@feature:backups' }, async ({ app }) => {
  await openSettings(app, 'Backups')
  await app.getByRole('button', { name: 'Back up now' }).click()
  await expect(app.locator('main').getByText(/\.sqlite|\.db|backup/i).first()).toBeVisible()
})

test('export links download the world and everything', { tag: '@feature:export' }, async ({ app }) => {
  await openSettings(app, 'Worlds')
  const [download] = await Promise.all([
    app.waitForEvent('download'),
    app.getByRole('link', { name: /Export this world/ }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/\.zip$/)
})

// Logging out ends the server session, so this test signs in as a throwaway account instead of sharing the saved owner session.
test('log out returns to the sign in screen', { tag: '@feature:auth.logout' }, async ({ as, api }) => {
  const name = 'leaver' + Date.now().toString(36).slice(-6)
  await api.json('post', '/api/users', { username: name, password: 'leaver-password-1', role: 'editor' })
  const { page } = await as('anonymous')
  await page.goto('/')
  await page.getByLabel('Username').fill(name)
  await page.getByLabel('Password').fill('leaver-password-1')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText(/unprocessed zettels/)).toBeVisible()
  await openSettings(page, 'My account')
  await page.getByRole('button', { name: /^Log out/ }).click()
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
})

test('settings are split into sections, and viewers do not see the owner ones', { tag: '@feature:settings.sections' }, async ({ app, as, world }) => {
  await openView(app, 'Settings')
  const menu = app.getByRole('navigation', { name: 'Settings sections' })
  for (const name of ['Appearance', 'Keyboard shortcuts', 'Worlds', 'Sharing', 'Accounts', 'Backups', 'My account']) {
    await menu.getByRole('button', { name, exact: true }).click()
    await expect(app.getByRole('region', { name })).toBeVisible()
  }
  await grantAccess(world.id, 'viewer')
  const { page: viewer } = await as('viewer', world.id)
  await viewer.goto('/')
  await openView(viewer, 'Settings')
  const viewerMenu = viewer.getByRole('navigation', { name: 'Settings sections' })
  await expect(viewerMenu.getByRole('button', { name: 'Worlds', exact: true })).toBeVisible()
  await expect(viewerMenu.getByRole('button', { name: 'Accounts', exact: true })).toHaveCount(0)
  await expect(viewerMenu.getByRole('button', { name: 'Backups', exact: true })).toHaveCount(0)
})

test('the owner makes an invite link and a new person joins the world with it', { tag: '@feature:invites' }, async ({ app, world, browser }) => {
  await openSettings(app, 'Worlds')
  await app.getByLabel(/Let people join/).click()
  await expect(app.getByLabel(/Let people join/)).toBeChecked()
  await app.getByLabel('Name (only you see it)').fill('Tuesday group')
  await app.getByRole('button', { name: 'Create link' }).click()
  const link = await app.getByLabel('Invite link', { exact: true }).inputValue()
  expect(link).toMatch(/\/join\/[\w-]{30,}$/)
  const mail = await app.getByRole('link', { name: 'Send by e-mail' }).getAttribute('href')
  expect(mail).toMatch(/^mailto:\?subject=/)
  expect(decodeURIComponent(mail!)).toContain(link)
  await expect(app.getByRole('list', { name: 'Invite links' })).toContainText('Player link')
  await expect(app.getByRole('list', { name: 'Invite links' })).toContainText('Tuesday group')
  await expect(app.getByRole('list', { name: 'Invite links' })).toContainText('open')

  // a stranger opens it: no sign in, one form
  const guest = await browser.newContext({ storageState: { cookies: [], origins: [] } })
  const page = await guest.newPage()
  await page.goto(link)
  await expect(page.getByText(/You are invited to/)).toContainText(world.name)
  await expect(page.getByText(/as a player/)).toBeVisible()
  const join = page.getByRole('button', { name: 'Create account and join' })
  await expect(join).toBeDisabled()
  await page.getByLabel('Choose a name').fill('Guest Aria')
  await page.getByLabel('Password', { exact: true }).fill('a-long-password')
  await page.getByLabel('Password again').fill('a-different-one')
  await join.click()
  await expect(page.getByRole('alert')).toContainText('not the same')
  await page.getByLabel('Password again').fill('a-long-password')
  await join.click()
  // they land in the app, in that world, and can open the tabletop
  await expect(page.getByText(world.name).first()).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Tabletop' }).click()
  await expect(page.locator('.tt-canvas canvas')).toBeVisible()
  await guest.close()

  // the link was for one person at a time only if it said so; this one lets in five, and it can be closed
  await app.getByRole('button', { name: 'Close', exact: true }).first().click()
  await app.getByRole('button', { name: 'Close link' }).click()
  await expect(app.getByRole('list', { name: 'Invite links' })).toContainText('revoked')
  const late = await browser.newContext({ storageState: { cookies: [], origins: [] } })
  const lp = await late.newPage()
  await lp.goto(link)
  await expect(lp.getByRole('alert')).toContainText('not valid any more')
  await late.close()
})

test('a system pack changes what the table shows, brings its content, and can be exported and removed', { tag: '@feature:packs' }, async ({ app }) => {
  await openSettings(app, 'Worlds')
  const pack = {
    format: 'chronicle-system', v: 1, id: 'grim-tales', name: 'Grim tales', version: '1.0', author: 'A friend', base: '5e',
    abilities: { str: { name: 'Might', short: 'MIG' } },
    conditions: ['Bleeding', 'Cursed'], damageTypes: ['blood', 'shadow'], initiative: '1d10',
    content: { rollTables: [{ name: 'Omens', entries: 'A raven' }], macros: [{ name: 'Brace', text: '/me braces for the worst' }] },
  }
  const chooser = app.waitForEvent('filechooser')
  await app.getByRole('button', { name: 'Install a pack from a file' }).click()
  await (await chooser).setFiles({ name: 'grim.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(pack)) })
  await confirmDialog(app)
  await confirmDialog(app)
  await expect(dialog(app)).toContainText('Added 1 tables, 0 decks and 1 macros')
  await confirmDialog(app)
  const list = app.getByRole('list', { name: 'Installed packs' })
  await expect(list).toContainText('Grim tales')
  await expect(list).toContainText('1 tables')
  await app.getByRole('button', { name: 'Use Grim tales' }).click()
  await expect(list).toContainText('in use')

  // the table offers the pack's conditions and damage types, and its macro is there
  await app.getByRole('button', { name: 'Tabletop' }).click()
  await expect(app.locator('.tt-canvas canvas')).toBeVisible()
  await app.locator('.tt-bar').getByRole('button', { name: 'New scene' }).click()
  await app.getByPlaceholder('The crypt under the chapel').fill('Ruin')
  await app.getByRole('button', { name: 'Create' }).click()
  await expect(app.locator('.tt-bar')).toContainText('Ruin')
  await app.locator('.tt-rail').getByRole('button', { name: 'New token' }).click()
  await app.getByPlaceholder('Goblin 1').fill('Wretch')
  await app.getByRole('button', { name: 'Add' }).click()
  await app.locator('.tt-canvas canvas').click({ position: { x: 5, y: 5 } })
  await app.getByRole('list', { name: 'Tokens on this scene' }).getByRole('button', { name: 'Wretch' }).click()
  const chips = app.getByRole('group', { name: 'Conditions' })
  await expect(chips).toContainText('Bleeding')
  await expect(chips).toContainText('Cursed')
  await expect(chips).not.toContainText('Prone')
  await app.locator('.tt-tabs').getByRole('button', { name: /Chat/ }).click()
  await expect(app.getByRole('group', { name: 'Macros' }).getByRole('button', { name: 'Brace', exact: true })).toBeVisible()

  // it can be exported, and removed
  await openSettings(app, 'Worlds')
  const download = app.waitForEvent('download')
  await app.getByRole('button', { name: 'Export Grim tales' }).click()
  const saved = JSON.parse((await import('node:fs')).readFileSync(await (await download).path(), 'utf8'))
  expect(saved.id).toBe('grim-tales')
  expect(saved.conditions).toEqual(['Bleeding', 'Cursed'])
  await app.getByRole('button', { name: 'Remove Grim tales' }).click()
  await confirmDialog(app)
  await expect(app.getByRole('list', { name: 'Installed packs' })).toContainText('No packs installed')
})

test('a system pack can add its own fields to a character sheet', { tag: '@feature:packs.sheet' }, async ({ app, makePage }) => {
  await openSettings(app, 'Worlds')
  const pack = { format: 'chronicle-system', v: 1, id: 'doomed', name: 'Doomed', base: '5e', sheetFields: [{ id: 'doom', label: 'Doom', kind: 'number' }, { id: 'patron', label: 'Patron', kind: 'text' }], sheetLayout: { order: ['gear'], hidden: ['skills'] } }
  const chooser = app.waitForEvent('filechooser')
  await app.getByRole('button', { name: 'Install a pack from a file' }).click()
  await (await chooser).setFiles({ name: 'doomed.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(pack)) })
  await confirmDialog(app)
  await confirmDialog(app)
  await app.getByRole('button', { name: 'Use Doomed' }).click()
  await expect(app.getByRole('list', { name: 'Installed packs' })).toContainText('in use')
  await makePage('Brann', { props: { type: 'pc' } })
  await app.reload()
  await openPage(app, 'Brann')
  await app.getByRole('button', { name: 'Add a character sheet' }).click()
  await app.getByLabel('Doom', { exact: true }).fill('3')
  await app.getByLabel('Patron', { exact: true }).fill('The Hollow King')
  await expect(app.getByRole('region', { name: 'Extras of Doomed' })).toBeVisible()
  // the pack hides the skills and puts the equipment first
  await expect(app.getByRole('region', { name: 'Skills' })).toBeHidden()
  await expect(app.getByRole('region', { name: 'Equipment' })).toHaveCSS('order', '1')
  // the sheet is sent a moment after the last change; reloading before that is a different test
  await expect(app.locator('.save-state')).toHaveText('Saved')
  await app.reload()
  await openPage(app, 'Brann')
  await expect(app.getByLabel('Doom', { exact: true })).toHaveValue('3')
  await expect(app.getByLabel('Patron', { exact: true })).toHaveValue('The Hollow King')
})

test('a GM turns features off for the world, they disappear, and they come back when turned on', { tag: '@feature:settings.features' }, async ({ app, api, world, makePage, as }) => {
  await makePage('Ambush', { content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hit for ' }, { type: 'diceRoll', attrs: { expr: '2d6+3', label: 'Damage' } }] }] } })
  await app.reload()
  await openView(app, 'Boards')

  await openSettings(app, 'Features')
  const features = app.getByRole('region', { name: 'Features' })
  await features.getByLabel('Find a feature').fill('boards')
  await expect(features.getByRole('switch')).toHaveCount(1)
  const boards = features.getByRole('switch', { name: 'Boards' })
  await expect(boards).toHaveAttribute('aria-checked', 'true')
  await boards.click()
  await expect(boards).toHaveAttribute('aria-checked', 'false')
  await features.getByLabel('Find a feature').fill('')
  await features.getByRole('switch', { name: 'Dice chips' }).click()
  await expect(features.getByRole('switch', { name: 'Dice chips' })).toHaveAttribute('aria-checked', 'false')
  // a whole group at once
  const toolkit = features.getByRole('region', { name: 'Toolkit' })
  await toolkit.getByRole('button', { name: 'Turn all off' }).click()
  await expect(toolkit.getByRole('switch', { name: 'Generators' })).toHaveAttribute('aria-checked', 'false')

  // gone from the sidebar and the palette; the board tab says so; the server refuses a new board
  await expect(sidebar(app).getByRole('button', { name: 'Boards', exact: true })).toHaveCount(0)
  await expect(sidebar(app).getByRole('button', { name: 'Generators', exact: true })).toHaveCount(0)
  await app.getByTitle(/^Back/).click()
  await expect(app.getByText('Boards is turned off for this world.')).toBeVisible()
  await app.getByRole('button', { name: /^Search/ }).click()
  await app.getByLabel('Search pages, text, tags, or commands').fill('/open')
  await expect(app.locator('.result', { hasText: 'Open settings' })).toBeVisible()
  await expect(app.locator('.result', { hasText: 'Open boards' })).toHaveCount(0)
  await app.keyboard.press('Escape')
  const refused = await api.post(`/api/workspaces/${world.id}/boards`, { data: { name: 'Suspects' } })
  expect(refused.status()).toBe(403)
  expect((await refused.json()).error).toContain('turned off for this world')

  // a dice chip already in a page stays, but /dice is no longer offered
  await openPage(app, 'Ambush')
  await expect(editorOf(app).locator('.dice-chip')).toContainText('2d6+3')
  await focusEnd(app)
  await app.keyboard.type('/dice')
  await expect(app.locator('.suggest')).not.toContainText('Dice roll')
  await app.keyboard.press('Escape')
  // take the typed command out again, or it offers itself once dice are back on
  for (let i = 0; i < 5; i++) await app.keyboard.press('Backspace')
  await expect(editorOf(app)).not.toContainText('/dice')

  // only a GM changes the switches
  await grantAccess(world.id, 'editor')
  const { api: editor } = await as('editor', world.id)
  const denied = await editor.patch(`/api/workspaces/${world.id}`, { data: { settings: { features: { boards: true } } } })
  expect(denied.status()).toBe(403)

  // on again: everything is back
  await openSettings(app, 'Features')
  await features.getByRole('switch', { name: 'Boards' }).click()
  await features.getByRole('switch', { name: 'Dice chips' }).click()
  await toolkit.getByRole('button', { name: 'Turn all on' }).click()
  await expect(features.getByRole('switch', { name: 'Boards' })).toHaveAttribute('aria-checked', 'true')
  await expect(toolkit.getByRole('switch', { name: 'Generators' })).toHaveAttribute('aria-checked', 'true')
  await expect(sidebar(app).getByRole('button', { name: 'Boards', exact: true })).toBeVisible()
  await expect(sidebar(app).getByRole('button', { name: 'Generators', exact: true })).toBeVisible()
  await api.json('post', `/api/workspaces/${world.id}/boards`, { name: 'Suspects' })
  await openPage(app, 'Ambush')
  await focusEnd(app)
  await app.keyboard.type('/dice')
  await expect(app.locator('.suggest')).toContainText('Dice roll')
})

test('dark themes get a live backdrop and a page sheet; flat themes and older saved looks keep working', { tag: '@feature:settings.depth' }, async ({ app }) => {
  const look = () => app.evaluate(() => ({ ...document.documentElement.dataset }))
  await openSettings(app, 'Appearance')
  await app.getByRole('button', { name: 'Switch to Void theme' }).click()
  await expect.poll(look).toMatchObject({ backdrop: 'nebula' })
  await app.getByRole('button', { name: 'Switch to Sepia theme' }).click()
  await expect.poll(look).toMatchObject({ material: 'plain', backdrop: 'none' })
  await expect(app.locator('html[data-backdrop-live]')).toHaveCount(0)
  // a look saved before backdrops existed has none and still loads
  await app.evaluate(() => { localStorage.setItem('theme', 'void'); localStorage.setItem('look', JSON.stringify({ material: 'scan', ornament: 'none', ambience: 'stars' })) })
  await app.reload()
  await expect.poll(look).toMatchObject({ theme: 'void', material: 'scan' })
  const atmosphere = app.getByRole('group', { name: 'Atmosphere' })
  await openSettings(app, 'Appearance')
  await atmosphere.getByRole('button', { name: 'Off' }).click()
  await expect.poll(look).toMatchObject({ material: 'plain', backdrop: 'none' })
  await atmosphere.getByRole('button', { name: 'Full' }).click()
})
