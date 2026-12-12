import { useMemo, useState } from 'react'
import {
  Archive,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleDot,
  Clock,
  Copy,
  FileText,
  MoreHorizontal,
  Sparkles,
  Timer,
  Trash2,
} from 'lucide-react'
import { api, copyText } from '@/lib/api'
import { useStore } from '@/store'
import type { BatchDetail, Progress, ThreadDetail } from '@/types'
import { ItemRow } from '@/components/ItemRow'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown'
import { Tooltip, Checkbox } from '@/components/ui/checkbox'
import { useUi } from '@/components/ui-context'

export function HistoryView({ thread, selected, onToggleSelect }: {
  thread: ThreadDetail
  selected: string[]
  onToggleSelect: (id: string, event: React.MouseEvent, all: string[]) => void
}) {
  const ui = useUi()
  const filter = useStore((s) => s.filter)
  const onlyUnfinished = useStore((s) => s.onlyUnfinished)
  const setOnlyUnfinished = useStore((s) => s.setOnlyUnfinished)

  const batches = useMemo(() => {
    const keyword = filter.trim().toLowerCase()
    const indexOf = new Map(thread.batches.map((b, i) => [b.id, i + 1]))
    return thread.batches
      .filter((b) => b.status === 'sent')
      .map((b) => {
        const items = [...b.items, ...b.sections.flatMap((s) => s.items)]
        const done = items.filter((i) => i.progress === 'done').length
        return { batch: b, items, done, total: items.length, index: indexOf.get(b.id) ?? 0 }
      })
      .filter((row) => (onlyUnfinished ? row.done < row.total || row.total === 0 : true))
      .filter((row) => {
        if (!keyword) return true
        if (row.batch.title.toLowerCase().includes(keyword)) return true
        return row.items.some((i) => i.body.toLowerCase().includes(keyword))
      })
      .sort((a, b) => (b.batch.sentAt ?? '').localeCompare(a.batch.sentAt ?? ''))
  }, [thread.batches, filter, onlyUnfinished])

  if (batches.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center text-xs text-muted-foreground">
        <Archive className="size-6 opacity-40" />
        <p>{onlyUnfinished || filter ? '没有符合条件的历史批次' : '还没有已发送的批次'}</p>
        {!onlyUnfinished && !filter && <p className="text-2xs">在草稿批次生成 Prompt 并标记已发送后，会出现在这里</p>}
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-11 items-center justify-between border-b border-border/65 px-4">
        <label className="flex cursor-pointer items-center gap-2 text-[11.5px] text-muted-foreground">
          <Checkbox checked={onlyUnfinished} onClick={() => setOnlyUnfinished(!onlyUnfinished)} />
          只看未完成
        </label>
        <span className="text-2xs text-muted-foreground">{batches.length} 个批次</span>
      </div>
      <div className="pf-scroll min-h-0 flex-1 space-y-3 px-3 py-3">
        {batches.map(({ batch, items, done, total, index }) => (
          <SentBatchCard
            key={batch.id}
            batch={batch}
            index={index}
            items={items}
            done={done}
            total={total}
            selected={selected}
            onToggleSelect={onToggleSelect}
            onOptimize={() => ui.openOptimize({ batchId: batch.id })}
            onPrompt={() => ui.openPrompt(batch.id)}
          />
        ))}
      </div>
    </div>
  )
}

