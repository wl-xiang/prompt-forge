/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          hover: 'hsl(var(--primary-hover))',
          foreground: 'hsl(var(--primary-foreground))',
          muted: 'hsl(var(--primary-muted))',
          soft: 'hsl(var(--primary-soft))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        success: {
          DEFAULT: 'hsl(var(--success))',
          foreground: 'hsl(var(--success-foreground))',
        },
        warning: 'hsl(var(--warning))',
        surface: 'hsl(var(--card))',
        /* 前景层级：text-fg-secondary 之类，替代 text-muted-foreground/80 的随手透明度 */
        fg: {
          DEFAULT: 'hsl(var(--fg-primary))',
          primary: 'hsl(var(--fg-primary))',
          secondary: 'hsl(var(--fg-secondary))',
          tertiary: 'hsl(var(--fg-tertiary))',
          quiet: 'hsl(var(--fg-quiet))',
        },
        /* 状态色补位：*-muted 做底、*-strong 做文字 */
        'success-muted': 'hsl(var(--success-muted))',
        'success-strong': 'hsl(var(--success-strong))',
        'warning-muted': 'hsl(var(--warning-muted))',
        'warning-strong': 'hsl(var(--warning-strong))',
        'danger-muted': 'hsl(var(--danger-muted))',
      },
      borderRadius: {
        sm: 'var(--radius-sm)',
        md: 'var(--radius-md)',
        lg: 'var(--radius-lg)',
        xl: 'var(--radius-xl)',
        '2xl': 'var(--radius-2xl)',
        item: 'var(--radius-item)',
        pill: '999px',
      },
      boxShadow: {
        xs: 'var(--shadow-xs)',
        sm: 'var(--shadow-sm)',
        md: 'var(--shadow-md)',
        lg: 'var(--shadow-lg)',
      },
      fontFamily: {
        sans: [
          'system-ui',
          '-apple-system',
          '"Segoe UI"',
          '"Microsoft YaHei"',
          '"PingFang SC"',
          '"Noto Sans CJK SC"',
          'sans-serif',
        ],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      fontSize: {
        '2xs': ['11px', '14px'],
        /* 语义字号：text-display / text-title / text-heading / text-body / text-body-sm /
           text-caption / text-micro / text-nano。新代码只允许用这几档。 */
        display: ['var(--pf-text-display)', { lineHeight: 'var(--pf-leading-display)', letterSpacing: '-0.02em', fontWeight: '600' }],
        title: ['var(--pf-text-title)', { lineHeight: 'var(--pf-leading-title)', letterSpacing: '-0.02em', fontWeight: '600' }],
        heading: ['var(--pf-text-heading)', { lineHeight: 'var(--pf-leading-heading)', letterSpacing: '-0.015em', fontWeight: '600' }],
        body: ['var(--pf-text-body)', { lineHeight: 'var(--pf-leading-body)' }],
        'body-sm': ['var(--pf-text-body-sm)', { lineHeight: 'var(--pf-leading-body-sm)' }],
        caption: ['var(--pf-text-caption)', { lineHeight: 'var(--pf-leading-caption)' }],
        micro: ['var(--pf-text-micro)', { lineHeight: 'var(--pf-leading-micro)' }],
        nano: ['var(--pf-text-nano)', { lineHeight: 'var(--pf-leading-nano)' }],
      },
      transitionDuration: {
        instant: 'var(--pf-dur-1)',
        fast: 'var(--pf-dur-2)',
        base: 'var(--pf-dur-3)',
        slow: 'var(--pf-dur-4)',
        slower: 'var(--pf-dur-5)',
      },
      transitionTimingFunction: {
        standard: 'var(--pf-ease-standard)',
        enter: 'var(--pf-ease-enter)',
        exit: 'var(--pf-ease-exit)',
        spring: 'var(--pf-ease-spring)',
      },
      zIndex: {
        sticky: 'var(--pf-z-sticky)',
        panel: 'var(--pf-z-panel)',
        float: 'var(--pf-z-float)',
        menu: 'var(--pf-z-menu)',
        dialog: 'var(--pf-z-dialog)',
        toast: 'var(--pf-z-toast)',
        tooltip: 'var(--pf-z-tooltip)',
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0', transform: 'translateY(2px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'fade-in': 'fade-in 120ms ease-out',
      },
    },
  },
  plugins: [],
}
