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
import { applyTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { useStore } from '@/store'
import type { Backup, ThemeMode } from '@/types'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/input'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const presets = ['#2563eb', '#18181b', '#0f766e', '#b45309', '#be123c', '#0891b2']

const themeModes: { value: ThemeMode; label: string; icon: typeof Monitor }[] = [
  { value: 'system', label: '跟随系统', icon: Monitor },
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
]

export function SettingsDialog({ onClose, onOpenTrash }: { onClose: () => void; onOpenTrash: () => void }) {
  const app = useStore((s) => s.app)
  const notify = useStore((s) => s.notify)
  const refreshState = useStore((s) => s.refreshState)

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
      notify(`已创建备份 ${res.created.name}`, 'success')
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setLoading(false)
    }
  }

  const restore = (name: string) => {
    setConfirm({
      title: `用备份「${name}」覆盖当前数据？`,
      description: '当前数据会先自动备份一份，然后被该备份替换。',
      run: async () => {
        await api.restore(name)
        await refreshState()
        await useStore.getState().reloadThread()
        notify('已恢复备份', 'success')
        await loadBackups()
      },
    })
  }

  const removeBackup = (name: string) => {
    setConfirm({
      title: `删除备份「${name}」？`,
      description: '备份文件会被直接删除，无法恢复。',
      run: async () => {
        const res = await api.deleteBackup(name)
        setBackups(res.backups)
        notify('已删除备份', 'success')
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
          <DialogTitle>设置</DialogTitle>
          <DialogDescription>外观、编排行为与本地数据</DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-5">
          <section className="space-y-2.5">
            <h3 className="flex items-center gap-2 text-[13px] font-semibold">
              <Palette className="size-4 text-primary-soft" />
              外观
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>主题模式</Label>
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
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>主题色</Label>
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
                    aria-label="自定义主题色"
                  />
                </div>
              </div>
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <Label>圆角</Label>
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
              <p className="text-2xs text-muted-foreground">最小 4px，不支持改成直角。</p>
            </div>
          </section>

          <section className="space-y-2.5 border-t border-border pt-4">
            <h3 className="text-[13px] font-semibold">编排</h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label>草稿批次上限</Label>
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
                <p className="text-2xs text-muted-foreground">超过上限后需要先发送或删除草稿批次。</p>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label>待编排区宽度</Label>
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
                <p className="text-2xs text-muted-foreground">也可以直接拖动中间的分隔条。</p>
              </div>
            </div>
          </section>

          <section className="space-y-2.5 border-t border-border pt-4">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold">
              <Database className="size-4 text-primary-soft" />
              数据
            </h3>
            <div className="space-y-1 rounded-lg bg-muted/40 px-3 py-2 text-2xs text-muted-foreground">
              <p className="break-all">数据目录：{app.dataDir}</p>
              <p className="break-all">默认导出目录：{app.defaultExportDir}</p>
              <p className="break-all">备份目录：{backupDir || '—'}</p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={createBackup} disabled={loading}>
                {loading ? <Loader2 className="animate-spin" /> : <Archive />}
                立即备份
              </Button>
              <Button variant="ghost" size="sm" onClick={() => void loadBackups()}>
                <RefreshCw />
                刷新
              </Button>
              <Button variant="ghost" size="sm" onClick={onOpenTrash} className="ml-auto">
                <Trash2 />
                回收站（{app.trashCount}）
              </Button>
            </div>
            <div className="max-h-[160px] space-y-1 overflow-y-auto">
              {backups.length === 0 ? (
                <p className="px-1 py-2 text-2xs text-muted-foreground">还没有备份</p>
              ) : (
                backups.map((b) => (
                  <div key={b.name} className="flex items-center gap-2 rounded-md border border-border px-2 py-1.5 text-2xs">
                    <span className="min-w-0 flex-1 truncate">{b.name}</span>
                    <span className="shrink-0 text-muted-foreground">{(b.size / 1024 / 1024).toFixed(2)} MB</span>
                    <a
                      href={api.backupUrl(b.name)}
                      className="pf-icon-btn size-6"
                      title="下载备份"
                      download
                    >
                      <Download className="size-3.5" />
                    </a>
                    <button className="pf-icon-btn size-6" title="恢复" onClick={() => restore(b.name)}>
                      <RotateCcw className="size-3.5" />
                    </button>
                    <button className="pf-icon-btn size-6" title="删除" onClick={() => removeBackup(b.name)}>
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
                <h3 className="text-xs font-semibold text-foreground">远程访问已保护</h3>
                <p className="mt-0.5 text-2xs leading-5 text-muted-foreground">当前会话通过启动时设置的 Password 登录。</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => void logout()}>
                <LogOut />
                退出登录
              </Button>
            </section>
          )}

          <section className="space-y-1 border-t border-border pt-4 text-2xs text-muted-foreground">
            <h3 className="text-xs font-semibold text-foreground">关于</h3>
            <p>PromptForge v{app.version} · 本地优先，数据只存在这台电脑上。</p>
            <p>Markdown 协议 v1，导出文件可直接重新导入。</p>
          </section>
        </DialogBody>

        <DialogFooter>
          <Button onClick={onClose}>
            <Check />
            完成
          </Button>
        </DialogFooter>

        <ConfirmDialog
          open={!!confirm}
          title={confirm?.title ?? ''}
          description={confirm?.description}
          confirmLabel="继续"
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
