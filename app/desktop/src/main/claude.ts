// Runs Claude Code headless for the app's own short writing jobs (reports, prompt descriptions).
import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'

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

/** One plain text answer: no settings, hooks, MCP servers or tools, and no session left behind. */
export async function askClaude(prompt: string, model: string, claudePath: string, timeout = 180_000): Promise<string> {
  const claude = await findClaude(claudePath)
  return run(
    claude,
    ['-p', '--model', model, '--setting-sources', '', '--strict-mcp-config', '--tools', '', '--no-session-persistence', '--output-format', 'text'],
    { cwd: tmpdir(), input: prompt, timeout },
  )
}
