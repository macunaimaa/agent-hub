// Project colors: stable per name, overridable by the owner, always readable on the page.

export const PROJECT_PALETTE = ['#DB4D3D', '#F28C26', '#339E59', '#298CBF', '#735CCC', '#C74D9E', '#1A9999', '#8C734D']

/** FNV-1a 64-bit over UTF-8, so a project keeps its color across restarts and reorderings. */
export function projectColor(name: string): string {
  let hash = 0xcbf29ce484222325n
  for (const byte of new TextEncoder().encode(name)) {
    hash = ((hash ^ BigInt(byte)) * 0x100000001b3n) & 0xffffffffffffffffn
  }
  return PROJECT_PALETTE[Number((hash >> 32n) % BigInt(PROJECT_PALETTE.length))]!
}

type Rgb = [number, number, number]

const parse = (hex: string): Rgb => {
  const n = parseInt(hex.replace('#', ''), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const toHex = (rgb: Rgb) => '#' + rgb.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, '0')).join('')

function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

export const WORKSPACE = { light: '#FCFAF5', dark: '#14171A' }
export const MONITOR = { light: '#F0F0EB', dark: '#1F2126' }

/** Keep the chosen hue, but nudge toward black (light) or white (dark) until text on the page reaches 5:1. */
export function readableAccent(hex: string, mode: 'light' | 'dark'): string {
  const surface = luminance(parse(WORKSPACE[mode]))
  const rgb = parse(hex)
  const target = mode === 'dark' ? 255 : 0
  for (let i = 0; i < 24; i++) {
    const ink = luminance(rgb)
    if ((Math.max(ink, surface) + 0.05) / (Math.min(ink, surface) + 0.05) >= 5) break
    for (let c = 0; c < 3; c++) rgb[c] = rgb[c]! + (target - rgb[c]!) * 0.12
  }
  return toHex(rgb)
}

/** `color` painted over `base` at `alpha` (the workspace tint that follows the project). */
export function tint(base: string, color: string, alpha: number): string {
  const b = parse(base)
  const c = parse(color)
  return toHex([0, 1, 2].map((i) => b[i]! * (1 - alpha) + c[i]! * alpha) as Rgb)
}

export const hexToRgbInt = (hex: string): number => parseInt(hex.replace('#', ''), 16)
export const rgbIntToHex = (value: number): string => '#' + value.toString(16).padStart(6, '0')

/**
 * Two letters that stand for a project in a tag: the first letters of its first two words ("agent-hub" → "AH",
 * "oficina_conectada" → "OC"), or the first and last letter of a one-word name ("startup" → "SP").
 */
export function monogram(name: string): string {
  const words = name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
  if (words.length === 0) return '?'
  if (words.length >= 2) return (words[0]![0]! + words[1]![0]!).toUpperCase()
  const word = words[0]!
  return (word.length === 1 ? word : word[0]! + word[word.length - 1]!).toUpperCase()
}
