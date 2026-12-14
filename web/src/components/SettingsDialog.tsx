import { useEffect, useState } from 'react'
import {
  Archive,
  Check,
  Database,
  Download,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react'
import { api } from '@/lib/api'
import { saveSettings } from '@/lib/prefs'
import { generatedTimestampTitle } from '@/lib/naming'
import { applyTheme, schemePresets } from '@/lib/theme'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useStore } from '@/store'
import type { Backup, ThemeMode } from '@/types'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const presets = ['#2563eb', '#18181b', '#0f766e', '#b45309', '#be123c', '#0891b2']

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

export function SettingsDialog({ onClose, onOpenTrash }: { onClose: () => void; onOpenTrash: () => void }) {
  const app = useStore((s) => s.app)
  const notify = useStore((s) => s.notify)
  const refreshState = useStore((s) => s.refreshState)
  const t = useT()

  const [backups, setBackups] = useState<Backup[]>([])
  const [backupDir, setBackupDir] = useState('')
  const [loading, setLoading] = useState(false)
  const [draftLimit, setDraftLimit] = useState(app?.settings.draftLimit ?? 4)
  const [confirm, setConfirm] = useState<{ title: string; description: string; run: () => Promise<void> } | null>(null)

  const settings = app?.settings

  useEffect(() => {
    void loadBackups()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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

  if (!settings || !app) return null

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('设置')}</DialogTitle>
          <DialogDescription>{t('外观、编排行为与本地数据')}</DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-5">
          <section className="space-y-2.5">
            <h3 className="flex items-center gap-2 text-[13px] font-semibold">
              <Palette className="size-4 text-primary-soft" />
              {t('外观')}
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t('主题模式')}</Label>
                <div className="flex gap-1">
                  {themeModes.map((mode) => (
                    <button
                      key={mode.value}
                      onClick={() => void saveSettings({ themeMode: mode.value })}
                      className={cn(
                        'flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg border px-1 py-2 text-[11.5px] transition-all',
                        settings.themeMode === mode.value
                          ? 'border-primary/45 bg-primary-muted/65 font-medium text-primary-soft shadow-[0_0_0_2px_hsl(var(--primary)/0.06)]'
                          : 'border-border text-muted-foreground hover:bg-accent',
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
                <div className="flex items-center gap-1.5">
                  {presets.map((color) => (
                    <button
                      key={color}
                      onClick={() => void saveSettings({ themeColor: color })}
                      className={cn(
                        'size-7 rounded-full border-[3px] border-card shadow-sm transition-transform hover:scale-110',
                        settings.themeColor.toLowerCase() === color && 'ring-2 ring-primary ring-offset-2 ring-offset-card',
                      )}
                      style={{ background: color }}
                      aria-label={color}
                    />
                  ))}
                  <input
                    type="color"
                    value={settings.themeColor || '#2563eb'}
                    onChange={(e) => {
                      applyTheme({ ...settings, themeColor: e.target.value })
                    }}
                    onBlur={(e) => void saveSettings({ themeColor: e.target.value })}
                    className="size-7 cursor-pointer rounded-full border border-border bg-transparent p-0.5 shadow-sm"
                    aria-label={t('自定义主题色')}
                  />
                </div>
              </div>
            </div>
            {/* 配色方案接管整套基础变量；主题色只在「默认」方案下生效 */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t('配色方案')}</Label>
                <Select
                  value={settings.colorScheme || 'default'}
                  onValueChange={(v) => void saveSettings({ colorScheme: v })}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {schemePresets.map((s) => (
                      <SelectItem key={s.value} value={s.value}>
                        {t(s.label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{t('语言')}</Label>
                <Select
                  value={settings.language || 'zh'}
                  onValueChange={(v) => void saveSettings({ language: v as 'zh' | 'en' })}
                >
                  <SelectTrigger className="h-9">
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
                <p className="pt-1.5 text-2xs leading-5 text-muted-foreground">{t('界面显示语言。')}</p>
              </div>
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <Label>{t('圆角')}</Label>
                <span className="text-2xs tabular-nums text-muted-foreground">{Math.max(4, settings.radius)}px</span>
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
              <p className="text-2xs text-muted-foreground">{t('最小 4px，不支持改成直角。')}</p>
            </div>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <Label>{t('字体大小')}</Label>
                <p className="mt-0.5 text-2xs text-muted-foreground">{t('整体界面的文字与控件缩放。')}</p>
              </div>
              <div className="flex gap-1">
                {uiScaleOptions.map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => void saveSettings({ uiScale: opt.value })}
                    className={cn(
                      'min-w-[64px] rounded-lg border px-2 py-2 text-[11.5px] transition-all',
                      (settings.uiScale || 100) === opt.value
                        ? 'border-primary/45 bg-primary-muted/65 font-medium text-primary-soft shadow-[0_0_0_2px_hsl(var(--primary)/0.06)]'
                        : 'border-border text-muted-foreground hover:bg-accent',
                    )}
                  >
                    {t(opt.label)}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 border-t border-border/60 pt-3">
              <div className="space-y-1.5">
                <Label>{t('方案说明')}</Label>
                <p className="pt-1.5 text-2xs leading-5 text-muted-foreground">
                  {t('选择后整套界面配色以方案为准（含深浅两种模式）；自定义主题色仅对「默认」方案生效。')}
                </p>
              </div>
            </div>
          </section>

          <section className="space-y-2.5 border-t border-border pt-4">
            <h3 className="text-[13px] font-semibold">{t('编排')}</h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label>{t('草稿批次上限')}</Label>
                  <span className="text-2xs tabular-nums text-muted-foreground">{draftLimit}</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={draftLimit}
                  onChange={(e) => setDraftLimit(Number(e.target.value))}
                  onMouseUp={(e) => void saveSettings({ draftLimit: Number((e.target as HTMLInputElement).value) })}
                  onTouchEnd={(e) => void saveSettings({ draftLimit: Number((e.target as HTMLInputElement).value) })}
                  className="pf-range"
                />
                <p className="text-2xs text-muted-foreground">{t('超过上限后需要先发送或删除草稿批次。')}</p>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label>{t('待编排区宽度')}</Label>
                  <span className="text-2xs tabular-nums text-muted-foreground">{Math.round(settings.splitRatio * 100)}%</span>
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
                  className="pf-range"
                />
                <p className="text-2xs text-muted-foreground">{t('也可以直接拖动中间的分隔条。')}</p>
              </div>
            </div>
            <div className="flex items-center justify-between gap-4 rounded-lg border border-border/75 bg-card/55 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <Label htmlFor="auto-name-format">{t('自动命名格式')}</Label>
                <p className="mt-0.5 text-2xs leading-5 text-muted-foreground">
                  {t('Thread 与 Batch 的默认命名：自增序号为 thread_3、batch_4…（重名自动顺延）；时间戳为 {ts}。', { ts: generatedTimestampTitle() })}
                </p>
              </div>
              <Select value={settings.nameFormat || 'increment'} onValueChange={(v) => void saveSettings({ nameFormat: v as 'increment' | 'timestamp' })}>
                <SelectTrigger id="auto-name-format" className="h-9 w-[132px] shrink-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="increment">{t('自增序号')}</SelectItem>
                  <SelectItem value="timestamp">{t('时间戳')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center justify-between gap-4 rounded-lg border border-border/75 bg-card/55 px-3 py-2.5">
              <div className="min-w-0">
                <Label htmlFor="auto-name-thread">{t('新建 Thread 自动命名')}</Label>
                <p className="mt-0.5 text-2xs leading-5 text-muted-foreground">
                  {t('开启后点击“新建 Thread”会直接按上面的格式创建，不再手动填写标题。')}
                </p>
              </div>
              <Switch
                id="auto-name-thread"
                checked={settings.autoNameThread}
                onCheckedChange={(checked) => void saveSettings({ autoNameThread: checked })}
              />
            </div>
            <div className="flex items-center justify-between gap-4 rounded-lg border border-border/75 bg-card/55 px-3 py-2.5">
              <div className="min-w-0">
                <Label htmlFor="show-thread-add">{t('每个 Workspace 显示“新建 Thread”按钮')}</Label>
                <p className="mt-0.5 text-2xs leading-5 text-muted-foreground">
                  {t('关闭后列表更简洁，统一从侧边栏顶部的 + 或 Workspace 菜单新建 Thread。')}
                </p>
              </div>
              <Switch
                id="show-thread-add"
                checked={settings.showThreadAddButton}
                onCheckedChange={(checked) => void saveSettings({ showThreadAddButton: checked })}
              />
            </div>
          </section>

          <section className="space-y-2.5 border-t border-border pt-4">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold">
              <Database className="size-4 text-primary-soft" />
              {t('数据')}
            </h3>
            <div className="space-y-1 rounded-lg bg-muted/40 px-3 py-2 text-2xs text-muted-foreground">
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
            <div className="max-h-[160px] space-y-1 overflow-y-auto">
              {backups.length === 0 ? (
                <p className="px-1 py-2 text-2xs text-muted-foreground">{t('还没有备份')}</p>
              ) : (
                backups.map((b) => (
                  <div key={b.name} className="flex items-center gap-2 rounded-md border border-border px-2 py-1.5 text-2xs">
                    <span className="min-w-0 flex-1 truncate">{b.name}</span>
                    <span className="shrink-0 text-muted-foreground">{(b.size / 1024 / 1024).toFixed(2)} MB</span>
                    <a
                      href={api.backupUrl(b.name)}
                      className="pf-icon-btn size-6"
                      title={t('下载备份')}
                      download
                    >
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
          </section>

          {app.passwordAuth && (
            <section className="flex items-center gap-3 rounded-xl border border-primary/15 bg-primary-muted/45 px-4 py-3">
              <ShieldCheck className="size-5 shrink-0 text-primary-soft" />
              <div className="min-w-0 flex-1">
                <h3 className="text-xs font-semibold text-foreground">{t('远程访问已保护')}</h3>
                <p className="mt-0.5 text-2xs leading-5 text-muted-foreground">{t('当前会话通过启动时设置的 Password 登录。')}</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => void logout()}>
                <LogOut />
                {t('退出登录')}
              </Button>
            </section>
          )}

          <section className="space-y-1 border-t border-border pt-4 text-2xs text-muted-foreground">
            <h3 className="text-xs font-semibold text-foreground">{t('关于')}</h3>
            <p>{t('PromptForge v{v} · 本地优先，数据只存在这台电脑上。', { v: app.version })}</p>
            <p>{t('Markdown 协议 v1，导出文件可直接重新导入。')}</p>
          </section>
        </DialogBody>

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
