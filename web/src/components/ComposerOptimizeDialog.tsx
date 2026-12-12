import { useEffect, useMemo, useRef, useState } from 'react'
import { Copy, Loader2, Sparkles, Wand2, X } from 'lucide-react'
import { api, copyText } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useStore } from '@/store'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

/**
 * 给输入框里的草稿生成一段“优化 Prompt”，复制给任意 AI，
 * 再把改写结果粘贴回来替换当前输入。
 */
export function ComposerOptimizeDialog({
  text,
  onClose,
  onApply,
}: {
  text: string
  onClose: () => void
  onApply: (value: string) => void
}) {
  const app = useStore((s) => s.app)
  const notify = useStore((s) => s.notify)
  const t = useT()
  const modes = useMemo(() => app?.modes ?? [], [app?.modes])

  const [source, setSource] = useState(text)
  const [picked, setPicked] = useState<string[]>(() => {
    const preferred = ['professional', 'concise'].filter((id) => modes.some((m) => m.id === id))
    return preferred.length > 0 ? preferred : modes.slice(0, 1).map((m) => m.id)
  })
  const [prompt, setPrompt] = useState('')
  const [pasted, setPasted] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (modes.length > 0 && picked.length === 0) setPicked([modes[0].id])
  }, [modes, picked.length])

  const toggleMode = (id: string) => {
    setPicked((prev) => (prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]))
  }

  const generate = async () => {
    if (!source.trim()) {
      notify(t('先写下要优化的提示词'), 'error')
      return
    }
    if (picked.length === 0) {
      notify(t('至少选择一种优化侧重'), 'error')
      return
    }
    setLoading(true)
    try {
      const res = await api.optimizeText(source, picked)
      setPrompt(res.text)
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setLoading(false)
    }
  }

  const copy = () => {
    if (!prompt) return
    void copyText(prompt).then(() => notify(t('已复制优化 Prompt'), 'success'))
  }

  // 打开弹窗就先把当前输入“预制”成优化 Prompt，少点一次。
  const autoStarted = useRef(false)
  useEffect(() => {
    if (autoStarted.current || picked.length === 0 || !source.trim() || prompt) return
    autoStarted.current = true
    void generate()
  }, [picked.length, source, prompt])

  const apply = () => {
    const value = pasted.trim()
    if (!value) return
    onApply(value)
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent wide>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-1.5">
            <Sparkles className="size-4 text-primary-soft" />
            {t('优化当前提示词')}
          </DialogTitle>
          <DialogDescription>
            {t('生成一段优化 Prompt，复制给任意 AI；把它改写后的结果粘贴回来，即可替换输入框里的内容。')}
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="flex flex-col gap-3">
          <section className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-medium">{t('当前输入')}</h3>
              <span className="text-2xs tabular-nums text-muted-foreground">{t('{n} 字', { n: source.trim().length })}</span>
            </div>
            <textarea
              autoFocus
              value={source}
              onChange={(e) => setSource(e.target.value)}
              className="pf-scroll h-[100px] resize-none rounded-lg border border-border bg-background p-3 text-[12.5px] leading-6 outline-none focus:ring-2 focus:ring-ring"
            />
          </section>

          <section className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-2xs text-muted-foreground">{t('优化侧重')}</span>
            {modes.map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => toggleMode(mode.id)}
                title={t(mode.hint)}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-2xs font-medium transition-colors',
                  picked.includes(mode.id)
                    ? 'border-primary/55 bg-primary-muted text-primary-soft'
                    : 'border-border/80 text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                {t(mode.label)}
              </button>
            ))}
          </section>

          <div className="flex items-center justify-between gap-3">
            <p className="text-2xs leading-5 text-muted-foreground">{t('生成本地完成，不会自动调用模型。')}</p>
            <Button size="sm" onClick={generate} disabled={loading || !source.trim() || picked.length === 0}>
              {loading ? <Loader2 className="animate-spin" /> : <Wand2 />}
              {t('生成优化 Prompt')}
            </Button>
          </div>

          {prompt && (
            <section className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-medium">{t('优化 Prompt')}</h3>
                <Button variant="ghost" size="sm" onClick={copy}>
                  <Copy />
                  {t('复制')}
                </Button>
              </div>
              <textarea
                readOnly
                value={prompt}
                className="pf-scroll h-[140px] resize-none rounded-lg border border-border bg-muted/30 p-3 font-mono text-[11.5px] leading-6 outline-none"
              />
            </section>
          )}

          <section className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-medium">{t('AI 返回的优化结果')}</h3>
              <span className="text-2xs text-muted-foreground">{t('粘贴后可直接替换')}</span>
            </div>
            <textarea
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              placeholder={t('把其他 AI 优化后的提示词粘贴到这里')}
              className="pf-scroll h-[100px] resize-none rounded-lg border border-border bg-background p-3 text-[12.5px] leading-6 outline-none focus:ring-2 focus:ring-ring"
            />
          </section>
        </DialogBody>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            <X />
            {t('取消')}
          </Button>
          <Button onClick={apply} disabled={!pasted.trim()}>
            {t('替换输入内容')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
