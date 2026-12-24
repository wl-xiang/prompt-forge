import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Archive,
  Check,
  Database,
  Download,
  Info,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  Palette,
  PanelLeft,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Workflow,
} from 'lucide-react'
import { api } from '@/lib/api'
import { sameHexColor, saveSettings } from '@/lib/prefs'
import { generatedTimestampTitle } from '@/lib/naming'
import { applyTheme, schemePresets } from '@/lib/theme'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useStore } from '@/store'
import type { Backup, BgGradientPosition, ThemeMode } from '@/types'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const presets = ['#1783ff', '#18181b', '#0f766e', '#b45309', '#be123c', '#0891b2']
/** 渐变辅色预设：以浅色/ pastel 为主，与主题色撞色（同色）的预设项会自动禁用。 */
const secondaryPresets = ['#ffffff', '#fde68a', '#fbcfe8', '#a7f3d0', '#bae6fd', '#ddd6fe']

/** 档位与后端 validUiScales 保持一致。 */
const uiScaleOptions = [
  { value: 90, label: '小 90%' },
  { value: 100, label: '默认 100%' },
  { value: 110, label: '大 110%' },
  { value: 125, label: '特大 125%' },
]

const themeModes: { value: ThemeMode; icon: typeof Monitor }[] = [
  { value: 'system', icon: Monitor },
  { value: 'light', icon: Sun },
  { value: 'dark', icon: Moon },
]

const themeModeLabels = { system: '跟随系统', light: '浅色', dark: '深色' } as const

const langOptions = [
  { value: 'zh', label: '简体中文' },
  { value: 'en', label: 'English' },
] as const

type SectionKey = 'appearance' | 'layout' | 'orchestration' | 'data' | 'about'

/** 设置项分组：左侧导航只展示标题与一行说明，右侧只渲染当前组。 */
const sections: { key: SectionKey; label: string; icon: typeof Palette; hint: string }[] = [
  { key: 'appearance', label: '外观', icon: Palette, hint: '主题、配色、圆角与字号' },
  { key: 'layout', label: '布局', icon: PanelLeft, hint: '分栏位置、宽度与侧栏按钮' },
  { key: 'orchestration', label: '编排', icon: Workflow, hint: '草稿上限与命名格式' },
  { key: 'data', label: '数据', icon: Database, hint: '目录与本地备份' },
  { key: 'about', label: '关于', icon: Info, hint: '版本与远程访问' },
]

const cardClass = 'rounded-[var(--radius-dialog-child)] border border-border/75 bg-card/55 px-3.5 py-3 shadow-xs'
const segActiveClass = 'pf-seg-btn pf-seg-btn-active font-medium text-foreground'

/** 背景渐变主高亮位置的九宫格选项：dot 为 0–8 对应的圆点下标。 */
const gradientPositionOptions: { value: BgGradientPosition; label: string; dot: number }[] = [
  { value: 'top-left', label: '左上', dot: 0 },
  { value: 'top-center', label: '顶部居中', dot: 1 },
  { value: 'top-right', label: '右上', dot: 2 },
  { value: 'middle-left', label: '左侧居中', dot: 3 },
  { value: 'center', label: '正中心', dot: 4 },
  { value: 'middle-right', label: '右侧居中', dot: 5 },
  { value: 'bottom-left', label: '左下', dot: 6 },
  { value: 'bottom-center', label: '底部居中', dot: 7 },
  { value: 'bottom-right', label: '右下', dot: 8 },
]
const segIdleClass = 'pf-seg-btn font-normal text-muted-foreground'

