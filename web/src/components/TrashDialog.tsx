import { useEffect, useState } from 'react'
import { Loader2, RotateCcw, Trash2, X } from 'lucide-react'
import { api } from '@/lib/api'
import { useStore } from '@/store'
import type { TrashEntry } from '@/types'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export function TrashDialog({ onClose }: { onClose: () => void }) {
  const setApp = useStore((s) => s.setApp)
  const refreshState = useStore((s) => s.refreshState)
  const notify = useStore((s) => s.notify)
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
      notify(`已恢复「${entry.title}」`, 'success')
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
      notify('已彻底删除', 'success')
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
          <DialogTitle>回收站</DialogTitle>
          <DialogDescription>删除的 Thread 会保留 30 天，期间可以随时恢复。</DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-1.5">
          {items === null ? (
            <div className="flex h-24 items-center justify-center text-muted-foreground">
              <Loader2 className="size-5 animate-spin" />
            </div>
          ) : items.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">回收站是空的</p>
          ) : (
            items.map((entry) => (
              <div key={entry.id} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium">{entry.title}</p>
                  <p className="text-2xs text-muted-foreground">
                    {entry.workspaceName} · {entry.itemCount} 条 · 还剩 {entry.daysLeft} 天
                  </p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => void restore(entry)} disabled={loading}>
                  <RotateCcw />
                  恢复
                </Button>
                <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirm(entry)}>
                  <Trash2 />
                  彻底删除
                </Button>
              </div>
            ))
          )}
        </DialogBody>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            <X />
            关闭
          </Button>
        </DialogFooter>

        <ConfirmDialog
          open={!!confirm}
          title={`彻底删除「${confirm?.title ?? ''}」？`}
          description="该 Thread 及其条目会被永久删除，无法恢复。"
          confirmLabel="彻底删除"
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
