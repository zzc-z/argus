'use client'

import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

/**
 * shadcn-new-york Button.
 *
 * 配色走**改版设计 token**（globals.css 的设计变量段，--color-* 映射）：
 * 主按钮是石墨底白字（--btn-primary-bg / --btn-primary-text），
 * 不是 Material 的紫。设计稿的按钮规格：胶囊圆角、13–13.5px、字重 500。
 *
 * - default   → bg-btn-primary text-btn-primary-text（石墨底白字）
 * - secondary → bg-muted text-body（安静填充）
 * - outline   → border + bg-transparent
 * - ghost     → transparent + hover bg
 * - link      → underline + evidence color
 * - destructive → 琥珀（存疑 / 需要处理，不表示「删掉」）
 *
 * 圆角用 --radius-pill（999px）而不是 rounded-md —— 设计稿里所有按钮
 * 都是胶囊形。旧页面里用这个组件的地方观感会跟着变，这是改版的一部分。
 */
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-pill text-fs-ui font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-evidence focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_span.material-symbols-outlined]:pointer-events-none',
  {
    variants: {
      variant: {
        default: 'bg-btn-primary text-btn-primary-text hover:bg-btn-primary/90',
        secondary: 'bg-glass border-hairline text-body hover:bg-selected',
        outline: 'border border-divider bg-transparent text-body hover:bg-muted',
        ghost: 'bg-transparent text-body hover:bg-muted',
        link: 'bg-transparent text-evidence underline-offset-4 hover:underline',
        destructive: 'bg-caution-bg text-caution hover:bg-caution-bg/80',
      },
      size: {
        default: 'h-9 px-4',
        sm: 'h-8 px-3 text-fs-caption',
        lg: 'h-10 px-6 text-fs-body',
        icon: 'h-9 w-9',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button'
    return (
      <Comp className={cn(buttonVariants({ variant, size }), className)} ref={ref} {...props} />
    )
  },
)
Button.displayName = 'Button'

export { Button, buttonVariants }
