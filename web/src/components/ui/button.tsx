import * as React from 'react'
import { Loader2 } from 'lucide-react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'pf-btn inline-flex shrink-0 cursor-pointer select-none items-center justify-center gap-2 whitespace-nowrap rounded-lg text-body-sm font-medium transition-[background-color,border-color,color,box-shadow,transform,filter] duration-150 ease-out focus-visible:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-45 [&_svg]:size-[17px] [&_svg]:shrink-0 [&_svg]:stroke-[1.85]',
  {
    variants: {
      variant: {
        default: 'pf-btn-primary text-primary-foreground',
        secondary: 'pf-btn-secondary text-secondary-foreground',
        outline: 'pf-btn-outline text-foreground',
        ghost: 'pf-btn-ghost text-muted-foreground',
        destructive: 'pf-btn-destructive text-destructive-foreground',
        link: 'pf-btn-link text-primary-soft underline-offset-4 hover:underline',
        subtle: 'pf-btn-subtle text-primary-soft',
      },
      size: {
        default: 'h-9 px-3.5',
        sm: 'h-8 gap-1.5 px-3 text-xs [&_svg]:size-4',
        lg: 'h-10 rounded-xl px-5 text-sm [&_svg]:size-[18px]',
        icon: 'h-9 w-9',
        'icon-sm': 'h-8 w-8 rounded-lg [&_svg]:size-4',
        'icon-lg': 'h-10 w-10',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  /** 提交中：文案保留原宽度（只做透明度），spinner 绝对居中，避免按钮宽度跳动 */
  loading?: boolean
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = 'button', loading, disabled, children, ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      data-size={size ?? 'default'}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={cn('relative', buttonVariants({ variant, size }), className)}
      {...props}
    >
      <span className={cn('inline-flex items-center gap-2', loading && 'opacity-0')}>{children}</span>
      {loading && (
        <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <Loader2 className="animate-spin" />
        </span>
      )}
    </button>
  ),
)
Button.displayName = 'Button'

export { buttonVariants }
