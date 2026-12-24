import { useEffect, useRef, useState } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import {
  Check,
  ChevronDown,
  Clock,
  Eraser,
  Inbox as InboxIcon,
  ListChecks,
  ListPlus,
  Loader2,
  Menu,
  Plus,
  SendHorizontal,
  Sparkles,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'
import { useStore } from '@/store'
import type { BatchDetail, ThreadDetail } from '@/types'
import { ItemRow } from '@/components/ItemRow'
import { ComposerOptimizeDialog } from '@/components/ComposerOptimizeDialog'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Switch } from '@/components/ui/switch'
import { Tooltip } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown'

const composerHeightKey = 'promptforge.composerHeight'
const enterSendKey = 'promptforge.enterSend'
const directAddKey = 'promptforge.directAdd'
const minComposerHeight = 64
const defaultComposerHeight = 96

/** 回车发送默认开：Enter 提交、Shift+Enter 换行；关闭后 Enter 换行、Ctrl+Enter 提交。 */
function readEnterSend(): boolean {
  return localStorage.getItem(enterSendKey) !== '0'
}

/** 直接加入批次默认关：开时新条目跳过待编排区，直接进入当前草稿的未分区。 */
function readDirectAdd(): boolean {
  return localStorage.getItem(directAddKey) === '1'
}

/** 输入框高度按设备记住；超过窗口高度的 46% 时收回来。 */
function readComposerHeight(): number {
  const raw = Number(localStorage.getItem(composerHeightKey))
  const max = Math.max(minComposerHeight, Math.round(window.innerHeight * 0.46))
  if (!Number.isFinite(raw) || raw < minComposerHeight) return Math.min(defaultComposerHeight, max)
  return Math.min(raw, max)
}

export interface InboxProps {
  thread: ThreadDetail
  drafts: BatchDetail[]
  selected: string[]
  onToggleSelect: (id: string, event: React.MouseEvent, all: string[]) => void
  onQuickAdd: (itemId: string) => void
  onAdd: (body: string) => Promise<void>
  /** 直接写进当前草稿的未分区；返回是否成功，失败时保留输入内容。 */
  onAddDirect: (body: string) => Promise<boolean>
  onAddToBatch: (batchId: string, ids: string[]) => void | Promise<void>
  onAddToNewBatch: (ids: string[]) => void | Promise<void>
}

