import { useState } from 'react'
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
} from 'lucide-react'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useStore } from '@/store'
import type { BatchDetail, ThreadDetail } from '@/types'
import { ItemRow } from '@/components/ItemRow'
import { SectionBlock } from '@/components/SectionBlock'
import { HistoryView } from '@/components/HistoryView'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown'
import { Textarea } from '@/components/ui/input'
import { useUi } from '@/components/ui-context'

export interface BatchBoardProps {
  thread: ThreadDetail
  batch: BatchDetail | null
  selected: string[]
  onToggleSelect: (id: string, event: React.MouseEvent, all: string[]) => void
  onSelectBatch: (id: string) => void
}

export function BatchBoard({ thread, batch, selected, onToggleSelect, onSelectBatch }: BatchBoardProps) {
  const ui = useUi()
  const view = useStore((s) => s.view)
  const setView = useStore((s) => s.setView)
  const applyThread = useStore((s) => s.applyThread)
  const notify = useStore((s) => s.notify)
  const [renaming, setRenaming] = useState<string | null>(null)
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

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 border-b border-border/80 bg-card/55 px-3">
        <div className="pf-scroll flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-2.5">
          {drafts.map((d) => {
            const active = d.id === batch?.id && view === 'draft'
            return renaming === d.id ? (
              <input
                key={d.id}
                autoFocus
                defaultValue={d.title}
                onBlur={(e) => void renameBatch(d, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void renameBatch(d, (e.target as HTMLInputElement).value)
                  if (e.key === 'Escape') setRenaming(null)
                }}
                className="pf-input h-8 w-44 shrink-0 px-2 text-[12.5px] font-medium"
              />
            ) : (
              <button
                key={d.id}
                onClick={() => {
                  onSelectBatch(d.id)
                  setView('draft')
                }}
                onDoubleClick={() => setRenaming(d.id)}
                className={cn('pf-tab shrink-0', active && 'pf-tab-active')}
                title={`第 ${orderOf.get(d.id)} 个批次 · ${d.title}（双击重命名）`}
              >
                <span className="pf-seq">{orderOf.get(d.id)}</span>
                <span className="max-w-[140px] truncate">{d.title}</span>
                <span className="pf-count">{batchItemIds(d).length}</span>
              </button>
            )
          })}
          <Button variant="ghost" size="icon-sm" className="shrink-0" onClick={addBatch} aria-label="新建批次">
            <Plus />
          </Button>
        </div>
        <button
          onClick={() => setView(view === 'history' ? 'draft' : 'history')}
          className={cn('pf-tab shrink-0', view === 'history' && 'pf-tab-active')}
          title="历史批次"
        >
          <History className="size-3.5" />
          历史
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
          onOpenPrompt={() => ui.openPrompt(batch.id)}
          onOpenOptimize={() => ui.openOptimize({ batchId: batch.id })}
          onDeleted={() => onSelectBatch(drafts.find((d) => d.id !== batch.id)?.id ?? '')}
        />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center text-xs text-muted-foreground">
          <Layers className="size-6 opacity-40" />
          <p>还没有草稿批次</p>
          <Button size="sm" variant="outline" onClick={addBatch}>
            <Plus />
            新建批次
          </Button>
        </div>
      )}

      {batch && view === 'draft' && (
        <footer className="flex h-14 shrink-0 items-center justify-between gap-3 border-t border-border/80 bg-card/75 px-4">
          <span className="flex items-center gap-2 text-[11px] text-muted-foreground">
            <span className="inline-flex size-2 rounded-full bg-primary/70" />
            {batchItemIds(batch).length} 条 · 草稿上限 {thread.draftLimit}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => ui.openOptimize({ batchId: batch.id })}>
              <Sparkles />
              优化
            </Button>
            <Button onClick={() => ui.openPrompt(batch.id)} className="px-4">
              <FileText />
              生成 Prompt
            </Button>
          </div>
        </footer>
      )}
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
  onDeleted,
}: {
  batch: BatchDetail
  index: number
  selected: string[]
  onToggleSelect: (id: string, event: React.MouseEvent, all: string[]) => void
  onOpenPrompt: () => void
  onOpenOptimize: () => void
  onDeleted: () => void
}) {
  const applyThread = useStore((s) => s.applyThread)
  const notify = useStore((s) => s.notify)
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
      notify('已保存批次说明', 'success')
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  const addSection = async () => {
    try {
      const res = await api.createSection(batch.id, '新分区')
      applyThread(res.thread)
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  const removeBatch = async () => {
    try {
      const res = await api.deleteBatch(batch.id)
      applyThread(res.thread)
      onDeleted()
      notify('已删除批次', 'success', {
        label: '撤销',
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
    <>
      <div className="flex min-h-11 items-center justify-between gap-2 border-b border-border/65 px-4">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 rounded-md bg-muted px-2 py-1 text-[11px] font-medium leading-none tabular-nums text-muted-foreground">
            批次 {index}
          </span>
          <button
            className="flex items-center gap-1.5 text-[11.5px] font-medium text-muted-foreground transition-colors hover:text-foreground"
            onClick={() => setIntroOpen(!introOpen)}
          >
            {introOpen ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
            批次说明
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
              aria-label="全选本批次"
            />
          )}
          <Button variant="ghost" size="sm" onClick={addSection}>
            <FolderPlus />
            新增分区
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="批次菜单">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setIntroOpen(true)}>
                <Pencil />
                编辑批次说明
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onOpenPrompt}>
                <FileText />
                预览 Prompt
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onOpenOptimize}>
                <Sparkles />
                优化本批次
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem danger onSelect={removeBatch}>
                <Trash2 />
                删除批次
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {introOpen && (
        <div className="border-b border-border px-3 py-2">
          <Textarea
            value={intro}
            onChange={(e) => setIntro(e.target.value)}
            onBlur={saveIntro}
            rows={2}
            placeholder="本批次的目标、约束或注意事项（会写入导出文件）"
          />
        </div>
      )}

      <div className="pf-scroll min-h-0 flex-1 px-3 py-3">
        <SortableContext items={batch.sections.map((s) => `sec:${s.id}`)} strategy={verticalListSortingStrategy}>
          <div className="space-y-3">
            {batch.sections.map((section) => (
              <SectionBlock
                key={section.id}
                section={section}
                selected={selected}
                onToggleSelect={onToggleSelect}
              />
            ))}
          </div>
        </SortableContext>

        <div
          ref={setNodeRef}
          className={cn(
            'pf-ungrouped mt-3 rounded-xl border border-dashed border-border bg-background/35 p-3 transition-all',
            isOver && 'border-primary/60 bg-primary-muted/40 shadow-[0_0_0_3px_hsl(var(--primary)/0.07)]',
          )}
        >
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">未分区</span>
            <span className="text-2xs text-muted-foreground">{ungroupedIds.length}</span>
          </div>
          {ungroupedIds.length === 0 ? (
            <p className="px-1 py-3 text-center text-2xs text-muted-foreground">从左侧拖入条目</p>
          ) : (
            <SortableContext items={ungroupedIds} strategy={verticalListSortingStrategy}>
              <div className="space-y-2">
                {batch.items.map((item, index) => (
                  <ItemRow
                    key={item.id}
                    item={item}
                    containerId={`batch:${batch.id}`}
                    selected={selected.includes(item.id)}
                    lastEdge={index === batch.items.length - 1}
                    onToggleSelect={(e) => onToggleSelect(item.id, e, ungroupedIds)}
                  />
                ))}
              </div>
            </SortableContext>
          )}
        </div>
      </div>
    </>
  )
}

function batchItemIds(batch: BatchDetail): string[] {
  return [...batch.items.map((i) => i.id), ...batch.sections.flatMap((s) => s.items.map((i) => i.id))]
}