function SentBatchCard({
  batch,
  index,
  items,
  done,
  total,
  selected,
  onToggleSelect,
  onOptimize,
  onPrompt,
}: {
  batch: BatchDetail
  index: number
  items: BatchDetail['items']
  done: number
  total: number
  selected: string[]
  onToggleSelect: (id: string, event: React.MouseEvent, all: string[]) => void
  onOptimize: () => void
  onPrompt: () => void
}) {
  const applyThread = useStore((s) => s.applyThread)
  const notify = useStore((s) => s.notify)
  const [open, setOpen] = useState(false)
  const ids = items.map((i) => i.id)
  const percent = total ? Math.round((done / total) * 100) : 0

  const remove = async () => {
    try {
      const res = await api.deleteBatch(batch.id)
      applyThread(res.thread)
      notify('已删除历史批次', 'success', {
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

  const exportBatch = async () => {
    const dir = useStore.getState().thread?.thread.exportDir || useStore.getState().app?.defaultExportDir || ''
    try {
      const res = await api.exportBatch(batch.id, dir)
      const file = res.files[0]
      notify(file?.written ? `已导出到 ${file.path}` : (file?.message ?? '未写入文件'), 'success')
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  /** 一键把整个批次的条目改成同一个状态。 */
  const markAll = async (progress: Progress) => {
    if (total === 0) {
      notify('该批次没有条目', 'info')
      return
    }
    try {
      const res = await api.bulkStatus({ batchId: batch.id, all: true, progress })
      applyThread(res.thread)
      notify(`已把「${batch.title}」全部标记为${progressLabel(progress)}`, 'success')
    } catch (err) {
      notify((err as Error).message, 'error')
    }
  }

  return (
    <div className="pf-section">
      <div className="flex min-h-12 items-center gap-2 px-3">
        <button className="flex min-w-0 flex-1 items-center gap-2" onClick={() => setOpen(!open)}>
          {open ? (
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="pf-seq shrink-0">{index}</span>
          <span className="truncate text-[13px] font-semibold">{batch.title}</span>
          <span className="pf-count shrink-0">{total}</span>
        </button>
        <Tooltip content={`${done}/${total} 已完成`}>
          <span className="flex shrink-0 items-center gap-1 text-2xs text-muted-foreground">
            <span className="h-1.5 w-14 overflow-hidden rounded-full bg-muted shadow-inner">
              <span className="block h-full rounded-full bg-success transition-all" style={{ width: `${percent}%` }} />
            </span>
            {percent}%
          </span>
        </Tooltip>
        <span
          className="hidden shrink-0 items-center gap-1.5 rounded-md bg-muted/70 px-2 py-1 text-[11px] font-medium tabular-nums text-muted-foreground sm:inline-flex"
          title={batch.sentAt ? new Date(batch.sentAt).toLocaleString() : ''}
        >
          <Clock className="size-3" />
          {formatTime(batch.sentAt) || '未记录时间'}
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="shrink-0 px-2 text-[11.5px]">
              <CheckCheck />
              全部标记
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => void markAll('in_progress')}>
              <Timer />
              全部进行中
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void markAll('done')}>
              <CircleCheck />
              全部已完成
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void markAll('pending')}>
              <CircleDot />
              全部待处理
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="ghost" size="icon-sm" onClick={onPrompt} aria-label="预览 Prompt">
          <FileText />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="批次菜单">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => void copyPrompt(batch, notify)}>
              <Copy />
              复制 Prompt
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onOptimize}>
              <Sparkles />
              重新优化
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={exportBatch}>
              <FileText />
              导出本批次
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem danger onSelect={remove}>
              <Trash2 />
              删除批次
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {open && (
        <div className="space-y-2 border-t border-border/65 bg-background/25 px-3 py-3">
          {items.length === 0 ? (
            <p className="py-2 text-center text-2xs text-muted-foreground">该批次没有条目</p>
          ) : (
            items.map((item, index) => (
              <ItemRow
                key={item.id}
                item={item}
                containerId={`sent:${batch.id}`}
                sortable={false}
                sent
                showStatus
                selected={selected.includes(item.id)}
                lastEdge={index === items.length - 1}
                onToggleSelect={(e) => onToggleSelect(item.id, e, ids)}
              />
            ))
          )}
        </div>
      )}
    </div>
  )
}

async function copyPrompt(
  batch: BatchDetail,
  notify: (message: string, tone?: 'info' | 'success' | 'error', action?: { label: string; run: () => void | Promise<void> }) => void,
) {
  try {
    const res = await api.prompt(batch.id)
    await copyText(res.text)
    notify('已复制 Prompt 到剪贴板', 'success')
  } catch (err) {
    notify((err as Error).message, 'error')
  }
}

function formatTime(iso?: string | null) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function progressLabel(progress: Progress) {
  return progress === 'done' ? '已完成' : progress === 'in_progress' ? '进行中' : '待处理'
}
