// Runs Claude Code headless for the app's own short writing jobs (reports, prompt descriptions).
import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import type { UsageEntry } from '@shared/workspace'
import type { UsageLedger } from './usage'

export function run(command: string, args: string[], options: { cwd: string; input?: string; timeout: number }): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, env: process.env, windowsHide: true, shell: process.platform === 'win32' })
    let out = ''
    let err = ''
    const timer = setTimeout(() => child.kill(), options.timeout)
    child.stdout.on('data', (d: Buffer) => (out += d.toString('utf8')))
    child.stderr.on('data', (d: Buffer) => (err += d.toString('utf8')))
    child.on('error', (e) => (clearTimeout(timer), reject(e)))
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve(out)
      else reject(new Error(err.trim() || out.trim() || `${command} exited with ${code}`))
    })
    child.stdin.end(options.input ?? '')
  })
}

/** Apps opened from the Dock do not get the shell's PATH, where `claude` usually lives (nvm, ~/.local/bin). */
let claudeBinary: Promise<string> | null = null
function findClaude(override: string): Promise<string> {
  if (override.trim()) return Promise.resolve(override.trim())
  if (process.platform === 'win32') return Promise.resolve('claude')
  claudeBinary ??= new Promise((resolve) => {
    const shell = process.env['SHELL'] || '/bin/zsh'
    execFile(shell, ['-ilc', 'command -v claude'], { timeout: 8000 }, (error, stdout) => {
      const path = stdout.trim().split('\n').pop()?.trim()
      resolve(!error && path && existsSync(path) ? path : 'claude')
    })
  })
  return claudeBinary
}

export interface AskOptions {
  model: string
  claudePath: string
  kind: UsageEntry['kind']
  project: string
  timeout?: number
}

/** Replaces Claude Code's own system prompt (about 3,000 tokens of coding instructions these jobs never use). */
const SYSTEM = 'You write short, plain, factual text for a person reading a dashboard. Follow the requested output format exactly.'

/**
 * One plain text answer: no settings, hooks, MCP servers or tools, and no session left behind.
 * Every call's tokens and cost go to the ledger, which is what the app shows as its own spending.
 */
export async function askClaude(prompt: string, options: AskOptions, ledger: UsageLedger): Promise<{ text: string; usage: UsageEntry }> {
  const claude = await findClaude(options.claudePath)
  const started = Date.now()
  const raw = await run(
    claude,
    ['-p', '--model', options.model, '--system-prompt', SYSTEM, '--setting-sources', '', '--strict-mcp-config', '--tools', '', '--no-session-persistence', '--output-format', 'json'],
    { cwd: tmpdir(), input: prompt, timeout: options.timeout ?? 180_000 },
  )
  const answer = JSON.parse(raw) as {
    result?: string
    is_error?: boolean
    total_cost_usd?: number
    usage?: { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number }
  }
  const usage = answer.usage ?? {}
  const entry: UsageEntry = {
    time: new Date().toISOString(),
    kind: options.kind,
    model: options.model,
    project: options.project,
    inputTokens: (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0),
    outputTokens: usage.output_tokens ?? 0,
    cacheTokens: usage.cache_read_input_tokens ?? 0,
    costUsd: answer.total_cost_usd ?? 0,
    ms: Date.now() - started,
  }
  ledger.record(entry)
  if (answer.is_error || typeof answer.result !== 'string') throw new Error(answer.result || 'Claude returned no text')
  return { text: answer.result, usage: entry }
}
