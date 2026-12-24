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

/**
 * 配色方案：覆盖 :root 的基础调色板变量（值均为 "H S% L%"）。
 * 浅色向方案只带 light，深色向方案只带 dark；当前模式缺省时回退内置浅/深色令牌。
 */
type SchemeVars = Partial<
  Record<
    | 'background' | 'shell' | 'foreground' | 'card' | 'card-foreground'
    | 'popover' | 'popover-foreground' | 'primary' | 'primary-hover'
    | 'primary-foreground' | 'primary-muted' | 'primary-soft'
    | 'secondary' | 'secondary-foreground' | 'muted' | 'muted-foreground'
    | 'accent' | 'accent-foreground' | 'destructive' | 'destructive-foreground'
    | 'success' | 'success-foreground' | 'warning'
    | 'border' | 'input' | 'ring' | 'shadow-color'
    | 'fg-primary' | 'fg-secondary' | 'fg-tertiary' | 'fg-quiet'
    | 'success-muted' | 'success-strong' | 'warning-muted' | 'warning-strong' | 'danger-muted'
    | 'glass-panel-opacity' | 'glass-popover-opacity' | 'glass-blur' | 'glass-saturation'
    | 'glass-edge' | 'glass-edge-opacity' | 'glass-sheen' | 'glass-accent' | 'glass-highlight-opacity'
    | 'ambient-primary' | 'ambient-secondary' | 'ambient-tertiary' | 'ambient-linear'
    | 'item-opacity' | 'section-opacity' | 'strip',
    string
  >
>

interface ColorScheme {
  light?: SchemeVars
  dark?: SchemeVars
}

/** Atom One Dark（深色） */
const oneDarkDark: SchemeVars = {
  background: '220 13% 18%',
  shell: '220 16% 14%',
  foreground: '220 9% 71%',
  card: '220 13% 15%',
  'card-foreground': '220 9% 71%',
  popover: '221 14% 13%',
  'popover-foreground': '220 9% 71%',
  primary: '211 92% 46%',
  'primary-hover': '211 95% 50%',
  'primary-foreground': '0 0% 100%',
  'primary-muted': '211 55% 22%',
  'primary-soft': '211 100% 70%',
  secondary: '219 13% 23%',
  'secondary-foreground': '220 9% 71%',
  muted: '218 14% 20%',
  'muted-foreground': '219 9% 56%',
  accent: '220 12% 26%',
  'accent-foreground': '220 12% 84%',
  destructive: '355 62% 65%',
  'destructive-foreground': '220 13% 15%',
  success: '96 41% 62%',
  'success-foreground': '220 13% 15%',
  warning: '40 65% 69%',
  border: '218 14% 28%',
  input: '217 12% 30%',
  ring: '211 92% 54%',
  'shadow-color': '220 30% 3%',
}

/** GitHub Dark（深色） */
const githubDarkDark: SchemeVars = {
  background: '216 28% 7%',
  shell: '216 60% 3%',
  foreground: '212 18% 92%',
  card: '215 21% 11%',
  'card-foreground': '212 18% 92%',
  popover: '213 15% 13%',
  'popover-foreground': '212 18% 92%',
  primary: '212 92% 46%',
  'primary-hover': '212 95% 51%',
  'primary-foreground': '0 0% 100%',
  'primary-muted': '212 65% 21%',
  'primary-soft': '211 100% 70%',
  secondary: '214 12% 17%',
  'secondary-foreground': '212 18% 92%',
  muted: '216 13% 15%',
  'muted-foreground': '215 10% 58%',
  accent: '215 11% 19%',
  'accent-foreground': '212 18% 92%',
  destructive: '0 90% 63%',
  'destructive-foreground': '216 28% 7%',
  success: '134 42% 48%',
  'success-foreground': '216 28% 7%',
  warning: '41 70% 48%',
  border: '214 12% 22%',
  input: '214 12% 26%',
  ring: '212 92% 54%',
  'shadow-color': '216 60% 2%',
}

