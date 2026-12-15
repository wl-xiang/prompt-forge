import { AlertTriangle, CheckCircle2, Info, Undo2, X } from 'lucide-react'
import { useStore } from '@/store'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'

/** 语义色条：只铺 3px，不整块染色，保持工具型产品的克制。 */
const toneStyle: Record<'info' | 'success' | 'error', { bar: string; icon: typeof Info; tint: string }> = {
  info: { bar: 'bg-primary/70', icon: Info, tint: 'text-primary-soft' },
  success: { bar: 'bg-success', icon: CheckCircle2, tint: 'text-success-strong' },
  error: { bar: 'bg-destructive', icon: AlertTriangle, tint: 'text-destructive' },
}

export function ToastViewport() {
  const toasts = useStore((s) => s.toasts)
  const dismiss = useStore((s) => s.dismissToast)
  const hold = useStore((s) => s.holdToast)
  const t = useT()
  if (toasts.length === 0) return null
  return (
    /**
     * 队列而不是单条：连续报错以前会互相顶掉，用户只看到最后一条。
     * 容器底部对齐、按数组顺序排列，最新的落在最下面（离视口底最近）。
     */
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-toast flex flex-col items-center gap-2 px-4">
      {toasts.map((toast) => {
        const isError = toast.tone === 'error'
        const tone = toneStyle[toast.tone]
        const Icon = tone.icon
        return (
          // role/aria-live：屏幕阅读器需要知道操作结果，错误用 assertive 抢占播报。
          // 鼠标或键盘停在提示上时暂停倒计时，带"撤销"的长提示才有机会读完。
          <div
            key={toast.id}
            role={isError ? 'alert' : 'status'}
            aria-live={isError ? 'assertive' : 'polite'}
            aria-atomic="true"
            onMouseEnter={() => hold(toast.id, true)}
            onMouseLeave={() => hold(toast.id, false)}
            onFocus={() => hold(toast.id, true)}
            onBlur={() => hold(toast.id, false)}
            className={cn(
              'pf-glass-panel pointer-events-auto flex w-max max-w-[min(92vw,600px)] items-center gap-2.5 overflow-hidden rounded-xl border border-border/90 py-2.5 pl-3 pr-2.5 text-body shadow-overlay animate-toast-in',
              isError && 'border-destructive/50',
            )}
          >
            <span aria-hidden className={cn('h-4 w-[3px] shrink-0 rounded-pill', tone.bar)} />
            <Icon aria-hidden className={cn('size-4 shrink-0', tone.tint)} strokeWidth={1.8} />
            <span className={cn('flex-1 leading-5', isError && 'text-destructive')}>{toast.message}</span>
            {toast.count && toast.count > 1 && (
              <span
                className="shrink-0 rounded-pill bg-muted px-1.5 py-0.5 text-micro font-medium tabular-nums text-muted-foreground shadow-xs"
                title={t('相同提示出现了 {n} 次', { n: toast.count })}
              >
                ×{toast.count}
              </span>
            )}
            {toast.action && (
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  const action = toast.action
                  dismiss(toast.id)
                  await action?.run()
                }}
              >
                <Undo2 />
                {toast.action.label}
              </Button>
            )}
            <button className="pf-icon-btn size-6" onClick={() => dismiss(toast.id)} aria-label={t('关闭提示')}>
              <X className="size-3.5" />
            </button>
          </div>
        )
      })}
    </div>
  )
}