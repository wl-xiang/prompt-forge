import { useEffect, useRef, useState } from 'react'
import { Download, Moon, Search, Settings, Sun, Upload } from 'lucide-react'
import { api } from '@/lib/api'
import { saveSettings } from '@/lib/prefs'
import { splitPasted } from '@/lib/utils'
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
  const [quick, setQuick] = useState('')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Item[] | null>(null)
  const quickRef = useRef<HTMLTextAreaElement>(null)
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

  const submitQuick = async (text: string) => {
    if (!thread) return
    const bodies = splitPasted(text)
    if (bodies.length === 0) return
    try {
      const res = await api.addItems(thread.thread.id, bodies)
      applyThread(res.thread)
      await refreshState()
      setQuick('')
      quickRef.current?.focus()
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
    <header className="relative z-20 flex h-12 shrink-0 items-center gap-3 border-b border-border bg-background px-3">
      {busy > 0 && <div className="absolute inset-x-0 top-0 h-0.5 animate-pulse bg-primary/60" />}
      <div className="flex shrink-0 items-baseline gap-1.5">
        <span className="text-[13px] font-semibold tracking-tight">PromptForge</span>
        <span className="hidden text-2xs text-muted-foreground sm:inline">v{app?.version ?? ''}</span>
      </div>

      {thread && (
        <>
          <div className="hidden h-4 w-px shrink-0 bg-border sm:block" />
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
            className="h-7 w-[160px] shrink-0 truncate rounded-md bg-transparent px-1.5 text-[13px] font-medium outline-none hover:bg-accent focus:bg-accent focus:ring-2 focus:ring-ring"
            aria-label="Thread 标题"
          />
        </>
      )}

      <div className="flex min-w-0 flex-1 justify-center px-2">
        {thread && (
          <textarea
            ref={quickRef}
            value={quick}
            rows={1}
            placeholder="快速记录一条需求，回车保存到当前 Thread"
            onChange={(e) => setQuick(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void submitQuick(quick)
              }
            }}
            onPaste={(e) => {
              const text = e.clipboardData.getData('text')
              if (text.includes('\n')) {
                e.preventDefault()
                const bodies = splitPasted(text)
                if (bodies.length === 1) {
                  setQuick((prev) => (prev ? `${prev}\n${bodies[0]}` : bodies[0]))
                } else {
                  void submitQuick(text)
                }
              }
            }}
            className="h-8 max-h-24 w-full max-w-[560px] resize-none rounded-md border border-transparent bg-muted/70 px-3 py-[6px] text-[13px] leading-5 outline-none transition-colors placeholder:text-muted-foreground hover:bg-muted focus:border-input focus:bg-background focus:ring-2 focus:ring-ring"
          />
        )}
      </div>

      <div className="relative flex shrink-0 items-center gap-1">
        <div className="relative hidden md:block">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onBlur={() => window.setTimeout(() => setResults(null), 180)}
            placeholder="搜索条目"
            className="h-7 w-[150px] rounded-md border border-transparent bg-muted/70 pl-7 pr-2 text-xs outline-none transition-colors placeholder:text-muted-foreground hover:bg-muted focus:border-input focus:bg-background focus:ring-2 focus:ring-ring"
          />
          {results && (
            <div className="absolute right-0 top-9 z-40 max-h-[60vh] w-[380px] overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-lg">
              {results.length === 0 && <div className="px-2 py-3 text-xs text-muted-foreground">没有匹配的条目</div>}
              {results.map((it) => (
                <button
                  key={it.id}
                  className="block w-full rounded-md px-2 py-1.5 text-left text-xs leading-5 hover:bg-accent"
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

        <Tooltip content="导入 Markdown">
          <Button variant="ghost" size="icon-sm" onClick={ui.openImport} aria-label="导入">
            <Upload />
          </Button>
        </Tooltip>
        <Tooltip content="导出">
          <Button variant="ghost" size="icon-sm" onClick={ui.openExport} disabled={!thread} aria-label="导出">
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

