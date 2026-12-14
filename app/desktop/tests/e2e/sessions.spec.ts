// Launches the built app on a folder with one finished Claude Code session and no hub:
// the review's two failures (search missed a visible word; a finished session showed as running) stay fixed.
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(__dirname, '../..')
let app: ElectronApplication
let page: Page
let work: string

test.beforeAll(async () => {
  work = mkdtempSync(join(tmpdir(), 'agenthub-sessions-'))
  const project = join(work, 'projects', 'Atlas')
  const transcripts = join(work, 'claude', 'projects', 'atlas')
  mkdirSync(project, { recursive: true })
  mkdirSync(transcripts, { recursive: true })
  mkdirSync(join(work, 'userData'), { recursive: true })
  // A session file whose process is gone; Claude Code's process folder exists but is empty.
  mkdirSync(join(work, 'claude', 'sessions'), { recursive: true })
  const now = new Date().toISOString()
  const previous = new Date(Date.now() - 2 * 86400000).toISOString()
  const lines = [
    { type: 'ai-title', aiTitle: 'Revisar tempo de resposta' },
    { type: 'user', cwd: project, timestamp: previous, message: { content: 'Measure the baseline' } },
    { type: 'assistant', cwd: project, timestamp: previous, message: { content: [{ type: 'text', text: 'Baseline recorded.' }] } },
    { type: 'user', cwd: project, timestamp: now, message: { content: 'Investigue a latência de Curitiba' } },
    { type: 'assistant', cwd: project, timestamp: now, message: { content: [{ type: 'text', text: 'Concluí a análise de Curitiba. ' + 'More details. '.repeat(80) + 'NeedleAtEnd' }] } },
  ]
  writeFileSync(join(transcripts, 'demo.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n')
  // A report that cites the prompt it came from, and one label the model invented.
  const reports = join(work, 'userData', 'reports', createHash('sha1').update(project).digest('hex').slice(0, 16))
  mkdirSync(reports, { recursive: true })
  const day = now.slice(0, 10)
  writeFileSync(
    join(reports, `${day}.json`),
    JSON.stringify({
      project, day, size: 'short', generated: now, model: 'sonnet',
      text: '### Onde está\n- Analisou a latência de Curitiba. [S1.1][S7.7]',
      sources: { 'S1.1': { kind: 'prompt', file: join(transcripts, 'demo.jsonl'), turn: 1, title: 'Revisar tempo de resposta' } },
    }),
  )
  writeFileSync(join(work, 'userData', 'settings.json'), JSON.stringify({ workspaceRoots: [join(work, 'projects')], reportsAuto: false, claudePath: '/usr/bin/false' }))
  app = await electron.launch({
    args: [root],
    env: { ...process.env, HUB_DIR: join(work, 'no-hub'), CLAUDE_CONFIG_DIR: join(work, 'claude'), AGENTHUB_USER_DATA: join(work, 'userData') },
  })
  page = await app.firstWindow()
})

test.afterAll(async () => {
  await app.close()
  rmSync(work, { recursive: true, force: true })
})

test('shows a finished session as recent, never as open, without a hub installed', async () => {
  await expect(page.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible()
  await expect(page.getByText('Revisar tempo de resposta').first()).toBeVisible()
  await expect(page.getByText('Open in Claude Code')).toHaveCount(0)
  await expect(page.getByLabel('Claude is working')).toHaveCount(0)
})

test('finds a word of a prompt, accents ignored, and opens that prompt', async () => {
  await page.getByPlaceholder('Search prompts, answers and records').fill('latencia curitiba')
  const hit = page.locator('.ah-hit-row').first()
  await expect(hit).toContainText('Revisar tempo de resposta')
  await expect(hit).toContainText('your prompt')
  await hit.click()
  await expect(page.locator('.ah-prompt-full, .ah-node-title', { hasText: 'Investigue a latência de Curitiba' }).first()).toBeVisible()
  await expect(page.getByPlaceholder('Search prompts, answers and records')).toHaveValue('latencia curitiba')
})

test('a report citation opens the prompt it cites; an invented one is not shown', async () => {
  await page.keyboard.press('Escape')
  await page.locator('.ah-tree-main', { hasText: 'Atlas' }).first().click()
  const report = page.locator('.ah-report')
  await expect(report).toContainText('Analisou a latência de Curitiba.')
  await expect(report).not.toContainText('S7.7')
  await report.getByRole('link', { name: 'View prompt 2' }).click()
  await expect(page.locator('.ah-prompt-full, .ah-node-title', { hasText: 'Investigue a latência de Curitiba' }).first()).toBeVisible()
})

test('selecting an older day opens only its prompts until full history is requested', async () => {
  const date = new Date(Date.now() - 2 * 86400000).toLocaleDateString('sv')
  await page.locator(`[data-day="${date}"]`).click()
  await page.locator('[data-node^="session:"] > button').first().click()
  await expect(page.locator('.ah-prompts')).toContainText('Baseline recorded.')
  await expect(page.locator('.ah-prompts')).not.toContainText('Curitiba')
  await page.getByRole('button', { name: /Show full session/ }).click()
  await expect(page.locator('.ah-prompts')).toContainText('Curitiba')
})

test('search reveals the end of a folded answer and highlights the match', async () => {
  await page.getByPlaceholder('Search prompts, answers and records').fill('NeedleAtEnd')
  await page.locator('.ah-hit-row').first().click()
  await expect(page.locator('.ah-reply[data-folded]')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => CSS.highlights.get('search-hit')?.size)).toBe(1)
})
