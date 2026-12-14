import { Check, Trash2, X } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog'

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  danger,
  onConfirm,
  onClose,
}: {
  open: boolean
  title: string
  description?: string
  confirmLabel?: string
  danger?: boolean
  onConfirm: () => void | Promise<void>
  onClose: () => void
}) {
  const t = useT()
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="w-[min(94vw,400px)]">
        <DialogTitle className="px-5 py-4 text-sm font-semibold">{title}</DialogTitle>
        {description && <DialogBody className="pt-0 text-body-sm leading-6 text-muted-foreground">{description}</DialogBody>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            <X />
            {t('取消')}
          </Button>
          <Button
            variant={danger ? 'destructive' : 'default'}
            onClick={async () => {
              await onConfirm()
              onClose()
            }}
          >
            {danger ? <Trash2 /> : <Check />}
            {confirmLabel ?? t('确认')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
