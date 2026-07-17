import type { TextareaHTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        'min-h-20 w-full resize-y rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] px-2.5 py-2 text-xs text-[var(--foreground)] shadow-[inset_0_1px_1px_rgb(0_0_0_/_2%)] outline-none transition-[border-color,box-shadow] placeholder:text-[var(--muted-foreground)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--ring)]/15',
        className,
      )}
      {...props}
    />
  )
}
