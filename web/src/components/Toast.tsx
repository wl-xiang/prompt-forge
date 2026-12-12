import { Undo2, X } from 'lucide-react'
import { useStore } from '@/store'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'

export function ToastViewport() {
  const toast = useStore((s) => s.toast)
  const dismiss = useStore((s) => s.dismissToast)
  const t = useT()
  if (!toast) return null
  return (
    <div className="pointer-events-none fixed bottom-5 left-1/2 z-[60] -translate-x-1/2">
      <div
        className={cn(
          'pointer-events-auto flex max-w-[min(92vw,600px)] items-center gap-3 rounded-xl border border-border/90 bg-popover px-4 py-3 text-[13px] shadow-overlay animate-toast-in',
          toast.tone === 'error' && 'border-destructive/50',
        )}
      >
        <span className={cn('flex-1 leading-5', toast.tone === 'error' && 'text-destructive')}>{toast.message}</span>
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