/** GitHub Light（浅色；深色模式复用 GitHub Dark） */
const githubLightLight: SchemeVars = {
  background: '0 0% 100%',
  shell: '216 20% 95%',
  foreground: '215 14% 14%',
  card: '0 0% 100%',
  'card-foreground': '215 14% 14%',
  popover: '0 0% 100%',
  'popover-foreground': '215 14% 14%',
  primary: '212 92% 45%',
  'primary-hover': '212 92% 38%',
  'primary-foreground': '0 0% 100%',
  'primary-muted': '204 100% 94%',
  'primary-soft': '212 96% 35%',
  secondary: '216 16% 93%',
  'secondary-foreground': '215 14% 20%',
  muted: '216 20% 96%',
  'muted-foreground': '212 10% 38%',
  accent: '216 20% 95%',
  'accent-foreground': '215 14% 18%',
  destructive: '353 86% 47%',
  'destructive-foreground': '0 0% 100%',
  success: '145 65% 30%',
  'success-foreground': '0 0% 100%',
  warning: '44 100% 30%',
  border: '210 16% 85%',
  input: '210 16% 80%',
  ring: '212 92% 45%',
  'shadow-color': '215 25% 27%',
}

/** Nord（深色 + Polar Night） */
const nordDark: SchemeVars = {
  background: '220 16% 22%',
  shell: '220 17% 15%',
  foreground: '220 26% 94%',
  card: '220 16% 28%',
  'card-foreground': '220 26% 94%',
  popover: '219 16% 32%',
  'popover-foreground': '220 26% 94%',
  primary: '205 78% 38%',
  'primary-hover': '205 80% 44%',
  'primary-foreground': '0 0% 100%',
  'primary-muted': '205 40% 24%',
  'primary-soft': '193 50% 70%',
  secondary: '219 16% 32%',
  'secondary-foreground': '220 26% 94%',
  muted: '220 16% 28%',
  'muted-foreground': '218 14% 68%',
  accent: '219 16% 32%',
  'accent-foreground': '220 26% 94%',
  destructive: '355 37% 57%',
  'destructive-foreground': '220 16% 22%',
  success: '83 29% 65%',
  'success-foreground': '220 16% 22%',
  warning: '41 74% 73%',
  border: '220 16% 36%',
  input: '219 16% 40%',
  ring: '205 78% 50%',
  'shadow-color': '220 30% 5%',
}

/** Nord Light（Snow Storm） */
const nordLightLight: SchemeVars = {
  background: '220 26% 94%',
  shell: '220 16% 89%',
  foreground: '220 16% 22%',
  card: '0 0% 100%',
  'card-foreground': '220 16% 22%',
  popover: '0 0% 100%',
  'popover-foreground': '220 16% 22%',
  primary: '213 32% 52%',
  'primary-hover': '213 32% 45%',
  'primary-foreground': '0 0% 100%',
  'primary-muted': '205 30% 90%',
  'primary-soft': '213 40% 40%',
  secondary: '213 16% 92%',
  'secondary-foreground': '220 16% 24%',
  muted: '220 20% 91%',
  'muted-foreground': '219 12% 40%',
  accent: '220 20% 91%',
  'accent-foreground': '220 16% 24%',
  destructive: '355 45% 48%',
  'destructive-foreground': '0 0% 100%',
  success: '96 35% 38%',
  'success-foreground': '0 0% 100%',
  warning: '41 74% 40%',
  border: '213 20% 83%',
  input: '213 18% 76%',
  ring: '213 32% 52%',
  'shadow-color': '215 25% 27%',
}

/** VS Code Dark+（编辑器 #1E1E1E / 侧栏 #252526 / 状态栏蓝 #007ACC） */
const vscodeDark: SchemeVars = {
  background: '0 0% 12%',
  shell: '0 0% 9%',
  foreground: '0 0% 83%',
  card: '240 3% 15%',
  'card-foreground': '0 0% 83%',
  popover: '240 3% 13%',
  'popover-foreground': '0 0% 83%',
  primary: '204 100% 40%',
  'primary-hover': '204 100% 47%',
  'primary-foreground': '0 0% 100%',
  'primary-muted': '210 52% 31%',
  'primary-soft': '204 100% 65%',
  secondary: '0 0% 20%',
  'secondary-foreground': '0 0% 83%',
  muted: '0 0% 18%',
  'muted-foreground': '0 0% 66%',
  accent: '0 0% 23%',
  'accent-foreground': '0 0% 90%',
  destructive: '0 85% 62%',
  'destructive-foreground': '0 0% 12%',
  success: '125 45% 67%',
  'success-foreground': '0 0% 12%',
  warning: '49 100% 40%',
  border: '0 0% 26%',
  input: '0 0% 30%',
  ring: '204 100% 46%',
  'shadow-color': '0 0% 0%',
}

