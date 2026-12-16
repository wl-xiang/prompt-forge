import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n'

export const Dialog = DialogPrimitive.Root
export const DialogTrigger = DialogPrimitive.Trigger
export const DialogClose = DialogPrimitive.Close

export const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & { wide?: boolean }
>(({ className, children, wide, ...props }, ref) => {
  const t = useT()
  return (
  <DialogPrimitive.Portal>
    {/* 进出各一档：进入 200ms 淡入、退出 150ms 淡出（退出永远比进入快，才不像"卡住"） */}
    <DialogPrimitive.Overlay className="pf-dialog-overlay fixed inset-0 z-dialog bg-[hsl(var(--scrim)/0.38)] data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out dark:bg-[hsl(var(--scrim)/0.62)]" />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        'pf-glass-popover fixed left-1/2 top-1/2 z-dialog flex max-h-[88vh] w-[min(94vw,540px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border text-popover-foreground shadow-overlay focus:outline-none data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out',
        wide && 'w-[min(94vw,860px)]',
        className,
      )}
      {...props}
    >
      {children}
      <DialogPrimitive.Close className="pf-icon-btn pf-dialog-close absolute right-4 top-4">
        <X />
        <span className="sr-only">{t('关闭')}</span>
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
  )
})
DialogContent.displayName = 'DialogContent'

export function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-1.5 border-b border-border/80 bg-card/45 px-6 py-5 pr-14', className)} {...props} />
}

export const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title ref={ref} className={cn('text-title', className)} {...props} />
))
DialogTitle.displayName = 'DialogTitle'

export const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn('text-caption leading-5 text-fg-tertiary', className)} {...props} />
))
DialogDescription.displayName = 'DialogDescription'

export function DialogBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('min-h-0 flex-1 overflow-y-auto px-6 py-5', className)} {...props} />
}

export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('flex flex-wrap items-center justify-end gap-2 border-t border-border/80 bg-card/45 px-6 py-4', className)} {...props} />
  )
}