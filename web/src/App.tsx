import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Copy, FileText, Plus, RefreshCw } from 'lucide-react'
import { api, onUnauthorized } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { generatedThreadTitle } from '@/lib/naming'
import { saveSettings } from '@/lib/prefs'
import { setResizing } from '@/lib/resizing'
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
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'

const sidebarCollapsedKey = 'promptforge.sidebarCollapsed'
const topBarCollapsedKey = 'promptforge.topBarCollapsed'

/** 窄窗阈值：低于 1024px 三栏会被压成三条窄缝，侧栏降级为抽屉。 */
const compactQuery = '(max-width: 1023px)'

function useCompactLayout(): boolean {
  const [compact, setCompact] = useState(() => window.matchMedia(compactQuery).matches)
  useEffect(() => {
    const mq = window.matchMedia(compactQuery)
    const sync = () => setCompact(mq.matches)
    sync()
    if (mq.addEventListener) mq.addEventListener('change', sync)
    else mq.addListener(sync)
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', sync)
      else mq.removeListener(sync)
    }
  }, [])
  return compact
}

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
  const [errorCopy, setErrorCopy] = useState<'idle' | 'ok' | 'fail'>('idle')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => readFlag(sidebarCollapsedKey))
  const [topBarCollapsed, setTopBarCollapsed] = useState(() => readFlag(topBarCollapsedKey))
  const [topBarAnimating, setTopBarAnimating] = useState(false)
  const [sidebarWidth, setSidebarWidth] = useState(260)
  const [resizingSidebar, setResizingSidebar] = useState(false)
  const compact = useCompactLayout()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const sidebarDrag = useRef<{ id: number; startX: number; startWidth: number; latest: number } | null>(null)
  const sidebarRef = useRef<HTMLDivElement>(null)
  const sidebarInnerRef = useRef<HTMLDivElement>(null)
  const topBarTimer = useRef<number | undefined>(undefined)
  const saveTimer = useRef<number | undefined>(undefined)

  const settings = app?.settings

  useEffect(() => {
    localStorage.setItem(sidebarCollapsedKey, sidebarCollapsed ? '1' : '0')
  }, [sidebarCollapsed])

  useEffect(() => {
    localStorage.setItem(topBarCollapsedKey, topBarCollapsed ? '1' : '0')
  }, [topBarCollapsed])

  /** 窄窗下切换 Thread 或从宽窗缩回来时收起抽屉，避免盖住正文。 */
  const activeThreadId = thread?.thread.id
  useEffect(() => {
    if (compact) setDrawerOpen(false)
  }, [compact, activeThreadId])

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
    useStore.setState({ ready: false, app: null, thread: null, toasts: [], fatalError: null })
    setAuthRequired(false)
    await init()
  }

  /**
   * 主题只在真正影响视觉令牌的字段变化时重刷。
   * applyTheme 要重写几十个 CSS 变量、整页重算样式；拖完分栏或侧栏松手时
   * 保存回来的只是宽度，跟着重刷一遍就是那一下多余的卡顿。
   */
  const themeKey = settings
    ? [
        settings.themeMode,
        settings.themeColor,
        settings.radius,
        settings.colorScheme,
        settings.uiScale,
        settings.bgGradient,
        settings.bgGradientSpread,
        settings.bgGradientPosition,
        settings.bgSecondaryColor,
        settings.shadowScale,
      ].join('|')
    : ''
  const appliedThemeKey = useRef('')
  useEffect(() => {
    if (!settings) return
    if (themeKey !== appliedThemeKey.current) {
      appliedThemeKey.current = themeKey
      applyTheme(settings)
    }
    if (settings.themeMode !== 'system') return
    return watchSystemTheme(() => applyTheme(settings))
  }, [settings, themeKey])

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

  const keyResizeSidebar = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (sidebarCollapsed || compact) return
    const step = event.shiftKey ? 32 : 12
    let next: number | null = null
    if (event.key === 'ArrowLeft') next = sidebarWidth - step
    else if (event.key === 'ArrowRight') next = sidebarWidth + step
    if (next === null) return
    event.preventDefault()
    const clamped = clampSidebarWidth(next)
    setSidebarWidth(clamped)
    persistSidebarWidth(clamped)
  }

  /** 侧边栏的分隔条自己拖动；比 Panel 更容易和折叠动画共存。窄窗走抽屉，不参与拖拽。 */
  const startSidebarResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (sidebarCollapsed || compact) return
    event.preventDefault()
    sidebarDrag.current = {
      id: event.pointerId,
      startX: event.clientX,
      startWidth: sidebarWidth,
      latest: sidebarWidth,
    }
    setResizingSidebar(true)
    setResizing(true)
    event.currentTarget.setPointerCapture(event.pointerId)
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'col-resize'
  }

  /**
   * 侧栏宽度由 React 状态决定，但只在状态真的变时才写 DOM。
   * 拖动过程中不 setState（见 moveSidebarResize）：每帧 setState 会把侧栏列表和
   * 右侧条目整棵重渲染一遍，一帧 6ms 的脚本就是卡顿的来源。
   */
  const workspaceMounted = Boolean(ready && app)
  useLayoutEffect(() => {
    const outer = sidebarRef.current
    const inner = sidebarInnerRef.current
    if (!outer || !inner) return
    if (compact) {
      // 抽屉用固定宽度 + translate；不清掉内联宽度的话，宽窗拖出来的值会把抽屉内容挤歪
      outer.style.width = ''
      inner.style.width = ''
      return
    }
    const width = sidebarCollapsed ? 0 : sidebarWidth
    outer.style.width = `${width}px`
    inner.style.width = `${Math.max(0, width - 2)}px`
  }, [sidebarWidth, sidebarCollapsed, compact, workspaceMounted])

  const moveSidebarResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = sidebarDrag.current
    if (!drag || drag.id !== event.pointerId) return
    const next = clampSidebarWidth(drag.startWidth + (event.clientX - drag.startX))
    drag.latest = next
    // 直接改样式：拖动期间完全绕开 React，松手时才把最终值写回状态
    const outer = sidebarRef.current
    const inner = sidebarInnerRef.current
    if (outer) outer.style.width = `${next}px`
    if (inner) inner.style.width = `${Math.max(0, next - 2)}px`
  }

  const endSidebarResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = sidebarDrag.current
    if (!drag || drag.id !== event.pointerId) return
    sidebarDrag.current = null
    setResizingSidebar(false)
    setResizing(false)
    document.body.style.userSelect = ''
    document.body.style.cursor = ''
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    // 与 DOM 上的值一致，这里只做状态同步，不会再触发一次宽度跳变
    setSidebarWidth(drag.latest)
    persistSidebarWidth(drag.latest)
  }

  useEffect(() => {
    return () => {
      document.body.style.userSelect = ''
      document.body.style.cursor = ''
      // 拖到一半被卸载（切 Thread、刷新）：别把"正在拖动"的标记留给下一次挂载
      setResizing(false)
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

  /**
   * 打不开工作区时用户唯一能做的是把错误原文发给开发者，
   * 所以这里给一键复制；这个分支还没渲染 ToastViewport，反馈只能落在按钮文案上。
   */
  const copyErrorDetail = async () => {
    const detail = [
      `time: ${new Date().toISOString()}`,
      `url: ${window.location.href}`,
      `ua: ${navigator.userAgent}`,
      `error: ${fatalError ?? ''}`,
    ].join('\n')
    try {
      await navigator.clipboard.writeText(detail)
      setErrorCopy('ok')
      window.setTimeout(() => setErrorCopy('idle'), 2400)
    } catch {
      setErrorCopy('fail')
      window.setTimeout(() => setErrorCopy('idle'), 2400)
    }
  }

  if (authRequired || (ready && !app && fatalError === '需要登录密码')) {
    return <LoginScreen onSuccess={() => void retryAuth()} />
  }

  if (ready && !app && fatalError) {
    return (
      <div className="pf-app-background flex h-full items-center justify-center px-6">
        <div className="pf-glass-popover max-w-md rounded-2xl border border-destructive/25 p-6 text-center shadow-overlay">
          <p className="text-base font-semibold">{t('无法连接工作区')}</p>
          <p className="mt-2 break-words text-body-sm leading-6 text-muted-foreground">{fatalError}</p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <Button onClick={() => void retryAuth()}>
              <RefreshCw />
              {t('重新连接')}
            </Button>
            <Button variant="ghost" onClick={() => void copyErrorDetail()}>
              {errorCopy === 'ok' ? <Check /> : <Copy />}
              {errorCopy === 'ok' ? t('已复制') : errorCopy === 'fail' ? t('复制失败') : t('复制错误详情')}
            </Button>
          </div>
        </div>
      </div>
    )
  }

  /* 首屏骨架复用真实外壳的网格与间距，只替换内容节点：加载完成时不会二次跳动。 */
  if (!ready || !app) {
    return (
      <div aria-busy="true" className="flex h-full flex-col gap-[var(--pf-gap)] pf-app-background p-[var(--pf-gap)]">
        <div className="flex h-[46px] shrink-0 items-center gap-2.5 pf-glass-panel rounded-2xl border px-3 shadow-soft">
          <Skeleton className="size-9 rounded-[10px]" />
          <Skeleton className="h-3 w-24 rounded-pill" />
          <div className="ml-auto flex items-center gap-1.5">
            <Skeleton className="size-8 rounded-lg" />
            <Skeleton className="size-8 rounded-lg" />
            <Skeleton className="size-8 rounded-lg" />
          </div>
        </div>
        <div className="flex min-h-0 flex-1 gap-[var(--pf-gap)]">
          <div className="hidden w-[260px] shrink-0 space-y-2 pf-glass-panel rounded-2xl border p-3 shadow-soft sm:block">
            <Skeleton className="mb-1 h-3 w-20 rounded-pill" />
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-8 rounded-item" />
            ))}
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-[var(--pf-gap)]">
            <div className="flex-1 space-y-2 pf-glass-panel rounded-2xl border p-3 shadow-soft">
              <div className="flex items-center gap-2 px-1 pb-1">
                <Skeleton className="size-4 rounded" />
                <Skeleton className="h-3 w-16 rounded-pill" />
              </div>
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-12 rounded-item" />
              ))}
            </div>
          </div>
        </div>
        <span className="sr-only">{t('正在打开工作区…')}</span>
      </div>
    )
  }

  // 窄窗看抽屉开合，宽窗看折叠状态；两者共用一个把手
  const sidebarVisible = compact ? drawerOpen : !sidebarCollapsed

  return (
    <UiContext.Provider value={ui}>
      <TooltipProvider delayDuration={250} skipDelayDuration={200}>
        {/* island 四周统一留 x（6px），与所有嵌套圆角的 d 相等 */}
        <div className="relative flex h-full flex-col pf-app-background p-[var(--pf-gap)] text-foreground">
          {/* 顶栏：高度收起到 0，内容保持固定高度被裁切，展开时有滑出的感觉 */}
          <div
            className={cn(
              'relative z-panel shrink-0 transition-[height] duration-200 ease-out',
              topBarCollapsed || topBarAnimating ? 'overflow-hidden' : 'overflow-visible',
            )}
            style={{ height: topBarCollapsed ? 0 : 46 }}
          >
            <TopBar
              onOpenTrash={() => setTrashOpen(true)}
              onCollapseTopBar={() => setTopBarOpen(false)}
              onToggleSidebar={
                compact ? () => setDrawerOpen(!drawerOpen) : () => setSidebarCollapsed(!sidebarCollapsed)
              }
              sidebarVisible={sidebarVisible}
            />
          </div>

          <div
            className="relative flex min-h-0 flex-1 transition-[margin] duration-200 ease-out"
            style={{ marginTop: topBarCollapsed ? 0 : 'var(--pf-gap)' }}
          >
            {/* 窄窗（<1024px）侧栏降级为抽屉：叠一层 scrim，点空白处收起 */}
            {compact && drawerOpen && (
              <div
                aria-hidden
                onClick={() => setDrawerOpen(false)}
                className="absolute inset-0 z-panel rounded-2xl bg-[hsl(var(--scrim)/0.42)] data-[state=open]:animate-fade-in"
              />
            )}
            <div
              id="pf-sidebar"
              ref={sidebarRef}
              className={cn(
                'shrink-0',
                compact
                  ? cn(
                      'absolute inset-y-0 left-0 z-panel w-[260px] motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out',
                      drawerOpen ? 'translate-x-0' : 'pointer-events-none -translate-x-[calc(100%+12px)]',
                      drawerOpen && 'pf-island shadow-overlay',
                    )
                  : cn(
                      /* 岛常驻：圆角/描边/落影不跟着折叠瞬间消失，宽度和透明度一起过渡 */
                      'pf-island relative z-panel transition-[width,opacity,border-width] duration-200 ease-standard motion-reduce:transition-none',
                      /* 收起到底时描边也归零，否则 1px 上下边框会让侧栏残留 2px，主区左移 2px 不对称 */
                      sidebarCollapsed && 'border-0 opacity-0',
                      resizingSidebar && 'transition-none',
                    ),
              )}
              /* 宽度由上面的 useLayoutEffect 直接写 DOM，拖动时不再走 React */
              /* 抽屉收起时不能只靠 translate 移出屏幕：那样整棵侧栏仍在无障碍树和 Tab 序里 */
              aria-hidden={compact && !drawerOpen ? true : undefined}
              {...(compact && !drawerOpen ? ({ inert: '' } as Record<string, string>) : {})}
            >
              <div ref={sidebarInnerRef} className="h-full">
                <Sidebar />
              </div>
            </div>

            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={t('调整侧边栏宽度')}
              aria-valuemin={200}
              aria-valuemax={Math.min(520, Math.round(window.innerWidth * 0.42))}
              aria-valuenow={sidebarWidth}
              tabIndex={sidebarCollapsed || compact ? -1 : 0}
              title={t('拖动调整宽度')}
              data-resize-handle-active={resizingSidebar || undefined}
              onKeyDown={keyResizeSidebar}
              onPointerDown={startSidebarResize}
              onPointerMove={moveSidebarResize}
              onPointerUp={endSidebarResize}
              onPointerCancel={endSidebarResize}
              onLostPointerCapture={endSidebarResize}
              className={cn('pf-resize-handle z-sticky shrink-0', (sidebarCollapsed || compact) && 'pointer-events-none w-0')}
            >
              <span aria-hidden="true" className={cn('pf-resize-grip', (sidebarCollapsed || compact) && 'hidden')}>
                <i />
                <i />
                <i />
              </span>
            </div>

            <main className="flex min-h-0 min-w-0 flex-1 flex-col">
              {thread ? (
                <ThreadView thread={thread} />
              ) : (
                <div className="pf-island relative flex flex-1 flex-col items-center justify-center overflow-hidden text-center">
                  <div className="pointer-events-none absolute h-80 w-80 rounded-full bg-primary/[0.055] blur-3xl" />
                  {/* 居中的装饰卡离 island 边缘很远（d ≥ 2R），半径收敛回独立值 B */}
                  <div className="pf-glass-panel relative max-w-sm rounded-xl border px-8 py-8 shadow-soft">
                    <EmptyState
                      icon={FileText}
                      title={t('开始一个新的 Thread')}
                      description={t('按项目或阶段归档提示词，把零散条目编排成下一次高质量对话。')}
                      action={
                        <Button size="lg" onClick={createFirstThread} disabled={!app?.workspaces.length}>
                          <Plus />
                          {t('新建 Thread')}
                        </Button>
                      }
                    />
                  </div>
                </div>
              )}
            </main>

            {/* 侧栏开关已经常驻在顶栏左上角；这里只留手势分界线，折叠后消失 */}
          </div>

          {/* 顶栏收起后，只剩这条细边可以把它重新拉出来（收起按钮本身在顶栏右上角） */}
          {topBarCollapsed && (
            <div className="group absolute inset-x-0 z-float flex h-1.5 items-center justify-center" style={{ top: 5 }}>
              <button
                type="button"
                onClick={() => setTopBarOpen(true)}
                title={t('展开顶栏')}
                aria-label={t('展开顶栏')}
                className="pointer-events-none absolute left-1/2 top-1/2 flex size-6 shrink-0 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-primary/35 bg-card text-primary-soft opacity-0 shadow-[inset_0_1px_0_hsl(0_0%_100%/0.10),0_0_0_3px_hsl(var(--primary)/0.10),0_6px_16px_-6px_hsl(var(--primary)/0.55)] transition-[opacity,box-shadow,border-color,color,transform] duration-150 group-hover:pointer-events-auto group-hover:opacity-100 hover:border-primary/60 hover:text-primary hover:shadow-[inset_0_1px_0_hsl(0_0%_100%/0.14),0_0_0_4px_hsl(var(--primary)/0.18),0_8px_22px_-6px_hsl(var(--primary)/0.70)] focus-visible:pointer-events-auto focus-visible:opacity-100"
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