/** VS Code Light+（编辑器 #FFFFFF / 侧栏 #F3F3F3 / 文本 #333333 / 蓝 #007ACC） */
const vscodeLight: SchemeVars = {
  background: '0 0% 100%',
  shell: '0 0% 95%',
  foreground: '0 0% 20%',
  card: '0 0% 100%',
  'card-foreground': '0 0% 20%',
  popover: '0 0% 100%',
  'popover-foreground': '0 0% 20%',
  primary: '204 100% 40%',
  'primary-hover': '204 100% 33%',
  'primary-foreground': '0 0% 100%',
  'primary-muted': '205 100% 91%',
  'primary-soft': '204 100% 30%',
  secondary: '0 0% 93%',
  'secondary-foreground': '0 0% 20%',
  muted: '0 0% 95%',
  'muted-foreground': '0 0% 38%',
  accent: '0 0% 93%',
  'accent-foreground': '0 0% 15%',
  destructive: '2 100% 45%',
  'destructive-foreground': '0 0% 100%',
  success: '117 45% 37%',
  'success-foreground': '0 0% 100%',
  warning: '45 97% 38%',
  border: '0 0% 87%',
  input: '0 0% 80%',
  ring: '204 100% 40%',
  'shadow-color': '220 25% 40%',
}

/**
 * Aurora Glass（琉璃毛玻璃）：冰川青蓝 + 海雾绿的双色环境光。
 * 面板透明、内容条目高不透明度，避免为了通透牺牲长文本可读性。
 */
const auroraLight: SchemeVars = {
  background: '196 40% 95%',
  shell: '202 44% 89%',
  foreground: '211 32% 16%',
  card: '0 0% 100%',
  'card-foreground': '211 32% 16%',
  popover: '0 0% 100%',
  'popover-foreground': '211 32% 16%',
  primary: '212 100% 47%',
  'primary-hover': '212 100% 43%',
  'primary-foreground': '0 0% 100%',
  'primary-muted': '210 100% 95%',
  'primary-soft': '212 100% 42%',
  secondary: '200 32% 92%',
  'secondary-foreground': '205 28% 22%',
  muted: '198 30% 93%',
  'muted-foreground': '204 16% 38%',
  accent: '186 46% 90%',
  'accent-foreground': '194 64% 23%',
  destructive: '0 72% 47%',
  'destructive-foreground': '0 0% 100%',
  success: '162 62% 28%',
  'success-foreground': '0 0% 100%',
  warning: '32 92% 36%',
  border: '198 28% 78%',
  input: '196 24% 69%',
  ring: '212 100% 50%',
  'shadow-color': '205 48% 20%',
  'fg-primary': '211 32% 16%',
  'fg-secondary': '207 22% 27%',
  'fg-tertiary': '204 15% 37%',
  'fg-quiet': '203 12% 46%',
  'success-muted': '158 52% 92%',
  'success-strong': '162 64% 24%',
  'warning-muted': '36 90% 92%',
  'warning-strong': '28 90% 28%',
  'danger-muted': '0 70% 95%',
  'glass-panel-opacity': '0.56',
  'glass-popover-opacity': '0.78',
  'glass-blur': '28px',
  'glass-saturation': '165%',
  'glass-edge': '0 0% 100%',
  'glass-edge-opacity': '0.88',
  'glass-sheen': '0.46',
  'glass-accent': '166 64% 45%',
  'glass-highlight-opacity': '0.62',
  'ambient-primary': '0.28',
  'ambient-secondary': '0.26',
  'ambient-tertiary': '0.20',
  'ambient-linear': '0.78',
  'item-opacity': '0.92',
  'section-opacity': '0.54',
  strip: '0.40',
}

