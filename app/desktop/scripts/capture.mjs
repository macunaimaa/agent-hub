#!/usr/bin/env node
// Captures the main screens in light and dark with Electron's capturePage (no OS screen-capture needed).
//   node scripts/capture.mjs <outDir> (--fixture <snapshot.json> | --hub <hubDir>) [--exe <packaged app binary>] [--views a,b] [--themes light,dark]
// Needs `npm run build` first. Views: needs overview timeline item session library reader conversations
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'

const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}
const out = resolve(args[0] ?? 'shots')
mkdirSync(out, { recursive: true })
const electron = createRequire(import.meta.url)('electron')
const SELECT = { item: 'atlas|D-003' }
const views = (flag('views') ?? 'needs,overview,timeline,item,session,library,reader,conversations').split(',')
const themes = (flag('themes') ?? 'light,dark').split(',')
const userData = mkdtempSync(join(tmpdir(), 'agenthub-shot-'))

for (const theme of themes) {
  for (const view of views) {
    const file = join(out, `${view}-${theme}.png`)
    const env = {
      ...process.env,
      AGENTHUB_USER_DATA: userData,
      AGENTHUB_SHOT: file,
      AGENTHUB_VIEW: view,
      AGENTHUB_THEME: theme,
      AGENTHUB_SIZE: flag('size') ?? '1400x900',
      AGENTHUB_SELECT: flag('select') ?? SELECT[view] ?? '',
      ...(flag('fixture') ? { AGENTHUB_FIXTURE: resolve(flag('fixture')) } : {}),
      ...(flag('hub') ? { HUB_DIR: resolve(flag('hub')) } : {}),
    }
    const run = flag('exe') ? spawnSync(resolve(flag('exe')), [], { env, stdio: 'inherit' }) : spawnSync(electron, ['.'], { env, stdio: 'inherit' })
    console.log(run.status === 0 ? `ok   ${file}` : `FAIL ${file}`)
  }
}
