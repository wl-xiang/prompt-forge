import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { useDraggable } from '@dnd-kit/core'
import { CSS } from '@dnd-kit/utilities'
import {
  Check,
  ChevronDown,
  ChevronUp,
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
import { useT } from '@/lib/i18n'
import { isResizing, onResizeEnd } from '@/lib/resizing'
import { cn } from '@/lib/utils'
import { useStore } from '@/store'
import type { Item, Progress } from '@/types'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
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

/** 拖出原因的翻译 key：值本身即中文文案，直接作为 i18n key 使用。 */
function reasonLabelKey(reason: string): string | undefined {
  return reasonLabels[reason]
}

const nextProgress: Record<string, Progress> = {
  pending: 'in_progress',
  in_progress: 'done',
  done: 'pending',
}

/** 拖拽悬停时的空位占位：虚线框示意条目即将插入的位置，松手后真正落位。 */
export function DropSlot() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none min-h-[42px] rounded-lg border-2 border-dashed border-primary/50 bg-primary-muted/25 transition-colors"
    />
  )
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
  /** 显示左侧勾选框（批次区条目用）；待编排区不显示，选中只靠外框高亮。 */
  showCheckbox?: boolean
  /** 复选框始终可见，适合需要频繁多选的列表。 */
  alwaysShowCheckbox?: boolean
  /** 允许点击整行切换选中（勾选框仍按悬停规则显示）。 */
  clickToSelect?: boolean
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
    <div ref={state.setNodeRef} style={style} className={cn(state.isDragging && 'relative z-float')}>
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
  showCheckbox = true,
  alwaysShowCheckbox = false,
  clickToSelect = false,
  onToggleSelect,
  onQuickAdd,
  onMoved,
  dragging,
  handleProps,
}: ItemRowProps & { dragging?: boolean; handleProps?: Record<string, unknown> }) {
  const ui = useUi()
  const t = useT()
  const applyThread = useStore((s) => s.applyThread)
  const notify = useStore((s) => s.notify)
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(item.body)
  const [hover, setHover] = useState(false)
  const focus = useStore((s) => s.focus)
  const rootRef = useRef<HTMLDivElement>(null)
  const [flash, setFlash] = useState(false)

  /* 长条目默认只露 4 行：是否被裁剪用滚动高度实测，不靠字数猜。 */
  const [expanded, setExpanded] = useState(false)
  const [clipped, setClipped] = useState(false)
  const bodyRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const el = bodyRef.current
    // 展开态没有行数限制，"有没有被裁"测不出来，保留上一次的判定供收起按钮使用。
    if (!el || expanded) return
    let lastWidth = 0
    let clippedNow = false
    let pending = false
    const measure = () => {
      /* 拖分隔条时宽度每帧都在变：一边测一边增删"展开全文"，条目高度会跳。
         拖动期间只记一笔待办，松手后统一重算（见 lib/resizing）。 */
      if (isResizing()) {
        pending = true
        return
      }
      pending = false
      const width = el.clientWidth
      /* 已经裁过的内容只有变宽才可能不再裁，变窄只会更裁。
         跳过读 scrollHeight，省掉每帧每条的同步布局。 */
      if (clippedNow && width <= lastWidth) {
        lastWidth = width
        return
      }
      lastWidth = width
      clippedNow = el.scrollHeight - el.clientHeight > 1
      setClipped(clippedNow)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    const stopListening = onResizeEnd(() => {
      if (pending) measure()
    })
    return () => {
      observer.disconnect()
      stopListening()
    }
  }, [expanded, item.body])

  // 搜索结果定位：等面板切换/历史卡片展开完成后再滚动，最后闪一下底色。
  useEffect(() => {
    if (!focus || focus.itemId !== item.id) return
    let clear = 0
    const scroll = window.setTimeout(() => {
      rootRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      setFlash(true)
      clear = window.setTimeout(() => setFlash(false), 1800)
    }, 140)
    return () => {
      window.clearTimeout(scroll)
      window.clearTimeout(clear)
    }
  }, [focus, item.id])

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
      notify(t('已删除条目'), 'success', {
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

  const pull = async (reason: string) => {
    try {
      const res = await api.pullItem(item.id, reason)
      applyThread(res.thread)
      notify(t('已把条目拖出到待编排区（{reason}）', { reason: reasonLabelKey(reason) ? t(reasonLabelKey(reason) as string) : reason }), 'success')
      onMoved?.()
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  // 点击整行选中的条目（已发送拖出）忽略按钮/菜单等内部控件上的点击。
  const rowClick = clickToSelect && onToggleSelect
    ? (event: React.MouseEvent) => {
        if ((event.target as HTMLElement).closest('button, a, input, textarea, select, [role="menu"]')) return
        onToggleSelect(event)
      }
    : undefined

  return (
    <div
      ref={rootRef}
      onClick={rowClick}
      className={cn(
        'pf-item group relative flex gap-2',
        rowClick && 'cursor-pointer',
        flash && 'pf-item-focus',
        selected && 'pf-selected border-primary/55 bg-primary-muted/55 shadow-[0_0_0_3px_hsl(var(--primary)/0.07)]',
        dragging && 'rotate-[0.4deg] border-primary/45 shadow-float ring-2 ring-primary/15',
      )}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {showCheckbox ? (
        <div
          className={cn(
            'flex shrink-0 items-start gap-1.5 pt-[2px]',
            typeof index === 'number' ? 'w-[52px]' : 'w-[18px] flex-col items-center',
          )}
        >
          {typeof index === 'number' && <span className="pf-num">{index}</span>}
          {onToggleSelect ? (
            <span
              className={cn(
                'shrink-0 transition-opacity',
                alwaysShowCheckbox || selected || hover ? 'opacity-100' : 'opacity-0',
              )}
            >
              {/* stopPropagation：勾选框点击不能冒泡成整行点击，否则会被切换两次 */}
              <Checkbox
                checked={selected}
                onClick={(e) => {
                  e.stopPropagation()
                  onToggleSelect(e)
                }}
                aria-label={t('选择条目')}
              />
            </span>
          ) : (
            <GripVertical className="mt-0.5 size-4 text-muted-foreground/30 transition-colors group-hover:text-muted-foreground/65" />
          )}
        </div>
      ) : (
        /* 待编排区：去掉勾选框，序号用数字胶囊，文本占满其余空间；
           选中状态只靠外框着色 + 边线高亮，整行点击/Shift 范围选 */
        typeof index === 'number' && (
          <div className="flex shrink-0 items-start pt-[2px]">
            <span className="pf-num">{index}</span>
          </div>
        )
      )}

      {showStatus && (
        <Tooltip
          content={item.progress === 'done' ? t('已完成') : item.progress === 'in_progress' ? t('进行中') : t('待处理')}
        >
          <button className="mt-[2px] flex size-5 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-accent" onClick={cycleStatus} aria-label={t('状态：{status}，点击切换', { status: item.progress === 'done' ? t('已完成') : item.progress === 'in_progress' ? t('进行中') : t('待处理') })}>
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
                {t('保存')}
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
                {t('取消')}
              </Button>
              <span className="text-micro text-muted-foreground">{t('Ctrl + Enter 保存')}</span>
            </div>
          </div>
        ) : (
          <div>
            <div
              ref={bodyRef}
              {...(handleProps ?? {})}
              className={cn(
                'cursor-grab whitespace-pre-wrap break-words text-foreground/90 active:cursor-grabbing',
                /* 折叠态固定 4 行，与拖动浮层的预览行数一致；展开后正文全量显示 */
                !expanded && 'line-clamp-4',
                sent && item.progress === 'done' && 'text-muted-foreground/75 line-through decoration-border',
              )}
              title={t('拖动可调整位置')}
            >
              {item.body}
            </div>
            {clipped && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setExpanded((v) => !v)
                }}
                aria-expanded={expanded}
                className="mt-1 inline-flex items-center gap-1 rounded-md text-micro font-medium text-primary-soft transition-colors hover:text-primary"
              >
                {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                {expanded ? t('收起全文') : t('展开全文')}
              </button>
            )}
          </div>
        )}

        {(originLabel || item.pullReason || item.progress === 'in_progress') && (
          <div className="mt-1 flex flex-wrap items-center gap-2 text-micro text-muted-foreground">
            {/* 进行中才挂徽标：待处理是常态、已完成有勾选与删除线，都不需要额外标签 */}
            {item.progress === 'in_progress' && <Badge tone="warning">{t('进行中')}</Badge>}
            {item.pullReason && (
              <Badge tone="primary">{reasonLabels[item.pullReason] ?? item.pullReason}</Badge>
            )}
            {originLabel && <span className="truncate">{t('来源')}：{originLabel}</span>}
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
          <Tooltip content={t('加入当前草稿')}>
            <button className="pf-icon-btn size-7" onClick={onQuickAdd} aria-label={t('加入当前草稿')}>
              <Plus />
            </button>
          </Tooltip>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="pf-icon-btn size-7" aria-label={t('条目菜单')}>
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
                {t('编辑')}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => void copyText(item.body).then(() => notify(t('已复制条目'), 'success'))}>
              <Copy />
              {t('复制内容')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => ui.openOptimize({ itemIds: [item.id] })}>
              <Sparkles />
              {t('优化这条')}
            </DropdownMenuItem>
            {sent && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>{t('拖出到待编排区')}</DropdownMenuLabel>
                <DropdownMenuItem onSelect={() => void pull('not-implemented')}>
                  <CornerUpLeft />
                  {t('未实现')}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void pull('bugfix')}>
                  <CornerUpLeft />
                  {t('Bug 修复')}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void pull('related')}>
                  <CornerUpLeft />
                  {t('关联功能')}
                </DropdownMenuItem>
              </>
            )}
            {!sent && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem danger onSelect={remove}>
                  <Trash2 />
                  {t('删除')}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}
