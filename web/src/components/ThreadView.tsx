import { useEffect, useMemo, useRef, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
  type Over,
} from '@dnd-kit/core'
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import { Panel, PanelGroup, PanelResizeHandle, type ImperativePanelHandle } from 'react-resizable-panels'
import { Check, CheckCheck, FolderPlus, Layers, ListPlus, Trash2, X } from 'lucide-react'
import { api } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { saveSettings } from '@/lib/prefs'
import { setResizing } from '@/lib/resizing'
import { useStore } from '@/store'
import type { BatchDetail, Item, Progress, ThreadDetail } from '@/types'
import { Inbox } from '@/components/Inbox'
import { BatchBoard } from '@/components/BatchBoard'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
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
  const t = useT()
  const selected = useStore((s) => s.selected)
  const activeBatchId = useStore((s) => s.activeBatchId)
  const splitRatio = useStore((s) => s.app?.settings.splitRatio ?? 0.34)
  const paneOrder = useStore((s) => s.app?.settings.paneOrder ?? 'batch-left')
  const setActiveBatch = useStore((s) => s.setActiveBatch)
  const applyThread = useStore((s) => s.applyThread)
  const notify = useStore((s) => s.notify)
  const select = useStore((s) => s.select)
  const clearSelection = useStore((s) => s.clearSelection)
  const focus = useStore((s) => s.focus)
  const setView = useStore((s) => s.setView)
  const setFilter = useStore((s) => s.setFilter)
  const setOnlyUnfinished = useStore((s) => s.setOnlyUnfinished)

  const [dragItem, setDragItem] = useState<Item | null>(null)
  const [dragCount, setDragCount] = useState(1)
  /** 拖拽悬停时的落位提示：key 为容器（batch:/section:），index 为插入位置。 */
  const [dropHint, setDropHint] = useState<{ key: string; index: number } | null>(null)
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
  // 左右位置可以互换，所以比例按待编排区自身的尺寸算，而不是数组下标。
  const rememberSplit = () => {
    const size = inboxPanel.current?.getSize()
    if (size === undefined) return
    const ratio = size / 100
    // 和已保存的比例一致就不用再写一遍（挂载和程序设置联动都会触发 onLayout）。
    if (Math.abs(ratio - (useStore.getState().app?.settings.splitRatio ?? ratio)) < 0.005) return
    if (splitTimer.current) window.clearTimeout(splitTimer.current)
    splitTimer.current = window.setTimeout(() => {
      void saveSettings({ splitRatio: Math.min(0.45, Math.max(0.15, ratio)) })
    }, 400)
  }

  // 指针拖拽留 5px 触发阈值，避免点击误拖；键盘走同一套 droppable，方向键在容器间跳跃。
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const draftBatches = thread.batches.filter((b) => b.status === 'draft')
  const batch = draftBatches.find((b) => b.id === activeBatchId) ?? draftBatches[0] ?? null

  // 全局搜索点进来时：先切到条目所在的面板，再交给 ItemRow 滚动 + 高亮。
  // 历史批次还要把那张卡片展开（SentBatchCard 自己监听同一个 focus）。
  const handledFocus = useRef(0)
  useEffect(() => {
    if (!focus || focus.threadId !== thread.thread.id || handledFocus.current === focus.seq) return
    handledFocus.current = focus.seq
    const target = focus.batchId ? thread.batches.find((b) => b.id === focus.batchId) : undefined
    if (target?.status === 'sent') {
      setFilter('')
      setOnlyUnfinished(false)
      setView('history')
      return
    }
    if (target) {
      setActiveBatch(target.id)
      setView('draft')
      return
    }
    if (!findItem(thread, focus.itemId)) {
      notify(t('这条搜索结果已不存在，可能已被删除'), 'info')
    }
  }, [focus, thread, setActiveBatch, setFilter, setOnlyUnfinished, setView, notify])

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
    // 拖的是已勾选条目时，整批一起移动；浮动层同步显示条数。
    const current = useStore.getState().selected
    setDragCount(current.includes(data.itemId) && current.length > 1 ? current.length : 1)
  }

  const onDragMove = (event: DragMoveEvent) => {
    const active = event.active.data.current as
      | { type?: string; itemId?: string; sent?: boolean; containerId?: string }
      | undefined
    if (active?.type !== 'item' || !active.itemId || active.sent || !event.over) {
      setDropHint(null)
      return
    }
    const over = event.over
    const data = over.data.current as { type?: string; itemId?: string; target?: Target } | undefined

    // 解析悬停目标所在容器：droppable 容器直接给 key，悬停在条目上时反查其容器。
    let key: string | null = null
    if (data?.type === 'container' && data.target) {
      if (data.target.kind === 'section') key = `section:${data.target.sectionId}`
      else if (data.target.kind === 'ungrouped') key = `batch:${data.target.draftId}`
    } else if (data?.type === 'item' && data.itemId) {
      key = containerOf(thread, data.itemId)
    }
    // 同容器内排序交给 dnd-kit sortable 自己的位移动画，不额外画空位。
    if (!key || key === 'inbox' || key === active.containerId) {
      setDropHint(null)
      return
    }

    const ids = containerItemIds(thread, key)
    let index = ids.length
    if (data?.type === 'item' && data.itemId) {
      const i = ids.indexOf(data.itemId)
      if (i >= 0) {
        // 指针在悬停条目中点以上插到它前面，否则插到后面。
        // 键盘拖拽没有指针坐标，退回用被拖条目自身的中心点比较。
        const rect = over.rect
        const activeRect = event.active.rect.current.translated ?? event.active.rect.current.initial
        const pointerY =
          typeof (event.activatorEvent as PointerEvent).clientY === 'number'
            ? (event.activatorEvent as PointerEvent).clientY + event.delta.y
            : activeRect
              ? activeRect.top + activeRect.height / 2
              : rect.top
        index = pointerY < rect.top + rect.height / 2 ? i : i + 1
      }
    }
    setDropHint({ key, index })
  }

  const onDragEnd = async (event: DragEndEvent) => {
    const active = event.active.data.current as
      | { type?: string; itemId?: string; sent?: boolean; sectionId?: string; batchId?: string }
      | undefined
    const over = event.over
    setDragItem(null)
    setDragCount(1)
    setDropHint(null)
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

    // 多选批量拖动：拖动已勾选条目、且目标是批次（未分区/分区）时，整批一起移动；
    // 同一容器内排序仍按单条处理，避免多选重排打乱顺序。
    const movingIds = selected.includes(itemId) && selected.length > 1 ? [...selected] : [itemId]
    if (movingIds.length > 1 && (target.kind === 'ungrouped' || target.kind === 'section')) {
      const ok = await saveLayout(thread, (layout) => {
        for (const id of movingIds) moveItem(layout, id, target, Number.MAX_SAFE_INTEGER)
      })
      if (ok) {
        clearSelection()
        notify(t('已把 {n} 条一起拖入批次', { n: movingIds.length }), 'success')
      }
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
      notify(t('已拖出到待编排区'), 'success')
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
    if (ok) notify(t('已加入草稿「{title}」', { title: draftInfo.draft.title }), 'success')
  }

  /**
   * 待编排区打开“直接加入批次”时走这条路：新条目跳过 inbox，
   * 直接写进当前 Thread 草稿批次的未分区；没有打开的 Thread 只提示不落库。
   */
  const addDirect = async (body: string): Promise<boolean> => {
    const current = useStore.getState().thread
    if (!current) {
      notify(t('请先打开一个 Thread'), 'info')
      return false
    }
    const draftInfo = await ensureDraft()
    if (!draftInfo) return false
    try {
      const res = await api.addItems(current.thread.id, [body], draftInfo.draft.id)
      applyThread(res.thread)
      notify(t('已加入草稿「{title}」', { title: draftInfo.draft.title }), 'success')
      return true
    } catch (err) {
      notify((err as Error).message, 'error')
      return false
    }
  }

  const bulkStatus = async (progress: Progress) => {
    // 只有批次里的条目有状态；待编排区的条目即使被一起勾上也不提交。
    const ids = selected.filter((id) => batchItemIds.has(id))
    if (ids.length === 0) return
    try {
      const res = await api.bulkStatus({ ids, progress })
      applyThread(res.thread)
      notify(t('已把 {n} 条标记为{status}', { n: ids.length, status: t(progressLabel(progress)) }), 'success')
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
      notify(t('已删除 {n} 条', { n: ids.length }), 'success', {
        label: t('撤销'),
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
    notify(t('已把 {n} 条加入草稿「{title}」', { n: ids.length, title: draftInfo.draft.title }), 'success')
  }

  /** 待编排区多选后，一键加入指定草稿批次。 */
  const addToBatch = async (batchId: string, ids: string[]) => {
    if (ids.length === 0) return
    const current = useStore.getState().thread ?? thread
    const target = current.batches.find((b) => b.id === batchId && b.status === 'draft')
    if (!target) {
      notify(t('该批次已不存在，请重新选择'), 'error')
      return
    }
    const ok = await saveLayout(current, (layout) => {
      for (const id of ids) moveItem(layout, id, { kind: 'ungrouped', draftId: target.id }, Number.MAX_SAFE_INTEGER)
    })
    if (!ok) return
    clearSelection()
    notify(t('已把 {n} 条加入草稿「{title}」', { n: ids.length, title: target.title }), 'success')
  }

  const addToNewBatch = async (ids: string[]) => {
    if (ids.length === 0) {
      notify(t('请先勾选要加入的条目'), 'info')
      return
    }
    const draftInfo = await ensureDraft()
    if (!draftInfo) return
    const ok = await saveLayout(draftInfo.base, (layout) => {
      for (const id of ids) moveItem(layout, id, { kind: 'ungrouped', draftId: draftInfo.draft.id }, Number.MAX_SAFE_INTEGER)
    })
    if (!ok) return
    clearSelection()
    notify(t('已新建草稿「{title}」并加入 {n} 条', { title: draftInfo.draft.title, n: ids.length }), 'success')
  }

  const bulkNewSection = async () => {
    const draftInfo = await ensureDraft()
    if (!draftInfo) return
    const before = new Set(draftInfo.draft.sections.map((s) => s.id))
    try {
      const res = await api.createSection(draftInfo.draft.id, t('新分区'))
      applyThread(res.thread)
      const section = res.thread.batches.find((b) => b.id === draftInfo.draft.id)?.sections.find((s) => !before.has(s.id))
      if (!section) throw new Error(t('创建分区失败'))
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

  /* 拖分隔条时切走 Thread（组件卸载）不会收到 onDragging(false)，这里兜底清标记 */
  useEffect(() => () => setResizing(false), [])

  /**
   * react-resizable-panels 内部按 order 维护面板数组，分隔条拖动时取
   * panelDataArray[i]、[i+1] 作为左右邻居。左右互换只调 DOM 顺序时，
   * 面板组的数组顺序仍是旧的，拖动就会被算到反向的那一对上（拖右变拖左）。
   * 所以 order 必须跟着视觉顺序走。
   */
  const batchPane = (
    <Panel
      key="batch"
      id="batch"
      order={paneOrder === 'inbox-left' ? 1 : 0}
      defaultSize={(1 - splitRatio) * 100}
      minSize={30}
      className="pf-island flex min-h-0 flex-col"
    >
      <BatchBoard
        thread={thread}
        batch={batch}
        selected={selected}
        onToggleSelect={handleSelect}
        onSelectBatch={setActiveBatch}
        dropHint={dropHint}
      />
    </Panel>
  )

  const inboxPane = (
    <Panel
      key="inbox"
      id="inbox"
      ref={inboxPanel}
      order={paneOrder === 'inbox-left' ? 0 : 1}
      defaultSize={splitRatio * 100}
      minSize={20}
      /* 上限按分组宽度的 65% 设置：默认侧栏宽度下待编排区最宽约占屏幕一半 */
      maxSize={65}
      /* 岛由 Inbox 内部的「编排区 + 输入区」两块各自承担，Panel 只负责分栏 */
      className="flex min-h-0 flex-col"
    >
      <Inbox
        thread={thread}
        drafts={draftBatches}
        selected={selected}
        onToggleSelect={handleSelect}
        onQuickAdd={quickAdd}
        onAdd={addItem}
        onAddDirect={addDirect}
        onAddToBatch={addToBatch}
        onAddToNewBatch={addToNewBatch}
      />
    </Panel>
  )

  const divider = (
    <PanelResizeHandle
      key="divider"
      aria-label={t('调整编排区宽度')}
      className="pf-resize-handle"
      /* 拖动期间冻结条目折叠的实测，松手后再统一重算，避免列表边拖边跳 */
      onDragging={setResizing}
    >
      <span aria-hidden="true" className="pf-resize-grip">
        <i />
        <i />
        <i />
      </span>
    </PanelResizeHandle>
  )

  // 只换 DOM 顺序：两个 Panel 的 id / 尺寸各自保留，待编排区宽度不会跟着位置翻。
  // order 跟着位置换（见上），分隔条的拖动方向才不会反。
  /**
   * 键盘拖拽的播报指代：条目取正文前 16 个字，容器说「分区 / 未分区」。
   * dnd-kit 默认播报是英文的 "Draggable item was picked up"，读屏起来完全对不上上下文。
   */
  const dragLabel = (data: unknown): string => {
    const d = data as { type?: string; itemId?: string; target?: Target } | undefined
    if (d?.type === 'item' && d.itemId) {
      const body = findItem(thread, d.itemId)?.body ?? ''
      return body.length > 16 ? `${body.slice(0, 16)}…` : body
    }
    if (d?.type === 'container' && d.target) return d.target.kind === 'section' ? t('分区') : t('未分区')
    return t('空白处')
  }

  const panes = paneOrder === 'inbox-left' ? [inboxPane, divider, batchPane] : [batchPane, divider, inboxPane]

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={onDragStart}
      onDragMove={onDragMove}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setDragItem(null)
        setDropHint(null)
      }}
      accessibility={{
        screenReaderInstructions: {
          draggable: t('按空格键拿起条目，用方向键移动，再按空格放下；按 Esc 取消。'),
        },
        announcements: {
          onDragStart: ({ active }) =>
            t('已拿起「{text}」，方向键移动，空格放下，Esc 取消。', { text: dragLabel(active.data.current) }),
          onDragOver: ({ active, over }) => {
            // 拾起瞬间 over 就是自己，别播报成"移到自己上方"。
            if (!over) return t('「{text}」不在可放置区域。', { text: dragLabel(active.data.current) })
            if (over.id === active.id) return t('「{text}」已拿起，方向键选择位置。', { text: dragLabel(active.data.current) })
            // 上下方向都走这一句：说"上方"在往下移时会误导读屏用户。
            return t('「{text}」移到{target}的位置。', { text: dragLabel(active.data.current), target: dragLabel(over.data.current) })
          },
          onDragEnd: ({ active, over }) =>
            !over || over.id === active.id
              ? t('「{text}」已放下，位置未变。', { text: dragLabel(active.data.current) })
              : t('「{text}」放到{target}。', { text: dragLabel(active.data.current), target: dragLabel(over.data.current) }),
          onDragCancel: ({ active }) => t('已取消拖拽「{text}」。', { text: dragLabel(active.data.current) }),
        },
      }}
    >
      <div className="relative flex min-h-0 flex-1 flex-col">
        <PanelGroup direction="horizontal" className="min-h-0 flex-1" onLayout={rememberSplit}>
          {panes}
        </PanelGroup>

        {hasBatchSelection && (
          <div className="pointer-events-none absolute inset-x-0 bottom-4 z-float flex justify-center">
            <div className="pf-glass-popover pointer-events-auto flex items-center gap-1 rounded-2xl border px-2.5 py-2 shadow-overlay">
              <span className="px-2 text-xs font-medium text-muted-foreground">{t('已选 {n}', { n: selected.length })}</span>
              <Button variant="ghost" size="sm" onClick={bulkToDraft} disabled={busy}>
                <ListPlus />
                {t('加入草稿')}
              </Button>
              <Button variant="ghost" size="sm" onClick={bulkNewSection} disabled={busy}>
                <FolderPlus />
                {t('新建分区')}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm">
                    <Check />
                    {t('标记状态')}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="center">
                  <DropdownMenuLabel>{t('批量标记')}</DropdownMenuLabel>
                  <DropdownMenuItem onSelect={() => void bulkStatus('pending')}>{t('待处理')}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void bulkStatus('in_progress')}>{t('进行中')}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void bulkStatus('done')}>{t('已完成')}</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button variant="ghost" size="sm" onClick={bulkDelete}>
                <Trash2 />
                {t('删除')}
              </Button>
              <Button variant="ghost" size="icon-sm" onClick={clearSelection} aria-label={t('取消选择')}>
                <X />
              </Button>
            </div>
          </div>
        )}

        {isEmpty && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="pf-glass-panel pointer-events-none max-w-sm rounded-xl border p-6 shadow-float">
              <EmptyState
                icon={Layers}
                title={t('先写下第一条提示词')}
                description={t('在右下角输入框回车即可新增条目，再拖到左侧批次里编排；同一个 Thread 可以按阶段拆成多个批次。')}
                hint={
                  <>
                    <CheckCheck className="size-3" />
                    {t('也可以从 Markdown 文件导入已有记录')}
                  </>
                }
              />
            </div>
          </div>
        )}
      </div>

      <DragOverlay dropAnimation={null}>
        {dragItem ? (
          /* 只给浮层做轻微放大与旋转：给 sortable 本体加 transform 会污染 dnd-kit 的碰撞测量 */
          <div className="relative max-w-md scale-[1.02] rotate-[0.3deg] cursor-grabbing rounded-item border border-primary/50 bg-surface px-3 py-2 text-body-sm opacity-95 shadow-float ring-2 ring-primary/15">
            <p className="line-clamp-4 whitespace-pre-wrap break-words">{dragItem.body}</p>
            {dragCount > 1 && (
              <span className="absolute -top-2.5 -right-2 inline-flex h-6 min-w-6 items-center justify-center rounded-pill bg-primary px-1.5 text-micro font-semibold text-primary-foreground shadow-sm">
                {dragCount}
              </span>
            )}
          </div>
        ) : null}
      </DragOverlay>

      <Dialog open={!!pullTarget} onOpenChange={(open) => !open && setPullTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('拖出为返工条目')}</DialogTitle>
            <DialogDescription>{t('会复制这条内容到待编排区，并保留与原条目的关联。')}</DialogDescription>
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
                  <span className="block text-body-sm font-medium">{t(opt.label)}</span>
                  <span className="block text-micro text-muted-foreground">{t(opt.hint)}</span>
                </span>
              </button>
            ))}
          </div>
          <div className="rounded-lg bg-muted px-3 py-2 text-micro text-muted-foreground">
            <p className="line-clamp-3 whitespace-pre-wrap">{pullTarget?.item.body}</p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPullTarget(null)}>
              {t('取消')}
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

/** 容器 key（batch:/section:）对应的条目 id 列表，用于计算插入位置。 */
function containerItemIds(thread: ThreadDetail, key: string): string[] {
  if (key.startsWith('batch:')) {
    return thread.batches.find((b) => b.id === key.slice(6))?.items.map((i) => i.id) ?? []
  }
  if (key.startsWith('section:')) {
    const sid = key.slice(8)
    for (const b of thread.batches) {
      for (const s of b.sections) {
        if (s.id === sid) return s.items.map((i) => i.id)
      }
    }
  }
  return []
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
