import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, FileText, Plus, RefreshCw } from 'lucide-react'
import { api, onUnauthorized } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { generatedThreadTitle } from '@/lib/naming'
import { saveSettings } from '@/lib/prefs'
import { cn } from '@/lib/utils'
import { applyTheme, watchSystemTheme } from '@/lib/theme'
import { useStore } from '@/store'
import { UiContext, type UiApi } from '@/components/ui-context'
import { TooltipProvider } from '@/components/ui/checkbox'
import { TopBar } from '@/components/TopBar'
import { Sidebar } from '@/components/Sidebar'
import { ThreadView } from '@/components/ThreadView'
import { ToastViewport } from '@/components/Toast'
import { PromptDialog } from '@/components/PromptDialog'
import { OptimizeDialog, type OptimizeTarget } from '@/components/OptimizeDialog'
import { ImportDialog } from '@/components/ImportDialog'
import { ExportDialog } from '@/components/ExportDialog'
import { SettingsDialog } from '@/components/SettingsDialog'
import { TrashDialog } from '@/components/TrashDialog'
import { LoginScreen } from '@/components/LoginScreen'
import { Button } from '@/components/ui/button'

const sidebarCollapsedKey = 'promptforge.sidebarCollapsed'
const topBarCollapsedKey = 'promptforge.topBarCollapsed'

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function clampSidebarWidth(px: number): number {
  const max = Math.min(520, Math.round(window.innerWidth * 0.42))
  return Math.max(200, Math.min(max, Math.round(px)))
}

