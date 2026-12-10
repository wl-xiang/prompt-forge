import { useState } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { Inbox as InboxIcon, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useStore } from '@/store'
import type { ThreadDetail } from '@/types'
import { ItemRow } from '@/components/ItemRow'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'

export interface InboxProps {
  thread: ThreadDetail
  selected: string[]
  onToggleSelect: (id: string, event: React.MouseEvent, all: string[]) => void
  onQuickAdd: (itemId: string) => void
  onAdd: (body: string) => Promise<void>
}

export function Inbox({ thread, selected, onToggleSelect, onQuickAdd, onAdd }: InboxProps) {
  const filter = useStore((s) => s.filter)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const { setNodeRef, isOver } = useDroppable({ id: 'inbox', data: { type: 'container', target: { kind: 'inbox' } } })

  const ids = thread.inbox.map((i) => i.id)
  const keyword = filter.trim().toLowerCase()
  const items = keyword ? thread.inbox.filter((i) => i.body.toLowerCase().includes(keyword)) : thread.inbox
  const allSelected = ids.length > 0 && ids.every((id) => selected.includes(id))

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

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <header className="pf-pane-header">
        <div className="flex items-center gap-2">
          <InboxIcon className="size-3.5 text-muted-foreground" />
          <h2 className="text-sm font-medium">待编排</h2>
          <span className="pf-count">{ids.length}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {ids.length > 0 && (
            <Checkbox
              checked={allSelected}
              onClick={(e) => onToggleSelect(ids[0], e, allSelected ? [] : ids)}
              aria-label="全选待编排条目"
            />
          )}
          <span className="text-2xs text-muted-foreground">拖到左侧编入批次</span>
        </div>
      </header>

      <div
        ref={setNodeRef}
        className={cn(
          'pf-scroll min-h-0 flex-1 px-2 py-2',
          isOver && 'bg-primary-muted/40 ring-1 ring-inset ring-ring',
        )}
      >
        {items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-xs text-muted-foreground">
            <InboxIcon className="size-5 opacity-40" />
            {keyword ? <p>没有匹配「{filter}」的条目</p> : <p>待编排区是空的，在下面直接输入即可新增</p>}
          </div>
        ) : (
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <div className="space-y-1">
              {items.map((item) => (
                <ItemRow
                  key={item.id}
                  item={item}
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

      <footer className="border-t border-border p-2">
        <div className="flex items-end gap-1.5">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void submit()
              }
            }}
            rows={2}
            placeholder="新增条目，回车保存（Shift+Enter 换行）"
            className="pf-input min-h-[46px] flex-1 resize-none py-1.5 text-[13px] leading-5"
          />
          <Button size="icon" onClick={submit} disabled={!draft.trim() || saving} aria-label="新增条目">
            <Plus />
          </Button>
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
