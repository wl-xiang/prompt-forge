import { useEffect, useState } from 'react'
import { AlertTriangle, Copy, Loader2, Send, X } from 'lucide-react'
import { api, copyText } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { useStore } from '@/store'
import type { PromptInfo } from '@/types'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export function PromptDialog({ batchId, onClose }: { batchId: string; onClose: () => void }) {
  const applyThread = useStore((s) => s.applyThread)
  const notify = useStore((s) => s.notify)
  const t = useT()
  const [info, setInfo] = useState<PromptInfo | null>(null)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  useEffect(() => {
    let alive = true
    setInfo(null)
    setError('')
    api
      .prompt(batchId)
      .then((res) => alive && setInfo(res))
      .catch((err) => alive && setError((err as Error).message))
    return () => {
      alive = false
    }
  }, [batchId])

  const copy = async () => {
    if (!info) return
    await copyText(info.text)
    notify(t('已复制 Prompt'), 'success')
  }

  const send = async () => {
    if (!info) return
    setSending(true)
    try {
      await copyText(info.text)
      const res = await api.sendBatch(batchId)
      applyThread(res.thread)
      notify(t('已复制并标记为已发送，可以粘贴给模型了'), 'success')
      onClose()
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setSending(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent wide className="h-[min(86vh,760px)]">
        <DialogHeader>
          <DialogTitle>{t('生成 Prompt')}</DialogTitle>
          <DialogDescription>
            {info ? t('{n} 条 · {chars} 字', { n: info.itemCount, chars: info.charCount }) : error ? t('生成失败') : t('正在生成…')}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-2 py-3">
          {error ? (
            <p className="pf-dialog-surface bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p>
          ) : !info ? (
            <div className="flex flex-1 items-center justify-center text-muted-foreground">
              <Loader2 className="size-5 animate-spin" />
            </div>
          ) : (
            <>
              {info.long && (
                <p className="flex items-start gap-1.5 pf-dialog-surface bg-warning/10 px-3 py-2 text-micro text-warning">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                  {t('内容超过 12000 字，建议拆成多个批次，或按分区逐段发送。')}
                </p>
              )}
              <textarea
                readOnly
                value={info.text}
                className="pf-scroll min-h-0 flex-1 resize-none rounded-lg border border-border bg-muted/30 p-3 font-mono text-caption leading-6 outline-none"
              />
            </>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            <X />
            {t('关闭')}
          </Button>
          <Button variant="outline" onClick={copy} disabled={!info}>
            <Copy />
            {t('复制')}
          </Button>
          <Button onClick={send} disabled={!info || sending}>
            {sending ? <Loader2 className="animate-spin" /> : <Send />}
            {t('复制并标记已发送')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
