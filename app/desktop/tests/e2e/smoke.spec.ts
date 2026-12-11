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

test('Activity lists the open question, and the answer goes through `hub answer`', async () => {
  const questions = page.locator('.ah-node', { hasText: 'question waits for your answer' }).first()
  await expect(questions).toContainText('When do we revisit the cache?')
  await page.locator('.ah-node[data-level="1"] .ah-node-head', { hasText: 'When do we revisit the cache?' }).click()
  await page.getByLabel('Answer to When do we revisit the cache?').fill('After the March traffic study.')
  await page.getByRole('button', { name: 'Send answer' }).click()
  await expect.poll(() => readFileSync(join(work, 'hub/atlas/questions.md'), 'utf8')).toContain('After the March traffic study.')
})

test('a hub project without a folder opens its decisions, and Escape puts focus back', async () => {
  await page.locator('.ah-tree-main', { hasText: 'Other hub projects' }).click()
  await page.locator('.ah-hub-row', { hasText: 'atlas' }).first().click()
  const decision = page.locator('[data-entry="atlas/D-003"] button').first()
  await expect(page.locator('[data-entry="atlas/D-003"]').first()).toContainText('15-minute cache validity at peak hours')
  await decision.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Open visual explanation' }).first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(decision).toBeFocused()
  await decision.click()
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
