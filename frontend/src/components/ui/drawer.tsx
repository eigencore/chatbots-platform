import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { Button } from './button'

type DrawerProps = {
  children: ReactNode
  onClose: () => void
  open: boolean
  size?: 'default' | 'workspace'
  title: string
}

export function Drawer({ children, onClose, open, size = 'default', title }: DrawerProps) {
  if (!open) {
    return null
  }

  const isWorkspace = size === 'workspace'

  return (
    <div className="fixed inset-0 z-50">
      <button
        aria-label="Close drawer overlay"
        className="absolute inset-0 bg-black/35 backdrop-blur-[1px]"
        onClick={onClose}
        type="button"
      />
      <aside
        className={cn(
          'absolute flex flex-col bg-[var(--card)] shadow-[0_12px_40px_rgb(0_0_0_/_16%)]',
          isWorkspace
            ? 'inset-x-3 inset-y-2 rounded-[var(--radius)] border border-[var(--border)] sm:inset-x-4 sm:inset-y-3 lg:left-[19rem]'
            : 'inset-y-0 right-0 w-full max-w-3xl border-l border-[var(--border)] sm:w-[720px]',
        )}
      >
        <div className={cn('flex items-center justify-between border-b border-[var(--border)] px-4', isWorkspace ? 'h-12' : 'h-12')}>
          <h2 className="text-sm font-semibold tracking-[-0.02em]">{title}</h2>
          <Button aria-label="Close drawer" onClick={onClose} size="sm" variant="ghost">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className={cn('overflow-y-auto p-3', isWorkspace ? 'sm:p-4' : null)}>{children}</div>
      </aside>
    </div>
  )
}
