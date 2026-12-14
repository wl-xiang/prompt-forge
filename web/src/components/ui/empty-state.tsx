import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface EmptyStateProps {
  icon?: LucideIcon
  title: ReactNode
  description?: ReactNode
  /** 补充一句"还能怎么做"，用 micro 字号，不抢主说明 */
  hint?: ReactNode
  action?: ReactNode
  /** 面板内的小空态（如回收站、待编排区），图标与留白都收一档 */
  compact?: boolean
  className?: string
}

/**
 * 统一空态。此前 Thread 视图、待编排区、回收站各写了一套近似样式，
 * 字号与留白都不一致；这里定为唯一入口（见设计文档 3.11）。
 */
export function EmptyState({ icon: Icon, title, description, hint, action, compact, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center',
        compact ? 'gap-2 px-4 py-6' : 'gap-3 px-6 py-10',
        className,
      )}
    >
      {Icon && (
        <span
          className={cn(
            'flex items-center justify-center bg-muted text-muted-foreground',
            compact ? 'size-8 rounded-lg' : 'size-10 rounded-xl',
          )}
        >
          <Icon className={compact ? 'size-4' : 'size-5'} strokeWidth={1.6} />
        </span>
      )}
      <p className={cn('font-medium text-foreground', compact ? 'text-body-sm' : 'text-heading')}>{title}</p>
      {description && (
        <p className={cn('max-w-[360px] text-fg-tertiary', compact ? 'text-caption leading-5' : 'text-caption leading-6')}>
          {description}
        </p>
      )}
      {hint && <p className="flex items-center gap-1 text-micro text-fg-quiet">{hint}</p>}
      {action && <div className={compact ? 'mt-1' : 'mt-2'}>{action}</div>}
    </div>
  )
}