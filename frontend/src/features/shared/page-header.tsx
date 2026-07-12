import type { ReactNode } from 'react'

type PageHeaderProps = {
  actions?: ReactNode
  description: string
  eyebrow: string
  title: string
}

export function PageHeader({ actions, description, eyebrow, title }: PageHeaderProps) {
  return (
    <div className="mb-3 flex flex-col justify-between gap-3 border-b border-[var(--border)] pb-3 sm:flex-row sm:items-end">
      <div>
        <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)]">{eyebrow}</div>
        <h1 className="mt-1 text-2xl font-semibold tracking-[-0.04em] text-[var(--foreground)] sm:text-3xl">{title}</h1>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-[var(--muted)]">{description}</p>
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  )
}
