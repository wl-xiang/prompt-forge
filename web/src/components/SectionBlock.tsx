import { Fragment, useState } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { useSortable, SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { api } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useStore } from '@/store'
import type { SectionDetail } from '@/types'
import { ItemRow, DropSlot } from '@/components/ItemRow'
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
  dropHint,
}: {
  section: SectionDetail
  selected: string[]
  onToggleSelect: (id: string, event: React.MouseEvent, all: string[]) => void
  /** 拖拽悬停落位提示：key 为容器（batch:/section:），index 为插入位置。 */
  dropHint?: { key: string; index: number } | null
}) {
  const applyThread = useStore((s) => s.applyThread)
  const notify = useStore((s) => s.notify)
  const t = useT()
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
      notify(t('已删除分区，条目移入未分区'), 'success', {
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
    <div
      ref={mergeRefs}
      style={{ transform: CSS.Translate.toString(sortable.transform), transition: sortable.transition }}
      className={cn('pf-section', isOver && 'border-primary/60 bg-primary-muted/25 shadow-[0_0_0_3px_hsl(var(--primary)/0.07)]', sortable.isDragging && 'opacity-70 shadow-float')}
    >
      <div className="flex min-h-10 items-center gap-1.5 border-b border-border/65 bg-muted/25 px-[var(--pf-inset-1)]">
        <span
          className="cursor-grab text-muted-foreground/50 hover:text-muted-foreground active:cursor-grabbing"
          {...sortable.attributes}
          {...sortable.listeners}
          aria-label={t('拖动分区')}
        >
          <GripVertical className="size-4" />
        </span>
        {editing ? (
          <input
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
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
            className="pf-input h-8 flex-1 px-2 text-caption font-medium"
          />
        ) : (
          <button
            className="min-w-0 flex-1 truncate text-left text-caption font-semibold tracking-[-0.005em]"
            onDoubleClick={() => setEditing(true)}
            title={t('双击重命名分区')}
          >
            {section.title}
          </button>
        )}
        <span className="pf-count">{t('{n} 条', { n: ids.length })}</span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="pf-icon-btn pf-nest-tr size-7" aria-label={t('分区菜单')}>
              <MoreHorizontal />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setEditing(true)}>
              <Pencil />
              {t('重命名')}
            </DropdownMenuItem>
            <DropdownMenuItem danger onSelect={remove}>
              <Trash2 />
              {t('删除分区')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* 条目与分区卡边缘留 5px（+1px 描边 = d = x），条目弧与卡片弧同心 */}
      <div className="px-[var(--pf-inset-1)] py-[var(--pf-inset-1)]">
        {(() => {
          const slot = dropHint && dropHint.key === `section:${section.id}` ? Math.min(dropHint.index, ids.length) : null
          if (ids.length === 0) {
            // 拖拽悬停时显示空位占位，替代“拖条目到这里”的纯文本提示
            if (slot === 0) return <DropSlot />
            return <p className="py-2 text-center text-caption font-medium text-muted-foreground">{t('拖条目到这里')}</p>
          }
          return (
            <SortableContext items={ids} strategy={verticalListSortingStrategy}>
              <div className="space-y-1.5">
                {section.items.map((item, i) => (
                  <Fragment key={item.id}>
                    {slot === i && <DropSlot />}
                    <ItemRow
                      item={item}
                      index={i + 1}
                      /* 分区条目与待编排区一致：无勾选框，整行点击选中，外框高亮 */
                      showCheckbox={false}
                      clickToSelect
                      containerId={`section:${section.id}`}
                      selected={selected.includes(item.id)}
                      onToggleSelect={(e) => onToggleSelect(item.id, e, ids)}
                    />
                  </Fragment>
                ))}
                {slot === ids.length && <DropSlot />}
              </div>
            </SortableContext>
          )
        })()}
      </div>
    </div>
  )
}
