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
    | 'border' | 'input' | 'ring' | 'shadow-color',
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
  primary: '211 79% 66%',
  'primary-hover': '211 84% 72%',
  'primary-foreground': '220 13% 15%',
  'primary-muted': '211 40% 22%',
  'primary-soft': '211 84% 74%',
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
  ring: '211 79% 66%',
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
  primary: '212 92% 58%',
  'primary-hover': '212 95% 66%',
  'primary-foreground': '216 28% 7%',
  'primary-muted': '212 56% 21%',
  'primary-soft': '211 100% 74%',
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
  ring: '212 92% 58%',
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
  primary: '193 43% 67%',
  'primary-hover': '193 43% 74%',
  'primary-foreground': '220 16% 22%',
  'primary-muted': '200 24% 30%',
  'primary-soft': '193 43% 76%',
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
  ring: '193 43% 67%',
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

const colorSchemePalettes: Record<string, ColorScheme> = {
  'one-dark': { dark: oneDarkDark },
  github: { light: githubLightLight, dark: githubDarkDark },
  nord: { light: nordLightLight, dark: nordDark },
  vscode: { light: vscodeLight, dark: vscodeDark },
}

export const schemePresets = [
  { value: 'default', label: '默认（跟随主题色）' },
  { value: 'one-dark', label: 'One Dark' },
  { value: 'github', label: 'GitHub' },
  { value: 'nord', label: 'Nord' },
  { value: 'vscode', label: 'VS Code' },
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
  settings: Pick<Settings, 'themeMode' | 'themeColor' | 'radius' | 'colorScheme' | 'uiScale'>,
): void {
  const root = document.documentElement
  const dark = resolveDark(settings.themeMode)
  root.classList.toggle('dark', dark)
  root.style.colorScheme = dark ? 'dark' : 'light'

  // 配色方案：先清空上一套覆盖，再按当前深/浅模式套用；当前模式没有定义时回退内置令牌。
  schemeVarKeys.forEach((k) => root.style.removeProperty(`--${k}`))
  const scheme = colorSchemePalettes[settings.colorScheme || 'default']
  const palette = scheme ? (dark ? scheme.dark : scheme.light) : undefined
  if (palette) {
    Object.entries(palette).forEach(([k, v]) => root.style.setProperty(`--${k}`, v as string))
  }

  // 最小 4px：不支持把界面调成直角。其余档位按比例派生（见 index.css 的注释）：
  // lg 是控件圆角，只有基数的 0.75，否则 32px 高的图标按钮会被圆角吃掉。
  const r = Math.max(4, settings.radius)
  const lg = Math.max(4, Math.round(r * 0.75))
  const md = Math.max(3, Math.round(r * 0.625))
  const sm = Math.max(2, Math.round(r * 0.5))
  const xl = Math.round(r * 1.25)
  const xl2 = Math.round(r * 1.5)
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
  root.style.setProperty('--radius-menu-item', px(cap(nestedRadius(xl, x, lg), 36)))
  root.style.setProperty('--radius-menu-item-compact', px(cap(nestedRadius(xl, x, md), 32)))
  // Cards & items directly inside an island (section / ungrouped well / composer /
  // inbox item / sidebar row): island R = xl2, d = 1px border + 5px inset = x.
  const paneCard = nestedRadius(xl2, x, lg)
  root.style.setProperty('--radius-pane-card', px(paneCard))
  root.style.setProperty('--radius-composer', px(paneCard))
  root.style.setProperty('--radius-item', px(paneCard))
  // Items & inputs nested in a pane card: R = paneCard, d = 1px border + 5px = x.
  const itemNested = nestedRadius(paneCard, x, lg)
  root.style.setProperty('--radius-item-nested', px(itemNested))
  root.style.setProperty('--radius-composer-input', px(itemNested))
  // Import preview rows: 1px border + 5px padding = x; B = md.
  root.style.setProperty('--radius-inset-row', px(nestedRadius(lg, x, md)))
  // Diff viewport entries: 1px border + 5px padding = x; B = md.
  root.style.setProperty('--radius-diff-entry', px(nestedRadius(lg, x, md)))
  // Thread row action: 6px inset; the active row's 1px inset ring is the row edge
  // itself (stroke counts once), so both share d = x against the row arc R = paneCard.
  root.style.setProperty('--radius-row-menu', px(cap(nestedRadius(paneCard, x, lg), 24)))
  root.style.setProperty('--radius-row-menu-active', px(cap(nestedRadius(paneCard, x, lg), 24)))
  // Dialog close: non-equal corner (top-right only, 1px border + 16px offset = 17)
  // keeps its own shape constraint and does not join the x unification.
  root.style.setProperty('--radius-dialog-close', px(cap(nestedRadius(xl2, 17, lg), 32)))
  // Dialog body children: 1px border + 24px padding = 25 → r = 0.5R at the default radius.
  root.style.setProperty('--radius-dialog-child', px(nestedRadius(xl2, 25, lg)))
  // Settings nav rows: 1px border + 8px inset = 9.
  root.style.setProperty('--radius-settings-nav', px(nestedRadius(xl2, 9, lg)))
  // Batch tab close: tab R = lg, 4px inset.
  root.style.setProperty('--radius-tab-close', px(cap(nestedRadius(lg, 4, md), 20)))
  // Ungrouped well chip: well R = paneCard, 1px border + 6px inset = 7.
  root.style.setProperty('--radius-well-chip', px(nestedRadius(paneCard, 7, lg)))
  // Island header / footer corner controls: R = xl2, d = 1px border + 5px inset = x on both axes
  // (the footer row is height-aligned to 36px so vertical and horizontal distances match).
  // 几何上应是 r = R - d，但 28px 见方的图标按钮取这个值就成了胶囊，按光学上限压到 14。
  const islandCorner = cap(nestedRadius(xl2, x, lg), 14)
  root.style.setProperty('--radius-island-corner', px(islandCorner))
  // Sidebar header button: 12px inset lands in the 0.5R..1.25R band.
  root.style.setProperty('--radius-island-corner-loose', px(cap(nestedRadius(xl2, 12, lg), 24)))

  // 界面字体缩放：档位与后端 validUiScales 一致（90/100/110/125），默认档清掉内联值。
  const validScales = [90, 100, 110, 125]
  if (validScales.includes(settings.uiScale) && settings.uiScale !== 100) {
    root.style.zoom = String(settings.uiScale / 100)
  } else {
    root.style.removeProperty('zoom')
  }

  // 方案自带主色时由方案接管 primary 系列（作者已配好前景色，不再二次校正，
  // 否则会把 One Dark / Nord 这类品牌色的明度改掉）；「默认」方案才按主题色推导。
  // 光斑始终跟着最终主色走，避免出现"蓝主色 + 绿光斑"的割裂。
  const palettePrimary = palette?.primary ? parseHsl(palette.primary) : null
  if (palettePrimary) {
    applyAmbient(root, palettePrimary, dark)
    return
  }
  const picked = settings.themeColor ? hexToHsl(settings.themeColor) : null
  if (!picked) {
    ;['--primary', '--primary-hover', '--primary-foreground', '--primary-muted', '--primary-soft', '--ring'].forEach(
      (v) => root.style.removeProperty(v),
    )
    root.style.removeProperty('--ambient-1')
    root.style.removeProperty('--ambient-2')
    return
  }
  applyPrimary(root, picked, dark)
  applyAmbient(root, picked, dark)
}

