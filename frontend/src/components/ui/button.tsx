import { cva, type VariantProps } from 'class-variance-authority'
import type { ButtonHTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 rounded-[var(--radius)] border px-2.5 py-1 text-xs font-medium shadow-[0_1px_1px_rgb(0_0_0_/_4%)] transition-[background-color,border-color,color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]/25 disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        primary: 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)] hover:border-[var(--deep)] hover:bg-[var(--deep)]',
        secondary: 'border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:border-[var(--border-strong)] hover:bg-[var(--subtle)]',
        ghost: 'border-transparent bg-transparent text-[var(--muted)] shadow-none hover:bg-[var(--primary-soft)] hover:text-[var(--foreground)]',
      },
      size: {
        sm: 'h-7 px-2 text-[11px]',
        md: 'h-8',
      },
    },
    defaultVariants: {
      size: 'md',
      variant: 'secondary',
    },
  },
)

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants>

export function Button({ className, size, variant, ...props }: ButtonProps) {
  return <button className={cn(buttonVariants({ className, size, variant }))} {...props} />
}
