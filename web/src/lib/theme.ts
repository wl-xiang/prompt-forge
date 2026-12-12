import type { Settings, ThemeMode } from '@/types'

export interface Hsl {
  h: number
  s: number
  l: number
}

export function hexToHsl(hex: string): Hsl | null {
  const m = hex.replace('#', '')
  if (m.length !== 6 && m.length !== 3) return null
  const full = m.length === 3 ? m.split('').map((c) => c + c).join('') : m
  const r = parseInt(full.slice(0, 2), 16) / 255
  const g = parseInt(full.slice(2, 4), 16) / 255
  const b = parseInt(full.slice(4, 6), 16) / 255
  if ([r, g, b].some((v) => Number.isNaN(v))) return null
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  let h = 0
  let s = 0
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0)
        break
      case g:
        h = (b - r) / d + 2
        break
      default:
        h = (r - g) / d + 4
    }
    h /= 6
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) }
}

/** Relative luminance used to pick readable text on a colour. */
function luminance({ h, s, l }: Hsl): number {
  const c = (1 - Math.abs((2 * l) / 100 - 1)) * (s / 100)
  const hp = h / 60
  const x = c * (1 - Math.abs((hp % 2) - 1))
  let [r, g, b] = [0, 0, 0]
  if (hp < 1) [r, g, b] = [c, x, 0]
  else if (hp < 2) [r, g, b] = [x, c, 0]
  else if (hp < 3) [r, g, b] = [0, c, x]
  else if (hp < 4) [r, g, b] = [0, x, c]
  else if (hp < 5) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  const m = l / 100 - c / 2
  const lin = (v: number) => {
    const s2 = v + m
    return s2 <= 0.03928 ? s2 / 12.92 : Math.pow((s2 + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

const clamp = (v: number) => Math.min(100, Math.max(0, Math.round(v)))

/**
 * Optical nested-corner radius.
 * R: outer radius; d: border + inset distance; B: standalone inner radius.
 */
export function nestedRadius(R: number, d: number, B: number): number {
  const half = R / 2
  if (d <= half) return R - d
  if (d <= R * 1.25) return half
  if (d < R * 2) {
    const progress = (d - R * 1.25) / (R * 0.75)
    return half + (B - half) * progress
  }
  return B
}

const px = (value: number) => `${Math.round(value * 100) / 100}px`
const cap = (value: number, shortSide: number) => Math.min(value, shortSide / 2)

function resolveDark(mode: ThemeMode): boolean {
  if (mode === 'dark') return true
  if (mode === 'light') return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function applyTheme(settings: Pick<Settings, 'themeMode' | 'themeColor' | 'radius'>): void {
  const root = document.documentElement
  const dark = resolveDark(settings.themeMode)
  root.classList.toggle('dark', dark)
  root.style.colorScheme = dark ? 'dark' : 'light'

  // 最小 4px：不支持把界面调成直角
  const r = Math.max(4, settings.radius)
  const lg = r
  const md = Math.max(2, r - 2)
  const sm = Math.max(2, r - 4)
  const xl = r + 4
  const xl2 = r + 8
  root.style.setProperty('--radius-lg', px(lg))
  root.style.setProperty('--radius-md', px(md))
  root.style.setProperty('--radius-sm', px(sm))
  root.style.setProperty('--radius-xl', px(xl))
  root.style.setProperty('--radius-2xl', px(xl2))
  root.style.setProperty('--radius-item', px(r))

  // Menu surface: 1px border + 6px padding = 7px. Caps are half the item height.
  root.style.setProperty('--radius-menu-item', px(cap(nestedRadius(xl, 7, r), 36)))
  root.style.setProperty('--radius-menu-item-compact', px(cap(nestedRadius(xl, 7, md), 32)))
  // Section / ungrouped well: 1px border + 12px padding = 13px.
  root.style.setProperty('--radius-section-item', px(nestedRadius(xl, 13, r)))
  // Quick composer: 1px border + 6px padding = 7px.
  root.style.setProperty('--radius-composer-input', px(nestedRadius(xl, 7, r)))
  root.style.setProperty('--radius-composer-action', px(cap(nestedRadius(xl, 7, r), 32)))
  // Import preview rows: 1px border + 12px padding = 13px; B = md.
  root.style.setProperty('--radius-inset-row', px(cap(nestedRadius(lg, 13, md), 26)))
  // Diff viewport: 1px border + 8px padding = 9px; B = md.
  root.style.setProperty('--radius-diff-entry', px(nestedRadius(lg, 9, md)))
  // Thread row action: 6px inset; the selected row adds a 1px inset ring.
  root.style.setProperty('--radius-row-menu', px(cap(nestedRadius(lg, 6, r), 24)))
  root.style.setProperty('--radius-row-menu-active', px(cap(nestedRadius(lg, 7, r), 24)))
  // Dialog close: 1px border + 16px top/right offset = 17px; 32px button.
  root.style.setProperty('--radius-dialog-close', px(cap(nestedRadius(xl2, 17, r), 32)))

  const hsl = settings.themeColor ? hexToHsl(settings.themeColor) : null
  const vars = ['--primary', '--primary-hover', '--primary-foreground', '--primary-muted', '--primary-soft', '--ring']
  if (!hsl) {
    vars.forEach((v) => root.style.removeProperty(v))
    return
  }
  // Pick the more readable foreground and nudge the background until the
  // primary button reaches WCAG AA contrast (4.5:1).
  const ink: Hsl = { h: 222, s: 32, l: 10 }
  const inkLum = luminance(ink)
  let background = { ...hsl }
  const useWhite = 1.05 / (luminance(background) + 0.05) >= (luminance(background) + 0.05) / (inkLum + 0.05)
  for (let i = 0; i < 40; i += 1) {
    const lum = luminance(background)
    const ratio = useWhite ? 1.05 / (lum + 0.05) : (lum + 0.05) / (inkLum + 0.05)
    if (ratio >= 4.5) break
    const next = clamp(background.l + (useWhite ? -2 : 2))
    if (next === background.l) break
    background = { ...background, l: next }
  }
  const fg = useWhite ? '0 0% 100%' : `${ink.h} ${ink.s}% ${ink.l}%`
  const hover = dark ? clamp(background.l + 7) : clamp(background.l - 8)
  const muted = dark
    ? `${background.h} ${Math.round(background.s * 0.3)}% 20%`
    : `${background.h} ${Math.round(background.s * 0.35)}% 94%`
  root.style.setProperty('--primary', `${background.h} ${background.s}% ${background.l}%`)
  root.style.setProperty('--primary-hover', `${background.h} ${background.s}% ${hover}%`)
  root.style.setProperty('--primary-foreground', fg)
  root.style.setProperty('--primary-muted', muted)
  const softL = dark ? clamp(background.l + 24) : clamp(background.l - 12)
  root.style.setProperty('--primary-soft', `${background.h} ${background.s}% ${softL}%`)
  root.style.setProperty('--ring', `${background.h} ${background.s}% ${clamp(background.l + 18)}%`)
}

export function watchSystemTheme(cb: () => void): () => void {
  const mq = window.matchMedia('(prefers-color-scheme: dark)')
  const handler = () => cb()
  if (mq.addEventListener) mq.addEventListener('change', handler)
  else mq.addListener(handler)
  return () => {
    if (mq.removeEventListener) mq.removeEventListener('change', handler)
    else mq.removeListener(handler)
  }
}

export const themePresets = [
  { color: '#2563eb', name: '蓝' },
  { color: '#18181b', name: '石墨' },
  { color: '#0f766e', name: '青' },
  { color: '#15803d', name: '绿' },
  { color: '#b45309', name: '琥珀' },
  { color: '#b91c1c', name: '红' },
]

export const radiusPresets = [
  { value: 4, label: '小' },
  { value: 8, label: '中' },
  { value: 12, label: '大' },
  { value: 16, label: '特大' },
]
