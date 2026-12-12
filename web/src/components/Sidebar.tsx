import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronRight,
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
import { cn } from '@/lib/utils'
import { useStore } from '@/store'
import type { ThreadSummary } from '@/types'
import { Button } from '@/components/ui/button'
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

export function Sidebar({ onOpenTrash }: { onOpenTrash: () => void }) {
  const ui = useUi()
  const app = useStore((s) => s.app)
  const thread = useStore((s) => s.thread)
  const openThread = useStore((s) => s.openThread)
  const refreshState = useStore((s) => s.refreshState)
  const notify = useStore((s) => s.notify)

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

  const addThread = async (workspaceId: string) => {
    const title = newTitle.trim() || 'Untitled Thread'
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
      title: `删除「${t.title}」？`,
      description: 'Thread 会进入回收站，30 天内可以恢复。',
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
      notify('默认 Workspace 不能删除', 'error')
      return
    }
    setConfirm({
      title: `删除 Workspace「${name}」？`,
      description: '其中的 Thread 会一并删除，且无法恢复。',
      run: async () => {
        await api.deleteWorkspace(id)
        await refreshState()
      },
    })
  }

  if (!app) return <aside className="w-full border-r border-border bg-muted/20" />

  const hasArchived = app.workspaces.some((w) => w.threads.some((t) => t.archived))

  return (
    <aside className="flex h-full w-full flex-col border-r border-border/85 bg-[hsl(var(--background)/0.72)]">
      <div className="flex h-12 shrink-0 items-center gap-1 border-b border-border/55 px-3 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
        <span className="flex-1">Workspaces</span>
        <Tooltip content={allExpanded ? '全部折叠' : '全部展开'}>
          <button className="pf-icon-btn size-7" onClick={toggleAll} aria-label="展开或折叠全部">
            {allExpanded ? <ChevronsDownUp /> : <ChevronsUpDown />}
          </button>
        </Tooltip>
        {hasArchived && (
          <Tooltip content={showArchived ? '隐藏已归档 Thread' : '显示已归档 Thread'}>
            <button
              className={cn('pf-icon-btn size-7', showArchived && 'text-primary-soft')}
              onClick={() => setShowArchived(!showArchived)}
              aria-label={showArchived ? '隐藏已归档 Thread' : '显示已归档 Thread'}
            >
              {showArchived ? <ArchiveRestore /> : <Archive />}
            </button>
          </Tooltip>
        )}
        <Tooltip content="新建 Workspace">
          <button className="pf-icon-btn size-7" onClick={addWorkspace} aria-label="新建 Workspace">
            <FolderPlus />
          </button>
        </Tooltip>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 py-2.5">
        {app.workspaces.map((ws) => {
          const isCollapsed = collapsed[ws.id]
          const threadCount = ws.threads.filter((t) => !t.archived).length
          return (
            <div key={ws.id} className="mb-1">
              <div
                className="group mb-0.5 flex h-9 cursor-pointer select-none items-center gap-1.5 rounded-lg pl-1 pr-1 transition-colors hover:bg-accent/60"
                onClick={() => scheduleToggle(ws.id)}
                title={isCollapsed ? '单击展开，双击名称重命名' : '单击折叠，双击名称重命名'}
              >
                <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground/75">
                  {isCollapsed ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                </span>
                <Folder className="size-3.5 shrink-0 text-muted-foreground/70" strokeWidth={1.8} />
                {editing?.kind === 'workspace' && editing.id === ws.id ? (
                  <input
                    autoFocus
                    value={editing.value}
                    onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void commitRename()
                      if (e.key === 'Escape') setEditing(null)
                    }}
                    className="h-7 min-w-0 flex-1 rounded-md border border-primary/50 bg-card px-2 text-[12.5px] font-semibold shadow-xs outline-none transition-shadow focus:ring-[3px] focus:ring-primary/12"
                  />
                ) : (
                  <span
                    className="min-w-0 flex-1 truncate text-[12.5px] font-semibold tracking-[-0.005em]"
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
                  className="shrink-0 whitespace-nowrap text-[11px] tabular-nums text-muted-foreground/85"
                  title="该 Workspace 内的 Thread 数量"
                >
                  {threadCount} {threadCount === 1 ? 'Thread' : 'Threads'}
                </span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      className="pf-icon-btn size-6 opacity-0 group-hover:opacity-100"
                      onClick={(e) => e.stopPropagation()}
                      aria-label="Workspace 菜单"
                    >
                      <MoreHorizontal className="size-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setEditing({ kind: 'workspace', id: ws.id, value: ws.name })}>
                      <Pencil />
                      重命名
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => {
                        setAdding(ws.id)
                        setNewTitle('')
                      }}
                    >
                      <Plus />
                      新建 Thread
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem danger onSelect={() => removeWorkspace(ws.id, ws.name, ws.isDefault)}>
                      <Trash2 />
                      删除 Workspace
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              {!isCollapsed && (
                <div className="ml-3 mt-0.5 space-y-0.5 border-l border-border/75 pl-1.5">
                  {ws.threads
                    .filter((t) => showArchived || !t.archived)
                    .map((t) => {
                    const active = thread?.thread.id === t.id
                    return (
                      <div
                        key={t.id}
                        className={cn(
                          'pf-thread-row group relative flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg px-1.5 text-[12.5px] transition-all duration-150',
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
                            value={editing.value}
                            onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                            onClick={(e) => e.stopPropagation()}
                            onDoubleClick={(e) => e.stopPropagation()}
                            onBlur={commitRename}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void commitRename()
                              if (e.key === 'Escape') setEditing(null)
                            }}
                            className="h-7 min-w-0 flex-1 rounded-md border border-primary/50 bg-card px-2 text-[12.5px] font-medium shadow-xs outline-none transition-shadow focus:ring-[3px] focus:ring-primary/12"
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
                        {t.sentBatches > 0 && (
                          <span
                            className="shrink-0 whitespace-nowrap text-[10.5px] tabular-nums text-muted-foreground/80"
                            title={`已发送 ${t.sentBatches} 个历史批次`}
                          >
                            {t.sentBatches} 批
                          </span>
                        )}
                        {t.progress.total > 0 && (
                          <span
                            className="shrink-0 text-[10.5px] tabular-nums text-muted-foreground/80"
                            title={`已完成 ${t.progress.done} / 共 ${t.progress.total} 条`}
                          >
                            {t.progress.done}/{t.progress.total}
                          </span>
                        )}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              className="pf-icon-btn pf-row-menu size-6 opacity-0 group-hover:opacity-100"
                              onClick={(e) => e.stopPropagation()}
                              aria-label="Thread 菜单"
                            >
                              <MoreHorizontal className="size-4" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                            <DropdownMenuItem onSelect={() => setEditing({ kind: 'thread', id: t.id, value: t.title })}>
                              <Pencil />
                              重命名
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onSelect={async () => {
                                await api.patchThread(t.id, { archived: !t.archived })
                                await refreshState()
                              }}
                            >
                              {t.archived ? <ArchiveRestore /> : <Archive />}
                              {t.archived ? '取消归档' : '归档'}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => ui.openExport(t.id)}>
                              <Download />
                              导出 Markdown
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem danger onSelect={() => removeThread(t)}>
                              <Trash2 />
                              删除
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
                        placeholder="Thread 标题，回车创建"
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
                  ) : (
                    <button
                      className="mt-0.5 flex h-8 w-full items-center gap-1.5 rounded-lg px-1.5 text-[11.5px] font-medium text-muted-foreground/80 transition-colors hover:bg-accent/65 hover:text-foreground"
                      onClick={() => {
                        setAdding(ws.id)
                        setNewTitle('')
                      }}
                    >
                      <Plus className="size-3.5" />
                      新建 Thread
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      <div className="flex h-14 shrink-0 items-center border-t border-border/70 px-2">
        <Button variant="ghost" size="sm" className="h-9 w-full justify-start px-2 text-muted-foreground" onClick={onOpenTrash}>
          <Trash2 className="size-4" />
          回收站
          {app.trashCount > 0 && (
            <span className="ml-auto rounded-full bg-muted px-1.5 text-2xs tabular-nums">{app.trashCount}</span>
          )}
        </Button>
      </div>

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.title ?? ''}
        description={confirm?.description}
        confirmLabel="删除"
        danger
        onConfirm={async () => {
          if (confirm) await confirm.run()
        }}
        onClose={() => setConfirm(null)}
      />
    </aside>
  )
}