const auroraDark: SchemeVars = {
  background: '212 36% 10%',
  shell: '214 44% 5%',
  foreground: '204 28% 93%',
  card: '206 28% 16%',
  'card-foreground': '204 28% 93%',
  popover: '206 28% 14%',
  'popover-foreground': '204 28% 93%',
  primary: '212 100% 47%',
  'primary-hover': '212 100% 51%',
  'primary-foreground': '0 0% 100%',
  'primary-muted': '212 65% 22%',
  'primary-soft': '212 100% 68%',
  secondary: '209 24% 21%',
  'secondary-foreground': '205 25% 90%',
  muted: '209 24% 18%',
  'muted-foreground': '205 16% 68%',
  accent: '195 34% 23%',
  'accent-foreground': '187 75% 84%',
  destructive: '0 72% 64%',
  'destructive-foreground': '0 0% 100%',
  success: '160 52% 54%',
  'success-foreground': '210 40% 10%',
  warning: '36 88% 64%',
  border: '203 25% 29%',
  input: '202 22% 37%',
  ring: '212 100% 56%',
  'shadow-color': '214 60% 2%',
  'fg-primary': '204 28% 94%',
  'fg-secondary': '207 18% 80%',
  'fg-tertiary': '205 14% 67%',
  'fg-quiet': '205 11% 54%',
  'success-muted': '160 42% 17%',
  'success-strong': '160 50% 66%',
  'warning-muted': '34 44% 19%',
  'warning-strong': '36 86% 70%',
  'danger-muted': '0 40% 21%',
  'glass-panel-opacity': '0.56',
  'glass-popover-opacity': '0.76',
  'glass-blur': '28px',
  'glass-saturation': '155%',
  'glass-edge': '0 0% 100%',
  'glass-edge-opacity': '0.16',
  'glass-sheen': '0.075',
  'glass-accent': '166 68% 42%',
  'glass-highlight-opacity': '0.09',
  'ambient-primary': '0.32',
  'ambient-secondary': '0.24',
  'ambient-tertiary': '0.18',
  'ambient-linear': '0.56',
  'item-opacity': '0.92',
  'section-opacity': '0.46',
  strip: '0.42',
}

const colorSchemePalettes: Record<string, ColorScheme> = {
  aurora: { light: auroraLight, dark: auroraDark },
  'one-dark': { dark: oneDarkDark },
  github: { light: githubLightLight, dark: githubDarkDark },
  nord: { light: nordLightLight, dark: nordDark },
  vscode: { light: vscodeLight, dark: vscodeDark },
}

export const schemePresets = [
  { value: 'aurora', label: '琉璃毛玻璃', swatches: ['#1783ff', '#34d399', '#e4f3f6'], glass: true },
  { value: 'default', label: '默认（跟随主题色）', swatches: ['#1783ff', '#737373', '#fbfaf9'], glass: false },
  { value: 'one-dark', label: 'One Dark', swatches: ['#61afef', '#98c379', '#282c34'], glass: false },
  { value: 'github', label: 'GitHub', swatches: ['#0969da', '#1f883d', '#f6f8fa'], glass: false },
  { value: 'nord', label: 'Nord', swatches: ['#88c0d0', '#a3be8c', '#2e3440'], glass: false },
  { value: 'vscode', label: 'VS Code', swatches: ['#007acc', '#3c3c3c', '#1e1e1e'], glass: false },
]

/** 所有可能被方案覆盖的变量，切换方案前要先清掉上一套的内联值。 */
const schemeVarKeys = Array.from(
  new Set(
    Object.values(colorSchemePalettes).flatMap((s) => [
      ...Object.keys(s.light ?? {}),
      ...Object.keys(s.dark ?? {}),
    ]),
  ),
)

