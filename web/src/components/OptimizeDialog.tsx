import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Copy, CornerDownLeft, Diamond, Diff, Loader2, Sparkles, X } from 'lucide-react'
import { api, copyText } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useStore } from '@/store'
import type { DiffResult, PromptInfo } from '@/types'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export interface OptimizeTarget {
  batchId?: string
  itemIds?: string[]
}

export function OptimizeDialog({ target, onClose }: { target: OptimizeTarget; onClose: () => void }) {
  const app = useStore((s) => s.app)
  const thread = useStore((s) => s.thread)
  const applyThread = useStore((s) => s.applyThread)
  const notify = useStore((s) => s.notify)
  const t = useT()

  const modes = useMemo(() => app?.modes ?? [], [app?.modes])
  const [picked, setPicked] = useState<string[]>(() => ['professional'])
  const [step, setStep] = useState<'config' | 'prompt'>('config')
  const [info, setInfo] = useState<PromptInfo | null>(null)
  const [loading, setLoading] = useState(false)
  const [pasted, setPasted] = useState('')
  const [diff, setDiff] = useState<DiffResult | null>(null)
  const [applying, setApplying] = useState(false)

  useEffect(() => {
    if (modes.length > 0 && picked.length === 0) setPicked([modes[0].id])
  }, [modes, picked.length])

  const generate = async () => {
    if (picked.length === 0) {
      notify(t('至少选择一种优化模式'), 'error')
      return
    }
    setLoading(true)
    try {
      let res: PromptInfo
      if (target.batchId) {
        res = await api.optimizeBatch(target.batchId, picked, target.itemIds)
      } else if (target.itemIds?.length && thread) {
        res = await api.optimizeSelection(thread.thread.id, target.itemIds, picked)
      } else {
        throw new Error(t('没有可优化的条目'))
      }
      setInfo(res)
      setStep('prompt')
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setLoading(false)
    }
  }

  const runDiff = async () => {
    if (!target.batchId) {
      notify(t('针对选中条目的优化暂不支持自动回填，请复制文本后手动修改'), 'info')
      return
    }
    if (!pasted.trim()) return
    setLoading(true)
    try {
      const res = await api.diffBatch(target.batchId, pasted)
      setDiff(res)
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setLoading(false)
    }
  }

  const applyDiff = async () => {
    if (!diff) return
    const changed = diff.entries.filter((e) => e.itemId && e.after.trim() && e.after !== e.before)
    if (changed.length === 0) {
      notify(t('没有需要回填的变化'), 'info')
      return
    }
    setApplying(true)
    try {
      for (const entry of changed) {
        const res = await api.patchItem(entry.itemId, { body: entry.after.trim() })
        applyThread(res.thread)
      }
      notify(t('已回填 {n} 条', { n: changed.length }), 'success')
      onClose()
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setApplying(false)
    }
  }

  const toggleMode = (id: string) => {
    setPicked((prev) => (prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]))
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent wide className="h-[min(88vh,780px)]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-1.5">
            <Sparkles className="size-4 text-primary-soft" />
            {t('优化提示词')}
          </DialogTitle>
          <DialogDescription>
            {target.batchId
              ? t('生成用于优化的 Prompt，交给任意模型改写后粘贴回来即可对比回填。')
              : t('针对选中的 {n} 条生成优化 Prompt。', { n: target.itemIds?.length ?? 0 })}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="flex flex-col gap-3">
          {step === 'config' ? (
            <>
              <div className="space-y-1.5">
                {modes.map((mode) => (
                  <label
                    key={mode.id}
                    className={cn(
                      'flex cursor-pointer items-start gap-2 pf-dialog-surface border px-3 py-2 transition-colors',
                      picked.includes(mode.id) ? 'border-primary/60 bg-primary-muted/40' : 'border-border hover:bg-accent/60',
                    )}
                  >
                    <Checkbox
                      checked={picked.includes(mode.id)}
                      onCheckedChange={() => toggleMode(mode.id)}
                      className="mt-0.5"
                    />
                    <span className="min-w-0">
                      <span className="block text-body-sm font-medium">{t(mode.label)}</span>
                      <span className="block text-micro text-muted-foreground">{t(mode.hint)}</span>
                    </span>
                  </label>
                ))}
              </div>
              <p className="text-micro leading-5 text-muted-foreground">
                {t('优化过程不会自动调用模型：先把生成的 Prompt 复制给模型，再把模型返回的 Markdown 粘贴回来对比，确认后再回填。')}
              </p>
            </>
          ) : (
            <>
              <section className="flex min-h-0 flex-1 flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-medium">{t('优化 Prompt')}</h3>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => info && void copyText(info.text).then(() => notify(t('已复制'), 'success'))}
                  >
                    <Copy />
                    {t('复制')}
                  </Button>
                </div>
                <textarea
                  readOnly
                  value={info?.text ?? ''}
                  className="pf-scroll min-h-[140px] flex-1 resize-none rounded-lg border border-border bg-muted/30 p-3 font-mono text-caption leading-6 outline-none"
                />
              </section>

              <section className="flex shrink-0 flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-medium">{t('模型返回结果')}</h3>
                  <span className="text-micro text-muted-foreground">{t('支持粘贴完整 Markdown 文档')}</span>
                </div>
                <textarea
                  value={pasted}
                  onChange={(e) => setPasted(e.target.value)}
                  placeholder={t('把模型改写后的内容粘贴到这里，然后点击「对比差异」')}
                  className="pf-scroll h-[130px] resize-none rounded-lg border border-border bg-background p-3 font-mono text-caption leading-6 outline-none focus:ring-2 focus:ring-ring"
                />
              </section>

              {diff && (
                <section className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-medium">{t('差异预览')}</h3>
                    <span className="text-micro text-muted-foreground">
                      {t('变更 {n} 条', { n: diff.entries.filter((e) => e.after !== e.before).length })}
                      {diff.missing.length > 0 && ` · ${t('缺少 {n} 条', { n: diff.missing.length })}`}
                      {diff.extra.length > 0 && ` · ${t('多出 {n} 条', { n: diff.extra.length })}`}
                    </span>
                  </div>
                  <div className="pf-scroll max-h-[220px] space-y-1.5 overflow-y-auto pf-dialog-surface border border-border p-[var(--pf-inset-1)]">
                    {diff.entries.map((entry) => (
                      <div key={`${entry.itemId}-${entry.number}`} className="pf-diff-entry rounded-md bg-muted/40 p-2">
                        <div className="mb-1 flex items-center gap-1.5 text-micro text-muted-foreground">
                          <Diamond className="size-2.5" />#{entry.number}
                        </div>
                        <p className="whitespace-pre-wrap break-words text-micro text-muted-foreground line-through">
                          {entry.before}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap break-words text-caption leading-5">{entry.after}</p>
                      </div>
                    ))}
                    {diff.entries.length === 0 && (
                      <p className="py-3 text-center text-micro text-muted-foreground">{t('没有解析出条目')}</p>
                    )}
                  </div>
                  {diff.ordering && <p className="text-micro text-warning">{diff.ordering}</p>}
                </section>
              )}
            </>
          )}
        </DialogBody>

        <DialogFooter>
          {step === 'prompt' && (
            <Button variant="ghost" onClick={() => setStep('config')} className="mr-auto">
              <ArrowLeft />
              {t('重新选择模式')}
            </Button>
          )}
          {step === 'config' ? (
            <>
              <Button variant="ghost" onClick={onClose}>
                <X />
                {t('取消')}
              </Button>
              <Button onClick={generate} disabled={loading || picked.length === 0}>
                {loading ? <Loader2 className="animate-spin" /> : <Sparkles />}
                {t('生成优化 Prompt')}
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={onClose}>
                <X />
                {t('关闭')}
              </Button>
              <Button variant="outline" onClick={runDiff} disabled={loading || !pasted.trim() || !target.batchId}>
                {loading ? <Loader2 className="animate-spin" /> : <Diff />}
                {t('对比差异')}
              </Button>
              <Button onClick={applyDiff} disabled={!diff || applying}>
                {applying ? <Loader2 className="animate-spin" /> : <CornerDownLeft />}
                {t('回填所选批次')}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
