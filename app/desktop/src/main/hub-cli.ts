// Runs the Python hub CLI. Reads parse once through shared/parse; writes only go through CLI commands.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { AnnotateInput } from '@shared/ipc'
import type { Snapshot, StatusReply } from '@shared/model'
import { parseSnapshot, parseStatusReply } from '@shared/parse'

interface PythonCommand {
  command: string
  prefix: string[]
}

const CANDIDATES: PythonCommand[] =
  process.platform === 'win32'
    ? [
        { command: 'py', prefix: ['-3'] },
        { command: 'python', prefix: [] },
      ]
    : [
        { command: 'python3', prefix: [] },
        { command: 'python', prefix: [] },
      ]

function probe(candidate: PythonCommand): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(candidate.command, [...candidate.prefix, '--version'], { windowsHide: true })
    child.on('error', () => resolve(false))
    child.on('close', (code) => resolve(code === 0))
  })
}

export class HubCli {
  private detected: PythonCommand | null = null

  constructor(
    private hubDir: string,
    private pythonOverride: string,
  ) {}

  configure(hubDir: string, pythonOverride: string): void {
    this.hubDir = hubDir
    this.pythonOverride = pythonOverride
    this.detected = null
  }

  get dir(): string {
    return this.hubDir
  }

  get script(): string {
    return join(this.hubDir, 'hub.py')
  }

  get installed(): boolean {
    return existsSync(this.script)
  }

  async pythonLabel(): Promise<string> {
    const python = await this.python()
    return [python.command, ...python.prefix].join(' ')
  }

  private async python(): Promise<PythonCommand> {
    if (this.pythonOverride.trim()) return { command: this.pythonOverride.trim(), prefix: [] }
    if (this.detected) return this.detected
    for (const candidate of CANDIDATES) {
      if (await probe(candidate)) return (this.detected = candidate)
    }
    throw new Error('Python 3 was not found. Install it or set its path in Settings.')
  }

  async run(args: string[], stdin?: string): Promise<string> {
    if (!this.installed) {
      throw new Error(`The hub was not found at ${this.hubDir}. Run: python3 hub/hub.py install`)
    }
    const python = await this.python()
    return new Promise((resolve, reject) => {
      const child = spawn(python.command, [...python.prefix, this.script, ...args], {
        env: { ...process.env, HUB_DIR: this.hubDir, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      const out: Buffer[] = []
      const err: Buffer[] = []
      const timer = setTimeout(() => child.kill(), 60_000)
      child.stdout.on('data', (chunk: Buffer) => out.push(chunk))
      child.stderr.on('data', (chunk: Buffer) => err.push(chunk))
      child.on('error', (error) => {
        clearTimeout(timer)
        reject(error)
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        const stdout = Buffer.concat(out).toString('utf8')
        if (code === 0) return resolve(stdout)
        const stderr = Buffer.concat(err).toString('utf8').trim()
        reject(new Error(stderr || `The hub command failed (exit ${code}).`))
      })
      child.stdin.end(stdin ?? '')
    })
  }

  async snapshot(): Promise<Snapshot> {
    return parseSnapshot(await this.run(['snapshot']))
  }

  async setStatus(gid: string, state: string): Promise<StatusReply> {
    return parseStatusReply(await this.run(['status', gid, state]))
  }

  async answer(gid: string, text: string): Promise<void> {
    // `hub answer` joins its arguments as plain text; it never parses options after the id.
    await this.run(['answer', gid, text])
  }

  async annotate(input: AnnotateInput): Promise<void> {
    const { project, type, text, target } = input
    const args = ['annotate', project, '--type', type]
    switch (target.type) {
      case 'item':
        args.push('--target-item', target.id)
        break
      case 'viz':
        args.push('--target-viz', target.file)
        // `=` keeps argparse from reading a snippet that starts with "-" as an option.
        if (target.exact) args.push(`--exact=${target.exact}`, `--prefix=${target.prefix}`, `--suffix=${target.suffix}`)
        break
      case 'session':
        args.push('--target-session', target.file)
        break
      case 'project':
        break
    }
    args.push('--text', '-')
    await this.run(args, text)
  }

  async reply(project: string, threadId: string, text: string): Promise<void> {
    await this.run(['reply', project, threadId, '--author', 'owner', '--text', '-'], text)
  }

  async promote(project: string, threadId: string): Promise<void> {
    await this.run(['promote', project, threadId])
  }

  async archive(project: string, threadId: string): Promise<void> {
    await this.run(['archive', project, threadId])
  }

  async activate(project: string | null): Promise<void> {
    await this.run(project ? ['activate', project] : ['activate', '--none'])
  }

  async importHtml(project: string, source: string): Promise<void> {
    await this.run(['import-html', project, source])
  }
}