/** "H S% L%" → Hsl，用于把配色方案里的主色再走一遍对比度校正。 */
function parseHsl(value: string): Hsl | null {
  const m = value.trim().match(/^(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%$/)
  if (!m) return null
  return { h: Number(m[1]), s: Number(m[2]), l: Number(m[3]) }
}

const ink: Hsl = { h: 228, s: 26, l: 9 }

function ratioToWhite(color: Hsl): number {
  return 1.05 / (luminance(color) + 0.05)
}

function ratioToInk(color: Hsl): number {
  return (luminance(color) + 0.05) / (luminance(ink) + 0.05)
}

/**
 * 实心主色的派生规则（修掉"深色模式下选深色主题色，按钮直接消失"的问题）：
 * 1. 深色模式先把明度抬进 [46, 58]：比卡片亮一档才浮得起来，又留得住白字；
 * 2. 前景在白字和深墨字之间二选一，白字带 10% 的优先权（见下）；
 * 3. 不足 4.5:1 时朝该前景有利的方向微调明度，最多 24 步。
 * 于是蓝/红/石墨配白字，青/绿/琥珀这类高亮色相配深墨字——都保持本色，不再一律压暗。
 */
function applyPrimary(root: HTMLElement, input: Hsl, dark: boolean): void {
  let fill = { ...input }
  if (dark) fill.l = clamp(Math.max(46, Math.min(58, input.l + 18)))
  // 白字有 10% 的"优先权"：红/橙这类两种前景都能达标的色相，
  // 白字观感更干脆且只需把底压深一两档；青/绿/琥珀差距太大，仍走深墨字。
  let useWhite = ratioToWhite(fill) >= ratioToInk(fill) * 0.9
  for (let i = 0; i < 24; i += 1) {
    const ratio = useWhite ? ratioToWhite(fill) : ratioToInk(fill)
    if (ratio >= 4.5) break
    const next = clamp(fill.l + (useWhite ? -1 : 1))
    if (next === fill.l) break
    fill = { ...fill, l: next }
  }

  const fg = useWhite ? '0 0% 100%' : `${ink.h} ${ink.s}% ${ink.l}%`
  // 白字需要更深的底 → 浅色模式压暗；深墨字需要更亮的底 → 提亮。
  const hover = useWhite ? clamp(dark ? fill.l + 5 : fill.l - 8) : clamp(fill.l + 6)
  const muted = dark
    ? `${fill.h} ${Math.round(fill.s * 0.32)}% 22%`
    : `${fill.h} ${Math.round(fill.s * 0.35)}% 95%`
  // 强调色同时用于正文：深色下必须比实心底亮一大截，否则 text-primary-soft 读不清。
  const softL = clamp(dark ? Math.max(fill.l + 20, 68) : fill.l - 12)
  const ringL = clamp(dark ? Math.max(fill.l + 22, 66) : fill.l + 18)

  root.style.setProperty('--primary', `${fill.h} ${fill.s}% ${fill.l}%`)
  root.style.setProperty('--primary-hover', `${fill.h} ${fill.s}% ${hover}%`)
  root.style.setProperty('--primary-foreground', fg)
  root.style.setProperty('--primary-muted', muted)
  root.style.setProperty('--primary-soft', `${fill.h} ${fill.s}% ${softL}%`)
  root.style.setProperty('--ring', `${fill.h} ${fill.s}% ${ringL}%`)
}

/** 环境光斑跟着强调色换色系：主色冷光 + 邻近色微暖，55vw / blur 70px。
 *  透明度压得很低（0.3 上下）：岛本身只有 0.64/0.7 的不透明度，
 *  光斑会被放大成整块底色，太实就成了"彩色壁纸"。 */
function applyAmbient(root: HTMLElement, base: Hsl, dark: boolean): void {
  const s1 = Math.min(52, Math.max(22, Math.round(base.s * 0.58)))
  const s2 = Math.min(40, Math.max(16, Math.round(base.s * 0.45)))
  // 第二枚取邻近色相；蓝色系例外地转到青绿（参考设计里蓝 + 青绿的对角组合）。
  const h2 = base.h >= 200 && base.h <= 250 ? base.h - 70 : base.h + 45
  // 饱和度压到主色的 1/2 上下、亮度提到 85%，才是"同色系的雾"而不是"彩色壁纸"。
  root.style.setProperty('--ambient-1', `hsl(${base.h} ${s1}% ${dark ? 34 : 85}% / ${dark ? 0.34 : 0.62})`)
  root.style.setProperty('--ambient-2', `hsl(${h2} ${s2}% ${dark ? 30 : 87}% / ${dark ? 0.24 : 0.5})`)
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
  { color: '#be123c', name: '红' },
]

export const radiusPresets = [
  { value: 4, label: '小' },
  { value: 8, label: '中' },
  { value: 12, label: '大' },
  { value: 16, label: '特大' },
]
