import * as React from 'react'
import { Loader2 } from 'lucide-react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg text-body-sm font-medium transition-[background-color,border-color,color,box-shadow,transform] duration-150 focus-visible:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:scale-[0.98] disabled:pointer-events-none disabled:active:scale-100 [&_svg]:size-[17px] [&_svg]:shrink-0 [&_svg]:stroke-[1.8]',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground shadow-[0_1px_2px_hsl(var(--primary)/0.28),var(--primary-highlight)] hover:bg-primary-hover hover:shadow-[0_4px_12px_-3px_hsl(var(--primary)/0.42),var(--primary-highlight)] disabled:bg-muted disabled:text-fg-quiet disabled:shadow-none',
        secondary: 'bg-secondary text-secondary-foreground shadow-xs hover:bg-accent disabled:opacity-45',
        outline:
          'border border-input/90 bg-card text-foreground shadow-xs hover:border-muted-foreground/35 hover:bg-accent/60 disabled:opacity-45',
        ghost: 'text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-45',
        destructive:
          'bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90 hover:shadow-md disabled:bg-muted disabled:text-fg-quiet disabled:shadow-none',
        link: 'text-primary-soft underline-offset-4 hover:underline disabled:opacity-45',
        subtle: 'bg-primary-muted text-primary-soft hover:bg-primary/15 disabled:opacity-45',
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
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={cn('relative', buttonVariants({ variant, size }), className)}
      {...props}
    >
      <span className={cn('inline-flex items-center gap-2', loading && 'opacity-0')}>{children}</span>
      {loading && (
        <Loader2 aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 animate-spin" />
      )}
    </button>
  ),
)
Button.displayName = 'Button'

export { buttonVariants }