export function Inbox({
  thread,
  drafts,
  selected,
  onToggleSelect,
  onQuickAdd,
  onAdd,
  onAddDirect,
  onAddToBatch,
  onAddToNewBatch,
}: InboxProps) {
  const filter = useStore((s) => s.filter)
  const notify = useStore((s) => s.notify)
  const setSelected = useStore((s) => s.setSelected)
  const t = useT()
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [targetId, setTargetId] = useState<string | null>(null)
  const [composerHeight, setComposerHeight] = useState(readComposerHeight)
  const [enterSend, setEnterSend] = useState(readEnterSend)
  const [directAdd, setDirectAdd] = useState(readDirectAdd)
  const [optimizeOpen, setOptimizeOpen] = useState(false)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const dragRef = useRef<{ id: number; startY: number; startHeight: number; latest: number } | null>(null)
  const { setNodeRef, isOver } = useDroppable({ id: 'inbox', data: { type: 'container', target: { kind: 'inbox' } } })

  const ids = thread.inbox.map((i) => i.id)
  const numbers = new Map(thread.inbox.map((item, index) => [item.id, index + 1]))
  const keyword = filter.trim().toLowerCase()
  const items = keyword ? thread.inbox.filter((i) => i.body.toLowerCase().includes(keyword)) : thread.inbox
  const visibleIds = items.map((i) => i.id)
  const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.includes(id))
  // 选中状态是全局的，批次里的条目也会被勾上；这里的工具条只处理待编排区自己的条目。
  const selectedInbox = selected.filter((id) => numbers.has(id))
  const target = drafts.find((d) => d.id === targetId) ?? null

  useEffect(() => {
    if (targetId && !drafts.some((d) => d.id === targetId)) setTargetId(null)
  }, [drafts, targetId])

  // 拖拽中途卸载时把全局光标和选择状态恢复回去。
  useEffect(() => {
    return () => {
      document.body.style.userSelect = ''
      document.body.style.cursor = ''
    }
  }, [])

  const toggleEnterSend = (next: boolean) => {
    setEnterSend(next)
    localStorage.setItem(enterSendKey, next ? '1' : '0')
  }

  const toggleDirectAdd = (next: boolean) => {
    setDirectAdd(next)
    localStorage.setItem(directAddKey, next ? '1' : '0')
  }

  const submit = async () => {
    const body = draft.trim()
    if (!body || saving) return
    if (directAdd && !useStore.getState().thread) {
      notify(t('请先打开一个 Thread'), 'info')
      return
    }
    setSaving(true)
    try {
      if (directAdd) {
        // 失败时不清空输入，方便直接重试。
        if (await onAddDirect(body)) setDraft('')
      } else {
        await onAdd(body)
        setDraft('')
      }
    } finally {
      setSaving(false)
    }
  }

  const toggleAll = () => {
    if (allSelected) {
      // 只取消待编排区的这些条目，别把批次里勾选的条目一起清掉。
      const hidden = new Set(visibleIds)
      setSelected(selected.filter((id) => !hidden.has(id)))
    } else {
      setSelected([...new Set([...selected, ...visibleIds])])
    }
  }

  const addSelected = async () => {
    const picked = [...selectedInbox]
    if (picked.length === 0) {
      notify(t('请先勾选要加入的条目'), 'info')
      return
    }
    if (!target) {
      notify(t('请先勾选要加入的批次'), 'info')
      return
    }
    await onAddToBatch(target.id, picked)
  }

  // 自动选中当前 Thread 最后编辑的草稿批次：优先本会话 applyThread 记录的变更批次，
  // 重启后没有会话记录时按批次内条目的最新 updatedAt 取最近修改过的草稿。
  const selectLastEditedDraft = () => {
    if (drafts.length === 0) {
      notify(t('当前 Thread 还没有草稿批次'), 'info')
      return
    }
    const trackedId = useStore.getState().lastEditedBatchId
    const tracked = drafts.find((d) => d.id === trackedId)
    const activity = (b: BatchDetail) => {
      let ts = ''
      for (const item of b.items) if (item.updatedAt && item.updatedAt > ts) ts = item.updatedAt
      for (const sec of b.sections) {
        for (const item of sec.items) if (item.updatedAt && item.updatedAt > ts) ts = item.updatedAt
      }
      return ts
    }
    const latestByTime = [...drafts].sort(
      (a, b) => activity(b).localeCompare(activity(a)) || b.sortOrder - a.sortOrder,
    )[0]
    setTargetId((tracked ?? latestByTime).id)
  }

  /**
   * 拖上沿调节输入框高度。拖拽过程中直接把高度写到 DOM，
   * 配合 textarea 去掉 height 过渡，才能做到 1:1 跟手。
   */
  const startResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const area = areaRef.current
    if (!area) return
    event.preventDefault()
    const startHeight = area.getBoundingClientRect().height
    dragRef.current = {
      id: event.pointerId,
      startY: event.clientY,
      startHeight,
      latest: startHeight,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'ns-resize'
  }

  const moveResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.id !== event.pointerId) return
    const maxHeight = Math.max(minComposerHeight, Math.round(window.innerHeight * 0.46))
    const next = Math.min(maxHeight, Math.max(minComposerHeight, drag.startHeight - (event.clientY - drag.startY)))
    drag.latest = next
    if (areaRef.current) areaRef.current.style.height = `${next}px`
  }

  const endResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.id !== event.pointerId) return
    dragRef.current = null
    const final = Math.round(drag.latest)
    setComposerHeight(final)
    localStorage.setItem(composerHeightKey, String(final))
    document.body.style.userSelect = ''
    document.body.style.cursor = ''
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const keyResizeComposer = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    const maxHeight = Math.max(minComposerHeight, Math.round(window.innerHeight * 0.46))
    const next = Math.min(maxHeight, Math.max(minComposerHeight, composerHeight + (event.key === 'ArrowUp' ? 8 : -8)))
    setComposerHeight(next)
    localStorage.setItem(composerHeightKey, String(next))
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      {/* 编排区与输入区拆成两个 island：宽度共用同一条分隔条（纵向绑定） */}
      <div className="pf-island flex min-h-0 flex-1 flex-col">
        <header className="pf-pane-header pf-strip">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="pf-corner-tl pf-icon-badge flex size-7 items-center justify-center rounded-lg">
              <InboxIcon className="size-4" />
            </span>
            <h2 className="text-body font-semibold tracking-[-0.01em]">{t('待编排')}</h2>
            <span className="pf-count">{t('{n} 条', { n: ids.length })}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {ids.length > 0 && (
              <button
                className="pf-quiet-btn flex items-center gap-1 px-2 py-1 text-micro font-medium text-muted-foreground hover:text-foreground"
                onClick={toggleAll}
              >
                {allSelected ? <X className="size-3.5" /> : <ListChecks className="size-3.5" />}
                {allSelected ? t('取消全选') : t('全选')}
              </button>
            )}
          </div>
        </header>

        {selectedInbox.length > 0 && (
          <div className="flex items-center gap-2 border-b border-border/70 bg-primary-muted/40 px-[var(--pf-inset-1)] py-2">
            <span className="shrink-0 text-micro font-medium tabular-nums text-primary-soft">{t('已选 {n}', { n: selectedInbox.length })}</span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="pf-select-trigger flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2 text-left text-caption">
                  <span className={cn('min-w-0 flex-1 truncate', target ? 'text-foreground' : 'text-muted-foreground')}>
                    {target ? target.title : t('选择批次')}
                  </span>
                  <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                </button>
              </DropdownMenuTrigger>
              {/* 弹层与上方触发框等宽（radix 提供 trigger 宽度变量） */}
              <DropdownMenuContent
                align="end"
                style={{ width: 'var(--radix-dropdown-menu-trigger-width)', minWidth: 0 }}
              >
                <DropdownMenuLabel>{t('加入哪个批次')}</DropdownMenuLabel>
                {drafts.length === 0 ? (
                  <p className="px-2.5 py-2 text-micro text-muted-foreground">{t('还没有草稿批次')}</p>
                ) : (
                  drafts.map((d) => (
                    <DropdownMenuItem key={d.id} onSelect={() => setTargetId(d.id)} className="gap-1.5">
                      <Check
                        className={cn(
                          'size-3.5 shrink-0',
                          d.id === targetId ? 'text-primary opacity-100' : 'opacity-0',
                        )}
                      />
                      <span className="truncate">{d.title}</span>
                    </DropdownMenuItem>
                  ))
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => void onAddToNewBatch([...selectedInbox])}>
                  <Plus />
                  {t('新建草稿批次并加入')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Tooltip content={t('自动选择最后编辑的草稿批次')}>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                onClick={selectLastEditedDraft}
                aria-label={t('自动选择最后编辑的草稿批次')}
                data-testid="pick-last-edited-batch"
              >
                <Clock />
              </Button>
            </Tooltip>
            <Button size="sm" onClick={addSelected} disabled={saving}>
              <ListPlus />
              {t('加入')}
            </Button>
          </div>
        )}

        <div
          ref={setNodeRef}
          className={cn(
            'pf-pane-scroll min-h-0 flex-1 py-[var(--pf-inset-1)]',
            isOver && 'bg-primary-muted/35 ring-2 ring-inset ring-primary/35',
          )}
        >
          {items.length === 0 ? (
            <EmptyState
              compact
              className="h-full"
              icon={InboxIcon}
              title={keyword ? t('没有匹配「{kw}」的条目', { kw: filter }) : t('待编排区是空的')}
              description={keyword ? undefined : t('在下面的输入框写完一条，回车即可新增。')}
            />
          ) : (
            <SortableContext items={ids} strategy={verticalListSortingStrategy}>
              <div className="space-y-1.5">
                {items.map((item) => (
                  <ItemRow
                    key={item.id}
                    item={item}
                    index={numbers.get(item.id)}
                    /* 待编排区条目不显示勾选框：整行点击/Shift 范围选中，选中只靠外框着色 + 边线高亮 */
                    showCheckbox={false}
                    clickToSelect
                    containerId="inbox"
                    selected={selected.includes(item.id)}
                    onToggleSelect={(e) => onToggleSelect(item.id, e, ids)}
                    onQuickAdd={() => onQuickAdd(item.id)}
                    originLabel={locateOrigin(thread, item, t)}
                  />
                ))}
              </div>
            </SortableContext>
          )}
        </div>
      </div>

      {/* 高度分隔条本体就是上下岛之间那 --pf-gap 间距：居中放横向三点，不再在输入框内画白条 */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label={t('拖动调整输入框高度')}
        aria-valuemin={minComposerHeight}
        aria-valuemax={Math.max(minComposerHeight, Math.round(window.innerHeight * 0.46))}
        aria-valuenow={Math.round(composerHeight)}
        tabIndex={0}
        title={t('拖动调整输入框高度')}
        onKeyDown={keyResizeComposer}
        onPointerDown={startResize}
        onPointerMove={moveResize}
        onPointerUp={endResize}
        onPointerCancel={endResize}
        onLostPointerCapture={endResize}
        className="pf-hresize-handle"
      >
        <span aria-hidden="true" className="pf-resize-grip">
          <i />
          <i />
          <i />
        </span>
      </div>

      {/* 输入区自成 island：内距 5px + island 描边 1px = d = x；composer 内距同样 5px，
          textarea 与 composer 弧同心，与 island 卡片走同一套同心链 20 → 14 → 8 */}
      <footer className="pf-island flex shrink-0 flex-col p-[var(--pf-inset-1)]">
        <div className="pf-composer border p-[var(--pf-inset-1)] transition-within">
          <textarea
            ref={areaRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
              // 回车发送开：Enter 提交、Shift+Enter 换行；关：Ctrl+Enter 提交、Enter 换行
              const submitKey = enterSend ? !e.shiftKey : e.ctrlKey || e.metaKey
              if (submitKey) {
                e.preventDefault()
                void submit()
              }
            }}
            style={{ height: composerHeight }}
            placeholder={
              enterSend
                ? t('写下一条需求…  回车保存，Shift + Enter 换行')
                : t('写下一条需求…  Ctrl + Enter 保存，Enter 换行')
            }
            className="pf-input block w-full resize-none border-transparent bg-transparent px-2.5 py-2 text-body leading-6 shadow-none transition-colors"
            title={t('拖动上方分隔点调整输入框高度')}
          />
        </div>
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <DropdownMenu>
              <Tooltip content={t('待编排区选项')}>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon-sm" aria-label={t('待编排区选项')} className="pf-nest-bl h-9 w-9">
                    <Menu />
                  </Button>
                </DropdownMenuTrigger>
              </Tooltip>
              <DropdownMenuContent align="start" side="top" className="w-[272px]">
                <DropdownMenuLabel>{t('待编排区选项')}</DropdownMenuLabel>
                <DropdownMenuItem
                  onSelect={(e) => e.preventDefault()}
                  onClick={() => toggleEnterSend(!enterSend)}
                  className="justify-between gap-3"
                >
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-xs">{t('回车发送')}</span>
                    <span className="text-micro leading-4 text-muted-foreground">
                      {enterSend ? t('回车发送，Shift + Enter 换行') : t('Ctrl + Enter 发送，回车换行')}
                    </span>
                  </span>
                  <span onClick={(e) => e.stopPropagation()} className="shrink-0">
                    <Switch checked={enterSend} onCheckedChange={toggleEnterSend} aria-label={t('切换回车发送')} />
                  </span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={(e) => e.preventDefault()}
                  onClick={() => toggleDirectAdd(!directAdd)}
                  className="justify-between gap-3"
                >
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-xs">{t('直接加入批次')}</span>
                    <span className="text-micro leading-4 text-muted-foreground">
                      {t('直接进入当前 Thread 的未分区')}
                    </span>
                  </span>
                  <span onClick={(e) => e.stopPropagation()} className="shrink-0">
                    <Switch checked={directAdd} onCheckedChange={toggleDirectAdd} aria-label={t('切换直接加入批次')} />
                  </span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Tooltip content={t('清空当前输入')}>
              <Button
                variant="outline"
                size="icon-sm"
                className="h-9 w-9"
                onClick={() => setDraft('')}
                disabled={!draft.trim() || saving}
                aria-label={t('清空')}
              >
                <Eraser />
              </Button>
            </Tooltip>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Tooltip content={t('生成优化 Prompt，交给其他 AI 改写')}>
              <Button
                variant="outline"
                size="icon-sm"
                className="h-9 w-9"
                onClick={() => setOptimizeOpen(true)}
                disabled={!draft.trim() || saving}
                aria-label={t('优化')}
              >
                <Sparkles />
              </Button>
            </Tooltip>
            <Button onClick={submit} disabled={!draft.trim() || saving} className="pf-nest-br">
              {saving ? <Loader2 className="animate-spin" /> : <SendHorizontal />}
              {saving ? t('正在添加…') : directAdd ? t('加入批次') : t('添加条目')}
            </Button>
          </div>
        </div>
      </footer>

      {optimizeOpen && (
        <ComposerOptimizeDialog
          text={draft}
          onClose={() => setOptimizeOpen(false)}
          onApply={(value) => {
            setDraft(value)
            setOptimizeOpen(false)
            notify(t('已替换为优化后的内容'), 'success')
          }}
        />
      )}
    </section>
  )
}

function locateOrigin(thread: ThreadDetail, item: { originBatchId?: string | null; originIndex?: number | null }, t: (k: string, v?: Record<string, string | number>) => string) {
  if (!item.originBatchId) return undefined
  const batch = thread.batches.find((b) => b.id === item.originBatchId)
  if (!batch) return t('已删除批次 #{n}', { n: item.originIndex ?? '' })
  return `${batch.title} #${item.originIndex ?? ''}`
}
