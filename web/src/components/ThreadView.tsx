import { useEffect, useMemo, useRef, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
  type Over,
} from '@dnd-kit/core'
import { Panel, PanelGroup, PanelResizeHandle, type ImperativePanelHandle } from 'react-resizable-panels'
import { Check, CheckCheck, FolderPlus, Layers, ListPlus, Trash2, X } from 'lucide-react'
import { api } from '@/lib/api'
import { saveSettings } from '@/lib/prefs'
import { useStore } from '@/store'
import type { BatchDetail, Item, Progress, ThreadDetail } from '@/types'
import { Inbox } from '@/components/Inbox'
import { BatchBoard } from '@/components/BatchBoard'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { layoutFromThread, moveItem, moveSection, toPayload, type BoardLayout, type Target } from '@/components/board'

const reasonOptions = [
  { value: 'not-implemented', label: '未实现', hint: '模型没有按要求实现' },
  { value: 'bugfix', label: 'Bug 修复', hint: '实现有问题需要修' },
  { value: 'related', label: '关联功能', hint: '实现时发现的相关改动' },
]

export function ThreadView({ thread }: { thread: ThreadDetail }) {
  const selected = useStore((s) => s.selected)
  const activeBatchId = useStore((s) => s.activeBatchId)
  const splitRatio = useStore((s) => s.app?.settings.splitRatio ?? 0.34)
  const setActiveBatch = useStore((s) => s.setActiveBatch)
  const applyThread = useStore((s) => s.applyThread)
  const notify = useStore((s) => s.notify)
  const select = useStore((s) => s.select)
  const clearSelection = useStore((s) => s.clearSelection)

  const [dragItem, setDragItem] = useState<Item | null>(null)
  const [pullTarget, setPullTarget] = useState<{ item: Item; over: Target | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const inboxPanel = useRef<ImperativePanelHandle>(null)
  const splitTimer = useRef<number | undefined>(undefined)
  const firstSplit = useRef(true)

  // 设置页拖动“待编排区宽度”时，让分栏实时跟着变。
  // 首次渲染面板本来就按 splitRatio 初始化，跳过一帧，避免无意义的保存。
  useEffect(() => {
    if (firstSplit.current) {
      firstSplit.current = false
      return
    }
    inboxPanel.current?.resize(splitRatio * 100)
  }, [splitRatio])

  useEffect(() => {
    return () => {
      if (splitTimer.current) window.clearTimeout(splitTimer.current)
    }
  }, [])

  // 直接拖动中间分隔条时，记住新的比例。
  const rememberSplit = (sizes: number[]) => {
    if (sizes.length < 2) return
    const ratio = sizes[1] / 100
    // 和已保存的比例一致就不用再写一遍（挂载和程序设置联动都会触发 onLayout）。
    if (Math.abs(ratio - (useStore.getState().app?.settings.splitRatio ?? ratio)) < 0.005) return
    if (splitTimer.current) window.clearTimeout(splitTimer.current)
    splitTimer.current = window.setTimeout(() => {
      void saveSettings({ splitRatio: Math.min(0.45, Math.max(0.15, ratio)) })
    }, 400)
  }

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  const draftBatches = thread.batches.filter((b) => b.status === 'draft')
  const batch = draftBatches.find((b) => b.id === activeBatchId) ?? draftBatches[0] ?? null

  const isEmpty = thread.inbox.length === 0 && thread.batches.length === 0

  // 批次里的条目用浮动条批量操作；待编排区有自己的多选工具条，避免两个条重叠。
  const batchItemIds = useMemo(
    () =>
      new Set(
        thread.batches.flatMap((b) => [
          ...b.items.map((i) => i.id),
          ...b.sections.flatMap((s) => s.items.map((i) => i.id)),
        ]),
      ),
    [thread],
  )
  const hasBatchSelection = selected.some((id) => batchItemIds.has(id))

  const handleSelect = (id: string, event: React.MouseEvent, all: string[]) => {
    // 复选框本身就是多选入口：普通点击累加/取消，按住 Shift 选一段。
    const mode = event.shiftKey ? 'range' : 'toggle'
    select(id, mode, all)
  }

  const saveLayout = async (base: ThreadDetail, mutate: (layout: BoardLayout) => void): Promise<boolean> => {
    const layout = layoutFromThread(base)
    mutate(layout)
    setBusy(true)
    try {
      const res = await api.layout(base.thread.id, toPayload(layout))
      applyThread(res.thread)
      return true
    } catch (err) {
      notify((err as Error).message, 'error')
      return false
    } finally {
      setBusy(false)
    }
  }

  /** Returns a draft batch, creating one when needed. */
  const ensureDraft = async (): Promise<{ base: ThreadDetail; draft: BatchDetail } | null> => {
    const current = useStore.getState().thread ?? thread
    const existing =
      current.batches.find((b) => b.status === 'draft' && b.id === activeBatchId) ??
      current.batches.find((b) => b.status === 'draft')
    if (existing) return { base: current, draft: existing }
    try {
      const res = await api.createBatch(current.thread.id)
      applyThread(res.thread)
      const created = res.thread.batches.filter((b) => b.status === 'draft').find((b) => !current.batches.some((x) => x.id === b.id))
      if (!created) return null
      setActiveBatch(created.id)
      return { base: res.thread, draft: created }
    } catch (err) {
      notify((err as Error).message, 'error')
      return null
    }
  }

  const onDragStart = (event: DragStartEvent) => {
    const data = event.active.data.current as { type?: string; itemId?: string } | undefined
    if (data?.type !== 'item' || !data.itemId) return
    const item = findItem(thread, data.itemId)
    if (item) setDragItem(item)
  }

  const onDragEnd = async (event: DragEndEvent) => {
    const active = event.active.data.current as
      | { type?: string; itemId?: string; sent?: boolean; sectionId?: string; batchId?: string }
      | undefined
    const over = event.over
    setDragItem(null)
    if (!active || !over) return

    if (active.type === 'section' && active.sectionId && active.batchId) {
      const data = over.data.current as { type?: string; itemId?: string; sectionId?: string } | undefined
      const overSection =
        data?.type === 'section' ? data.sectionId : data?.type === 'item' && data.itemId ? sectionOfItem(thread, data.itemId) : undefined
      if (!overSection || overSection === active.sectionId) return
      const draft = thread.batches.find((b) => b.id === active.batchId)
      const toIndex = draft?.sections.findIndex((s) => s.id === overSection) ?? 0
      await saveLayout(thread, (layout) => moveSection(layout, active.sectionId!, active.batchId!, toIndex))
      return
    }

    if (active.type !== 'item' || !active.itemId) return
    const itemId = active.itemId
    const target = targetOf(over, thread)
    if (!target) return

    if (active.sent) {
      const item = findItem(thread, itemId)
      if (item) setPullTarget({ item, over: target })
      return
    }

    await saveLayout(thread, (layout) => {
      const overData = over.data.current as { type?: string; itemId?: string } | undefined
      const overIndex =
        overData?.type === 'item' && overData.itemId ? indexIn(layout, overData.itemId) : Number.MAX_SAFE_INTEGER
      moveItem(layout, itemId, target, overIndex < 0 ? Number.MAX_SAFE_INTEGER : overIndex)
    })
  }

  const confirmPull = async (reason: string) => {
    if (!pullTarget) return
    try {
      await api.pullItem(pullTarget.item.id, reason)
      await useStore.getState().reloadThread()
      notify('已拖出到待编排区', 'success')
      setPullTarget(null)
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  const addItem = async (body: string) => {
    try {
      const res = await api.addItems(thread.thread.id, [body])
      applyThread(res.thread)
    } catch (err) {
      notify((err as Error).message, 'error')
      throw err
    }
  }

  const quickAdd = async (itemId: string) => {
    const draftInfo = await ensureDraft()
    if (!draftInfo) return
    const ok = await saveLayout(draftInfo.base, (layout) =>
      moveItem(layout, itemId, { kind: 'ungrouped', draftId: draftInfo.draft.id }, Number.MAX_SAFE_INTEGER),
    )
    if (ok) notify(`已加入草稿「${draftInfo.draft.title}」`, 'success')
  }

  const bulkStatus = async (progress: Progress) => {
    // 只有批次里的条目有状态；待编排区的条目即使被一起勾上也不提交。
    const ids = selected.filter((id) => batchItemIds.has(id))
    if (ids.length === 0) return
    try {
      const res = await api.bulkStatus({ ids, progress })
      applyThread(res.thread)
      notify(`已把 ${ids.length} 条标记为${progressLabel(progress)}`, 'success')
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  const bulkDelete = async () => {
    const ids = [...selected]
    if (ids.length === 0) return
    try {
      for (const id of ids) {
        const res = await api.deleteItem(id)
        applyThread(res.thread)
      }
      clearSelection()
      notify(`已删除 ${ids.length} 条`, 'success', {
        label: '撤销',
        run: async () => {
          const res2 = await api.undo(thread.thread.id)
          applyThread(res2.thread)
        },
      })
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  const bulkToDraft = async () => {
    const draftInfo = await ensureDraft()
    if (!draftInfo) return
    const ids = [...selected]
    const ok = await saveLayout(draftInfo.base, (layout) => {
      for (const id of ids) moveItem(layout, id, { kind: 'ungrouped', draftId: draftInfo.draft.id }, Number.MAX_SAFE_INTEGER)
    })
    if (!ok) return
    clearSelection()
    notify(`已把 ${ids.length} 条加入草稿「${draftInfo.draft.title}」`, 'success')
  }

  /** 待编排区多选后，一键加入指定草稿批次。 */
  const addToBatch = async (batchId: string, ids: string[]) => {
    if (ids.length === 0) return
    const current = useStore.getState().thread ?? thread
    const target = current.batches.find((b) => b.id === batchId && b.status === 'draft')
    if (!target) {
      notify('该批次已不存在，请重新选择', 'error')
      return
    }
    const ok = await saveLayout(current, (layout) => {
      for (const id of ids) moveItem(layout, id, { kind: 'ungrouped', draftId: target.id }, Number.MAX_SAFE_INTEGER)
    })
    if (!ok) return
    clearSelection()
    notify(`已把 ${ids.length} 条加入草稿「${target.title}」`, 'success')
  }

  const addToNewBatch = async (ids: string[]) => {
    if (ids.length === 0) {
      notify('请先勾选要加入的条目', 'info')
      return
    }
    const draftInfo = await ensureDraft()
    if (!draftInfo) return
    const ok = await saveLayout(draftInfo.base, (layout) => {
      for (const id of ids) moveItem(layout, id, { kind: 'ungrouped', draftId: draftInfo.draft.id }, Number.MAX_SAFE_INTEGER)
    })
    if (!ok) return
    clearSelection()
    notify(`已新建草稿「${draftInfo.draft.title}」并加入 ${ids.length} 条`, 'success')
  }

  const bulkNewSection = async () => {
    const draftInfo = await ensureDraft()
    if (!draftInfo) return
    const before = new Set(draftInfo.draft.sections.map((s) => s.id))
    try {
      const res = await api.createSection(draftInfo.draft.id, '新分区')
      applyThread(res.thread)
      const section = res.thread.batches.find((b) => b.id === draftInfo.draft.id)?.sections.find((s) => !before.has(s.id))
      if (!section) throw new Error('创建分区失败')
      const ids = [...selected]
      const ok = await saveLayout(res.thread, (layout) => {
        for (const id of ids) moveItem(layout, id, { kind: 'section', sectionId: section.id, draftId: draftInfo.draft.id }, Number.MAX_SAFE_INTEGER)
      })
      if (!ok) return
      clearSelection()
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDragItem(null)}
    >
      <div className="relative flex min-h-0 flex-1 flex-col">
        <PanelGroup direction="horizontal" className="min-h-0 flex-1" onLayout={rememberSplit}>
          <Panel defaultSize={(1 - splitRatio) * 100} minSize={30} className="flex min-h-0 flex-col border-r border-border bg-muted/25">
            <BatchBoard
              thread={thread}
              batch={batch}
              selected={selected}
              onToggleSelect={handleSelect}
              onSelectBatch={setActiveBatch}
            />
          </Panel>
          <PanelResizeHandle className="pf-resize-handle" />
          <Panel
            ref={inboxPanel}
            defaultSize={splitRatio * 100}
            minSize={20}
            maxSize={45}
            className="flex min-h-0 flex-col bg-surface"
          >
            <Inbox
              thread={thread}
              drafts={draftBatches}
              selected={selected}
              onToggleSelect={handleSelect}
              onQuickAdd={quickAdd}
              onAdd={addItem}
              onAddToBatch={addToBatch}
              onAddToNewBatch={addToNewBatch}
            />
          </Panel>
        </PanelGroup>

        {hasBatchSelection && (
          <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center">
            <div className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-border/90 bg-popover px-2.5 py-2 shadow-overlay">
              <span className="px-2 text-xs font-medium text-muted-foreground">已选 {selected.length}</span>
              <Button variant="ghost" size="sm" onClick={bulkToDraft} disabled={busy}>
                <ListPlus />
                加入草稿
              </Button>
              <Button variant="ghost" size="sm" onClick={bulkNewSection} disabled={busy}>
                <FolderPlus />
                新建分区
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm">
                    <Check />
                    标记状态
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="center">
                  <DropdownMenuLabel>批量标记</DropdownMenuLabel>
                  <DropdownMenuItem onSelect={() => void bulkStatus('pending')}>待处理</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void bulkStatus('in_progress')}>进行中</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void bulkStatus('done')}>已完成</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button variant="ghost" size="sm" onClick={bulkDelete}>
                <Trash2 />
                删除
              </Button>
              <Button variant="ghost" size="icon-sm" onClick={clearSelection} aria-label="取消选择">
                <X />
              </Button>
            </div>
          </div>
        )}

        {isEmpty && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="pointer-events-none max-w-sm rounded-2xl border border-border/85 bg-card/95 p-7 text-center shadow-float">
              <span className="mx-auto mb-4 flex size-11 items-center justify-center rounded-xl bg-primary-muted text-primary-soft">
                <Layers className="size-5" />
              </span>
              <p className="text-[15px] font-semibold">先写下第一条提示词</p>
              <p className="mt-2 text-xs leading-6 text-muted-foreground">
                在右下角输入框回车即可新增条目，再拖到左侧批次里编排；同一个 Thread 可以按阶段拆成多个批次。
              </p>
              <p className="mt-2 flex items-center justify-center gap-1 text-2xs text-muted-foreground">
                <CheckCheck className="size-3" />
                也可以从 Markdown 文件导入已有记录
              </p>
            </div>
          </div>
        )}
      </div>

      <DragOverlay dropAnimation={null}>
        {dragItem ? (
          <div className="max-w-md rounded-lg border border-primary/50 bg-surface px-3 py-2 text-[13px] shadow-xl">
            <p className="line-clamp-4 whitespace-pre-wrap break-words">{dragItem.body}</p>
          </div>
        ) : null}
      </DragOverlay>

      <Dialog open={!!pullTarget} onOpenChange={(open) => !open && setPullTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>拖出为返工条目</DialogTitle>
            <DialogDescription>会复制这条内容到待编排区，并保留与原条目的关联。</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            {reasonOptions.map((opt) => (
              <button
                key={opt.value}
                onClick={() => void confirmPull(opt.value)}
                className="flex w-full items-start gap-2 rounded-lg border border-border px-3 py-2 text-left transition-colors hover:border-primary hover:bg-primary-muted/40"
              >
                <span className="mt-1 size-3 shrink-0 rounded-full border border-border bg-muted" />
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium">{opt.label}</span>
                  <span className="block text-2xs text-muted-foreground">{opt.hint}</span>
                </span>
              </button>
            ))}
          </div>
          <div className="rounded-lg bg-muted px-3 py-2 text-2xs text-muted-foreground">
            <p className="line-clamp-3 whitespace-pre-wrap">{pullTarget?.item.body}</p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPullTarget(null)}>
              取消
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DndContext>
  )
}

function findItem(thread: ThreadDetail, id: string): Item | undefined {
  const direct = thread.inbox.find((i) => i.id === id)
  if (direct) return direct
  for (const b of thread.batches) {
    const item = b.items.find((i) => i.id === id) ?? b.sections.flatMap((s) => s.items).find((i) => i.id === id)
    if (item) return item
  }
  return undefined
}

function sectionOfItem(thread: ThreadDetail, itemId: string): string | undefined {
  for (const b of thread.batches) for (const s of b.sections) if (s.items.some((i) => i.id === itemId)) return s.id
  return undefined
}

function containerOf(thread: ThreadDetail, itemId: string): string | null {
  for (const b of thread.batches) {
    if (b.items.some((i) => i.id === itemId)) return `batch:${b.id}`
    for (const s of b.sections) if (s.items.some((i) => i.id === itemId)) return `section:${s.id}`
  }
  if (thread.inbox.some((i) => i.id === itemId)) return 'inbox'
  return null
}

function fromContainerId(id: string, thread: ThreadDetail): Target | null {
  if (id === 'inbox') return { kind: 'inbox' }
  if (id.startsWith('batch:')) return { kind: 'ungrouped', draftId: id.slice(6) }
  if (id.startsWith('section:')) {
    const sectionId = id.slice(8)
    const batchId = thread.batches.find((b) => b.sections.some((s) => s.id === sectionId))?.id
    return { kind: 'section', sectionId, draftId: batchId }
  }
  return null
}

function targetOf(over: Over | null, thread: ThreadDetail): Target | null {
  const data = over?.data.current as
    | { type?: string; target?: Target; containerId?: string; itemId?: string; draftId?: string; sectionId?: string }
    | undefined
  if (!data) return null
  if (data.target) return data.target
  if (data.type === 'section' && data.sectionId) {
    return { kind: 'section', sectionId: data.sectionId, draftId: data.draftId }
  }
  if (data.type === 'item' && data.itemId) {
    const container = data.containerId ?? containerOf(thread, data.itemId)
    return container ? fromContainerId(container, thread) : null
  }
  return null
}

function indexIn(layout: BoardLayout, itemId: string): number {
  const idx = layout.inbox.indexOf(itemId)
  if (idx >= 0) return idx
  for (const d of layout.drafts) {
    const i = d.items.indexOf(itemId)
    if (i >= 0) return i
    for (const s of d.sections) {
      const j = s.items.indexOf(itemId)
      if (j >= 0) return j
    }
  }
  return -1
}

function progressLabel(progress: Progress) {
  return progress === 'done' ? '已完成' : progress === 'in_progress' ? '进行中' : '待处理'
}
