import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger'

/**
 * 状态徽标：所有 tone 都走已有令牌，暗色下由 `.dark` 里的 `*-muted` / `*-strong` 覆盖。
 * 只用于**状态**（已完成、已达上限、进行中），计数与分类仍用普通文本，避免整屏彩色。
 */
const tones: Record<BadgeTone, string> = {
  neutral: 'bg-muted text-muted-foreground',
  primary: 'bg-primary-muted text-primary-soft',
  success: 'bg-success-muted text-success-strong',
  warning: 'bg-warning-muted text-warning-strong',
  danger: 'bg-danger-muted text-destructive',
}

export function Badge({
  tone = 'neutral',
  className,
  ...rest
}: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return (
    <span
      {...rest}
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-pill px-1.5 py-0.5 text-micro font-medium leading-none tabular-nums shadow-xs',
        tones[tone],
        className,
      )}
    />
  )
}