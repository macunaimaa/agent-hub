// Launches the built app against a temp demo hub driven by the real hub CLI: read the day, open a record, comment, search, zoom.
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(__dirname, '../..')
let app: ElectronApplication
let page: Page
let work: string

test.beforeAll(async () => {
  work = mkdtempSync(join(tmpdir(), 'agenthub-e2e-'))
  execFileSync('node', [join(root, 'scripts/make-demo.mjs'), work, '--cli'], { stdio: 'ignore' })
  app = await electron.launch({
    args: [root],
    env: { ...process.env, HUB_DIR: join(work, 'hub'), AGENTHUB_USER_DATA: join(work, 'userData') },
  })
  page = await app.firstWindow()
})

test.afterAll(async () => {
  await app.close()
  rmSync(work, { recursive: true, force: true })
})

test('opens on Activity, which asks for the projects folder first', async () => {
  await expect(page.getByRole('heading', { level: 1, name: 'Start with your projects folder' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add a folder of projects…' })).toBeVisible()
})

test('Today shows each decision and its results, nothing to approve', async () => {
  await page.locator('.ah-today-entry').click()
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  const row = page.locator('[data-entry="atlas/D-003"]').first()
  await expect(row).toContainText('15-minute cache validity at peak hours')
  await expect(page.getByRole('button', { name: /^(Approve|Postpone)$/ })).toHaveCount(0)
})

test('Today folds the open questions into one line, never decisions', async () => {
  await expect(page.locator('.ah-needs-entry')).toHaveCount(0)
  const toggle = page.locator('.ah-t-asks-toggle')
  await expect(toggle).toHaveText(/1 open question for you/)
  await expect(page.locator('[data-need]')).toHaveCount(0)
  await toggle.click()
  await expect(page.locator('[data-need="atlas/Q-001"]')).toContainText('When do we revisit the cache?')
  await expect(page.locator('[data-need="atlas/D-003"]')).toHaveCount(0)
  await page.locator('[data-need="atlas/Q-001"]').click()
  await expect(page.getByRole('button', { name: /Send answer/ })).toBeVisible()
  await page.getByRole('button', { name: 'Close details' }).click()
})

test('opens a decision from Today, and Escape puts focus back on it', async () => {
  await page.locator('.ah-today-entry').click()
  await page.locator('[data-entry="atlas/D-003"] .ah-t-heading').first().focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Open visual explanation' }).first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-entry="atlas/D-003"] .ah-t-heading').first()).toBeFocused()
  await page.locator('[data-entry="atlas/D-003"] .ah-t-heading').first().click()
})

test('writes a comment on the record through `hub annotate`', async () => {
  await page.getByPlaceholder('Write a comment').fill('Does this hold during roadworks?')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect
    .poll(() => readFileSync(join(work, 'hub/atlas/annotations.jsonl'), 'utf8'))
    .toContain('Does this hold during roadworks?')
  await expect(page.locator('.ah-thread', { hasText: 'Does this hold during roadworks?' })).toBeVisible()
})

test('searches the whole hub and opens a result', async () => {
  await page.getByPlaceholder('Search prompts, answers and records').fill('latency map')
  await expect(page.getByText(/\d+ results?/)).toBeVisible()
  await page.locator('[data-search-row="0"]').click()
  await expect(page.locator('[data-search-row]')).toHaveCount(0)
  await expect(page.getByPlaceholder('Search prompts, answers and records')).toHaveValue('latency map')
})

test('T switches home from Today to the Overview', async () => {
  await page.keyboard.press('Escape')
  await page.locator('.ah-today-entry').click()
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  await expect(page.locator('.ah-today-toggle')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('body').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('t')
  await expect(page.locator('.ah-today-toggle')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.ah-overview-entry')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()
})

test('Cmd+= and Cmd+- step the interface size, and Actual Size resets it', async () => {
  const press = (label: string) =>
    app.evaluate(({ Menu }, name) => {
      const view = Menu.getApplicationMenu()!.items.find((i) => i.label === 'View')!
      view.submenu!.items.find((i) => i.label === name && i.visible)!.click()
    }, label)
  const factor = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.getZoomFactor())
  await press('Zoom In')
  expect(await factor()).toBeCloseTo(1.1)
  await press('Zoom Out')
  await press('Zoom Out')
  expect(await factor()).toBeCloseTo(0.9)
  await press('Actual Size')
  expect(await factor()).toBe(1)
})
