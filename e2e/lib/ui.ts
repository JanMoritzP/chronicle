import { expect, type Locator, type Page } from '@playwright/test'

export const sidebar = (page: Page) => page.getByRole('complementary')
export const activeTab = (page: Page) => page.locator('.tab.active')
/** The app's own prompt, confirm and alert (other panels may also have role dialog). */
export const dialog = (page: Page) => page.locator('.dialog-overlay').getByRole('dialog')
export const editorOf = (page: Page) => page.locator('.ProseMirror').first()

/** Open the tabletop and wait for its map. Right after a reload the world is still loading and its arrival undoes the click, so it clicks again until the table is open. */
export async function openTable(page: Page) {
  await expect(async () => {
    await page.getByRole('button', { name: 'Tabletop' }).click()
    await expect(page.locator('.tt-canvas canvas')).toBeVisible({ timeout: 5000 })
  }).toPass()
}

/** Open a sidebar view by its name. */
export async function openView(page: Page, name: string) {
  await sidebar(page).getByRole('button', { name, exact: true }).click()
  await expect(activeTab(page)).toContainText(name)
}

/** Open a page from the sidebar list. Like openTable, it clicks again when a world still loading after a reload undid the click. */
export async function openPage(page: Page, title: string) {
  await expect(async () => {
    await sidebar(page).getByRole('button', { name: title, exact: true }).first().click()
    await expect(page.getByLabel('Page title')).toHaveValue(title, { timeout: 5000 })
  }).toPass()
  // the live document must be connected before anything typed is kept
  await expect(page.locator('.save-state')).toHaveText(/Saved|Saving|Unsaved|Read-only/)
}

/** Answer the app's own text prompt (never a native dialog). */
export async function answerPrompt(page: Page, text: string) {
  const d = dialog(page)
  await d.getByRole('textbox').fill(text)
  await d.locator('button[type=submit]').click()
}

export async function confirmDialog(page: Page) {
  await dialog(page).locator('button[type=submit]').click()
}

/** Type a slash command into the editor and run the highlighted entry. */
export async function slash(page: Page, query: string, expectLabel?: string | RegExp) {
  await focusEnd(page)
  await page.keyboard.type('/' + query)
  const sel = page.locator('.suggest .result.sel')
  await expect(sel).toBeVisible()
  if (expectLabel) await expect(sel).toContainText(expectLabel)
  await page.keyboard.press('Enter')
}

/** Put the caret on a new empty line at the end. A fresh page starts with a todo, and slash commands need a line start or a space before them. */
export async function focusEnd(page: Page) {
  // the editor is rebuilt once the page's shared text arrives; a cursor placed before that falls back to the start
  const state = page.locator('.save-state').first()
  if (await state.count()) await expect(state).not.toHaveAttribute('data-state', 'connecting')
  await editorOf(page).click()
  // Ctrl+End can leave the cursor in front of the starter todo at the end of the page, so the editor itself puts it at the end
  const moved = await editorOf(page).evaluate((el) => {
    const editor = (el as HTMLElement & { editor?: { commands: { focus: (pos: 'end') => boolean } } }).editor
    return editor ? editor.commands.focus('end') : false
  })
  if (!moved) await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
}

export async function typeInEditor(page: Page, text: string) {
  await focusEnd(page)
  await page.keyboard.type(text)
}

export async function menuItem(page: Page, name: string | RegExp) {
  await page.getByTitle('More actions').click()
  await page.getByRole('button', { name }).click()
}

export const saved = (page: Page): Locator => page.getByText('Saved', { exact: true })

/** Close an app alert if one shows up shortly (e.g. a confirmation after saving). */
export async function dismissAlert(page: Page) {
  const d = dialog(page)
  try { await d.waitFor({ state: 'visible', timeout: 2000 }) } catch { return }
  await d.locator('button[type=submit]').click()
}

/** Open Settings and switch to one of its sections. */
export async function openSettings(page: Page, section: string) {
  await openView(page, 'Settings')
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: section, exact: true }).click()
}
