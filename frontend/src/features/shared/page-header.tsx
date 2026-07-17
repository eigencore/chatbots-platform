import type { ReactNode } from 'react'

type PageHeaderProps = {
  actions?: ReactNode
  description: string
  eyebrow: string
  title: string
}

export function PageHeader({ actions, description, eyebrow, title }: PageHeaderProps) {
  return (
    <div className="mb-3 flex flex-col justify-between gap-2 border-b border-[var(--border)] pb-3 sm:flex-row sm:items-center">
      <div>
        <div className="text-[10px] font-medium text-[var(--accent)]">{eyebrow}</div>
        <h1 className="mt-0.5 text-base font-semibold tracking-[-0.02em] text-[var(--foreground)]">{title}</h1>
        <p className="mt-0.5 max-w-2xl text-[11px] leading-4 text-[var(--muted)]">{description}</p>
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  )
}