export default function App() {
  const t = useT()
  const ready = useStore((s) => s.ready)
  const app = useStore((s) => s.app)
  const fatalError = useStore((s) => s.fatalError)
  const thread = useStore((s) => s.thread)
  const init = useStore((s) => s.init)
  const openThread = useStore((s) => s.openThread)
  const refreshState = useStore((s) => s.refreshState)

  const [promptBatch, setPromptBatch] = useState<string | null>(null)
  const [optimizeTarget, setOptimizeTarget] = useState<OptimizeTarget | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [trashOpen, setTrashOpen] = useState(false)
  const [authRequired, setAuthRequired] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => readFlag(sidebarCollapsedKey))
  const [topBarCollapsed, setTopBarCollapsed] = useState(() => readFlag(topBarCollapsedKey))
  const [topBarAnimating, setTopBarAnimating] = useState(false)
  const [sidebarWidth, setSidebarWidth] = useState(260)
  const [resizingSidebar, setResizingSidebar] = useState(false)
  const sidebarDrag = useRef<{ id: number; startX: number; startWidth: number; latest: number } | null>(null)
  const topBarTimer = useRef<number | undefined>(undefined)
  const saveTimer = useRef<number | undefined>(undefined)

  const settings = app?.settings

  useEffect(() => {
    localStorage.setItem(sidebarCollapsedKey, sidebarCollapsed ? '1' : '0')
  }, [sidebarCollapsed])

  useEffect(() => {
    localStorage.setItem(topBarCollapsedKey, topBarCollapsed ? '1' : '0')
  }, [topBarCollapsed])

  /**
   * 顶栏收起时用 overflow-hidden 裁掉内容；展开后必须放开，
   * 否则搜索下拉会被 46px 高的容器裁掉。只在动画期间临时裁切。
   */
  const setTopBarOpen = useCallback((open: boolean) => {
    setTopBarAnimating(true)
    setTopBarCollapsed(!open)
    if (topBarTimer.current) window.clearTimeout(topBarTimer.current)
    topBarTimer.current = window.setTimeout(() => setTopBarAnimating(false), 240)
  }, [])

  useEffect(() => {
    return () => {
      if (topBarTimer.current) window.clearTimeout(topBarTimer.current)
    }
  }, [])

  /**
   * 只在设置里的宽度真的变了才回写本地状态。
   * 早先依赖里带了 resizingSidebar：松手那一刻 resizingSidebar 翻 false，
   * 而保存还在 420ms 防抖里没落盘，于是先把宽度弹回旧值、等 PUT 回来再跳回去——就是那下闪动。
   * 拖动中（sidebarDrag 存在）也不回写，避免旧的 PUT 响应把正在拖的宽度拽走。
   */
  const settingsSidebarWidth = settings?.sidebarWidth
  useEffect(() => {
    if (settingsSidebarWidth == null || sidebarDrag.current) return
    const next = clampSidebarWidth(settingsSidebarWidth)
    setSidebarWidth((cur) => (Math.abs(cur - next) < 1 ? cur : next))
  }, [settingsSidebarWidth])

  useEffect(() => {
    const unsubscribe = onUnauthorized((_message, mode) => {
      if (mode === 'password') {
        setAuthRequired(true)
        setPromptBatch(null)
        setOptimizeTarget(null)
        setImportOpen(false)
        setExportOpen(false)
        setSettingsOpen(false)
        setTrashOpen(false)
      }
    })
    void init()
    return unsubscribe
  }, [init])

  const retryAuth = async () => {
    useStore.setState({ ready: false, app: null, thread: null, toast: null, fatalError: null })
    setAuthRequired(false)
    await init()
  }

  useEffect(() => {
    if (!settings) return
    applyTheme(settings)
    if (settings.themeMode !== 'system') return
    return watchSystemTheme(() => applyTheme(settings))
  }, [settings])

  useEffect(() => {
    const onKey = async (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey
      if (!mod || event.key.toLowerCase() !== 'z' || event.shiftKey) return
      const target = event.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      const current = useStore.getState().thread
      if (!current) return
      event.preventDefault()
      try {
        const res = await api.undo(current.thread.id)
        useStore.getState().applyThread(res.thread)
        useStore.getState().notify(res.undone ? t('已撤销上一步') : t('没有可撤销的操作'), res.undone ? 'success' : 'info')
      } catch (err) {
        useStore.getState().notify((err as Error).message, 'error')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const ui = useMemo<UiApi>(
    () => ({
      openImport: () => setImportOpen(true),
      openExport: (threadId) => {
        void (async () => {
          if (threadId && useStore.getState().thread?.thread.id !== threadId) {
            await useStore.getState().openThread(threadId)
            // 打开失败时 openThread 已经提示过，别把上一个 Thread 的导出框弹出来。
            if (useStore.getState().thread?.thread.id !== threadId) return
          }
          setExportOpen(true)
        })()
      },
      openSettings: () => setSettingsOpen(true),
      openPrompt: (batchId) => setPromptBatch(batchId),
      openOptimize: (target) => setOptimizeTarget(target),
    }),
    [],
  )

  const persistSidebarWidth = useCallback((px: number) => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => {
      void saveSettings({ sidebarWidth: clampSidebarWidth(px) })
    }, 420)
  }, [])

  /** 侧边栏的分隔条自己拖动；比 Panel 更容易和折叠动画共存。 */
  const startSidebarResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (sidebarCollapsed) return
    event.preventDefault()
    sidebarDrag.current = {
      id: event.pointerId,
      startX: event.clientX,
      startWidth: sidebarWidth,
      latest: sidebarWidth,
    }
    setResizingSidebar(true)
    event.currentTarget.setPointerCapture(event.pointerId)
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'col-resize'
  }

  const moveSidebarResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = sidebarDrag.current
    if (!drag || drag.id !== event.pointerId) return
    const next = clampSidebarWidth(drag.startWidth + (event.clientX - drag.startX))
    drag.latest = next
    setSidebarWidth(next)
  }

  const endSidebarResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = sidebarDrag.current
    if (!drag || drag.id !== event.pointerId) return
    sidebarDrag.current = null
    setResizingSidebar(false)
    document.body.style.userSelect = ''
    document.body.style.cursor = ''
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    persistSidebarWidth(drag.latest)
  }

  useEffect(() => {
    return () => {
      document.body.style.userSelect = ''
      document.body.style.cursor = ''
    }
  }, [])

  const createFirstThread = async () => {
    if (!app) return
    const ws = app.workspaces[0]
    if (!ws) return
    const title = app.settings.autoNameThread
      ? generatedThreadTitle({ format: app.settings.nameFormat, existing: ws.threads.map((t) => t.title) })
      : 'Untitled Thread'
    const res = await api.createThread(ws.id, title)
    useStore.getState().setApp(res.state)
    await openThread(res.thread.thread.id)
    await refreshState()
  }

  if (authRequired || (ready && !app && fatalError === '需要登录密码')) {
    return <LoginScreen onSuccess={() => void retryAuth()} />
  }

  if (ready && !app && fatalError) {
    return (
      <div className="flex h-full items-center justify-center bg-background px-6">
        <div className="max-w-md rounded-2xl border border-destructive/25 bg-card p-6 text-center shadow-overlay">
          <p className="text-base font-semibold">{t('无法连接工作区')}</p>
          <p className="mt-2 break-words text-[13px] leading-6 text-muted-foreground">{fatalError}</p>
          <Button className="mt-5" onClick={() => void retryAuth()}>
            <RefreshCw />
            {t('重新连接')}
          </Button>
        </div>
      </div>
    )
  }

  if (!ready || !app) {
    return (
      <div className="flex h-full items-center justify-center bg-background text-xs text-muted-foreground">
        <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-card px-4 py-3 shadow-soft">
          <span className="size-2 animate-pulse rounded-full bg-primary" />
          <span>{t('正在打开工作区…')}</span>
        </div>
      </div>
    )
  }

  return (
    <UiContext.Provider value={ui}>
      <TooltipProvider delayDuration={250} skipDelayDuration={200}>
        {/* island 四周统一留 x（6px），与所有嵌套圆角的 d 相等 */}
        <div className="relative flex h-full flex-col bg-[hsl(var(--shell))] p-[var(--pf-gap)] text-foreground">
          {/* 顶栏：高度收起到 0，内容保持固定高度被裁切，展开时有滑出的感觉 */}
          <div
            className={cn(
              'relative z-20 shrink-0 transition-[height] duration-200 ease-out',
              topBarCollapsed || topBarAnimating ? 'overflow-hidden' : 'overflow-visible',
            )}
            style={{ height: topBarCollapsed ? 0 : 46 }}
          >
            <TopBar onOpenTrash={() => setTrashOpen(true)} onCollapseTopBar={() => setTopBarOpen(false)} />
          </div>

          <div
            className="relative flex min-h-0 flex-1 transition-[margin] duration-200 ease-out"
            style={{ marginTop: topBarCollapsed ? 0 : 'var(--pf-gap)' }}
          >
            <div
              className={cn(
                'relative z-20 shrink-0 overflow-hidden transition-[width] duration-200 ease-out',
                !sidebarCollapsed && 'pf-island',
                resizingSidebar && 'transition-none',
              )}
              style={{ width: sidebarCollapsed ? 0 : sidebarWidth }}
            >
              <div className="h-full" style={{ width: Math.max(0, sidebarWidth - 2) }}>
                <Sidebar />
              </div>
            </div>

            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={t('调整侧边栏宽度')}
              onPointerDown={startSidebarResize}
              onPointerMove={moveSidebarResize}
              onPointerUp={endSidebarResize}
              onPointerCancel={endSidebarResize}
              onLostPointerCapture={endSidebarResize}
              className={cn('pf-resize-handle z-10 shrink-0', sidebarCollapsed && 'pointer-events-none w-0')}
            />

            <main className="flex min-h-0 min-w-0 flex-1 flex-col">
              {thread ? (
                <ThreadView thread={thread} />
              ) : (
                <div className="pf-island relative flex flex-1 flex-col items-center justify-center overflow-hidden text-center">
                  <div className="pointer-events-none absolute h-80 w-80 rounded-full bg-primary/[0.055] blur-3xl" />
                  {/* 居中的装饰卡离 island 边缘很远（d ≥ 2R），半径收敛回独立值 B */}
                  <div className="relative flex flex-col items-center rounded-lg border border-border/70 bg-card/80 px-10 py-9 shadow-soft">
                    <span className="mb-5 flex size-14 items-center justify-center rounded-lg bg-primary-muted text-primary-soft">
                      <FileText className="size-7" strokeWidth={1.6} />
                    </span>
                    <p className="text-[17px] font-semibold tracking-[-0.025em]">{t('开始一个新的 Thread')}</p>
                    <p className="mt-2 max-w-[360px] text-[13px] leading-6 text-muted-foreground">
                      {t('按项目或阶段归档提示词，把零散条目编排成下一次高质量对话。')}
                    </p>
                    <Button size="lg" className="mt-6" onClick={createFirstThread} disabled={!app?.workspaces.length}>
                      <Plus />
                      {t('新建 Thread')}
                    </Button>
                  </div>
                </div>
              )}
            </main>

            {/* 侧栏折叠/展开：只在边线中段留一小块热区，其余边线交给拖动分隔条 */}
            <div
              className="group absolute top-1/2 z-40 flex h-10 w-1.5 -translate-y-1/2 items-center justify-center"
              style={{ left: sidebarCollapsed ? -3 : sidebarWidth - 6 }}
            >
              <button
                type="button"
                onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
                title={sidebarCollapsed ? t('展开侧边栏') : t('收起侧边栏')}
                aria-label={sidebarCollapsed ? t('展开侧边栏') : t('收起侧边栏')}
                className={cn(
                  'pointer-events-none absolute left-1/2 top-1/2 flex size-[22px] shrink-0 -translate-y-1/2 items-center justify-center rounded-full border border-primary/35 bg-card text-primary-soft opacity-0 shadow-[inset_0_1px_0_hsl(0_0%_100%/0.10),0_0_0_3px_hsl(var(--primary)/0.10),0_6px_16px_-6px_hsl(var(--primary)/0.55)] transition-all duration-150 group-hover:pointer-events-auto group-hover:opacity-100 hover:border-primary/60 hover:text-primary hover:shadow-[inset_0_1px_0_hsl(0_0%_100%/0.14),0_0_0_4px_hsl(var(--primary)/0.18),0_8px_22px_-6px_hsl(var(--primary)/0.70)] focus-visible:pointer-events-auto focus-visible:opacity-100',
                  sidebarCollapsed ? 'translate-x-0' : '-translate-x-1/2',
                )}
              >
                {sidebarCollapsed ? <ChevronRight className="size-3.5" /> : <ChevronLeft className="size-3.5" />}
              </button>
            </div>
          </div>

          {/* 顶栏收起后，只剩这条细边可以把它重新拉出来（收起按钮本身在顶栏右上角） */}
          {topBarCollapsed && (
            <div className="group absolute inset-x-0 z-40 flex h-1.5 items-center justify-center" style={{ top: 5 }}>
              <button
                type="button"
                onClick={() => setTopBarOpen(true)}
                title={t('展开顶栏')}
                aria-label={t('展开顶栏')}
                className="pointer-events-none absolute left-1/2 top-1/2 flex size-[22px] shrink-0 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-primary/35 bg-card text-primary-soft opacity-0 shadow-[inset_0_1px_0_hsl(0_0%_100%/0.10),0_0_0_3px_hsl(var(--primary)/0.10),0_6px_16px_-6px_hsl(var(--primary)/0.55)] transition-all duration-150 group-hover:pointer-events-auto group-hover:opacity-100 hover:border-primary/60 hover:text-primary hover:shadow-[inset_0_1px_0_hsl(0_0%_100%/0.14),0_0_0_4px_hsl(var(--primary)/0.18),0_8px_22px_-6px_hsl(var(--primary)/0.70)] focus-visible:pointer-events-auto focus-visible:opacity-100"
              >
                <ChevronDown className="size-3.5" />
              </button>
            </div>
          )}
        </div>

        {promptBatch && <PromptDialog batchId={promptBatch} onClose={() => setPromptBatch(null)} />}
        {optimizeTarget && <OptimizeDialog target={optimizeTarget} onClose={() => setOptimizeTarget(null)} />}
        {importOpen && <ImportDialog onClose={() => setImportOpen(false)} />}
        {exportOpen && <ExportDialog onClose={() => setExportOpen(false)} />}
        {settingsOpen && (
          <SettingsDialog
            onClose={() => setSettingsOpen(false)}
            onOpenTrash={() => {
              setSettingsOpen(false)
              setTrashOpen(true)
            }}
          />
        )}
        {trashOpen && <TrashDialog onClose={() => setTrashOpen(false)} />}
        <ToastViewport />
      </TooltipProvider>
    </UiContext.Provider>
  )
}
