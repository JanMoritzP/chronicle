import { doc, expect, grantAccess, test } from '../fixtures'
import { openPage, openSettings, openView } from '../lib/ui'

const withSecret = (open: string, secret: string) => ({
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: open }] },
    { type: 'callout', attrs: { kind: 'secret' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: secret }] }] },
  ],
})

test('a player reads a page without its secrets', { tag: '@feature:access.secrets' }, async ({ app, as, world, makePage }) => {
  await makePage('The duke', { content: withSecret('A kind ruler.', 'He leads the cult.') })
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openPage(app, 'The duke')
  await expect(app.getByRole('main').getByText('He leads the cult.')).toBeVisible()
  const { page } = await as('editor', world.id)
  await page.goto('/')
  await openPage(page, 'The duke')
  // in the page itself: the hover preview of the sidebar link can show the same words
  await expect(page.getByRole('main').getByText('A kind ruler.')).toBeVisible()
  await expect(page.getByText('Parts of this page are for the GM')).toBeVisible()
  // anywhere, the preview included
  await expect(page.getByText('He leads the cult.')).toHaveCount(0)
})

test('a GM hides a page from everyone else', { tag: '@feature:access.page' }, async ({ app, as, world, makePage }) => {
  await makePage('Next session', { content: doc('Ambush at the bridge.') })
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openPage(app, 'Next session')
  await app.getByRole('button', { name: 'Who can see this page' }).click()
  const dialog = app.getByRole('dialog', { name: /Who can see/ })
  await dialog.getByRole('combobox', { name: 'Everyone in the world' }).click()
  await app.getByRole('option', { name: /Hidden/ }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  const { page } = await as('editor', world.id)
  await page.goto('/')
  await expect(page.getByText(/unprocessed zettels/)).toBeVisible()
  await expect(page.locator('.side-item', { hasText: 'Next session' })).toHaveCount(0)
})

test('a GM changes what a member is in the world', { tag: '@feature:access.roles' }, async ({ app, world }) => {
  await grantAccess(world.id, 'editor')
  await app.reload()
  await openSettings(app, 'People')
  const row = app.locator('tr', { hasText: 'e2e-editor' })
  await expect(row).toContainText('Player who writes')
  await row.getByText('Player who writes').click()
  await app.getByRole('option', { name: 'GM' }).click()
  await expect(row).toContainText('GM')
})

test('import Markdown files with links between them', { tag: '@feature:import' }, async ({ app }) => {
  await app.getByRole('button', { name: /Switch world/ }).click()
  await app.getByRole('menuitem', { name: 'Import pages…' }).click()
  const dialog = app.getByRole('dialog', { name: 'Import pages' })
  await expect(dialog).toBeVisible()
  await app.evaluate(() => {
    const dt = new DataTransfer()
    dt.items.add(new File(['---\naliases: [Tom]\n---\nThe ferryman of [[Riverside]]. #npc'], 'Old Tom.md', { type: 'text/markdown' }))
    dt.items.add(new File(['A quiet town.\n\n- [ ] visit'], 'Riverside.md', { type: 'text/markdown' }))
    document.querySelector('.import-drop')!.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  })
  await expect(dialog).toContainText('Markdown files: 2 pages')
  await dialog.getByRole('button', { name: 'Import' }).click()
  await expect(dialog).toContainText('Made 2 pages')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await app.locator('.side-item', { hasText: 'Imported from Markdown' }).click()
  await openPage(app, 'Old Tom')
  await expect(app.locator('.ProseMirror')).toContainText('The ferryman of Riverside')
  await expect(app.locator('.ProseMirror [data-wikilink], .ProseMirror .wikilink').first()).toBeVisible()
})

test('a GM shows players only what is shared with them', { tag: '@feature:access.shared-only' }, async ({ app, as, world, makePage }) => {
  await makePage('Open lore', { content: doc('Everyone knows this.') })
  await makePage('Handout', { content: doc('A letter for the party.') })
  await grantAccess(world.id, 'viewer')
  await app.reload()
  await openSettings(app, 'Worlds')
  const onlyShared = app.getByRole('checkbox', { name: 'Players see only what is shared with them' })
  // the box follows the saved setting, so it ticks once the server has it
  await onlyShared.click()
  await expect(onlyShared).toBeChecked()
  await openPage(app, 'Handout')
  await app.getByRole('button', { name: 'Who can see this page' }).click()
  const dialog = app.getByRole('dialog', { name: /Who can see/ })
  await dialog.getByRole('combobox', { name: 'Everyone in the world' }).click()
  await app.getByRole('option', { name: 'Can read' }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  const { page } = await as('viewer', world.id)
  await page.goto('/')
  await expect(page.locator('.side-item', { hasText: 'Handout' })).toBeVisible()
  await expect(page.locator('.side-item', { hasText: 'Open lore' })).toHaveCount(0)
})

test('a player makes a character and notes of their own', { tag: ['@feature:access.own-character', '@feature:access.own-pages'] }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'viewer')
  await grantAccess(world.id, 'editor')
  const { page } = await as('viewer', world.id)
  await page.goto('/')
  // their character: they play it, only they and the GMs see it
  await page.getByRole('button', { name: 'New character' }).first().click()
  const title = page.getByRole('main').getByPlaceholder(/Untitled/i).first()
  await title.fill('Mira the bold')
  await expect(page.getByRole('main').getByText('No character sheet yet')).toBeVisible()
  await expect(page.getByRole('main').getByText('Saved')).toBeVisible()
  // a note of their own, which they share with the editor
  await page.getByRole('button', { name: 'New note' }).click()
  // the new, empty page has opened (not the character, still on screen for a moment)
  const noteTitle = page.getByRole('main').getByPlaceholder(/Untitled/i).first()
  await expect(noteTitle).toHaveValue('')
  await noteTitle.fill('My secret plans')
  await expect(page.getByRole('main').getByText('Saved')).toBeVisible()
  // a quick note: theirs alone
  await page.getByRole('button', { name: 'Quick capture' }).click()
  await page.keyboard.type('Ask the smith about the sword')
  await page.keyboard.press('Control+Enter')
  await page.reload()
  await expect(page.locator('.side-item', { hasText: 'Mira the bold' })).toBeVisible()
  await expect(page.locator('.side-item', { hasText: 'My secret plans' })).toBeVisible()
  // the GM sees both pages, nobody else does
  await app.reload()
  await expect(app.locator('.side-item', { hasText: 'Mira the bold' })).toBeVisible()
  const other = (await as('editor', world.id)).page
  await other.goto('/')
  await expect(other.getByText(/unprocessed zettels/)).toBeVisible()
  await expect(other.locator('.side-item', { hasText: 'Mira the bold' })).toHaveCount(0)
  await expect(other.locator('.side-item', { hasText: 'My secret plans' })).toHaveCount(0)
  await openView(other, 'Zettelkasten')
  await expect(other.getByText('Ask the smith about the sword')).toHaveCount(0)
  // the player shares the note
  await openPage(page, 'My secret plans')
  await page.getByRole('button', { name: 'Who can see this page' }).click()
  const dialog = page.getByRole('dialog', { name: /Who can see/ })
  await expect(dialog).toContainText('You made this page')
  await dialog.getByRole('combobox', { name: 'Everyone in the world' }).click()
  await page.getByRole('option', { name: 'Can read' }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await other.reload()
  await expect(other.locator('.side-item', { hasText: 'My secret plans' })).toBeVisible()
  await expect(other.locator('.side-item', { hasText: 'Mira the bold' })).toHaveCount(0)
})

test('a GM sets what each player may make', { tag: '@feature:access.permissions' }, async ({ app, as, world }) => {
  await grantAccess(world.id, 'viewer')
  await grantAccess(world.id, 'editor')
  // players do not add timeline events unless a GM lets them
  const { page: writer } = await as('editor', world.id)
  await writer.goto('/')
  await openView(writer, 'Timeline')
  await expect(writer.getByRole('heading', { name: 'Timeline' })).toBeVisible()
  await expect(writer.getByRole('button', { name: 'Event', exact: true })).toHaveCount(0)
  await expect(writer.getByRole('button', { name: 'New page' })).toBeVisible()
  // the GM lets one read-only player add them
  await app.reload()
  await openView(app, 'Permissions')
  const cell = app.getByRole('button', { name: /^e2e-viewer: Add and change timeline events/ })
  await expect(cell).toHaveAccessibleName(/like their role \(not allowed\)/)
  await cell.click()
  await expect(cell).toHaveAccessibleName(/: allowed$/)
  const { page: reader } = await as('viewer', world.id)
  await reader.goto('/')
  await openView(reader, 'Timeline')
  await expect(reader.getByRole('button', { name: 'Event', exact: true })).toBeVisible()
  // and turns quick notes off for everyone who writes
  await app.getByRole('button', { name: /^Players who write: Keep quick notes: allowed/ }).click()
  await expect(app.getByRole('button', { name: /^Players who write: Keep quick notes: not allowed/ })).toBeVisible()
  await writer.reload()
  await expect(writer.getByRole('button', { name: 'New page' })).toBeVisible()
  await expect(writer.getByRole('button', { name: 'Quick capture' })).toHaveCount(0)
})
