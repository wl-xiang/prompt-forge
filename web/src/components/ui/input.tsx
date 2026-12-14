import * as React from 'react'
import { cn } from '@/lib/utils'

const fieldBase =
  'flex w-full rounded-lg border border-input bg-card text-body shadow-xs transition-[border-color,background-color,box-shadow] placeholder:text-fg-quiet hover:border-muted-foreground/35 focus-visible:border-ring focus-visible:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:border-destructive aria-[invalid=true]:focus-visible:outline-destructive'

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  /** 校验失败：同时写入 aria-invalid 与红色描边，错误文案由调用方用 aria-describedby 关联 */
  invalid?: boolean
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(({ className, invalid, ...props }, ref) => (
  <input
    ref={ref}
    aria-invalid={invalid || undefined}
    className={cn(fieldBase, 'h-9 px-3 py-1.5', className)}
    {...props}
  />
))
Input.displayName = 'Input'

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(({ className, invalid, ...props }, ref) => (
  <textarea
    ref={ref}
    aria-invalid={invalid || undefined}
    className={cn(fieldBase, 'min-h-[76px] resize-none px-3.5 py-2.5 leading-6', className)}
    {...props}
  />
))
Textarea.displayName = 'Textarea'

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn('text-xs font-medium text-fg-secondary', className)} {...props} />
}

export function FieldError({ children, className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  if (!children) return null
  return (
    <p {...props} className={cn('mt-1.5 text-caption leading-5 text-destructive', className)}>
      {children}
    </p>
  )
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded-md border border-border bg-muted px-1.5 py-0.5 font-sans text-micro font-medium text-fg-tertiary shadow-xs">
      {children}
    </kbd>
  )
}