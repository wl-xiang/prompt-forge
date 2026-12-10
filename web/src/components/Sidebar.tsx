import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  FolderPlus,
  MoreHorizontal,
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

const collapsedKey = 'promptforge.collapsed'

export function Sidebar({ onOpenTrash }: { onOpenTrash: () => void }) {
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

  return (
    <aside className="flex h-full w-full flex-col border-r border-border bg-muted/20">
      <div className="flex h-9 shrink-0 items-center gap-1 px-3 text-2xs font-medium uppercase tracking-wide text-muted-foreground">
        <span className="flex-1">Workspaces</span>
        <Tooltip content={allExpanded ? '全部折叠' : '全部展开'}>
          <button className="pf-icon-btn size-6" onClick={toggleAll} aria-label="展开或折叠全部">
            {allExpanded ? <ChevronsDownUp className="size-3.5" /> : <ChevronsUpDown className="size-3.5" />}
          </button>
        </Tooltip>
        <Tooltip content="新建 Workspace">
          <button className="pf-icon-btn size-6" onClick={addWorkspace} aria-label="新建 Workspace">
            <FolderPlus className="size-3.5" />
          </button>
        </Tooltip>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {app.workspaces.map((ws) => {
          const isCollapsed = collapsed[ws.id]
          return (
            <div key={ws.id} className="mb-1">
              <div className="group flex h-7 items-center gap-1 rounded-md px-1 hover:bg-accent/70">
                <button
                  className="pf-icon-btn size-5 shrink-0"
                  onClick={() => setCollapsed((c) => ({ ...c, [ws.id]: !c[ws.id] }))}
                  aria-label={isCollapsed ? '展开' : '折叠'}
                >
                  {isCollapsed ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                </button>
                {editing?.kind === 'workspace' && editing.id === ws.id ? (
                  <input
                    autoFocus
                    value={editing.value}
                    onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void commitRename()
                      if (e.key === 'Escape') setEditing(null)
                    }}
                    className="h-5 min-w-0 flex-1 rounded border border-input bg-background px-1 text-xs"
                  />
                ) : (
                  <span
                    className="min-w-0 flex-1 truncate text-xs font-medium"
                    onDoubleClick={() => setEditing({ kind: 'workspace', id: ws.id, value: ws.name })}
                    title={ws.name}
                  >
                    {ws.name}
                  </span>
                )}
                <span className="shrink-0 text-2xs tabular-nums text-muted-foreground/70">
                  {ws.threads.filter((t) => !t.archived).length}
                </span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className="pf-icon-btn size-5 opacity-0 group-hover:opacity-100" aria-label="Workspace 菜单">
                      <MoreHorizontal className="size-3.5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setEditing({ kind: 'workspace', id: ws.id, value: ws.name })}>
                      重命名
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => {
                        setAdding(ws.id)
                        setNewTitle('')
                      }}
                    >
                      新建 Thread
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem danger onSelect={() => removeWorkspace(ws.id, ws.name, ws.isDefault)}>
                      删除 Workspace
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              {!isCollapsed && (
                <div className="ml-3 mt-0.5 space-y-0.5 border-l border-border/70 pl-1.5">
                  {ws.threads
                    .filter((t) => showArchived || !t.archived)
                    .map((t) => {
                    const active = thread?.thread.id === t.id
                    return (
                      <div
                        key={t.id}
                        className={cn(
                          'group flex h-7 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[12.5px] transition-colors',
                          active ? 'bg-primary-muted text-foreground' : 'text-muted-foreground hover:bg-accent/70',
                          t.archived && 'opacity-55',
                        )}
                        onClick={() => void openThread(t.id)}
                      >
                        {editing?.kind === 'thread' && editing.id === t.id ? (
                          <input
                            autoFocus
                            value={editing.value}
                            onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                            onClick={(e) => e.stopPropagation()}
                            onBlur={commitRename}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void commitRename()
                              if (e.key === 'Escape') setEditing(null)
                            }}
                            className="h-5 min-w-0 flex-1 rounded border border-input bg-background px-1 text-xs"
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
                        {t.progress.total > 0 && (
                          <span className="shrink-0 text-2xs tabular-nums text-muted-foreground/80">
                            {t.progress.done}/{t.progress.total}
                          </span>
                        )}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              className="pf-icon-btn size-5 opacity-0 group-hover:opacity-100"
                              onClick={(e) => e.stopPropagation()}
                              aria-label="Thread 菜单"
                            >
                              <MoreHorizontal className="size-3.5" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                            <DropdownMenuItem onSelect={() => setEditing({ kind: 'thread', id: t.id, value: t.title })}>
                              重命名
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onSelect={async () => {
                                await api.patchThread(t.id, { archived: !t.archived })
                                await refreshState()
                              }}
                            >
                              {t.archived ? '取消归档' : '归档'}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem danger onSelect={() => removeThread(t)}>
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
                        className="h-6 w-full rounded border border-input bg-background px-1.5 text-xs"
                      />
                    </div>
                  ) : (
                    <button
                      className="flex h-6 w-full items-center gap-1 rounded-md px-1.5 text-2xs text-muted-foreground/80 hover:bg-accent/70 hover:text-foreground"
                      onClick={() => {
                        setAdding(ws.id)
                        setNewTitle('')
                      }}
                    >
                      <Plus className="size-3" />
                      新建 Thread
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      <div className="shrink-0 border-t border-border px-2 py-2">
        {app.workspaces.some((w) => w.threads.some((t) => t.archived)) && (
          <button
            className="mb-1 flex h-6 w-full items-center rounded-md px-2 text-2xs text-muted-foreground hover:bg-accent/70 hover:text-foreground"
            onClick={() => setShowArchived(!showArchived)}
          >
            {showArchived ? '隐藏已归档' : '显示已归档'}
          </button>
        )}
        <Button variant="ghost" size="sm" className="w-full justify-start text-muted-foreground" onClick={onOpenTrash}>
          <Trash2 className="size-3.5" />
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
