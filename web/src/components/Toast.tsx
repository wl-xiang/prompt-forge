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
  const toast = useStore((s) => s.toast)
  const dismiss = useStore((s) => s.dismissToast)
  const t = useT()
  if (!toast) return null
  const isError = toast.tone === 'error'
  const tone = toneStyle[toast.tone]
  const Icon = tone.icon
  return (
    // role/aria-live：屏幕阅读器需要知道操作结果，错误用 assertive 抢占播报。
    <div
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      aria-atomic="true"
      className="pointer-events-none fixed bottom-5 left-1/2 z-toast -translate-x-1/2"
    >
      <div
        className={cn(
          'pointer-events-auto flex max-w-[min(92vw,600px)] items-center gap-2.5 overflow-hidden rounded-xl border border-border/90 bg-popover py-2.5 pl-3 pr-2.5 text-body shadow-overlay animate-toast-in',
          isError && 'border-destructive/50',
        )}
      >
        <span aria-hidden className={cn('h-4 w-[3px] shrink-0 rounded-pill', tone.bar)} />
        <Icon aria-hidden className={cn('size-4 shrink-0', tone.tint)} strokeWidth={1.8} />
        <span className={cn('flex-1 leading-5', isError && 'text-destructive')}>{toast.message}</span>
        {toast.action && (
          <Button
            size="sm"
            variant="outline"
            onClick={async () => {
              const action = toast.action
              dismiss()
              await action?.run()
            }}
          >
            <Undo2 />
            {toast.action.label}
          </Button>
        )}
        <button className="pf-icon-btn size-6" onClick={dismiss} aria-label={t('关闭提示')}>
          <X className="size-3.5" />
        </button>
      </div>
    </div>
  )
}