export function applyTheme(
  settings: Pick<
    Settings,
    | 'themeMode'
    | 'themeColor'
    | 'radius'
    | 'colorScheme'
    | 'uiScale'
    | 'bgGradient'
    | 'bgGradientSpread'
    | 'bgGradientPosition'
    | 'bgSecondaryColor'
    | 'shadowScale'
  >,
): void {
  const root = document.documentElement
  const dark = resolveDark(settings.themeMode)
  const schemeId = settings.colorScheme || 'default'
  root.classList.toggle('dark', dark)
  root.dataset.colorScheme = schemeId
  root.style.colorScheme = dark ? 'dark' : 'light'

  // 配色方案：先清空上一套覆盖，再按当前深/浅模式套用；当前模式没有定义时回退内置令牌。
  schemeVarKeys.forEach((k) => root.style.removeProperty(`--${k}`))
  const scheme = colorSchemePalettes[schemeId]
  const palette = scheme ? (dark ? scheme.dark : scheme.light) : undefined
  if (palette) {
    Object.entries(palette).forEach(([k, v]) => root.style.setProperty(`--${k}`, v as string))
  }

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

  // 全局唯一嵌套间距 x：island 之间的边距与所有嵌套圆角的 d（描边只计一次）共用它。
  // x=6 时 d 全部落在 d ≤ 0.5R 档，父子两道弧共用圆心（r = R - d）。
  const x = 6
  root.style.setProperty('--pf-gap', px(x))

  // Menu surface: 1px border + 5px padding = x. Caps are half the item height.
  root.style.setProperty('--radius-menu-item', px(cap(nestedRadius(xl, x, r), 36)))
  root.style.setProperty('--radius-menu-item-compact', px(cap(nestedRadius(xl, x, md), 32)))
  // Cards & items directly inside an island (section / ungrouped well / composer /
  // inbox item / sidebar row): island R = xl2, d = 1px border + 5px inset = x.
  const paneCard = nestedRadius(xl2, x, r)
  root.style.setProperty('--radius-pane-card', px(paneCard))
  root.style.setProperty('--radius-composer', px(paneCard))
  root.style.setProperty('--radius-item', px(paneCard))
  // Items & inputs nested in a pane card: R = paneCard, d = 1px border + 5px = x.
  const itemNested = nestedRadius(paneCard, x, r)
  root.style.setProperty('--radius-item-nested', px(itemNested))
  root.style.setProperty('--radius-composer-input', px(itemNested))
  // Import preview rows: 1px border + 5px padding = x; B = md.
  root.style.setProperty('--radius-inset-row', px(nestedRadius(lg, x, md)))
  // Diff viewport entries: 1px border + 5px padding = x; B = md.
  root.style.setProperty('--radius-diff-entry', px(nestedRadius(lg, x, md)))
  // Thread row action: 6px inset; the active row's 1px inset ring is the row edge
  // itself (stroke counts once), so both share d = x against the row arc R = paneCard.
  root.style.setProperty('--radius-row-menu', px(cap(nestedRadius(paneCard, x, r), 24)))
  root.style.setProperty('--radius-row-menu-active', px(cap(nestedRadius(paneCard, x, r), 24)))
  // Dialog close: non-equal corner (top-right only, 1px border + 16px offset = 17)
  // keeps its own shape constraint and does not join the x unification.
  root.style.setProperty('--radius-dialog-close', px(cap(nestedRadius(xl2, 17, r), 32)))
  // Dialog body children: 1px border + 24px padding = 25 → r = 0.5R at the default radius.
  root.style.setProperty('--radius-dialog-child', px(nestedRadius(xl2, 25, lg)))
  // Settings nav rows: 1px border + 8px inset = 9.
  root.style.setProperty('--radius-settings-nav', px(nestedRadius(xl2, 9, lg)))
  // Sidebar bubbles: list px-2.5 (10px) + 1px island border = d 11 (0.5R < d <= 1.25R) -> r = 0.5R = 10.
  root.style.setProperty('--radius-sidebar-bubble', px(nestedRadius(xl2, x + 5, md)))
  // Batch tab close: tab R = lg, 4px inset.
  root.style.setProperty('--radius-tab-close', px(cap(nestedRadius(lg, 4, md), 20)))
  // Ungrouped well chip: well R = paneCard, 1px border + 6px inset = 7.
  root.style.setProperty('--radius-well-chip', px(nestedRadius(paneCard, 7, lg)))
  // Island header / footer corner controls: R = xl2, d = 1px border + 5px inset = x on both axes
  // (the footer row is height-aligned to 36px so vertical and horizontal distances match).
  const islandCorner = nestedRadius(xl2, x, lg)
  root.style.setProperty('--radius-island-corner', px(islandCorner))
  // Sidebar header button: 12px inset lands in the 0.5R..1.25R band.
  root.style.setProperty('--radius-island-corner-loose', px(cap(nestedRadius(xl2, 12, lg), 24)))

  // 全局外框阴影大小（含按钮）：--shadow-scale 缩放位移/模糊/扩散长度，--shadow-alpha 缩放不透明度（上限 1.5 防过深）。
  const shadowRatio = Math.max(0, Math.min(200, settings.shadowScale ?? 100)) / 100
  root.style.setProperty('--shadow-scale', String(Math.round(shadowRatio * 1000) / 1000))
  root.style.setProperty('--shadow-alpha', String(Math.round(Math.min(1.5, shadowRatio) * 1000) / 1000))

  // 背景双色渐变：主色取主题色（glow A 跟随高亮位置），辅色取 bgSecondaryColor（默认白，禁止与主色相同）。
  // 浓度控制所有颜色层透明度（0% 即纯底色），扩散程度控制径向透明终止位置。
  // 放在 palette.primary 提前 return 之前，确保 Aurora 等材质方案同样遵守这两个设置。
  const tint = (settings.themeColor ? hexToHsl(settings.themeColor) : null) || { h: 212, s: 100, l: 55 }
  const sec = (settings.bgSecondaryColor ? hexToHsl(settings.bgSecondaryColor) : null) || { h: 0, s: 0, l: 100 }
  const glowSat = tint.s < 15 ? tint.s : Math.min(100, Math.max(tint.s, dark ? 55 : 65))
  const bgStrength = Math.max(0, Math.min(100, settings.bgGradient ?? 40)) / 40
  const bgSpread = Math.max(0, Math.min(100, settings.bgGradientSpread ?? 60))
  // 白色/浅色辅色给较高透明度才能显出干净底色对比；饱和辅色自动降权避免涂成大面积色块。
  const secLNorm = Math.min(1, Math.max(0, (sec.l - 50) / 50))
  const secSatWeight = 1 - Math.min(1, sec.s / 100) * 0.78
  const secRawWeight = secSatWeight * (0.35 + 0.65 * secLNorm)
  const secWeight = dark ? Math.max(0.4, secRawWeight) : Math.max(0.18, secRawWeight)
  const bgBaseAlpha = dark
    ? { primary: 0.19, secRadial: 0.1, secLinear: 0.22, linear: 0.24 }
    : { primary: 0.15, secRadial: 0.62, secLinear: 0.88, linear: 0.24 }
  const fmtAlpha = (n: number) => Math.min(0.95, Math.max(0, Math.round(n * 100) / 100)).toFixed(2)
  root.style.setProperty('--bg-glow-a', `${tint.h} ${glowSat}% ${dark ? 50 : 62}%`)
  root.style.setProperty('--bg-secondary-hsl', `${sec.h} ${sec.s}% ${sec.l}%`)
  root.style.setProperty('--ambient-primary', fmtAlpha(bgBaseAlpha.primary * bgStrength))
  root.style.setProperty('--ambient-secondary', fmtAlpha(bgBaseAlpha.secRadial * secWeight * bgStrength))
  root.style.setProperty('--ambient-linear-start', fmtAlpha(bgBaseAlpha.secLinear * secWeight * bgStrength))
  root.style.setProperty('--ambient-linear', fmtAlpha(bgBaseAlpha.linear * bgStrength))
  root.style.setProperty('--bg-stop-a', `${Math.round(42 + bgSpread * 0.48)}%`)
  root.style.setProperty('--bg-stop-b', `${Math.round(38 + bgSpread * 0.5)}%`)

  // angle 是 CSS linear-gradient 的指向角（0deg=向顶部、90deg=向右、180deg=向底部、270deg=向左），
  // 100% 端（主色）落在 posA 一侧、0% 端（辅色）落在 posB 一侧，必须与 posA 方向一致，避免上下/左右颠倒。
  const bgPosMap: Record<string, { posA: [string, string]; posB: [string, string]; angle: number }> = {
    'top-left': { posA: ['-10%', '-15%'], posB: ['110%', '112%'], angle: 315 },
    'top-center': { posA: ['50%', '-28%'], posB: ['50%', '118%'], angle: 0 },
    'top-right': { posA: ['110%', '-15%'], posB: ['-10%', '112%'], angle: 45 },
    'middle-left': { posA: ['-24%', '50%'], posB: ['122%', '50%'], angle: 270 },
    center: { posA: ['50%', '46%'], posB: ['108%', '110%'], angle: 135 },
    'middle-right': { posA: ['124%', '50%'], posB: ['-22%', '50%'], angle: 90 },
    'bottom-left': { posA: ['-10%', '115%'], posB: ['110%', '-12%'], angle: 225 },
    'bottom-center': { posA: ['50%', '128%'], posB: ['50%', '-18%'], angle: 180 },
    'bottom-right': { posA: ['110%', '115%'], posB: ['-10%', '-12%'], angle: 135 },
  }
  const bgAnchor = bgPosMap[settings.bgGradientPosition || 'top-left'] ?? bgPosMap['top-left']
  root.style.setProperty('--bg-pos-a', `${bgAnchor.posA[0]} ${bgAnchor.posA[1]}`)
  root.style.setProperty('--bg-pos-b', `${bgAnchor.posB[0]} ${bgAnchor.posB[1]}`)
  root.style.setProperty('--bg-angle', `${bgAnchor.angle}deg`)

  // 界面字体缩放：档位与后端 validUiScales 一致（90/100/110/125），默认档清掉内联值。
  const validScales = [90, 100, 110, 125]
  if (validScales.includes(settings.uiScale) && settings.uiScale !== 100) {
    root.style.zoom = String(settings.uiScale / 100)
  } else {
    root.style.removeProperty('zoom')
  }

  // 方案自带主色时由方案接管 primary 系列；「默认」方案（或当前模式缺省）才按主题色推导。
  if (palette?.primary) return

  const hsl = settings.themeColor ? hexToHsl(settings.themeColor) : null
  const vars = ['--primary', '--primary-hover', '--primary-foreground', '--primary-muted', '--primary-soft', '--ring']
  if (!hsl) {
    vars.forEach((v) => root.style.removeProperty(v))
    return
  }
  // 深色模式主按钮统一使用白字（含生成 Prompt），并微调主色亮度保住 WCAG AA 4.5:1；
  // 浅色模式也优先白字，保持高饱和蓝底 + 白字的 Kimi 式主键。
  const ink: Hsl = { h: 222, s: 32, l: 10 }
  const inkLum = luminance(ink)
  let background = { ...hsl }
  const isBrandBlue = background.h >= 195 && background.h <= 240 && background.s >= 45
  const useWhite =
    dark ||
    isBrandBlue ||
    1.05 / (luminance(background) + 0.05) >= (luminance(background) + 0.05) / (inkLum + 0.05)
  for (let i = 0; i < 60; i += 1) {
    const lum = luminance(background)
    const ratio = useWhite ? 1.05 / (lum + 0.05) : (lum + 0.05) / (inkLum + 0.05)
    if (ratio >= 4.5) break
    const next = clamp(background.l + (useWhite ? -2 : 2))
    if (next === background.l) break
    background = { ...background, l: next }
  }
  const fg = useWhite ? '0 0% 100%' : `${ink.h} ${ink.s}% ${ink.l}%`
  // Kimi 式轻量 hover：只小幅偏移亮度，不把高饱和蓝压成深蓝。
  const hover = dark ? clamp(background.l + 4) : clamp(background.l - 4)
  const muted = dark
    ? `${background.h} ${Math.round(background.s * 0.65)}% 22%`
    : `${background.h} ${Math.round(background.s * 0.95)}% 95%`
  root.style.setProperty('--primary', `${background.h} ${background.s}% ${background.l}%`)
  root.style.setProperty('--primary-hover', `${background.h} ${background.s}% ${hover}%`)
  root.style.setProperty('--primary-foreground', fg)
  root.style.setProperty('--primary-muted', muted)
  const softL = dark ? clamp(background.l + 17) : clamp(background.l - 4)
  root.style.setProperty('--primary-soft', `${background.h} ${background.s}% ${softL}%`)
  root.style.setProperty('--ring', `${background.h} ${background.s}% ${dark ? clamp(background.l + 7) : clamp(background.l + 3)}%`)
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
  { color: '#1783ff', name: '蓝' },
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
