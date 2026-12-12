import { useEffect, useRef, useState } from 'react'
import { Download, Layers3, Moon, Search, Settings, Sun, Upload } from 'lucide-react'
import { api } from '@/lib/api'
import { saveSettings } from '@/lib/prefs'
import { useStore } from '@/store'
import type { Item } from '@/types'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/checkbox'
import { useUi } from '@/components/ui-context'

export function TopBar() {
  const app = useStore((s) => s.app)
  const thread = useStore((s) => s.thread)
  const busy = useStore((s) => s.busy)
  const ui = useUi()
  const openThread = useStore((s) => s.openThread)
  const applyThread = useStore((s) => s.applyThread)
  const notify = useStore((s) => s.notify)
  const refreshState = useStore((s) => s.refreshState)

  const [title, setTitle] = useState('')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Item[] | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setTitle(thread?.thread.title ?? '')
  }, [thread?.thread.id, thread?.thread.title])

  useEffect(() => {
    if (!query.trim()) {
      setResults(null)
      return
    }
    const handle = window.setTimeout(async () => {
      try {
        const res = await api.search(query.trim(), { workspaceId: thread?.thread.workspaceId })
        setResults(res.items)
      } catch {
        setResults([])
      }
    }, 240)
    return () => window.clearTimeout(handle)
  }, [query, thread?.thread.workspaceId])

  const saveTitle = async () => {
    if (!thread) return
    const next = title.trim()
    if (!next || next === thread.thread.title) {
      setTitle(thread.thread.title)
      return
    }
    try {
      await api.patchThread(thread.thread.id, { title: next })
      applyThread({ ...thread, thread: { ...thread.thread, title: next } })
      await refreshState()
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  const toggleTheme = () => {
    if (!app) return
    const dark = document.documentElement.classList.contains('dark')
    void saveSettings({ themeMode: dark ? 'light' : 'dark' })
  }

  const isDark = app?.settings.themeMode === 'dark'

  return (
    <header className="relative z-20 flex h-16 shrink-0 items-center gap-3 border-b border-border/85 bg-card px-4 shadow-[0_1px_0_hsl(var(--card)/0.8)]">
      {busy > 0 && <div className="absolute inset-x-0 top-0 h-0.5 animate-pulse bg-primary/70" />}
      <div className="flex shrink-0 items-center gap-2.5">
        <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-[0_5px_14px_-4px_hsl(var(--primary)/0.5),var(--primary-highlight)]">
          <Layers3 className="size-[19px]" strokeWidth={1.9} />
        </span>
        <span className="flex flex-col leading-none">
          <span className="text-[15px] font-semibold tracking-[-0.025em]">PromptForge</span>
          <span className="mt-1 hidden text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground/80 lg:block">Prompt workspace</span>
        </span>
        <span className="hidden rounded-md bg-muted px-1.5 py-1 text-[10px] font-medium tabular-nums text-muted-foreground xl:inline">v{app?.version ?? ''}</span>
      </div>

      {thread && (
        <>
          <div className="mx-1 hidden h-6 w-px shrink-0 bg-border sm:block" />
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={saveTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                ;(e.target as HTMLInputElement).blur()
              }
              if (e.key === 'Escape') setTitle(thread.thread.title)
            }}
            className="h-9 w-[150px] shrink-0 truncate rounded-lg bg-transparent px-2.5 text-[13.5px] font-medium outline-none transition-colors hover:bg-accent/70 focus:bg-accent/60 focus:ring-[3px] focus:ring-primary/12 2xl:w-[200px]"
            aria-label="Thread 标题"
          />
        </>
      )}

      {/* 相对整个窗口居中，不被左侧标题和右侧操作区挤偏 */}
      {thread && (
        <div className="pointer-events-none absolute inset-y-0 left-1/2 hidden w-[min(760px,calc(100vw_-_720px))] -translate-x-1/2 items-center lg:flex">
          <div className="pointer-events-auto relative w-full">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onBlur={() => window.setTimeout(() => setResults(null), 180)}
              placeholder="搜索条目"
              className="h-9 w-full rounded-lg border border-border/70 bg-muted/50 pl-9 pr-3 text-[13px] outline-none transition-all placeholder:text-muted-foreground/80 hover:border-input hover:bg-muted/80 focus:border-primary/45 focus:bg-card focus:ring-[3px] focus:ring-primary/10"
            />
            {results && (
              <div className="absolute left-0 top-11 z-40 max-h-[60vh] w-full overflow-y-auto rounded-xl border border-border/90 bg-popover p-1.5 shadow-overlay">
                {results.length === 0 && <div className="px-2 py-3 text-xs text-muted-foreground">没有匹配的条目</div>}
                {results.map((it) => (
                  <button
                    key={it.id}
                    className="pf-menu-item-compact block w-full rounded-md px-2 py-1.5 text-left text-xs leading-5 hover:bg-accent"
                    onMouseDown={async (e) => {
                      e.preventDefault()
                      setQuery('')
                      setResults(null)
                      await openThread(it.threadId)
                    }}
                  >
                    <span className="line-clamp-2 text-foreground">{it.body}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="relative ml-auto flex shrink-0 items-center gap-1">
        <Tooltip content="导入 Markdown">
          <Button variant="ghost" size="icon-sm" onClick={ui.openImport} aria-label="导入">
            <Upload />
          </Button>
        </Tooltip>
        <Tooltip content="导出">
          <Button variant="ghost" size="icon-sm" onClick={() => ui.openExport()} disabled={!thread} aria-label="导出">
            <Download />
          </Button>
        </Tooltip>
        <Tooltip content={isDark ? '切换到浅色' : '切换到深色'}>
          <Button variant="ghost" size="icon-sm" onClick={toggleTheme} aria-label="切换主题">
            {isDark ? <Sun /> : <Moon />}
          </Button>
        </Tooltip>
        <Tooltip content="设置">
          <Button variant="ghost" size="icon-sm" onClick={ui.openSettings} aria-label="设置">
            <Settings />
          </Button>
        </Tooltip>
      </div>
    </header>
  )
}

