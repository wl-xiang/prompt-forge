import { useState } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { useSortable, SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, MoreHorizontal, Trash2 } from 'lucide-react'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useStore } from '@/store'
import type { SectionDetail } from '@/types'
import { ItemRow } from '@/components/ItemRow'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown'

export function SectionBlock({
  section,
  selected,
  onToggleSelect,
}: {
  section: SectionDetail
  selected: string[]
  onToggleSelect: (id: string, event: React.MouseEvent, all: string[]) => void
}) {
  const applyThread = useStore((s) => s.applyThread)
  const notify = useStore((s) => s.notify)
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(section.title)

  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: `section:${section.id}`,
    data: { type: 'container', target: { kind: 'section', sectionId: section.id, draftId: section.batchId } },
  })
  const sortable = useSortable({
    id: `sec:${section.id}`,
    data: { type: 'section', sectionId: section.id, batchId: section.batchId },
  })

  const ids = section.items.map((i) => i.id)

  const mergeRefs = (node: HTMLDivElement | null) => {
    setDropRef(node)
    sortable.setNodeRef(node)
  }

  const rename = async () => {
    setEditing(false)
    const next = title.trim()
    if (!next || next === section.title) {
      setTitle(section.title)
      return
    }
    try {
      const res = await api.renameSection(section.id, next)
      applyThread(res.thread)
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  const remove = async () => {
    try {
      const res = await api.deleteSection(section.id)
      applyThread(res.thread)
      notify('已删除分区，条目移入未分区', 'success', {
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
    <div
      ref={mergeRefs}
      style={{ transform: CSS.Translate.toString(sortable.transform), transition: sortable.transition }}
      className={cn('pf-section', isOver && 'border-primary/70 bg-primary-muted/30', sortable.isDragging && 'opacity-70')}
    >
      <div className="flex items-center gap-1 border-b border-border/70 px-2 py-1">
        <span
          className="cursor-grab text-muted-foreground/50 hover:text-muted-foreground active:cursor-grabbing"
          {...sortable.attributes}
          {...sortable.listeners}
          aria-label="拖动分区"
        >
          <GripVertical className="size-3.5" />
        </span>
        {editing ? (
          <input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={rename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void rename()
              if (e.key === 'Escape') {
                setEditing(false)
                setTitle(section.title)
              }
            }}
            className="pf-input h-6 flex-1 px-1.5 text-xs font-medium"
          />
        ) : (
          <button
            className="min-w-0 flex-1 truncate text-left text-xs font-medium"
            onDoubleClick={() => setEditing(true)}
            title="双击重命名分区"
          >
            {section.title}
          </button>
        )}
        <span className="pf-count">{ids.length}</span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="pf-icon-btn size-5" aria-label="分区菜单">
              <MoreHorizontal className="size-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setEditing(true)}>重命名</DropdownMenuItem>
            <DropdownMenuItem danger onSelect={remove}>
              <Trash2 />
              删除分区
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="px-2 py-2">
        {ids.length === 0 ? (
          <p className="py-2 text-center text-2xs text-muted-foreground">拖条目到这里</p>
        ) : (
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <div className="space-y-1">
              {section.items.map((item) => (
                <ItemRow
                  key={item.id}
                  item={item}
                  containerId={`section:${section.id}`}
                  selected={selected.includes(item.id)}
                  onToggleSelect={(e) => onToggleSelect(item.id, e, ids)}
                />
              ))}
            </div>
          </SortableContext>
        )}
      </div>
    </div>
  )
}
