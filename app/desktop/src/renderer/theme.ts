// Agent Hub's look on top of Astryx: warm paper, one project-colored accent, compact sans type.
// Everything is a token override on the neutral theme; nothing touches :root.
import { defineTheme } from '@astryxdesign/core/theme'
import { neutralTheme } from '@astryxdesign/theme-neutral'
import { MONITOR, WORKSPACE, projectColor, readableAccent, tint } from './domain/colors'

// Inter ships with the app (local file, no network); the system font stands in if it ever fails to load.
const SANS = "'Inter Variable', system-ui, -apple-system, 'Segoe UI', 'Helvetica Neue', Roboto, 'Noto Sans', sans-serif"

const MONO = "ui-monospace, 'SF Mono', 'Cascadia Mono', Menlo, Consolas, 'DejaVu Sans Mono', monospace"

export const DEFAULT_ACCENT = '#DB4D3D'

const withAlpha = (hex: string, alpha: number): string => {
  const n = parseInt(hex.replace('#', ''), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

const cache = new Map<string, ReturnType<typeof defineTheme>>()

/** The base look tinted with one accent (the selected project's color, or a state color for one control). */
export function accentTheme(accent: string, options: { tintPage?: boolean; fill?: boolean } = {}) {
  const key = `${accent}|${options.tintPage ? 'page' : 'plain'}|${options.fill ? 'fill' : 'ink'}`
  const hit = cache.get(key)
  if (hit) return hit
  // `fill`: the accent is a button background under white text, so it stays the same in both modes.
  const light = options.fill ? accent : readableAccent(accent, 'light')
  const dark = options.fill ? accent : readableAccent(accent, 'dark')
  const page = options.tintPage
  const theme = defineTheme({
    name: `agent-hub-${key.replace(/[^a-z0-9]/gi, '')}`,
    extends: neutralTheme,
    typography: {
      scale: { base: 13, ratio: 1.16 },
      body: { family: 'Inter Variable', fallbacks: SANS.replace("'Inter Variable', ", '') },
      heading: { family: 'Inter Variable', fallbacks: SANS.replace("'Inter Variable', ", ''), weight: 'semibold' },
      code: { family: 'ui-monospace', fallbacks: MONO.replace('ui-monospace, ', '') },
    },
    tokens: {
      '--color-accent': [light, dark],
      '--color-on-accent': '#FFFFFF',
      '--color-accent-muted': [withAlpha(light, 0.16), withAlpha(dark, 0.2)],
      '--color-text-accent': [light, dark],
      '--color-icon-accent': [light, dark],
      '--color-background-body': page
        ? [tint(WORKSPACE.light, accent, 0.018), tint(WORKSPACE.dark, accent, 0.025)]
        : [WORKSPACE.light, WORKSPACE.dark],
      '--color-background-surface': [WORKSPACE.light, WORKSPACE.dark],
      '--color-background-card': ['rgba(255, 255, 255, 0.78)', 'rgba(255, 255, 255, 0.045)'],
      '--color-background-popover': ['#FFFFFF', '#2A2C31'],
      '--color-text-primary': ['#221F1D', '#EDEBE9'],
      // Secondary text dark enough to read at a glance (about 8:1 light, 9:1 dark), not just to pass.
      '--color-text-secondary': ['#4E4843', '#BBB5B0'],
      '--color-border': ['rgba(34, 31, 29, 0.10)', 'rgba(255, 255, 255, 0.11)'],
      '--color-border-emphasized': ['rgba(34, 31, 29, 0.22)', 'rgba(255, 255, 255, 0.24)'],
      '--radius-container': '8px',
    },
    localTokens: {
      '--ah-sidebar': page
        ? [tint(MONITOR.light, accent, 0.03), tint(MONITOR.dark, accent, 0.04)]
        : [MONITOR.light, MONITOR.dark],
      '--ah-accent': [light, dark],
      '--ah-row': ['rgba(255, 255, 255, 0.62)', 'rgba(255, 255, 255, 0.035)'],
      '--ah-ink-soft': ['rgba(34, 31, 29, 0.74)', 'rgba(237, 235, 233, 0.74)'],
      '--ah-hairline': ['rgba(34, 31, 29, 0.09)', 'rgba(255, 255, 255, 0.10)'],
      '--ah-green': '#40BD73',
      '--ah-amber': '#F5AD2E',
      '--ah-red': '#EB524D',
      '--ah-expired': ['#C21F24', '#FF857A'],
      '--ah-impact': ['#C24305', '#FF9957'],
      '--ah-warning': ['#A86100', '#FFC766'],
    },
  })
  cache.set(key, theme)
  return theme
}

export const projectTheme = (name: string | null, override?: string) =>
  accentTheme(override ?? (name ? projectColor(name) : DEFAULT_ACCENT), { tintPage: true })

/** "Open visual explanation": teal fill. */
export const explanationTheme = () => accentTheme('#00707B', { fill: true })
