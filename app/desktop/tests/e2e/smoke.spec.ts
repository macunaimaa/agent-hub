// Launches the built app against a temp demo hub driven by the real hub CLI: load, accept a proposal, undo.
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(__dirname, '../..')
let app: ElectronApplication
let page: Page
let work: string
let decisions: string

const statusOf = (id: string): string => {
  const text = readFileSync(decisions, 'utf8')
  const block = text.split(/^## /m).find((b) => b.startsWith(id))
  return /^- status: (.*)$/m.exec(block ?? '')?.[1] ?? ''
}

test.beforeAll(async () => {
  work = mkdtempSync(join(tmpdir(), 'agenthub-e2e-'))
  execFileSync('node', [join(root, 'scripts/make-demo.mjs'), work, '--cli'], { stdio: 'ignore' })
  decisions = join(work, 'hub/atlas/decisions.md')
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

test('opens on Today, and Needs you greets the owner', async () => {
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  await page.locator('.ah-needs-entry:not(.ah-today-entry)').click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Good (morning|afternoon|evening|night), Ana\./)
  await expect(page.getByText('things are waiting for you')).toBeVisible()
  await expect(page.locator('[data-need="atlas/D-003"]')).toContainText('15-minute cache validity at peak hours')
})

test('accepts a proposal through the CLI, then undoes it', async () => {
  expect(statusOf('D-003')).toBe('proposed')
  const card = page.locator('[data-need="atlas/D-003"]')
  await card.getByRole('button', { name: 'Approve', exact: true }).click()

  await expect(page.getByText('atlas/D-003 approved', { exact: true }).first()).toBeVisible()
  await expect(page.locator('[data-need="atlas/D-003"]')).toHaveCount(0)
  await expect.poll(() => statusOf('D-003')).toBe('accepted')

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('Undone', { exact: true }).first()).toBeVisible()
  await expect.poll(() => statusOf('D-003')).toBe('proposed')
  await expect(page.locator('[data-need="atlas/D-003"]')).toHaveCount(1)
})

test('opens a record in the project timeline with its details', async () => {
  await page.locator('[data-need="atlas/D-003"]').getByRole('button', { name: 'Details' }).click()
  await expect(page.getByText('The agent proposed this decision')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open visual explanation' }).first()).toBeVisible()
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
  await page.getByPlaceholder('Search the hub').fill('latency map')
  await expect(page.getByText(/\d+ results?/)).toBeVisible()
  await page.locator('[data-search-row="0"]').click()
  await expect(page.getByPlaceholder('Search the hub')).toHaveValue('')
})

test('Today shows only what was decided and done today, and T turns it off', async () => {
  await page.keyboard.press('Escape')
  await page.locator('.ah-today-entry').click()
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  await expect(page.locator('.ah-today-toggle')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('body').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('t')
  await expect(page.locator('.ah-today-toggle')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.ah-needs-entry:not(.ah-today-entry)')).toHaveAttribute('aria-current', 'page')
})
