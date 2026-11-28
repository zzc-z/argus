import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

/**
 * shadcn Badge。配色走改版设计 token。
 *
 * 设计稿的规矩：**绿色表示可用 / 已核对 / 可引用，琥珀表示存疑 / 需要处理**。
 * 所以 success 用证据绿（--green-tint 底 + --green-text 字），
 * warning 用琥珀（--amber-bg 底 + --amber-text 字）。
 */
const badgeVariants = cva(
  'inline-flex items-center rounded-pill border px-2.5 py-0.5 text-fs-caption font-medium transition-colors focus:outline-hidden focus:ring-2 focus:ring-evidence focus:ring-offset-2',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-evidence-tint text-evidence-text hover:bg-evidence-tint/80',
        secondary: 'border-transparent bg-muted text-body-secondary hover:bg-selected',
        outline: 'border-hairline text-body-secondary',
        success: 'border-transparent bg-evidence-tint text-evidence-text',
        warning: 'border-transparent bg-caution-bg text-caution',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />
}

export { Badge, badgeVariants }
