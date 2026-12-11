import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels'
import { FileText, Plus, RefreshCw } from 'lucide-react'
import { api, onUnauthorized } from '@/lib/api'
import { saveSettings } from '@/lib/prefs'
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

export default function App() {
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
  const saveTimer = useRef<number | undefined>(undefined)

  const settings = app?.settings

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
        useStore.getState().notify(res.undone ? '已撤销上一步' : '没有可撤销的操作', res.undone ? 'success' : 'info')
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

  const commitSidebarWidth = useCallback((size: number) => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    const px = Math.round((size / 100) * window.innerWidth)
    saveTimer.current = window.setTimeout(() => {
      void saveSettings({ sidebarWidth: Math.min(520, Math.max(200, px)) })
    }, 420)
  }, [])

  const createFirstThread = async () => {
    if (!app) return
    const ws = app.workspaces[0]
    if (!ws) return
    const res = await api.createThread(ws.id, 'Untitled Thread')
    useStore.getState().setApp(res.state)
    await openThread(res.thread.thread.id)
    await refreshState()
  }

  const sidebarPct = settings ? Math.min(40, Math.max(14, (settings.sidebarWidth / window.innerWidth) * 100)) : 18

  if (authRequired || (ready && !app && fatalError === '需要登录密码')) {
    return <LoginScreen onSuccess={() => void retryAuth()} />
  }

  if (ready && !app && fatalError) {
    return (
      <div className="flex h-full items-center justify-center bg-background px-6">
        <div className="max-w-md rounded-2xl border border-destructive/25 bg-card p-6 text-center shadow-overlay">
          <p className="text-base font-semibold">无法连接工作区</p>
          <p className="mt-2 break-words text-[13px] leading-6 text-muted-foreground">{fatalError}</p>
          <Button className="mt-5" onClick={() => void retryAuth()}>
            <RefreshCw />
            重新连接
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
          <span>正在打开工作区…</span>
        </div>
      </div>
    )
  }

  return (
    <UiContext.Provider value={ui}>
      <TooltipProvider delayDuration={250} skipDelayDuration={200}>
        <div className="flex h-full flex-col bg-background text-foreground">
          <TopBar />
          <PanelGroup direction="horizontal" className="min-h-0 flex-1">
            <Panel
              defaultSize={sidebarPct}
              minSize={13}
              maxSize={42}
              onResize={commitSidebarWidth}
              className="flex min-h-0 flex-col"
            >
              <Sidebar onOpenTrash={() => setTrashOpen(true)} />
            </Panel>
            <PanelResizeHandle className="pf-resize-handle" />
            <Panel className="flex min-h-0 flex-col bg-surface">
              {thread ? (
                <ThreadView thread={thread} />
              ) : (
                <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden text-center">
                  <div className="pointer-events-none absolute h-80 w-80 rounded-full bg-primary/[0.055] blur-3xl" />
                  <div className="relative flex flex-col items-center rounded-2xl border border-border/70 bg-card/80 px-10 py-9 shadow-soft">
                    <span className="mb-5 flex size-14 items-center justify-center rounded-2xl bg-primary-muted text-primary-soft">
                      <FileText className="size-7" strokeWidth={1.6} />
                    </span>
                    <p className="text-[17px] font-semibold tracking-[-0.025em]">开始一个新的 Thread</p>
                    <p className="mt-2 max-w-[360px] text-[13px] leading-6 text-muted-foreground">
                      按项目或阶段归档提示词，把零散条目编排成下一次高质量对话。
                    </p>
                    <Button size="lg" className="mt-6" onClick={createFirstThread} disabled={!app?.workspaces.length}>
                      <Plus />
                      新建 Thread
                    </Button>
                  </div>
                </div>
              )}
            </Panel>
          </PanelGroup>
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
