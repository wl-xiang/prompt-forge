import { useState } from 'react'
import { AlertCircle, Check, ClipboardPaste, Eye, FileText, FileUp, FolderOpen, Layers, Loader2, MessageSquare, Upload, X } from 'lucide-react'
import { api } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { useStore } from '@/store'
import type { ImportResult, PreviewResponse } from '@/types'
import { Button } from '@/components/ui/button'
import { Input, Label } from '@/components/ui/input'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

type Source = 'paste' | 'file' | 'path'

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const app = useStore((s) => s.app)
  const thread = useStore((s) => s.thread)
  const applyThread = useStore((s) => s.applyThread)
  const setApp = useStore((s) => s.setApp)
  const openThread = useStore((s) => s.openThread)
  const refreshState = useStore((s) => s.refreshState)
  const notify = useStore((s) => s.notify)
  const t = useT()

  const [source, setSource] = useState<Source>('paste')
  const [text, setText] = useState('')
  const [path, setPath] = useState('')
  const [fileName, setFileName] = useState('')
  const [asType, setAsType] = useState<'thread' | 'batch'>('thread')
  const [workspaceId, setWorkspaceId] = useState(
    thread?.thread.workspaceId ?? app?.settings.lastWorkspaceId ?? app?.workspaces[0]?.id ?? '',
  )
  const [targetThreadId, setTargetThreadId] = useState(thread?.thread.id ?? '')
  const [batchStatus, setBatchStatus] = useState<'draft' | 'sent'>('draft')
  const [preview, setPreview] = useState<PreviewResponse | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const payload = () => ({
    text: source === 'paste' ? text : undefined,
    path: source === 'path' ? path : undefined,
    fileName: source === 'file' ? fileName : undefined,
    asType,
    workspaceId: asType === 'thread' ? workspaceId : undefined,
    targetThreadId: asType === 'batch' ? targetThreadId : undefined,
    batchStatus,
  })

  const readFile = async (file: File) => {
    const content = await file.text()
    setText(content)
    setFileName(file.name.replace(/\.(md|markdown|txt)$/i, ''))
    setSource('paste')
    setPreview(null)
  }

  const runPreview = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await api.preview(payload())
      setPreview(res)
      if (!res.ok) setError(res.error ?? t('解析失败'))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  const runImport = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await api.importDoc(payload())
      setResult(res.result)
      setApp(res.state)
      if (res.thread) applyThread(res.thread)
      else await refreshState()
      notify(
        t('导入完成：新建 Thread {threads} 个、批次 {batches} 个、条目 {items} 条', {
          threads: res.result.createdThreads,
          batches: res.result.createdBatches,
          items: res.result.appendedItems,
        }),
        'success',
      )
      if (res.result.threadId && res.result.threadId !== thread?.thread.id) {
        await openThread(res.result.threadId)
      }
    } catch (err) {
      setError((err as Error).message)
      notify((err as Error).message, 'error')
    } finally {
      setLoading(false)
    }
  }

  const canSubmit = source === 'paste' ? text.trim().length > 0 : path.trim().length > 0

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent wide className="max-h-[88vh]">
        <DialogHeader>
          <DialogTitle>{t('导入 Markdown')}</DialogTitle>
          <DialogDescription>{t('支持协议文档、任意手写清单；Thread 文档会新建 Thread，Batch 文档会合并进已有 Thread。')}</DialogDescription>
        </DialogHeader>

        <DialogBody className="flex flex-col gap-3 py-3">
          <div className="flex gap-1 pf-dialog-surface bg-muted p-0.5 text-xs">
            {(
              [
                ['paste', '粘贴内容', ClipboardPaste],
                ['file', '选择文件', FileUp],
                ['path', '本地路径', FolderOpen],
              ] as const
            ).map(([value, label, Icon]) => (
              <button
                key={value}
                onClick={() => setSource(value)}
                className={cn(
                  'flex flex-1 items-center justify-center gap-1 rounded-md px-3 py-1.5 transition-colors',
                  source === value ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="size-3.5" />
                {t(label)}
              </button>
            ))}
          </div>

          {source === 'paste' && (
            <textarea
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                setPreview(null)
              }}
              placeholder={t('粘贴 Markdown 内容，支持从 docs 里的协议样例直接复制')}
              className="pf-scroll h-[220px] resize-none rounded-lg border border-input bg-background p-3 font-mono text-[12px] leading-6 outline-none focus:ring-2 focus:ring-ring"
            />
          )}

          {source === 'file' && (
            <label className="flex h-[120px] cursor-pointer flex-col items-center justify-center gap-2 pf-dialog-surface border border-dashed border-border text-xs text-muted-foreground hover:border-primary hover:text-foreground">
              <Upload className="size-5" />
              {t('点击选择 .md / .markdown / .txt 文件')}
              <input
                type="file"
                accept=".md,.markdown,.txt,text/markdown"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void readFile(file)
                }}
              />
            </label>
          )}

          {source === 'path' && (
            <div className="space-y-1.5">
              <Label>{t('文件绝对路径')}</Label>
              <div className="flex gap-2">
                <Input value={path} onChange={(e) => setPath(e.target.value)} placeholder="D:\\notes\\prompt.md" />
                <Button variant="outline" size="icon" onClick={() => notify(t('浏览器无法打开系统文件选择框读取绝对路径，请用「选择文件」'), 'info')}>
                  <FolderOpen />
                </Button>
              </div>
              <p className="text-2xs text-muted-foreground">{t('路径由后端读取，适合服务器或本机已知文件。')}</p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 pf-dialog-surface border border-border p-3">
            <div className="space-y-1.5">
              <Label>{t('导入为')}</Label>
              <div className="flex gap-1">
                {(
                  [
                    ['thread', 'Thread', MessageSquare],
                    ['batch', '批次', Layers],
                  ] as const
                ).map(([value, label, Icon]) => (
                  <button
                    key={value}
                    onClick={() => setAsType(value)}
                    className={cn(
                      'flex flex-1 items-center justify-center gap-1 rounded-md border px-2 py-1 text-xs',
                      asType === value ? 'border-primary bg-primary-muted/50 font-medium' : 'border-border text-muted-foreground',
                    )}
                  >
                    <Icon className="size-3.5" />
                    {value === 'thread' ? label : t(label)}
                  </button>
                ))}
              </div>
              <p className="text-2xs text-muted-foreground">
                {t('文档开头带协议注释时以注释为准，这里的选项只作为兜底。')}
              </p>
            </div>

            {asType === 'thread' ? (
              <div className="space-y-1.5">
                <Label>{t('目标 Workspace')}</Label>
                <select
                  value={workspaceId}
                  onChange={(e) => setWorkspaceId(e.target.value)}
                  className="pf-select"
                >
                  {app?.workspaces.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label>{t('目标 Thread')}</Label>
                <select value={targetThreadId} onChange={(e) => setTargetThreadId(e.target.value)} className="pf-select">
                  <option value="">{t('选择 Thread…')}</option>
                  {app?.workspaces.flatMap((w) =>
                    w.threads.map((t) => (
                      <option key={t.id} value={t.id}>
                        {w.name} / {t.title}
                      </option>
                    )),
                  )}
                </select>
                <div className="flex items-center gap-2 pt-0.5">
                  <Label className="shrink-0">{t('批次状态')}</Label>
                  <select
                    value={batchStatus}
                    onChange={(e) => setBatchStatus(e.target.value as 'draft' | 'sent')}
                    className="pf-select h-7 flex-1"
                  >
                    <option value="draft">{t('草稿')}</option>
                    <option value="sent">{t('已发送')}</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {error && (
            <p className="flex items-start gap-1.5 pf-dialog-surface bg-destructive/10 px-3 py-2 text-xs text-destructive">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              {error}
            </p>
          )}

          {preview?.ok && (
            <div className="space-y-1.5 pf-dialog-surface border border-border p-[5px]">
              <div className="flex items-center gap-2 text-xs">
                <FileText className="size-3.5 text-primary-soft" />
                <span className="font-medium">
                  {preview.type === 'thread' ? t('Thread 文档') : t('Batch 文档')} · {t('协议 v{n}', { n: preview.version })}
                </span>
                <span className="text-muted-foreground">{t('共 {n} 个 Thread', { n: preview.threads.length })}</span>
              </div>
              {preview.threads.map((pt, i) => (
                <div key={i} className="pf-inset-row rounded-md bg-muted/40 px-2 py-1.5 text-2xs">
                  <p className="font-medium">{pt.title || t('（未命名）')}</p>
                  <p className="text-muted-foreground">
                    {[t('{n} 个批次', { n: pt.batches.length }), t('{n} 个分区', { n: pt.sections }), t('{n} 条条目', { n: pt.items })].join(' · ')}
                    {pt.batches.length > 0 && `（${pt.batches.map((b) => `${b.title}:${b.items}`).join('，')}）`}
                  </p>
                </div>
              ))}
              {preview.warnings.length > 0 && (
                <div className="pf-inset-row rounded-md bg-warning/10 px-2 py-1.5 text-2xs text-warning">
                  {preview.warnings.slice(0, 5).map((w, i) => (
                    <p key={i}>
                      {t('第 {line} 行', { line: w.line })}：{w.message}
                    </p>
                  ))}
                  {preview.warnings.length > 5 && <p>{t('还有 {n} 条警告…', { n: preview.warnings.length - 5 })}</p>}
                </div>
              )}
            </div>
          )}

          {result && (
            <div className="space-y-1 pf-dialog-surface border border-border bg-muted/30 p-3 text-2xs">
              <p className="text-xs font-medium">{t('导入结果')}</p>
              <p>
                {[
                  t('新建 Thread {n}', { n: result.createdThreads }),
                  t('新建批次 {n}', { n: result.createdBatches }),
                  t('追加条目 {n}', { n: result.appendedItems }),
                  t('更新 {n}', { n: result.updatedItems }),
                  t('未变 {n}', { n: result.unchangedItems }),
                ].join(' · ')}
              </p>
              {result.missingItems.length > 0 && (
                <p className="text-warning">{t('文档缺少 {n} 条已有条目', { n: result.missingItems.length })}：{result.missingItems.slice(0, 3).join('、')}…</p>
              )}
              {result.notes.map((note, i) => (
                <p key={i} className="text-muted-foreground">
                  {note}
                </p>
              ))}
            </div>
          )}
        </DialogBody>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {result ? <Check /> : <X />}
            {result ? t('完成') : t('取消')}
          </Button>
          <Button variant="outline" onClick={runPreview} disabled={loading || !canSubmit}>
            {loading ? <Loader2 className="animate-spin" /> : <Eye />}
            {t('预览')}
          </Button>
          <Button onClick={runImport} disabled={loading || !canSubmit || (asType === 'batch' && !targetThreadId)}>
            <Upload />
            {t('导入')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
