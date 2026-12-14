import { useState } from 'react'
import { Check, Download, Loader2, X } from 'lucide-react'
import { api } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { useStore } from '@/store'
import type { ExportFile } from '@/types'
import { Button } from '@/components/ui/button'
import { Input, Label } from '@/components/ui/input'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const app = useStore((s) => s.app)
  const thread = useStore((s) => s.thread)
  const refreshState = useStore((s) => s.refreshState)
  const reloadThread = useStore((s) => s.reloadThread)
  const notify = useStore((s) => s.notify)
  const t = useT()

  const [dir, setDir] = useState(thread?.thread.exportDir || app?.defaultExportDir || '')
  const [fileName, setFileName] = useState(
    thread?.thread.exportFile || (thread ? `${thread.thread.title.replace(/[\\/:*?"<>|]/g, '_')}.md` : ''),
  )
  const [split, setSplit] = useState(false)
  const [autoExport, setAutoExport] = useState(thread?.thread.autoExport ?? false)
  const [loading, setLoading] = useState(false)
  const [files, setFiles] = useState<ExportFile[] | null>(null)

  if (!thread) return null

  const run = async () => {
    setLoading(true)
    try {
      const res = split
        ? await api.exportThreadSplit(thread.thread.id, dir)
        : await api.exportThread(thread.thread.id, dir, fileName || undefined)
      setFiles(res.files)
      await api.patchThread(thread.thread.id, {
        exportDir: dir,
        exportFile: split ? '' : fileName,
        autoExport,
      })
      await refreshState()
      await reloadThread()
      const written = res.files.filter((f) => f.written).length
      notify(written > 0 ? t('已导出 {n} 个文件', { n: written }) : t('没有写入文件'), written > 0 ? 'success' : 'info')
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
          <DialogTitle>{t('导出到 Markdown')}</DialogTitle>
          <DialogDescription>{t('导出文件始终包含全部批次和条目状态，可以再次导入而不产生重复。')}</DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-3">
          <div className="space-y-1.5">
            <Label>{t('目录')}</Label>
            <Input value={dir} onChange={(e) => setDir(e.target.value)} placeholder={t('默认导出目录')} />
          </div>

          {!split && (
            <div className="space-y-1.5">
              <Label>{t('文件名')}</Label>
              <Input
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                placeholder={`${thread.thread.title}.md`}
              />
            </div>
          )}

          <div className="space-y-2 pf-dialog-surface border border-border p-3">
            <label className="flex cursor-pointer items-start gap-2 text-xs">
              <input
                type="checkbox"
                checked={split}
                onChange={(e) => setSplit(e.target.checked)}
                className="mt-0.5 size-3.5 accent-[hsl(var(--primary))]"
              />
              <span>
                <span className="font-medium">{t('按批次拆分文件')}</span>
                <span className="mt-0.5 block text-2xs text-muted-foreground">
                  {t('每个批次单独一个文件，放在目录下的子文件夹中。')}
                </span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-2 text-xs">
              <input
                type="checkbox"
                checked={autoExport}
                onChange={(e) => setAutoExport(e.target.checked)}
                className="mt-0.5 size-3.5 accent-[hsl(var(--primary))]"
              />
              <span>
                <span className="font-medium">{t('自动同步到该文件')}</span>
                <span className="mt-0.5 block text-2xs text-muted-foreground">
                  {t('每次修改后自动写回；若文件被外部修改，会先备份为 .bak-时间戳。')}
                </span>
              </span>
            </label>
          </div>

          {files && (
            <div className="space-y-1 pf-dialog-surface bg-muted/40 p-3 text-2xs">
              {files.map((f) => (
                <p key={f.path} className="flex items-start gap-1.5">
                  <Check className={f.written ? 'mt-0.5 size-3 shrink-0 text-success' : 'mt-0.5 size-3 shrink-0 text-muted-foreground'} />
                  <span className="break-all">
                    {f.path}
                    {f.message ? ` · ${f.message}` : ''}
                  </span>
                </p>
              ))}
            </div>
          )}

          <p className="text-2xs leading-5 text-muted-foreground">
            {t('默认写入数据目录下的 export 文件夹，导出目录会被记住；「设置」里可以查看默认位置。')}
          </p>
        </DialogBody>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {files ? <Check /> : <X />}
            {files ? t('完成') : t('取消')}
          </Button>
          <Button onClick={run} disabled={loading || !dir.trim()}>
            {loading ? <Loader2 className="animate-spin" /> : <Download />}
            {t('导出')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
