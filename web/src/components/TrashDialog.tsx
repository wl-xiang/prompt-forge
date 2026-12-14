import { useEffect, useState } from 'react'
import { RotateCcw, Trash2, X } from 'lucide-react'
import { api } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { useStore } from '@/store'
import type { TrashEntry } from '@/types'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { SkeletonRows } from '@/components/ui/skeleton'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export function TrashDialog({ onClose }: { onClose: () => void }) {
  const setApp = useStore((s) => s.setApp)
  const refreshState = useStore((s) => s.refreshState)
  const notify = useStore((s) => s.notify)
  const t = useT()
  const [items, setItems] = useState<TrashEntry[] | null>(null)
  const [confirm, setConfirm] = useState<TrashEntry | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    api
      .trash()
      .then((res) => setItems(res.items))
      .catch((err) => {
        setItems([])
        notify((err as Error).message, 'error')
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const restore = async (entry: TrashEntry) => {
    setLoading(true)
    try {
      const state = await api.restoreTrash(entry.id)
      setApp(state)
      setItems((prev) => (prev ?? []).filter((x) => x.id !== entry.id))
      notify(t('已恢复「{title}」', { title: entry.title }), 'success')
      await refreshState()
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setLoading(false)
    }
  }

  const purge = async (entry: TrashEntry) => {
    setLoading(true)
    try {
      const state = await api.purgeTrash(entry.id)
      setApp(state)
      setItems((prev) => (prev ?? []).filter((x) => x.id !== entry.id))
      notify(t('已彻底删除'), 'success')
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('回收站')}</DialogTitle>
          <DialogDescription>{t('删除的 Thread 会保留 30 天，期间可以随时恢复。')}</DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-1.5">
          {items === null ? (
            <SkeletonRows rows={4} />
          ) : items.length === 0 ? (
            <EmptyState compact icon={Trash2} title={t('回收站是空的')} description={t('删除的 Thread 会显示在这里，30 天内都能恢复。')} />
          ) : (
            items.map((entry) => (
              <div key={entry.id} className="flex items-center gap-2 pf-dialog-surface border border-border px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body-sm font-medium">{entry.title}</p>
                  <p className="text-micro text-muted-foreground">
                    {entry.workspaceName} · {t('{n} 条', { n: entry.itemCount })} · {t('还剩 {days} 天', { days: entry.daysLeft })}
                  </p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => void restore(entry)} disabled={loading}>
                  <RotateCcw />
                  {t('恢复')}
                </Button>
                <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirm(entry)}>
                  <Trash2 />
                  {t('彻底删除')}
                </Button>
              </div>
            ))
          )}
        </DialogBody>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            <X />
            {t('关闭')}
          </Button>
        </DialogFooter>

        <ConfirmDialog
          open={!!confirm}
          title={t('彻底删除「{name}」？', { name: confirm?.title ?? '' })}
          description={t('该 Thread 及其条目会被永久删除，无法恢复。')}
          confirmLabel={t('彻底删除')}
          danger
          onConfirm={async () => {
            if (confirm) await purge(confirm)
          }}
          onClose={() => setConfirm(null)}
        />
      </DialogContent>
    </Dialog>
  )
}
