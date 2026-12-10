import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels'
import { FileText, Plus } from 'lucide-react'
import { api } from '@/lib/api'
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
import { Button } from '@/components/ui/button'

export default function App() {
  const ready = useStore((s) => s.ready)
  const app = useStore((s) => s.app)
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
  const saveTimer = useRef<number | undefined>(undefined)

  const settings = app?.settings

  useEffect(() => {
    void init()
  }, [init])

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
      openExport: () => setExportOpen(true),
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

  if (!ready) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
        <span className="animate-pulse">正在打开本地数据…</span>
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
                <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
                  <FileText className="size-8 text-muted-foreground/40" />
                  <div>
                    <p className="text-sm font-medium">还没有打开任何 Thread</p>
                    <p className="mt-1 text-xs text-muted-foreground">Thread 对应一次项目或一个阶段，条目是其中的单条提示词。</p>
                  </div>
                  <Button size="sm" onClick={createFirstThread} disabled={!app?.workspaces.length}>
                    <Plus />
                    新建 Thread
                  </Button>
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
