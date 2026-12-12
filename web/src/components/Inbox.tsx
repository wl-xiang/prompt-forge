import { useEffect, useState } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { Check, ChevronDown, Inbox as InboxIcon, ListChecks, ListPlus, Loader2, Plus, SendHorizontal, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useStore } from '@/store'
import type { BatchDetail, ThreadDetail } from '@/types'
import { ItemRow } from '@/components/ItemRow'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown'

export interface InboxProps {
  thread: ThreadDetail
  drafts: BatchDetail[]
  selected: string[]
  onToggleSelect: (id: string, event: React.MouseEvent, all: string[]) => void
  onQuickAdd: (itemId: string) => void
  onAdd: (body: string) => Promise<void>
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
  onAddToBatch,
  onAddToNewBatch,
}: InboxProps) {
  const filter = useStore((s) => s.filter)
  const notify = useStore((s) => s.notify)
  const setSelected = useStore((s) => s.setSelected)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [targetId, setTargetId] = useState<string | null>(null)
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

  const submit = async () => {
    const body = draft.trim()
    if (!body || saving) return
    setSaving(true)
    try {
      await onAdd(body)
      setDraft('')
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
      notify('请先勾选要加入的条目', 'info')
      return
    }
    if (!target) {
      notify('请先勾选要加入的批次', 'info')
      return
    }
    await onAddToBatch(target.id, picked)
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col bg-card/55">
      <header className="pf-pane-header bg-card/45">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary-muted text-primary-soft">
            <InboxIcon className="size-4" />
          </span>
          <h2 className="text-[14px] font-semibold tracking-[-0.01em]">待编排</h2>
          <span className="pf-count">{ids.length}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {ids.length > 0 && (
            <button
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              onClick={toggleAll}
            >
              {allSelected ? <X className="size-3.5" /> : <ListChecks className="size-3.5" />}
              {allSelected ? '取消全选' : '全选'}
            </button>
          )}
        </div>
      </header>

      {selectedInbox.length > 0 && (
        <div className="flex items-center gap-2 border-b border-border/70 bg-primary-muted/40 px-3 py-2">
          <span className="shrink-0 text-[11.5px] font-medium tabular-nums text-primary-soft">已选 {selectedInbox.length}</span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-border/80 bg-card px-2 text-left text-[12px] shadow-xs transition-colors hover:border-input">
                <span className={cn('min-w-0 flex-1 truncate', target ? 'text-foreground' : 'text-muted-foreground')}>
                  {target ? target.title : '选择批次'}
                </span>
                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-w-[280px]">
              <DropdownMenuLabel>加入哪个批次</DropdownMenuLabel>
              {drafts.length === 0 ? (
                <p className="px-2.5 py-2 text-2xs text-muted-foreground">还没有草稿批次</p>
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
                新建草稿批次并加入
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button size="sm" onClick={addSelected} disabled={saving}>
            <ListPlus />
            加入
          </Button>
        </div>
      )}

      <div
        ref={setNodeRef}
        className={cn(
          'pf-scroll min-h-0 flex-1 px-3 py-3',
          isOver && 'bg-primary-muted/35 ring-2 ring-inset ring-primary/35',
        )}
      >
        {items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-xs text-muted-foreground">
            <InboxIcon className="size-5 opacity-40" />
            {keyword ? <p>没有匹配「{filter}」的条目</p> : <p>待编排区是空的，在下面直接输入即可新增</p>}
          </div>
        ) : (
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <div className="space-y-2">
              {items.map((item) => (
                <ItemRow
                  key={item.id}
                  item={item}
                  index={numbers.get(item.id)}
                  alwaysShowCheckbox
                  containerId="inbox"
                  selected={selected.includes(item.id)}
                  onToggleSelect={(e) => onToggleSelect(item.id, e, ids)}
                  onQuickAdd={() => onQuickAdd(item.id)}
                  originLabel={locateOrigin(thread, item)}
                />
              ))}
            </div>
          </SortableContext>
        )}
      </div>

      <footer className="shrink-0 border-t border-border/80 bg-card/75 p-2 shadow-[0_-8px_24px_-20px_hsl(var(--shadow-color)/0.28)]">
        <div className="pf-composer rounded-xl border border-border/70 bg-background/55 p-1.5 shadow-xs transition-within">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void submit()
              }
            }}
            rows={3}
            placeholder="写下一条需求…  回车保存，Shift + Enter 换行"
            className="pf-input block max-h-[46vh] min-h-[64px] w-full resize-y border-transparent bg-card px-2.5 py-2 text-[13.5px] leading-6 shadow-none"
            title="拖动右下角可调整输入框高度"
          />
          <div className="mt-1 flex justify-end">
            <Button size="sm" onClick={submit} disabled={!draft.trim() || saving} className="pf-composer-submit">
              {saving ? <Loader2 className="animate-spin" /> : <SendHorizontal />}
              {saving ? '正在添加…' : '添加条目'}
            </Button>
          </div>
        </div>
      </footer>
    </section>
  )
}

function locateOrigin(thread: ThreadDetail, item: { originBatchId?: string | null; originIndex?: number | null }) {
  if (!item.originBatchId) return undefined
  const batch = thread.batches.find((b) => b.id === item.originBatchId)
  if (!batch) return `已删除批次 #${item.originIndex ?? ''}`
  return `${batch.title} #${item.originIndex ?? ''}`
}
