import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Fingerprint, Loader2, LockKeyhole, ShieldCheck } from 'lucide-react'
import { ApiError, api } from '@/lib/api'
import { useT } from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export function LoginScreen({ onSuccess }: { onSuccess: () => void }) {
  const t = useT()
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!password || loading) return
    setLoading(true)
    setError('')
    try {
      await api.login(password)
      onSuccess()
    } catch (err) {
      const message = err instanceof ApiError ? err.message : t('登录失败，请检查服务是否正常')
      setError(message)
      inputRef.current?.select()
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="relative flex min-h-full items-center justify-center overflow-hidden bg-background px-5 py-10">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_-20%,hsl(var(--primary)/0.11),transparent_48%)]" />
      <div className="pointer-events-none absolute -left-24 top-1/3 h-72 w-72 rounded-full bg-primary/[0.045] blur-3xl" />
      <div className="relative w-full max-w-[420px] animate-fade-in">
        <div className="mb-7 flex flex-col items-center text-center">
          <div className="mb-5 flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-[0_12px_30px_-8px_hsl(var(--primary)/0.55),var(--primary-highlight)]">
            <Fingerprint className="size-7" strokeWidth={1.7} />
          </div>
          <div className="flex items-center gap-2 text-[22px] font-semibold tracking-[-0.035em]">
            PromptForge
          </div>
          <p className="mt-2 text-[13px] leading-6 text-muted-foreground">
            {t('这是受保护的远程工作区，请输入 Password 继续。')}
          </p>
        </div>

        <form onSubmit={submit} className="rounded-2xl border border-border/80 bg-card/95 p-6 shadow-overlay">
          <label htmlFor="remote-password" className="mb-2 block text-xs font-medium text-foreground">
            {t('访问密码')}
          </label>
          <div className="relative">
            <LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={inputRef}
              id="remote-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value)
                if (error) setError('')
              }}
              placeholder={t('输入启动时设置的 Password')}
              className="h-11 pl-11 text-[14px]"
              aria-invalid={!!error}
            />
          </div>
          {error && (
            <p role="alert" className="mt-2.5 rounded-lg bg-destructive/8 px-3 py-2 text-xs leading-5 text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" className="mt-5 w-full" disabled={!password || loading}>
            {loading ? <Loader2 className="animate-spin" /> : null}
            {loading ? t('正在验证…') : t('解锁工作区')}
            {!loading && <ArrowRight />}
          </Button>
          <div className="mt-5 flex items-start gap-2 border-t border-border/70 pt-4 text-[11px] leading-5 text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
            <span>{t('登录状态仅保存在当前浏览器，12 小时后或服务重启后需要重新验证。')}</span>
          </div>
        </form>

        <p className="mt-6 text-center text-[11px] text-muted-foreground/80">
          {t('密码由启动参数或 PROMPTFORGE_PASSWORD 环境变量设置')}
        </p>
      </div>
    </div>
  )
}
