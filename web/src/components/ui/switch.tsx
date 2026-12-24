import type { ButtonHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export function Switch({
  checked,
  onCheckedChange,
  disabled,
  className,
  ...props
}: {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  disabled?: boolean
  className?: string
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange' | 'type'>) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'pf-switch relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full border transition-[background-color,border-color,box-shadow,transform] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:pointer-events-none disabled:opacity-50',
        checked ? 'border-primary bg-primary' : 'border-input bg-muted',
        className,
      )}
      {...props}
    >
      <span
        className={cn(
          'pf-switch-thumb pointer-events-none block size-4 rounded-full transition-[transform,box-shadow] duration-150',
          checked ? 'translate-x-[18px]' : 'translate-x-[3px]',
        )}
      />
    </button>
  )
}
