import { Fragment, useState } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import {
  ChevronDown,
  ChevronRight,
  FileText,
  FolderPlus,
  History,
  Layers,
  MoreHorizontal,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { api } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useStore } from '@/store'
import type { BatchDetail, ThreadDetail } from '@/types'
import { ItemRow, DropSlot } from '@/components/ItemRow'
import { SectionBlock } from '@/components/SectionBlock'
import { HistoryView } from '@/components/HistoryView'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown'
import { Textarea } from '@/components/ui/input'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { useUi } from '@/components/ui-context'

export interface BatchBoardProps {
  thread: ThreadDetail
  batch: BatchDetail | null
  selected: string[]
  onToggleSelect: (id: string, event: React.MouseEvent, all: string[]) => void
  onSelectBatch: (id: string) => void
  /** 拖拽悬停落位提示：key 为容器（batch:/section:），index 为插入位置。 */
  dropHint?: { key: string; index: number } | null
  /** 由 ThreadView 传下来的拖动换边按钮（放在 Tab 栏最左侧）。 */
}

export function BatchBoard({ thread, batch, selected, onToggleSelect, onSelectBatch, dropHint }: BatchBoardProps) {
  const ui = useUi()
  const t = useT()
  const view = useStore((s) => s.view)
  const setView = useStore((s) => s.setView)
  const applyThread = useStore((s) => s.applyThread)
  const notify = useStore((s) => s.notify)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [closing, setClosing] = useState<BatchDetail | null>(null)
  const drafts = thread.batches.filter((b) => b.status === 'draft')
  const sentCount = thread.batches.filter((b) => b.status === 'sent').length
  // 批次序号按 Thread 内的创建顺序固定，归档到历史后也保持不变。
  const orderOf = new Map(thread.batches.map((b, index) => [b.id, index + 1]))

  const addBatch = async () => {
    try {
      const before = new Set(thread.batches.map((b) => b.id))
      const res = await api.createBatch(thread.thread.id)
      applyThread(res.thread)
      const created = res.thread.batches.find((b) => !before.has(b.id))
      if (created) onSelectBatch(created.id)
      setView('draft')
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  const renameBatch = async (target: BatchDetail, title: string) => {
    setRenaming(null)
    const next = title.trim()
    if (!next || next === target.title) return
    try {
      const res = await api.patchBatch(target.id, { title: next })
      applyThread(res.thread)
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  /** Tab 上的关闭按钮和批次菜单共用同一条删除路径（都先弹确认框）。 */
  const removeBatch = async (target: BatchDetail) => {
    try {
      const res = await api.deleteBatch(target.id)
      applyThread(res.thread)
      notify(t('已删除批次'), 'success', {
        label: t('撤销'),
        run: async () => {
          const res2 = await api.undo(res.thread.thread.id)
          applyThread(res2.thread)
        },
      })
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <div className="pf-strip flex items-center gap-1 border-b border-border/65 px-[var(--pf-inset-1)]">
        <div className="pf-scroll flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-[var(--pf-inset-1)]">
          {drafts.map((d, index) => {
            const active = d.id === batch?.id && view === 'draft'
            return renaming === d.id ? (
              <input
                key={d.id}
                autoFocus
                onFocus={(e) => e.currentTarget.select()}
                defaultValue={d.title}
                onBlur={(e) => void renameBatch(d, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void renameBatch(d, (e.target as HTMLInputElement).value)
                  if (e.key === 'Escape') setRenaming(null)
                }}
                className="pf-input h-8 w-44 shrink-0 px-2 text-caption font-medium"
              />
            ) : (
              /* 尾部常留 28px 给关闭按钮：悬停时按钮在原地淡入，Tab 宽度不跳 */
              <div key={d.id} className="group/tab relative shrink-0">
                <button
                  onClick={() => {
                    onSelectBatch(d.id)
                    setView('draft')
                  }}
                  onDoubleClick={() => setRenaming(d.id)}
                  className={cn('pf-tab pr-7', active && 'pf-tab-active', index === 0 && 'pf-corner-tl')}
                  title={t('第 {n} 个批次 · {title}（双击重命名）', { n: orderOf.get(d.id) ?? 0, title: d.title })}
                >
                  <span className="pf-seq">{orderOf.get(d.id)}</span>
                  <span className="max-w-[140px] truncate">{d.title}</span>
                  <span className="pf-count">{t('{n} 条', { n: batchItemIds(d).length })}</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    setClosing(d)
                  }}
                  aria-label={t('删除草稿批次')}
                  title={t('删除草稿批次')}
                  className="absolute right-1 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded-r-[var(--radius-tab-close)] rounded-l-md text-muted-foreground transition-[opacity,background-color,color] duration-150 opacity-0 hover:bg-destructive/15 hover:text-destructive focus-visible:opacity-100 group-hover/tab:opacity-100"
                >
                  <X className="size-3" strokeWidth={2.4} />
                </button>
              </div>
            )
          })}
          <Button variant="ghost" size="icon-sm" className="shrink-0" onClick={addBatch} aria-label={t('新建批次')}>
            <Plus />
          </Button>
        </div>
        <button
          onClick={() => setView(view === 'history' ? 'draft' : 'history')}
          className={cn('pf-tab pf-corner-tr shrink-0', view === 'history' && 'pf-tab-active')}
          title={t('历史批次')}
        >
          <History className="size-3.5" />
          {t('历史')}
          <span className="pf-count">{sentCount}</span>
        </button>
      </div>

      {view === 'history' ? (
        <HistoryView thread={thread} selected={selected} onToggleSelect={onToggleSelect} />
      ) : batch ? (
        <BatchContent
          key={batch.id}
          batch={batch}
          index={orderOf.get(batch.id) ?? 0}
          selected={selected}
          onToggleSelect={onToggleSelect}
          dropHint={dropHint}
          onOpenPrompt={() => ui.openPrompt(batch.id)}
          onOpenOptimize={() => ui.openOptimize({ batchId: batch.id })}
          onRequestDelete={() => setClosing(batch)}
        />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center text-xs text-muted-foreground">
          <Layers className="size-6 opacity-40" />
          <p>{t('还没有草稿批次')}</p>
          <Button size="sm" variant="outline" onClick={addBatch}>
            <Plus />
            {t('新建批次')}
          </Button>
        </div>
      )}

      {batch && view === 'draft' && (
        <footer className="pf-strip flex shrink-0 items-center justify-between gap-3 border-t border-border/65 py-[var(--pf-inset-1)] pl-3 pr-[5px]">
          <span className="flex items-center gap-2 text-body-sm text-muted-foreground">
            <span className="inline-flex size-2 rounded-full bg-primary/70" />
            <span className="tabular-nums">{t('{n} 条', { n: batchItemIds(batch).length })}</span>
            <span aria-hidden className="text-muted-foreground/45">
              ·
            </span>
            {/* 上限约束的是"草稿批次"个数（后端 CreateBatch 按 draft 数量判），不是本批次的条目数。 */}
            <span className="tabular-nums">{t('草稿 {used}/{limit}', { used: thread.draftCount, limit: thread.draftLimit })}</span>
            {thread.draftCount >= thread.draftLimit && (
              <Badge tone="warning" title={t('草稿批次已达上限，请先发送或删除一个草稿')}>
                {t('已达上限')}
              </Badge>
            )}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => ui.openOptimize({ batchId: batch.id })}>
              <Sparkles />
              {t('优化')}
            </Button>
            <Button onClick={() => ui.openPrompt(batch.id)} className="pf-nest-br px-4">
              <FileText />
              {t('生成 Prompt')}
            </Button>
          </div>
        </footer>
      )}

      <ConfirmDialog
        open={!!closing}
        title={closing ? t('删除草稿批次「{name}」？', { name: closing.title }) : ''}
        description={t('批次删除后无法恢复。')}
        confirmLabel={t('删除')}
        danger
        onConfirm={async () => {
          if (closing) await removeBatch(closing)
        }}
        onClose={() => setClosing(null)}
      />
    </section>
  )
}

function BatchContent({
  batch,
  index,
  selected,
  onToggleSelect,
  onOpenPrompt,
  onOpenOptimize,
  onRequestDelete,
  dropHint,
}: {
  batch: BatchDetail
  index: number
  selected: string[]
  onToggleSelect: (id: string, event: React.MouseEvent, all: string[]) => void
  onOpenPrompt: () => void
  onOpenOptimize: () => void
  /** 删除统一由 BatchBoard 弹确认框，避免两套删除路径。 */
  onRequestDelete: () => void
  dropHint?: { key: string; index: number } | null
}) {
  const applyThread = useStore((s) => s.applyThread)
  const notify = useStore((s) => s.notify)
  const t = useT()
  const [introOpen, setIntroOpen] = useState(false)
  const [intro, setIntro] = useState(batch.intro ?? '')
  const { setNodeRef, isOver } = useDroppable({
    id: `batch:${batch.id}`,
    data: { type: 'container', target: { kind: 'ungrouped', draftId: batch.id } },
  })
  const ungroupedIds = batch.items.map((i) => i.id)
  const allIds = batchItemIds(batch)

  const saveIntro = async () => {
    if ((batch.intro ?? '') === intro) return
    try {
      const res = await api.patchBatch(batch.id, { intro })
      applyThread(res.thread)
      notify(t('已保存批次说明'), 'success')
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  const addSection = async () => {
    try {
      const res = await api.createSection(batch.id, t('新分区'))
      applyThread(res.thread)
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  return (
    <>
      <div className="pf-strip flex min-h-11 items-center justify-between gap-2 border-b border-border/65 px-[var(--pf-inset-1)]">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 rounded-md bg-muted px-2 py-1 text-micro font-medium leading-none tabular-nums text-muted-foreground">
            {t('批次 {n}', { n: index })}
          </span>
          <button
            className="flex items-center gap-1.5 text-micro font-medium text-muted-foreground transition-colors hover:text-foreground"
            onClick={() => setIntroOpen(!introOpen)}
          >
            {introOpen ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
            {t('批次说明')}
            {batch.intro ? <span className="size-1.5 rounded-full bg-primary" /> : null}
          </button>
        </div>
        <div className="flex items-center gap-1">
          {allIds.length > 0 && (
            <Checkbox
              checked={allIds.every((id) => selected.includes(id))}
              onClick={(e) =>
                onToggleSelect(allIds[0], e, allIds.every((id) => selected.includes(id)) ? [] : allIds)
              }
              aria-label={t('全选本批次')}
            />
          )}
          <Button variant="ghost" size="sm" onClick={addSection}>
            <FolderPlus />
            {t('新增分区')}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t('批次菜单')}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setIntroOpen(true)}>
                <Pencil />
                {t('编辑批次说明')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onOpenPrompt}>
                <FileText />
                {t('预览 Prompt')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onOpenOptimize}>
                <Sparkles />
                {t('优化本批次')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem danger onSelect={onRequestDelete}>
                <Trash2 />
                {t('删除批次')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {introOpen && (
        <div className="border-b border-border px-[var(--pf-inset-1)] py-2">
          <Textarea
            value={intro}
            onChange={(e) => setIntro(e.target.value)}
            onBlur={saveIntro}
            rows={2}
            placeholder={t('本批次的目标、约束或注意事项（会写入导出文件）')}
          />
        </div>
      )}

      {/* pane 卡片与 island 边缘只留 5px（+1px 描边 = d = x），同心弧贴着走 */}
      <div className="pf-pane-scroll min-h-0 flex-1 py-[var(--pf-inset-1)]">
        <SortableContext items={batch.sections.map((s) => `sec:${s.id}`)} strategy={verticalListSortingStrategy}>
          <div className="space-y-1.5">
            {batch.sections.map((section) => (
              <SectionBlock
                key={section.id}
                section={section}
                selected={selected}
                onToggleSelect={onToggleSelect}
                dropHint={dropHint}
              />
            ))}
          </div>
        </SortableContext>

        <div
          ref={setNodeRef}
          className={cn(
            'pf-ungrouped pf-nest-card mt-1.5 border border-dashed border-border bg-card/35 transition-[border-color,background-color,box-shadow]',
            isOver && 'border-primary/60 bg-primary-muted/40 shadow-[0_0_0_3px_hsl(var(--primary)/0.07)]',
          )}
        >
          {/* 头部与自定义分区同高（min-h-10）；徽章显式定位：上/左/下边距均为 6px */}
          <div className="flex min-h-10 items-start gap-2 border-b border-border/65 bg-muted/25 pl-1.5 pr-2.5">
            <span className="mt-1.5 flex size-7 shrink-0 items-center justify-center rounded-[var(--radius-well-chip)] bg-primary-muted text-primary-soft">
              <Layers className="size-4" />
            </span>
            <span className="min-w-0 flex-1 self-center truncate text-left text-caption font-semibold tracking-[-0.005em]">
              {t('未分区')}
            </span>
            <span className="self-center pf-count">{t('{n} 条', { n: ungroupedIds.length })}</span>
          </div>
          <div className="px-[var(--pf-inset-1)] py-[var(--pf-inset-1)]">
            {(() => {
              const slot = dropHint && dropHint.key === `batch:${batch.id}` ? Math.min(dropHint.index, ungroupedIds.length) : null
              if (ungroupedIds.length === 0) {
                if (slot === 0) return <DropSlot />
                /* 空态加高到约三倍，虚线框比纯文字更能说明"这里可以放东西" */
                return (
                  <div className="flex min-h-[96px] items-center justify-center rounded-[var(--radius-item-nested)] border border-dashed border-border/80 bg-background/40 text-center">
                    <p className="text-caption font-medium text-fg-tertiary">{t('从左侧拖入条目')}</p>
                  </div>
                )
              }
              return (
                <SortableContext items={ungroupedIds} strategy={verticalListSortingStrategy}>
                  <div className="space-y-1.5">
                    {batch.items.map((item, i) => (
                      <Fragment key={item.id}>
                        {slot === i && <DropSlot />}
                        <ItemRow
                          item={item}
                          index={i + 1}
                          /* 未分区条目与待编排区一致：无勾选框，整行点击选中，外框高亮 */
                          showCheckbox={false}
                          clickToSelect
                          containerId={`batch:${batch.id}`}
                          selected={selected.includes(item.id)}
                          onToggleSelect={(e) => onToggleSelect(item.id, e, ungroupedIds)}
                        />
                      </Fragment>
                    ))}
                    {slot === ungroupedIds.length && <DropSlot />}
                  </div>
                </SortableContext>
              )
            })()}
          </div>
        </div>
      </div>
    </>
  )
}

function batchItemIds(batch: BatchDetail): string[] {
  return [...batch.items.map((i) => i.id), ...batch.sections.flatMap((s) => s.items.map((i) => i.id))]
}
