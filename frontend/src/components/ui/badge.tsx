import type { HTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

export function Badge({ children, className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn(
        'badge-charm inline-flex items-center rounded-full border px-1.5 py-px text-[10px] font-medium leading-4 text-[var(--accent)]',
        className,
      )}
      {...props}
    >
      {children}
    </span>
  )
}
