import { useState } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { useDraggable } from '@dnd-kit/core'
import { CSS } from '@dnd-kit/utilities'
import {
  Check,
  CircleDot,
  Copy,
  CornerUpLeft,
  GripVertical,
  MoreHorizontal,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { api, copyText } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useStore } from '@/store'
import type { Item, Progress } from '@/types'
import { Button } from '@/components/ui/button'
import { Checkbox, Tooltip } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown'
import { Textarea } from '@/components/ui/input'
import { useUi } from '@/components/ui-context'

const reasonLabels: Record<string, string> = {
  'not-implemented': '未实现',
  bugfix: 'Bug 修复',
  related: '关联功能',
}

const nextProgress: Record<string, Progress> = {
  pending: 'in_progress',
  in_progress: 'done',
  done: 'pending',
}

export interface ItemRowProps {
  item: Item
  containerId: string
  sortable?: boolean
  sent?: boolean
  selected?: boolean
  showStatus?: boolean
  originLabel?: string
  /** 在左侧显示序号（按当前顺序自动变化）。 */
  index?: number
  /** 复选框始终可见，适合需要频繁多选的列表。 */
  alwaysShowCheckbox?: boolean
  /** 条目是等距内边距容器的最后一项，修正贴近外框的两个底角。 */
  lastEdge?: boolean
  onToggleSelect?: (event: React.MouseEvent) => void
  onQuickAdd?: () => void
  onMoved?: () => void
}

export function ItemRow(props: ItemRowProps) {
  const { sortable = true, sent = false } = props
  const sortableState = useSortable({
    id: props.item.id,
    data: { type: 'item', itemId: props.item.id, containerId: props.containerId, sent },
    disabled: !sortable,
  })
  const draggableState = useDraggable({
    id: `sentitem:${props.item.id}`,
    data: { type: 'item', itemId: props.item.id, containerId: props.containerId, sent: true },
    disabled: sortable,
  })
  const state = sortable ? sortableState : draggableState
  const style = sortable
    ? { transform: CSS.Translate.toString(sortableState.transform), transition: sortableState.transition }
    : { transform: CSS.Translate.toString(draggableState.transform) }

  const handleProps: Record<string, unknown> = {
    ...(state.attributes as unknown as Record<string, unknown>),
    ...(state.listeners as unknown as Record<string, unknown>),
  }

  return (
    <div ref={state.setNodeRef} style={style} className={cn(state.isDragging && 'relative z-30')}>
      <ItemView {...props} dragging={state.isDragging} handleProps={handleProps} />
    </div>
  )
}

