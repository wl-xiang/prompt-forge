import { useEffect, useRef, useState } from 'react'
import { ChevronsUp, Download, Layers3, Moon, PanelLeftClose, PanelLeftOpen, Search, Settings, Sun, Trash2, Upload } from 'lucide-react'
import { api } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { saveSettings } from '@/lib/prefs'
import { cn } from '@/lib/utils'
import { useStore } from '@/store'
import type { SearchHit } from '@/types'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/checkbox'
import { useUi } from '@/components/ui-context'

const statusLabel: Record<string, string> = { draft: '草稿', sent: '历史' }

export function TopBar({
  onOpenTrash,
  onCollapseTopBar,
  onToggleSidebar,
  sidebarVisible,
}: {
  onOpenTrash: () => void
  onCollapseTopBar: () => void
  /** 侧栏开关常驻在左上角：宽窗折叠侧栏，窄窗开关抽屉 */
  onToggleSidebar: () => void
  /** 当前侧栏是否可见，只用来决定按钮文案与图标方向 */
  sidebarVisible: boolean
}) {
  const app = useStore((s) => s.app)
  const thread = useStore((s) => s.thread)
  const busy = useStore((s) => s.busy)
  const ui = useUi()
  const t = useT()
  const openThread = useStore((s) => s.openThread)
  const focusItem = useStore((s) => s.focusItem)

  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchHit[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [active, setActive] = useState(-1)
  const [focusTick, setFocusTick] = useState(0)
  const searchRef = useRef<HTMLInputElement>(null)
  const requestSeq = useRef(0)

  // 全局搜索：不限制当前 Workspace，命中结果自带 Workspace / Thread / 批次上下文。
  useEffect(() => {
    const q = query.trim()
    const seq = ++requestSeq.current
    if (!q) {
      setResults(null)
      setSearching(false)
      setActive(-1)
      return
    }
    setSearching(true)
    const handle = window.setTimeout(async () => {
      try {
        const res = await api.search(q)
        if (requestSeq.current !== seq) return
        setResults(res.items)
        setActive(res.items.length > 0 ? 0 : -1)
      } catch {
        if (requestSeq.current !== seq) return
        setResults([])
        setActive(-1)
      } finally {
        if (requestSeq.current === seq) setSearching(false)
      }
    }, 220)
    return () => window.clearTimeout(handle)
  }, [query, focusTick])

  const jumpTo = async (hit: SearchHit) => {
    setQuery('')
    setResults(null)
    setActive(-1)
    searchRef.current?.blur()
    const current = useStore.getState().thread
    if (!current || current.thread.id !== hit.threadId) {
      await openThread(hit.threadId)
      const opened = useStore.getState().thread
      if (!opened || opened.thread.id !== hit.threadId) return
    }
    focusItem({ itemId: hit.id, batchId: hit.batchId ?? null, threadId: hit.threadId })
  }

  const onSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setQuery('')
      setResults(null)
      setActive(-1)
      return
    }
    if (!results || results.length === 0) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((i) => (i + 1) % results.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((i) => (i <= 0 ? results.length - 1 : i - 1))
    } else if (event.key === 'Enter' && active >= 0) {
      event.preventDefault()
      const hit = results[active]
      if (hit) void jumpTo(hit)
    }
  }

  const toggleTheme = () => {
    if (!app) return
    const dark = document.documentElement.classList.contains('dark')
    void saveSettings({ themeMode: dark ? 'light' : 'dark' })
  }

  const isDark = app?.settings.themeMode === 'dark'
  const trashCount = app?.trashCount ?? 0
  const open = results !== null

  return (
    <header className="pf-glass relative z-panel flex h-[46px] shrink-0 items-center gap-2 rounded-2xl border border-border/70 px-3 shadow-soft">
      {busy > 0 && (
        <div
          role="progressbar"
          aria-label={t('正在处理')}
          className="pointer-events-none absolute inset-x-0 top-0 h-0.5 overflow-hidden rounded-t-2xl"
        >
          <div className="pf-progress h-full w-1/3 rounded-pill bg-primary/70" />
        </div>
      )}

      <div className="flex shrink-0 items-center gap-2">
        {/* 侧栏开关常驻在左上角：以前是边线中段的悬停手柄，鼠标不动就找不到 */}
        <button
          type="button"
          onClick={onToggleSidebar}
          className="pf-icon-btn -ml-1 size-8"
          aria-label={sidebarVisible ? t('收起侧边栏') : t('展开侧边栏')}
          aria-expanded={sidebarVisible}
          aria-controls="pf-sidebar"
          title={sidebarVisible ? t('收起侧边栏') : t('展开侧边栏')}
        >
          {sidebarVisible ? <PanelLeftClose /> : <PanelLeftOpen />}
        </button>
        <span className="flex size-9 items-center justify-center rounded-[10px] bg-primary text-primary-foreground shadow-[0_5px_14px_-4px_hsl(var(--primary)/0.5),var(--primary-highlight)]">
          <Layers3 className="size-[19px]" strokeWidth={1.9} />
        </span>
        <span className="flex flex-col leading-none">
          {/* 版本号收进标题行：截图里它原来飘在副标题右侧，像贴错位置 */}
          <span className="flex items-center gap-1.5">
            <span className="text-heading font-semibold tracking-[-0.025em]">PromptForge</span>
            <span className="hidden rounded bg-muted px-1 py-0.5 text-nano font-medium tabular-nums text-fg-tertiary shadow-xs xl:inline">
              v{app?.version ?? ''}
            </span>
          </span>
          <span className="mt-1 hidden text-nano font-medium tracking-[0.08em] text-fg-quiet lg:block">
            {t('提示词编排工作区')}
          </span>
        </span>
      </div>

      {/* 相对整个窗口居中；标题在左下角，这里只放全局搜索 */}
      <div className="pointer-events-none absolute inset-y-0 left-1/2 hidden w-[min(720px,calc(100vw_-_620px))] -translate-x-1/2 items-center lg:flex">
        <div className="pointer-events-auto relative w-full">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            id="pf-search-input"
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => {
              if (query.trim()) setFocusTick((n) => n + 1)
            }}
            onBlur={() => window.setTimeout(() => setResults(null), 180)}
            onKeyDown={onSearchKeyDown}
            placeholder={t('搜索条目')}
            role="combobox"
            aria-expanded={open}
            aria-controls="pf-search-results"
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? `pf-search-hit-${active}` : undefined}
            className="h-9 w-full rounded-lg border border-border/70 bg-muted/50 pl-9 pr-9 text-body-sm outline-none transition-[border-color,background-color,box-shadow] placeholder:text-muted-foreground/80 hover:border-input hover:bg-muted/80 focus:border-ring focus:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          />
          {searching && (
            <span className="pointer-events-none absolute right-3 top-1/2 size-3.5 -translate-y-1/2 animate-spin rounded-full border-[1.5px] border-muted-foreground/30 border-t-muted-foreground" />
          )}
          {results !== null && (
            <div
              id="pf-search-results"
              role="listbox"
              className="pf-glass-panel absolute left-0 top-11 z-menu max-h-[min(60vh,480px)] w-full overflow-y-auto rounded-xl border border-border/90 p-[var(--pf-inset-1)] shadow-overlay"
            >
              {results.length === 0 ? (
                <div className="px-2 py-3 text-xs text-muted-foreground">
                  {searching ? t('正在搜索…') : t('没有匹配「{kw}」的条目', { kw: query.trim() })}
                </div>
              ) : (
                <>
                  <div className="px-2 pb-1 pt-0.5 text-nano font-medium uppercase tracking-[0.08em] text-muted-foreground/80">
                    {t('{n} 条结果', { n: results.length })}
                  </div>
                  {results.map((it, index) => (
                    <button
                      key={it.id}
                      id={`pf-search-hit-${index}`}
                      role="option"
                      aria-selected={index === active}
                      className={cn(
                        'pf-menu-item-compact block w-full rounded-md px-2 py-1.5 text-left hover:bg-accent',
                        index === active && 'bg-accent',
                      )}
                      onMouseEnter={() => setActive(index)}
                      onMouseDown={(e) => {
                        e.preventDefault()
                        void jumpTo(it)
                      }}
                    >
                      <span className="line-clamp-2 text-caption leading-5 text-foreground">{highlight(it.body, query)}</span>
                      <span className="mt-1 flex min-w-0 items-center gap-1.5 text-nano text-muted-foreground">
                        <span className="truncate">
                          {it.workspaceName} · {it.threadTitle}
                        </span>
                        <span className="shrink-0 rounded bg-muted px-1 py-0.5 font-medium text-muted-foreground/90">
                          {it.batchId ? (statusLabel[it.batchStatus ?? ''] ? t(statusLabel[it.batchStatus ?? '']) : t('批次')) : t('待编排')}
                        </span>
                        {it.batchTitle && <span className="min-w-0 truncate text-muted-foreground/75">{it.batchTitle}</span>}
                      </span>
                    </button>
                  ))}
                  <div className="mt-1 border-t border-border/60 px-2 pb-0.5 pt-1.5 text-nano text-muted-foreground/75">
                    {t('点击跳转并展开所在批次，↑↓ 选择，Enter 打开')}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="pf-topbar-actions relative ml-auto flex shrink-0 items-center gap-1">
        <Tooltip content={trashCount > 0 ? t('回收站（{n}）', { n: trashCount }) : t('回收站')}>
          <Button variant="ghost" size="icon" onClick={onOpenTrash} className="relative" aria-label={t('回收站')}>
            <Trash2 />
            {trashCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-nano font-semibold leading-none tabular-nums text-primary-foreground shadow-sm ring-2 ring-card">
                {trashCount > 99 ? '99+' : trashCount}
              </span>
            )}
          </Button>
        </Tooltip>
        <span className="mx-0.5 h-5 w-px bg-border/80" aria-hidden />
        <Tooltip content={t('导入 Markdown')}>
          <Button variant="ghost" size="icon" onClick={ui.openImport} aria-label={t('导入')}>
            <Upload />
          </Button>
        </Tooltip>
        <Tooltip content={t('导出')}>
          <Button variant="ghost" size="icon" onClick={() => ui.openExport()} disabled={!thread} aria-label={t('导出')}>
            <Download />
          </Button>
        </Tooltip>
        <Tooltip content={isDark ? t('切换到浅色') : t('切换到深色')}>
          <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label={t('切换主题')}>
            {isDark ? <Sun /> : <Moon />}
          </Button>
        </Tooltip>
        <Tooltip content={t('设置')}>
          <Button variant="ghost" size="icon" onClick={ui.openSettings} aria-label={t('设置')}>
            <Settings />
          </Button>
        </Tooltip>
        <Tooltip content={t('收起顶栏')}>
          <Button variant="ghost" size="icon" onClick={onCollapseTopBar} aria-label={t('收起顶栏')}>
            <ChevronsUp />
          </Button>
        </Tooltip>
      </div>
    </header>
  )
}

/** 结果里把命中的关键词标出来，大小写不敏感。 */
function highlight(text: string, query: string) {
  const q = query.trim()
  if (!q) return text
  const lower = text.toLowerCase()
  const needle = q.toLowerCase()
  const parts: React.ReactNode[] = []
  let from = 0
  let at = lower.indexOf(needle)
  let key = 0
  while (at >= 0 && parts.length < 12) {
    if (at > from) parts.push(text.slice(from, at))
    parts.push(
      <mark key={key++} className="rounded-[3px] bg-primary/15 px-0.5 text-foreground">
        {text.slice(at, at + q.length)}
      </mark>,
    )
    from = at + q.length
    at = lower.indexOf(needle, from)
  }
  if (parts.length === 0) return text
  if (from < text.length) parts.push(text.slice(from))
  return parts
}
