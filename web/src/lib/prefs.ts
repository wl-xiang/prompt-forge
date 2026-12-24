import { api } from '@/lib/api'
import { applyTheme } from '@/lib/theme'
import { resolveLang } from '@/lib/i18n'
import { useStore } from '@/store'
import type { Settings } from '@/types'

/** 只有这几项会改变视觉令牌；改宽度之类的不该顺带把整套主题重刷一遍。 */
const themeKeys: (keyof Settings)[] = [
  'themeMode',
  'themeColor',
  'radius',
  'colorScheme',
  'uiScale',
  'bgGradient',
  'bgGradientSpread',
  'bgGradientPosition',
  'bgSecondaryColor',
  'shadowScale',
]

const expandHex = (value: string) => {
  const h = value.toLowerCase()
  return h.length === 4 ? `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}` : h
}

/** 比较两个 hex 颜色是否相同（兼容 #fff 与 #ffffff）。 */
export const sameHexColor = (a: string, b: string) => Boolean(a && b) && expandHex(a) === expandHex(b)

/** 当辅色与主题色重合时的安全回退辅色。 */
export const fallbackSecondaryColor = (themeColor: string) =>
  expandHex(themeColor) === '#ffffff' ? '#f1f5f9' : '#ffffff'

/** Save settings, apply the theme and keep the store in sync. */
export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  const app = useStore.getState().app
  if (!app) return
  const next: Settings = { ...app.settings, ...patch }
  if (sameHexColor(next.bgSecondaryColor, next.themeColor)) {
    next.bgSecondaryColor = fallbackSecondaryColor(next.themeColor)
  }
  useStore.getState().setApp({ ...app, settings: next })
  // applyTheme 会重写几十个 CSS 变量，整页要重新计算样式；
  // 拖分栏松手后的保存只改 sidebarWidth / splitRatio，重刷主题就是那一下卡顿。
  if (themeKeys.some((key) => key in patch) || next.bgSecondaryColor !== app.settings.bgSecondaryColor) applyTheme(next)
  if ('language' in patch) {
    document.documentElement.lang = resolveLang(next.language) === 'en' ? 'en' : 'zh-CN'
  }
  try {
    const saved = await api.settings(next)
    useStore.getState().setApp(saved)
  } catch (err) {
    useStore.getState().notify((err as Error).message, 'error')
  }
}