function ItemView({
  item,
  sent = false,
  selected = false,
  showStatus = false,
  originLabel,
  index,
  alwaysShowCheckbox = false,
  lastEdge = false,
  onToggleSelect,
  onQuickAdd,
  onMoved,
  dragging,
  handleProps,
}: ItemRowProps & { dragging?: boolean; handleProps?: Record<string, unknown> }) {
  const ui = useUi()
  const applyThread = useStore((s) => s.applyThread)
  const notify = useStore((s) => s.notify)
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(item.body)
  const [hover, setHover] = useState(false)

  const save = async () => {
    const body = value.trim()
    if (!body || body === item.body) {
      setEditing(false)
      setValue(item.body)
      return
    }
    try {
      const res = await api.patchItem(item.id, { body })
      applyThread(res.thread)
      setEditing(false)
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  const cycleStatus = async () => {
    try {
      const res = await api.patchItem(item.id, { progress: nextProgress[item.progress] ?? 'pending' })
      applyThread(res.thread)
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  const remove = async () => {
    try {
      const res = await api.deleteItem(item.id)
      applyThread(res.thread)
      notify('已删除条目', 'success', {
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

  const pull = async (reason: string) => {
    try {
      const res = await api.pullItem(item.id, reason)
      applyThread(res.thread)
      notify(`已把条目拖出到待编排区（${reasonLabels[reason]}）`, 'success')
      onMoved?.()
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  return (
    <div
      className={cn(
        'pf-item group relative flex gap-2',
        lastEdge && 'pf-item-last',
        selected && 'border-primary/55 bg-primary-muted/55 shadow-[0_0_0_3px_hsl(var(--primary)/0.07)]',
        dragging && 'rotate-[0.4deg] border-primary/45 shadow-float ring-2 ring-primary/15',
      )}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div
        className={cn(
          'flex shrink-0 items-start gap-1.5 pt-[3px]',
          typeof index === 'number' ? 'w-[40px]' : 'w-[18px] flex-col items-center',
        )}
      >
        {typeof index === 'number' && (
          <span className="flex h-[18px] w-4 shrink-0 items-center justify-end text-[10.5px] font-medium tabular-nums text-muted-foreground/55">
            {index}
          </span>
        )}
        {onToggleSelect ? (
          <span
            className={cn(
              'shrink-0 transition-opacity',
              alwaysShowCheckbox || selected || hover ? 'opacity-100' : 'opacity-0',
            )}
          >
            <Checkbox checked={selected} onClick={(e) => onToggleSelect(e)} aria-label="选择条目" />
          </span>
        ) : (
          <GripVertical className="mt-1 size-4 text-muted-foreground/30 transition-colors group-hover:text-muted-foreground/65" />
        )}
      </div>

      {showStatus && (
        <Tooltip
          content={item.progress === 'done' ? '已完成' : item.progress === 'in_progress' ? '进行中' : '待处理'}
        >
          <button className="mt-[2px] flex size-5 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-accent" onClick={cycleStatus} aria-label="切换状态">
            {item.progress === 'done' ? (
              <span className="flex size-[18px] items-center justify-center rounded-full bg-success text-success-foreground shadow-[0_2px_6px_-1px_hsl(var(--success)/0.45)]">
                <Check className="size-3.5" strokeWidth={2.8} />
              </span>
            ) : item.progress === 'in_progress' ? (
              <span className="flex size-[18px] items-center justify-center rounded-full border-[1.5px] border-warning/70 bg-warning/10">
                <span className="size-2 rounded-full bg-warning" />
              </span>
            ) : (
              <CircleDot className="size-[18px] text-muted-foreground/55" />
            )}
          </button>
        </Tooltip>
      )}

      <div className="min-w-0 flex-1">
        {editing ? (
          <div className="space-y-1.5">
            <Textarea
              autoFocus
              value={value}
              rows={Math.min(10, value.split('\n').length + 1)}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void save()
                if (e.key === 'Escape') {
                  setEditing(false)
                  setValue(item.body)
                }
              }}
              className="min-h-[84px]"
            />
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={save}>
                <Check />
                保存
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEditing(false)
                  setValue(item.body)
                }}
              >
                <X />
                取消
              </Button>
              <span className="text-2xs text-muted-foreground">Ctrl/⌘ + Enter 保存</span>
            </div>
          </div>
        ) : (
          <div
            {...(handleProps ?? {})}
            className={cn(
              'cursor-grab whitespace-pre-wrap break-words text-foreground/90 active:cursor-grabbing',
              sent && item.progress === 'done' && 'text-muted-foreground/75 line-through decoration-border',
            )}
            title="拖动可调整位置"
          >
            {item.body}
          </div>
        )}

        {(originLabel || item.pullReason) && (
          <div className="mt-1 flex flex-wrap items-center gap-2 text-2xs text-muted-foreground">
            {item.pullReason && (
              <span className="rounded-md bg-primary-muted px-2 py-0.5 font-medium text-primary-soft">{reasonLabels[item.pullReason] ?? item.pullReason}</span>
            )}
            {originLabel && <span className="truncate">来源：{originLabel}</span>}
          </div>
        )}
      </div>

      <div
        className={cn(
          'flex shrink-0 items-start gap-0.5 transition-opacity',
          hover || selected || editing ? 'opacity-100' : 'opacity-0',
        )}
      >
        {onQuickAdd && (
          <Tooltip content="加入当前草稿">
            <button className="pf-icon-btn size-7" onClick={onQuickAdd} aria-label="加入当前草稿">
              <Plus />
            </button>
          </Tooltip>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="pf-icon-btn size-7" aria-label="条目菜单">
              <MoreHorizontal />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {!sent && (
              <DropdownMenuItem
                onSelect={() => {
                  setEditing(true)
                  setValue(item.body)
                }}
              >
                <Pencil />
                编辑
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => void copyText(item.body).then(() => notify('已复制条目', 'success'))}>
              <Copy />
              复制内容
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => ui.openOptimize({ itemIds: [item.id] })}>
              <Sparkles />
              优化这条
            </DropdownMenuItem>
            {sent && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>拖出到待编排区</DropdownMenuLabel>
                <DropdownMenuItem onSelect={() => void pull('not-implemented')}>
                  <CornerUpLeft />
                  未实现
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void pull('bugfix')}>
                  <CornerUpLeft />
                  Bug 修复
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void pull('related')}>
                  <CornerUpLeft />
                  关联功能
                </DropdownMenuItem>
              </>
            )}
            {!sent && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem danger onSelect={remove}>
                  <Trash2 />
                  删除
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}
