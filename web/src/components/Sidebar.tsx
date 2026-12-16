import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Download,
  Folder,
  FolderPlus,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import { api } from '@/lib/api'
import { generatedThreadTitle } from '@/lib/naming'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useStore } from '@/store'
import type { ThreadSummary } from '@/types'
import { Tooltip } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { useUi } from '@/components/ui-context'

const collapsedKey = 'promptforge.collapsed'

export function Sidebar() {
  const ui = useUi()
  const tr = useT()
  const app = useStore((s) => s.app)
  const thread = useStore((s) => s.thread)
  const openThread = useStore((s) => s.openThread)
  const refreshState = useStore((s) => s.refreshState)
  const notify = useStore((s) => s.notify)
  const autoName = useStore((s) => s.app?.settings.autoNameThread ?? true)
  const nameFormat = useStore((s) => s.app?.settings.nameFormat ?? 'increment')
  const showAddButton = useStore((s) => s.app?.settings.showThreadAddButton ?? true)

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem(collapsedKey) ?? '{}')
    } catch {
      return {}
    }
  })
  const [editing, setEditing] = useState<{ kind: 'workspace' | 'thread'; id: string; value: string } | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [newTitle, setNewTitle] = useState('')
  const [confirm, setConfirm] = useState<{ title: string; description: string; run: () => Promise<void> } | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const newTitleRef = useRef<HTMLInputElement>(null)
  const pendingToggle = useRef<{ id: string; timer: number } | null>(null)

  useEffect(() => {
    return () => {
      if (pendingToggle.current) window.clearTimeout(pendingToggle.current.timer)
    }
  }, [])

  /**
   * 整行点击折叠/展开，但要给双击留出时间：单击延迟执行，双击时取消。
   * 延迟期间点了别的 Workspace，就先把上一个立刻执行，避免点击被吞掉。
   */
  const scheduleToggle = (workspaceId: string) => {
    const pending = pendingToggle.current
    if (pending && pending.id === workspaceId) {
      window.clearTimeout(pending.timer)
      pendingToggle.current = null
      return
    }
    if (pending) {
      window.clearTimeout(pending.timer)
      pendingToggle.current = null
      setCollapsed((c) => ({ ...c, [pending.id]: !c[pending.id] }))
    }
    const timer = window.setTimeout(() => {
      pendingToggle.current = null
      setCollapsed((c) => ({ ...c, [workspaceId]: !c[workspaceId] }))
    }, 200)
    pendingToggle.current = { id: workspaceId, timer }
  }

  useEffect(() => {
    localStorage.setItem(collapsedKey, JSON.stringify(collapsed))
  }, [collapsed])

  useEffect(() => {
    if (adding) newTitleRef.current?.focus()
  }, [adding])

  const allExpanded = useMemo(() => {
    if (!app) return true
    return app.workspaces.every((w) => !collapsed[w.id])
  }, [app, collapsed])

  const toggleAll = () => {
    if (!app) return
    if (allExpanded) {
      const next: Record<string, boolean> = {}
      app.workspaces.forEach((w) => (next[w.id] = true))
      setCollapsed(next)
    } else {
      setCollapsed({})
    }
  }

  const addWorkspace = async () => {
    try {
      await api.createWorkspace('New Workspace')
      await refreshState()
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  const addThread = async (workspaceId: string, preset?: string) => {
    const title = (preset ?? newTitle).trim() || 'Untitled Thread'
    try {
      const res = await api.createThread(workspaceId, title)
      useStore.getState().setApp(res.state)
      await openThread(res.thread.thread.id)
      setAdding(null)
      setNewTitle('')
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  /** 自动命名开启时点了就创建，否则先让用户填标题。 */
  const startAdd = (workspaceId: string, existingTitles?: string[]) => {
    if (autoName) {
      setAdding(null)
      setNewTitle('')
      void addThread(workspaceId, generatedThreadTitle({ format: nameFormat, existing: existingTitles }))
      return
    }
    setAdding(workspaceId)
    setNewTitle('')
  }

  /** 隐藏每个 Workspace 下的新建按钮后，统一从侧边栏顶部创建到当前 Thread 所在的 Workspace。 */
  const addThreadFromHeader = () => {
    if (!app) return
    const workspace =
      app.workspaces.find((w) => w.id === thread?.thread.workspaceId) ?? app.workspaces[0]
    if (!workspace) return
    startAdd(workspace.id, workspace.threads.map((item) => item.title))
  }

  const commitRename = async () => {
    if (!editing) return
    const value = editing.value.trim()
    try {
      if (!value) {
        setEditing(null)
        return
      }
      if (editing.kind === 'workspace') await api.renameWorkspace(editing.id, value)
      else {
        await api.patchThread(editing.id, { title: value })
        if (thread?.thread.id === editing.id) {
          useStore.getState().applyThread({ ...thread, thread: { ...thread.thread, title: value } })
        }
      }
      await refreshState()
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setEditing(null)
    }
  }

  const removeThread = (t: ThreadSummary) => {
    setConfirm({
      title: tr('删除「{name}」？', { name: t.title }),
      description: tr('Thread 会进入回收站，30 天内可以恢复。'),
      run: async () => {
        await api.deleteThread(t.id)
        await refreshState()
        if (thread?.thread.id === t.id) {
          const state = await api.state()
          useStore.getState().setApp(state)
          const next = state.workspaces.flatMap((w) => w.threads)[0]
          if (next) await openThread(next.id)
          else useStore.setState({ thread: null })
        }
      },
    })
  }

  const removeWorkspace = (id: string, name: string, isDefault: boolean) => {
    if (isDefault) {
      notify(tr('默认 Workspace 不能删除'), 'error')
      return
    }
    setConfirm({
      title: tr('删除 Workspace「{name}」？', { name }),
      description: tr('其中的 Thread 会一并删除，且无法恢复。'),
      run: async () => {
        await api.deleteWorkspace(id)
        await refreshState()
      },
    })
  }

  if (!app) return <aside className="h-full w-full bg-transparent" />

  const hasArchived = app.workspaces.some((w) => w.threads.some((t) => t.archived))

  return (
    <aside className="flex h-full w-full flex-col bg-transparent">
      <div className="pf-sidebar-head flex h-12 shrink-0 items-center gap-1 border-b border-border/55 px-3 text-nano font-semibold uppercase tracking-[0.12em] text-muted-foreground">
        <span className="flex-1">Workspaces</span>
        <Tooltip content={allExpanded ? tr('全部折叠') : tr('全部展开')}>
          <button className="pf-icon-btn size-7" onClick={toggleAll} aria-label={tr('展开或折叠全部')}>
            {allExpanded ? <ChevronsDownUp /> : <ChevronsUpDown />}
          </button>
        </Tooltip>
        {hasArchived && (
          <Tooltip content={showArchived ? tr('隐藏已归档 Thread') : tr('显示已归档 Thread')}>
            <button
              className={cn('pf-icon-btn size-7', showArchived && 'text-primary-soft')}
              onClick={() => setShowArchived(!showArchived)}
              aria-label={showArchived ? tr('隐藏已归档 Thread') : tr('显示已归档 Thread')}
            >
              {showArchived ? <ArchiveRestore /> : <Archive />}
            </button>
          </Tooltip>
        )}
        {!showAddButton && (
          <Tooltip content={tr('新建 Thread')}>
            <button className="pf-icon-btn size-7" onClick={addThreadFromHeader} aria-label={tr('新建 Thread')}>
              <Plus />
            </button>
          </Tooltip>
        )}
        <Tooltip content={tr('新建 Workspace')}>
          <button className="pf-icon-btn size-7" onClick={addWorkspace} aria-label={tr('新建 Workspace')}>
            <FolderPlus />
          </button>
        </Tooltip>
      </div>

      {/* 列表左右留 5px：行外缘距 island 边 5px + 1px 描边 = d = x，行弧与 island 弧同心 */}
      <div className="min-h-0 flex-1 overflow-y-auto px-[var(--pf-inset-1)] py-2.5">
        {app.workspaces.map((ws) => {
          const isCollapsed = collapsed[ws.id]
          const threadCount = ws.threads.filter((t) => !t.archived).length
          return (
            <div key={ws.id} className="mb-1">
              <div
                className="pf-island-row group mb-0.5 flex h-9 cursor-pointer select-none items-center gap-1.5 pl-1 pr-1.5 transition-colors hover:bg-accent/60"
                onClick={() => scheduleToggle(ws.id)}
                title={isCollapsed ? tr('单击展开，双击名称重命名') : tr('单击折叠，双击名称重命名')}
              >
                <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground/75">
                  <ChevronDown
                    className={cn('size-3.5 transition-transform duration-200 ease-out', isCollapsed && '-rotate-90')}
                  />
                </span>
                <Folder className="size-3.5 shrink-0 text-muted-foreground/70" strokeWidth={1.8} />
                {editing?.kind === 'workspace' && editing.id === ws.id ? (
                  <input
                    autoFocus
                    onFocus={(e) => e.currentTarget.select()}
                    value={editing.value}
                    onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void commitRename()
                      if (e.key === 'Escape') setEditing(null)
                    }}
                    className="h-7 min-w-0 flex-1 rounded-md border border-primary/50 bg-card px-2 text-caption font-semibold shadow-xs outline-none transition-shadow focus:ring-[3px] focus:ring-primary/12"
                  />
                ) : (
                  <span
                    className="min-w-0 flex-1 truncate text-caption font-semibold tracking-[-0.005em]"
                    onDoubleClick={(e) => {
                      e.stopPropagation()
                      if (pendingToggle.current) {
                        window.clearTimeout(pendingToggle.current.timer)
                        pendingToggle.current = null
                      }
                      setEditing({ kind: 'workspace', id: ws.id, value: ws.name })
                    }}
                    title={ws.name}
                  >
                    {ws.name}
                  </span>
                )}
                <span
                  className="inline-flex min-w-[60px] shrink-0 items-center justify-end gap-1 whitespace-nowrap rounded-md bg-muted/70 px-1.5 text-nano tabular-nums text-muted-foreground/85 shadow-xs"
                  title={tr('该 Workspace 内的 Thread 数量')}
                >
                  <span className="font-medium text-fg-secondary">{threadCount}</span>
                  <span>{threadCount === 1 ? 'Thread' : 'Threads'}</span>
                </span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      className="pf-icon-btn pf-row-menu size-6 opacity-0 group-hover:opacity-100"
                      onClick={(e) => e.stopPropagation()}
                      aria-label={tr('Workspace 菜单')}
                    >
                      <MoreHorizontal className="size-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setEditing({ kind: 'workspace', id: ws.id, value: ws.name })}>
                      <Pencil />
                      {tr('重命名')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => startAdd(ws.id, ws.threads.map((t) => t.title))}>
                      <Plus />
                      {tr('新建 Thread')}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem danger onSelect={() => removeWorkspace(ws.id, ws.name, ws.isDefault)}>
                      <Trash2 />
                      {tr('删除 Workspace')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              {/* 折叠动画：展开时子项保持挂载，用 grid-rows 0fr↔1fr 过渡高度 */}
              <div
                className={cn(
                  'grid transition-[grid-template-rows,opacity] duration-200 ease-out',
                  isCollapsed ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100',
                )}
                aria-hidden={isCollapsed}
              >
                <div className="min-h-0 overflow-hidden">
                  <div className="ml-3 mt-0.5 space-y-0.5 border-l border-border/75 pb-0.5 pl-1.5">
                    {ws.threads
                      .filter((t) => showArchived || !t.archived)
                      .map((t) => {
                      const active = thread?.thread.id === t.id
                      return (
                        <div
                          key={t.id}
                          className={cn(
                            'pf-island-row pf-thread-row group relative flex min-h-9 cursor-pointer items-center gap-1.5 px-1.5 text-caption transition-[background-color,border-color,box-shadow,color] duration-150',
                            active && 'pf-thread-active',
                            active
                              ? 'bg-primary-muted font-medium text-primary-soft shadow-[inset_0_0_0_1px_hsl(var(--primary)/0.08)]'
                              : 'text-muted-foreground hover:bg-accent/65 hover:text-foreground',
                            t.archived && 'opacity-55',
                          )}
                          onClick={() => void openThread(t.id)}
                        >
                          <MessageSquare
                            className={cn('size-3.5 shrink-0', active ? 'text-primary-soft' : 'text-muted-foreground/60')}
                            strokeWidth={1.8}
                          />
                          {editing?.kind === 'thread' && editing.id === t.id ? (
                            <input
                              autoFocus
                              onFocus={(e) => e.currentTarget.select()}
                              value={editing.value}
                              onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                              onClick={(e) => e.stopPropagation()}
                              onDoubleClick={(e) => e.stopPropagation()}
                              onBlur={commitRename}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') void commitRename()
                                if (e.key === 'Escape') setEditing(null)
                              }}
                              className="h-7 min-w-0 flex-1 rounded-md border border-primary/50 bg-card px-2 text-caption font-medium shadow-xs outline-none transition-shadow focus:ring-[3px] focus:ring-primary/12"
                            />
                          ) : (
                            <span
                              className={cn('min-w-0 flex-1 truncate', active && 'font-medium text-foreground')}
                              title={t.title}
                              onDoubleClick={(e) => {
                                e.stopPropagation()
                                setEditing({ kind: 'thread', id: t.id, value: t.title })
                              }}
                            >
                              {t.title}
                            </span>
                          )}
                          {/* 只显示批次数量，完成进度不在侧栏展示。
                              与 Workspace 行同款固定宽度胶囊，内容右对齐：两列胶囊右缘在同一竖线上 */}
                          <span
                            className="inline-flex min-w-[60px] shrink-0 items-center justify-end gap-1 whitespace-nowrap rounded-md bg-muted/70 px-1.5 text-nano tabular-nums text-muted-foreground/85 shadow-xs"
                            title={tr('已发送 {n} 个历史批次', { n: t.sentBatches })}
                          >
                            <span className="font-medium text-fg-secondary">{t.sentBatches}</span>
                            <span>{t.sentBatches <= 1 ? 'Batch' : 'Batches'}</span>
                          </span>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                className="pf-icon-btn pf-row-menu size-6 opacity-0 group-hover:opacity-100"
                                onClick={(e) => e.stopPropagation()}
                                aria-label={tr('Thread 菜单')}
                              >
                                <MoreHorizontal className="size-4" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                              <DropdownMenuItem onSelect={() => setEditing({ kind: 'thread', id: t.id, value: t.title })}>
                                <Pencil />
                                {tr('重命名')}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onSelect={async () => {
                                  await api.patchThread(t.id, { archived: !t.archived })
                                  await refreshState()
                                }}
                              >
                                {t.archived ? <ArchiveRestore /> : <Archive />}
                                {t.archived ? tr('取消归档') : tr('归档')}
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => ui.openExport(t.id)}>
                                <Download />
                                {tr('导出 Markdown')}
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem danger onSelect={() => removeThread(t)}>
                                <Trash2 />
                                {tr('删除')}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      )
                    })}

                    {adding === ws.id ? (
                      <div className="px-1 py-0.5">
                        <input
                          ref={newTitleRef}
                          value={newTitle}
                          placeholder={tr('Thread 标题，回车创建')}
                          onChange={(e) => setNewTitle(e.target.value)}
                          onBlur={() => {
                            if (!newTitle.trim()) setAdding(null)
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void addThread(ws.id)
                            if (e.key === 'Escape') {
                              setAdding(null)
                              setNewTitle('')
                            }
                          }}
                          className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs shadow-xs outline-none transition-shadow placeholder:text-muted-foreground/70 focus:border-primary/50 focus:ring-[3px] focus:ring-primary/12"
                        />
                      </div>
                    ) : showAddButton ? (
                      <button
                        className="pf-island-row mt-0.5 flex h-8 w-full items-center gap-1.5 px-1.5 text-micro font-medium text-muted-foreground/80 transition-colors hover:bg-accent/65 hover:text-foreground"
                        onClick={() => startAdd(ws.id, ws.threads.map((item) => item.title))}
                      >
                        <Plus className="size-3.5" />
                        {tr('新建 Thread')}
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {/* 当前 Thread 标题不再在左下角展示；重命名走列表行的双击或行菜单 */}

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.title ?? ''}
        description={confirm?.description}
        confirmLabel={tr('删除')}
        danger
        onConfirm={async () => {
          if (confirm) await confirm.run()
        }}
        onClose={() => setConfirm(null)}
      />
    </aside>
  )
}