export function SettingsDialog({ onClose, onOpenTrash }: { onClose: () => void; onOpenTrash: () => void }) {
  const app = useStore((s) => s.app)
  const notify = useStore((s) => s.notify)
  const refreshState = useStore((s) => s.refreshState)
  const t = useT()

  const [backups, setBackups] = useState<Backup[]>([])
  const [backupDir, setBackupDir] = useState('')
  const [loading, setLoading] = useState(false)
  const [section, setSection] = useState<SectionKey>('appearance')
  const [draftLimit, setDraftLimit] = useState(app?.settings.draftLimit ?? 4)
  const [confirm, setConfirm] = useState<{ title: string; description: string; run: () => Promise<void> } | null>(null)
  /** 取色器拖动时会连发 change，攒 350ms 再落库；只靠 onBlur 的话用键盘确认颜色的场景存不下来。 */
  const colorSaveTimer = useRef<number | undefined>(undefined)
  /** 渐变滑块拖动/连按方向键会连发 change，合并 300ms 再落库，避免并发 PUT 乱序把旧值写回新值。 */
  const gradientSaveTimer = useRef<number | undefined>(undefined)
  const secondaryColorSaveTimer = useRef<number | undefined>(undefined)
  const shadowSaveTimer = useRef<number | undefined>(undefined)

  const settings = app?.settings

  useEffect(() => {
    void loadBackups()
    return () => {
      if (colorSaveTimer.current) window.clearTimeout(colorSaveTimer.current)
      if (gradientSaveTimer.current) window.clearTimeout(gradientSaveTimer.current)
      if (secondaryColorSaveTimer.current) window.clearTimeout(secondaryColorSaveTimer.current)
      if (shadowSaveTimer.current) window.clearTimeout(shadowSaveTimer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const queueColorSave = (color: string) => {
    if (colorSaveTimer.current) window.clearTimeout(colorSaveTimer.current)
    colorSaveTimer.current = window.setTimeout(() => void saveSettings({ themeColor: color }), 350)
  }

  async function loadBackups() {
    try {
      const res = await api.backups()
      setBackups(res.backups)
      setBackupDir(res.dir)
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  const createBackup = async () => {
    setLoading(true)
    try {
      const res = await api.createBackup()
      setBackups(res.backups)
      notify(t('已创建备份 {name}', { name: res.created.name }), 'success')
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setLoading(false)
    }
  }

  const restore = (name: string) => {
    setConfirm({
      title: t('用备份「{name}」覆盖当前数据？', { name }),
      description: t('当前数据会先自动备份一份，然后被该备份替换。'),
      run: async () => {
        await api.restore(name)
        await refreshState()
        await useStore.getState().reloadThread()
        notify(t('已恢复备份'), 'success')
        await loadBackups()
      },
    })
  }

  const removeBackup = (name: string) => {
    setConfirm({
      title: t('删除备份「{name}」？', { name }),
      description: t('备份文件会被直接删除，无法恢复。'),
      run: async () => {
        const res = await api.deleteBackup(name)
        setBackups(res.backups)
        notify(t('已删除备份'), 'success')
      },
    })
  }

  const logout = async () => {
    try {
      await api.logout()
      window.location.reload()
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  // 拖动时先只改本地预览，松手再落库，保证滑块和页面实时跟手。
  const previewRadius = (value: number) => {
    const current = useStore.getState().app
    if (!current) return
    const next = { ...current.settings, radius: Math.max(4, value) }
    useStore.getState().setApp({ ...current, settings: next })
    applyTheme(next)
  }

  const commitRadius = () => {
    const radius = useStore.getState().app?.settings.radius
    if (radius === undefined) return
    void saveSettings({ radius: Math.max(4, radius) })
  }

  // 背景渐变滑块：拖动时立即 applyTheme 实时预览，300ms 防抖后一次性写入最新两项值
  const previewGradient = (patch: { bgGradient?: number; bgGradientSpread?: number }) => {
    const current = useStore.getState().app
    if (!current) return
    const next = { ...current.settings, ...patch }
    useStore.getState().setApp({ ...current, settings: next })
    applyTheme(next)
    if (gradientSaveTimer.current) window.clearTimeout(gradientSaveTimer.current)
    gradientSaveTimer.current = window.setTimeout(() => {
      const latest = useStore.getState().app?.settings
      if (latest) void saveSettings({ bgGradient: latest.bgGradient, bgGradientSpread: latest.bgGradientSpread })
    }, 300)
  }

  // 渐变辅色：实时预览并防抖落库；若选中与主题色相同（含短 hex 等价）则拒绝并恢复原值。
  const previewSecondaryColor = (color: string, inputEl?: HTMLInputElement) => {
    const current = useStore.getState().app
    if (!current) return
    if (sameHexColor(color, current.settings.themeColor)) {
      useStore.getState().notify(t('辅色不能与主题色相同'), 'info')
      if (inputEl) inputEl.value = current.settings.bgSecondaryColor
      return
    }
    const next = { ...current.settings, bgSecondaryColor: color.toLowerCase() }
    useStore.getState().setApp({ ...current, settings: next })
    applyTheme(next)
    if (secondaryColorSaveTimer.current) window.clearTimeout(secondaryColorSaveTimer.current)
    secondaryColorSaveTimer.current = window.setTimeout(() => {
      const latest = useStore.getState().app?.settings
      if (latest) void saveSettings({ bgSecondaryColor: latest.bgSecondaryColor })
    }, 350)
  }

  const commitSecondaryColor = (color: string, inputEl?: HTMLInputElement) => {
    const current = useStore.getState().app
    if (!current) return
    if (sameHexColor(color, current.settings.themeColor)) {
      useStore.getState().notify(t('辅色不能与主题色相同'), 'info')
      if (inputEl) inputEl.value = current.settings.bgSecondaryColor
      return
    }
    void saveSettings({ bgSecondaryColor: color })
  }

  // 阴影大小滑块：实时预览并 300ms 防抖落库，避免并发 PUT 乱序。
  const previewShadowScale = (value: number) => {
    const current = useStore.getState().app
    if (!current) return
    const next = { ...current.settings, shadowScale: Math.max(0, Math.min(200, value)) }
    useStore.getState().setApp({ ...current, settings: next })
    applyTheme(next)
    if (shadowSaveTimer.current) window.clearTimeout(shadowSaveTimer.current)
    shadowSaveTimer.current = window.setTimeout(() => {
      const latest = useStore.getState().app?.settings
      if (latest) void saveSettings({ shadowScale: latest.shadowScale })
    }, 300)
  }

  /**
   * 取色器：value 是受控的，必须先把新颜色写回 store 再 applyTheme，
   * 否则 React 会用旧 props 把用户刚选的颜色"弹回去"。
   * 落库走 350ms 防抖，拖动取色时不至于每动一格都发一次请求。
   */
  const previewColor = (color: string) => {
    const current = useStore.getState().app
    if (!current) return
    const next = { ...current.settings, themeColor: color }
    useStore.getState().setApp({ ...current, settings: next })
    applyTheme(next)
    queueColorSave(color)
  }

  if (!settings || !app) return null

  const current = sections.find((s) => s.key === section) ?? sections[0]
  const activeScheme = schemePresets.find((s) => s.value === (settings.colorScheme || 'default')) ?? schemePresets[0]
  const activeBgPosition =
    gradientPositionOptions.find((pos) => pos.value === settings.bgGradientPosition) ?? gradientPositionOptions[0]

  const appearance = (
    <>
      <div className={cn(cardClass, 'grid grid-cols-2 gap-3')}>
        <div className="space-y-1.5">
          <Label>{t('主题模式')}</Label>
          <div className="flex gap-1">
            {themeModes.map((mode) => (
              <button
                key={mode.value}
                onClick={() => void saveSettings({ themeMode: mode.value })}
                className={cn(
                  'flex flex-1 items-center justify-center gap-1 whitespace-nowrap px-1 py-2 text-micro',
                  settings.themeMode === mode.value ? segActiveClass : segIdleClass,
                )}
              >
                <mode.icon className="size-3" />
                {t(themeModeLabels[mode.value])}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>{t('主题色')}</Label>
          <div className="flex flex-wrap items-center gap-1.5">
            {presets.map((color) => (
              <button
                key={color}
                onClick={() => void saveSettings({ themeColor: color })}
                className={cn(
                  'pf-swatch-btn relative size-7 rounded-full border-[3px] border-card ring-1 ring-border/80 transition-transform duration-150 hover:scale-110 active:scale-95',
                  settings.themeColor.toLowerCase() === color && 'ring-2 ring-primary ring-offset-2 ring-offset-card',
                )}
                style={{ background: color }}
                aria-label={color}
              />
            ))}
            <input
              type="color"
              value={settings.themeColor || '#1783ff'}
              onInput={(e) => previewColor((e.target as HTMLInputElement).value)}
              onChange={(e) => previewColor(e.target.value)}
              onBlur={(e) => void saveSettings({ themeColor: e.target.value })}
              className="size-7 cursor-pointer rounded-full border border-border bg-transparent p-0.5 shadow-sm disabled:cursor-not-allowed"
              aria-label={t('自定义主题色')}
            />
          </div>
        </div>
      </div>

      <div className={cn(cardClass, 'space-y-3')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <Label>{t('配色方案')}</Label>
            <p className="text-micro text-muted-foreground">{t('选择预设配色或材质风格；背景渐变始终跟随主题色。')}</p>
          </div>
          {activeScheme.glass && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary-muted/75 px-2.5 py-1 text-micro font-medium text-primary-soft shadow-xs">
              <Sparkles className="size-3" />
              {t('毛玻璃')}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {schemePresets.map((s) => {
            const selected = (settings.colorScheme || 'default') === s.value
            return (
              <button
                key={s.value}
                type="button"
                aria-pressed={selected}
                onClick={() => void saveSettings({ colorScheme: s.value })}
                className={cn(
                  'group flex min-w-0 flex-col gap-2 rounded-[var(--radius-inset-row)] border px-2.5 py-2 text-left transition-[border-color,background-color,box-shadow,transform]',
                  selected
                    ? 'border-primary/60 bg-primary-muted/55 shadow-[0_0_0_2px_hsl(var(--primary)/0.10)]'
                    : 'border-border/80 bg-card/75 hover:-translate-y-0.5 hover:border-primary/35 hover:bg-card',
                )}
              >
                <span
                  className="flex h-7 w-full items-center gap-1 overflow-hidden rounded-[5px] border border-black/5 p-1 shadow-inner"
                  style={{ background: s.swatches[2] }}
                  aria-hidden
                >
                  <span className="h-full flex-[1.4] rounded-[3px]" style={{ background: s.swatches[0] }} />
                  <span className="h-full flex-1 rounded-[3px]" style={{ background: s.swatches[1] }} />
                  <span className="h-full w-4 rounded-[3px] border border-black/5 bg-white/80" />
                </span>
                <span className="flex w-full items-center justify-between gap-1 text-micro font-medium text-foreground">
                  <span className="truncate">{t(s.label)}</span>
                  {selected && <Check className="size-3.5 shrink-0 text-primary-soft" />}
                </span>
              </button>
            )
          })}
        </div>

        <p className="text-micro leading-5 text-muted-foreground">
          {activeScheme.glass
            ? t('轻薄雾面与柔光折射，大面板半透明磨砂，正文条目保持高不透明度。')
            : t('主按钮在「默认」方案下跟随主题色；背景渐变始终使用上方主题色。')}
        </p>

        <div className="flex items-center justify-between gap-4 border-t border-border/60 pt-3">
          <div className="min-w-0">
            <Label htmlFor="ui-language">{t('语言')}</Label>
            <p className="mt-0.5 text-micro text-muted-foreground">{t('界面显示语言。')}</p>
          </div>
          <Select value={settings.language || 'zh'} onValueChange={(v) => void saveSettings({ language: v as 'zh' | 'en' })}>
            <SelectTrigger id="ui-language" className="h-9 w-[132px] shrink-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {langOptions.map((l) => (
                <SelectItem key={l.value} value={l.value}>
                  {l.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className={cn(cardClass, 'space-y-3')}>
        <div className="flex items-center justify-between">
          <Label>{t('背景渐变')}</Label>
          <button
            type="button"
            className="text-micro text-muted-foreground transition-colors hover:text-foreground"
            onClick={() =>
              void saveSettings({
                bgGradient: 40,
                bgGradientSpread: 60,
                bgGradientPosition: 'top-left',
                bgSecondaryColor: '#ffffff',
              })
            }
          >
            {t('重置')}
          </button>
        </div>
        <div
          className="pf-bg-preview h-10 w-full rounded-[var(--radius-sm)] border border-border/70"
          aria-hidden="true"
        />
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label>{t('渐变辅色')}</Label>
            <span className="text-micro uppercase tabular-nums text-muted-foreground">{settings.bgSecondaryColor}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {secondaryPresets.map((color) => {
              const disabled = sameHexColor(color, settings.themeColor)
              const active = !disabled && sameHexColor(settings.bgSecondaryColor, color)
              return (
                <button
                  key={color}
                  type="button"
                  disabled={disabled}
                  onClick={() => void saveSettings({ bgSecondaryColor: color })}
                  title={disabled ? t('辅色不能与主题色相同') : color}
                  data-secondary-color={color}
                  className={cn(
                    'pf-swatch-btn relative size-7 rounded-full border-[3px] border-card ring-1 ring-border/80 transition-transform duration-150',
                    disabled ? 'cursor-not-allowed opacity-30' : 'hover:scale-110 active:scale-95',
                    active && 'ring-2 ring-primary ring-offset-2 ring-offset-card',
                  )}
                  style={{ background: color }}
                  aria-label={`${t('渐变辅色')} ${color}`}
                />
              )
            })}
            <input
              type="color"
              data-testid="bg-secondary-color-input"
              value={settings.bgSecondaryColor || '#ffffff'}
              onInput={(e) => previewSecondaryColor(e.currentTarget.value, e.currentTarget)}
              onChange={(e) => previewSecondaryColor(e.currentTarget.value, e.currentTarget)}
              onBlur={(e) => {
                if (secondaryColorSaveTimer.current) window.clearTimeout(secondaryColorSaveTimer.current)
                const inputEl = e.currentTarget
                commitSecondaryColor(inputEl.value, inputEl)
              }}
              className="size-7 cursor-pointer rounded-full border border-border bg-transparent p-0.5 shadow-sm"
              aria-label={t('自定义辅色')}
            />
          </div>
          <p className="text-micro text-muted-foreground">{t('与主题色搭配成双色渐变；辅色不能与主题色相同。')}</p>
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label>{t('高亮位置')}</Label>
            <span className="text-micro text-muted-foreground">{t(activeBgPosition.label)}</span>
          </div>
          <div className="grid grid-cols-9 gap-1.5" role="radiogroup" aria-label={t('高亮位置')}>
            {gradientPositionOptions.map((pos) => {
              const active = activeBgPosition.value === pos.value
              return (
                <button
                  key={pos.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={t(pos.label)}
                  title={t(pos.label)}
                  data-position={pos.value}
                  onClick={() => void saveSettings({ bgGradientPosition: pos.value })}
                  className={cn(
                    'flex h-8 items-center justify-center rounded-md border transition-[background-color,border-color,color,box-shadow]',
                    active
                      ? 'border-primary/40 bg-primary-muted/60 text-primary shadow-xs'
                      : 'border-border/70 bg-card/80 text-muted-foreground/60 hover:border-input hover:text-foreground',
                  )}
                >
                  <span className="flex w-[21px] flex-wrap items-center justify-center gap-[3px]" aria-hidden="true">
                    {Array.from({ length: 9 }, (_, index) => (
                      <span key={index} className="flex size-[5px] items-center justify-center">
                        <span
                          className={cn(
                            'block rounded-full bg-current',
                            index === pos.dot ? 'size-[4px]' : 'size-[2px] opacity-40',
                          )}
                        />
                      </span>
                    ))}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <Label htmlFor="bg-gradient-strength" className="font-normal text-muted-foreground">
              {t('渐变浓度')}
            </Label>
            <span className="text-micro tabular-nums text-muted-foreground">{settings.bgGradient}%</span>
          </div>
          <input
            id="bg-gradient-strength"
            type="range"
            min={0}
            max={100}
            step={5}
            value={settings.bgGradient}
            onChange={(e) => previewGradient({ bgGradient: Number(e.target.value) })}
            className="pf-range"
          />
          <p className="text-micro text-muted-foreground">{t('颜色浓淡；调到 0% 即纯底色无渐变。')}</p>
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <Label htmlFor="bg-gradient-spread" className="font-normal text-muted-foreground">
              {t('渐变扩散程度')}
            </Label>
            <span className="text-micro tabular-nums text-muted-foreground">{settings.bgGradientSpread}%</span>
          </div>
          <input
            id="bg-gradient-spread"
            type="range"
            min={0}
            max={100}
            step={5}
            value={settings.bgGradientSpread}
            onChange={(e) => previewGradient({ bgGradientSpread: Number(e.target.value) })}
            className="pf-range"
          />
          <p className="text-micro text-muted-foreground">{t('数值越大，主题色渐变铺开的范围越广。')}</p>
        </div>
      </div>

      <div className={cn(cardClass, 'space-y-3')}>
        <div className="flex items-center justify-between">
          <div className="space-y-0.5">
            <Label>{t('外框阴影')}</Label>
            <p className="text-micro text-muted-foreground">{t('统一缩放面板、卡片、条目与按钮的外框投影。')}</p>
          </div>
          <button
            type="button"
            className="text-micro text-muted-foreground transition-colors hover:text-foreground"
            onClick={() => void saveSettings({ shadowScale: 100 })}
          >
            {t('重置')}
          </button>
        </div>
        <div
          className="pointer-events-none flex select-none items-center gap-3 rounded-lg border border-border/60 bg-muted/30 px-3.5 py-2.5"
          aria-hidden="true"
        >
          <div className="h-8 flex-1 rounded-lg border border-border/60 bg-card shadow-sm" />
          <div className="pf-btn pf-btn-primary h-8 rounded-lg px-3 text-xs leading-8">Prompt</div>
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <Label htmlFor="shadow-scale-range" className="font-normal text-muted-foreground">
              {t('阴影大小')}
            </Label>
            <span className="text-micro tabular-nums text-muted-foreground">{settings.shadowScale}%</span>
          </div>
          <input
            id="shadow-scale-range"
            type="range"
            min={0}
            max={200}
            step={10}
            value={settings.shadowScale}
            onChange={(e) => previewShadowScale(Number(e.target.value))}
            className="pf-range"
          />
          <p className="text-micro text-muted-foreground">{t('默认 100%；调到 0% 即关闭所有外框阴影。')}</p>
        </div>
      </div>

      <div className={cn(cardClass, 'space-y-3')}>
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <Label>{t('圆角')}</Label>
            <span className="text-micro tabular-nums text-muted-foreground">{Math.max(4, settings.radius)}px</span>
          </div>
          <input
            type="range"
            min={4}
            max={24}
            step={2}
            value={Math.max(4, settings.radius)}
            onChange={(e) => previewRadius(Number(e.target.value))}
            onPointerUp={() => commitRadius()}
            onTouchEnd={() => commitRadius()}
            onKeyUp={() => commitRadius()}
            onBlur={() => commitRadius()}
            className="pf-range"
          />
          <p className="text-micro text-muted-foreground">{t('最小 4px，不支持改成直角。')}</p>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-3">
          <div className="min-w-0">
            <Label>{t('字体大小')}</Label>
            <p className="mt-0.5 text-micro text-muted-foreground">{t('整体界面的文字与控件缩放。')}</p>
          </div>
          <div className="flex gap-1">
            {uiScaleOptions.map((opt) => (
              <button
                key={opt.value}
                onClick={() => void saveSettings({ uiScale: opt.value })}
                className={cn(
                  'min-w-[64px] px-2 py-2 text-micro',
                  (settings.uiScale || 100) === opt.value ? segActiveClass : segIdleClass,
                )}
              >
                {t(opt.label)}
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  )

  const layout = (
    <>
      <div className={cn(cardClass, 'flex items-center justify-between gap-4')}>
        <div className="min-w-0">
          <Label htmlFor="pane-order">{t('待编排区放在左侧')}</Label>
          <p className="mt-0.5 text-micro leading-5 text-muted-foreground">
            {t('关闭时 Batch 编辑区在左、待编排区在右；打开后左右互换，各自宽度会保留。')}
          </p>
        </div>
        <Switch
          id="pane-order"
          checked={settings.paneOrder === 'inbox-left'}
          onCheckedChange={(checked) => void saveSettings({ paneOrder: checked ? 'inbox-left' : 'batch-left' })}
        />
      </div>

      <div className={cn(cardClass, 'space-y-1')}>
        <div className="flex items-center justify-between">
          <Label>{t('待编排区宽度')}</Label>
          <span className="text-micro tabular-nums text-muted-foreground">{Math.round(settings.splitRatio * 100)}%</span>
        </div>
        <input
          type="range"
          min={0.15}
          max={0.45}
          step={0.01}
          value={settings.splitRatio}
          onChange={(e) =>
            useStore.getState().setApp({ ...app, settings: { ...settings, splitRatio: Number(e.target.value) } })
          }
          onMouseUp={(e) => void saveSettings({ splitRatio: Number((e.target as HTMLInputElement).value) })}
          onTouchEnd={(e) => void saveSettings({ splitRatio: Number((e.target as HTMLInputElement).value) })}
          /* 方向键调滑块不触发 pointer 事件，补一条键盘/失焦的落库路径，否则键盘用户改了不算数。 */
          onKeyUp={() => void saveSettings({ splitRatio: useStore.getState().app?.settings.splitRatio ?? settings.splitRatio })}
          onBlur={() => void saveSettings({ splitRatio: useStore.getState().app?.settings.splitRatio ?? settings.splitRatio })}
          className="pf-range"
        />
        <p className="text-micro text-muted-foreground">{t('也可以直接拖动中间的分隔条。')}</p>
      </div>

      <div className={cn(cardClass, 'flex items-center justify-between gap-4')}>
        <div className="min-w-0">
          <Label htmlFor="show-thread-add">{t('每个 Workspace 显示“新建 Thread”按钮')}</Label>
          <p className="mt-0.5 text-micro leading-5 text-muted-foreground">
            {t('关闭后列表更简洁，统一从侧边栏顶部的 + 或 Workspace 菜单新建 Thread。')}
          </p>
        </div>
        <Switch
          id="show-thread-add"
          checked={settings.showThreadAddButton}
          onCheckedChange={(checked) => void saveSettings({ showThreadAddButton: checked })}
        />
      </div>
    </>
  )

  const orchestration = (
    <>
      <div className={cn(cardClass, 'space-y-1')}>
        <div className="flex items-center justify-between">
          <Label>{t('草稿批次上限')}</Label>
          <span className="text-micro tabular-nums text-muted-foreground">{draftLimit}</span>
        </div>
        <input
          type="range"
          min={1}
          max={10}
          value={draftLimit}
          onChange={(e) => setDraftLimit(Number(e.target.value))}
          onMouseUp={(e) => void saveSettings({ draftLimit: Number((e.target as HTMLInputElement).value) })}
          onTouchEnd={(e) => void saveSettings({ draftLimit: Number((e.target as HTMLInputElement).value) })}
          onKeyUp={() => void saveSettings({ draftLimit })}
          onBlur={() => void saveSettings({ draftLimit })}
          className="pf-range"
        />
        <p className="text-micro text-muted-foreground">{t('超过上限后需要先发送或删除草稿批次。')}</p>
      </div>

      <div className={cn(cardClass, 'flex items-center justify-between gap-4')}>
        <div className="min-w-0 flex-1">
          <Label htmlFor="auto-name-format">{t('自动命名格式')}</Label>
          <p className="mt-0.5 text-micro leading-5 text-muted-foreground">
            {t('Thread 与 Batch 的默认命名：自增序号为 thread_3、batch_4…（重名自动顺延）；时间戳为 {ts}。', {
              ts: generatedTimestampTitle(),
            })}
          </p>
        </div>
        <Select
          value={settings.nameFormat || 'increment'}
          onValueChange={(v) => void saveSettings({ nameFormat: v as 'increment' | 'timestamp' })}
        >
          <SelectTrigger id="auto-name-format" className="h-9 w-[132px] shrink-0">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="increment">{t('自增序号')}</SelectItem>
            <SelectItem value="timestamp">{t('时间戳')}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className={cn(cardClass, 'flex items-center justify-between gap-4')}>
        <div className="min-w-0">
          <Label htmlFor="auto-name-thread">{t('新建 Thread 自动命名')}</Label>
          <p className="mt-0.5 text-micro leading-5 text-muted-foreground">
            {t('开启后点击“新建 Thread”会直接按上面的格式创建，不再手动填写标题。')}
          </p>
        </div>
        <Switch
          id="auto-name-thread"
          checked={settings.autoNameThread}
          onCheckedChange={(checked) => void saveSettings({ autoNameThread: checked })}
        />
      </div>
    </>
  )

  const data = (
    <>
      <div className="space-y-1 rounded-[var(--radius-dialog-child)] bg-muted/40 px-3 py-2.5 text-micro leading-5 text-muted-foreground">
        <p className="break-all">{t('数据目录')}：{app.dataDir}</p>
        <p className="break-all">{t('默认导出目录')}：{app.defaultExportDir}</p>
        <p className="break-all">{t('备份目录')}：{backupDir || '—'}</p>
      </div>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" onClick={createBackup} disabled={loading}>
          {loading ? <Loader2 className="animate-spin" /> : <Archive />}
          {t('立即备份')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => void loadBackups()}>
          <RefreshCw />
          {t('刷新')}
        </Button>
        <Button variant="ghost" size="sm" onClick={onOpenTrash} className="ml-auto">
          <Trash2 />
          {t('回收站（{n}）', { n: app.trashCount })}
        </Button>
      </div>
      <div className="max-h-[230px] space-y-1 overflow-y-auto">
        {backups.length === 0 ? (
          <p className="px-1 py-2 text-micro text-muted-foreground">{t('还没有备份')}</p>
        ) : (
          backups.map((b) => (
            <div
              key={b.name}
              className="flex items-center gap-2 rounded-[var(--radius-inset-row)] border border-border px-2 py-1.5 text-micro"
            >
              <span className="min-w-0 flex-1 truncate">{b.name}</span>
              <span className="shrink-0 text-muted-foreground">{(b.size / 1024 / 1024).toFixed(2)} MB</span>
              <a href={api.backupUrl(b.name)} className="pf-icon-btn size-6" title={t('下载备份')} download>
                <Download className="size-3.5" />
              </a>
              <button className="pf-icon-btn size-6" title={t('恢复')} onClick={() => restore(b.name)}>
                <RotateCcw className="size-3.5" />
              </button>
              <button className="pf-icon-btn size-6" title={t('删除')} onClick={() => removeBackup(b.name)}>
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))
        )}
      </div>
    </>
  )

  const about = (
    <>
      {app.passwordAuth && (
        <section className="flex items-center gap-3 rounded-[var(--radius-dialog-child)] border border-primary/15 bg-primary-muted/45 px-4 py-3">
          <ShieldCheck className="size-5 shrink-0 text-primary-soft" />
          <div className="min-w-0 flex-1">
            <h3 className="text-xs font-semibold text-foreground">{t('远程访问已保护')}</h3>
            <p className="mt-0.5 text-micro leading-5 text-muted-foreground">{t('当前会话通过启动时设置的 Password 登录。')}</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void logout()}>
            <LogOut />
            {t('退出登录')}
          </Button>
        </section>
      )}
      <div className={cn(cardClass, 'space-y-1 text-micro leading-5 text-muted-foreground')}>
        <p className="text-xs font-semibold text-foreground">
          {t('PromptForge v{v} · 本地优先，数据只存在这台电脑上。', { v: app.version })}
        </p>
        <p>{t('Markdown 协议 v1，导出文件可直接重新导入。')}</p>
      </div>
    </>
  )

  const panels: Record<SectionKey, ReactNode> = { appearance, layout, orchestration, data, about }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[min(94vw,760px)] max-w-none">
        <DialogHeader>
          <DialogTitle>{t('设置')}</DialogTitle>
          <DialogDescription>{t('外观、布局、编排与本地数据')}</DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1">
          <nav className="w-[148px] shrink-0 space-y-1 overflow-y-auto border-r border-border/60 bg-muted/25 p-2">
            {sections.map((item) => (
              <button
                key={item.key}
                onClick={() => setSection(item.key)}
                aria-current={section === item.key}
                title={t(item.hint)}
                className={cn(
                  'pf-settings-nav flex w-full items-center gap-2 rounded-[var(--radius-settings-nav)] px-2.5 py-2 text-left text-xs',
                  section === item.key ? 'pf-settings-nav-active font-medium' : '',
                )}
              >
                <item.icon className="size-3.5 shrink-0" />
                <span className="min-w-0 truncate font-medium">{t(item.label)}</span>
              </button>
            ))}
          </nav>

          <DialogBody className="w-0 flex-1 space-y-3 px-5 py-5">
            <div className="flex items-center gap-2">
              <span className="pf-icon-badge flex size-7 items-center justify-center rounded-lg">
                <current.icon className="size-4" />
              </span>
              <h3 className="text-body-sm font-semibold">{t(current.label)}</h3>
              <span className="text-micro text-muted-foreground">{t(current.hint)}</span>
            </div>
            {panels[section]}
          </DialogBody>
        </div>

        <DialogFooter>
          <Button onClick={onClose}>
            <Check />
            {t('完成')}
          </Button>
        </DialogFooter>

        <ConfirmDialog
          open={!!confirm}
          title={confirm?.title ?? ''}
          description={confirm?.description}
          confirmLabel={t('继续')}
          danger
          onConfirm={async () => {
            if (confirm) await confirm.run()
          }}
          onClose={() => setConfirm(null)}
        />
      </DialogContent>
    </Dialog>
  )
}