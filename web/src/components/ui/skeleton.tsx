import * as React from 'react'
import { cn } from '@/lib/utils'

/**
 * 骨架屏原子。规则（见 docs/design/05-UI设计系统与改造方案.md 3.11）：
 * 形状必须与真实内容同构，尺寸由调用方按真实节点给，不要一串猜出来的条。
 */
export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden className={cn('pf-skeleton', className)} {...props} />
}

/** 列表骨架：与 .pf-item 同构（14px 圆角、36px 高、间距 6px）。 */
export function SkeletonRows({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn('space-y-1.5', className)} aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-9 rounded-item" />
      ))}
    </div>
  )
}