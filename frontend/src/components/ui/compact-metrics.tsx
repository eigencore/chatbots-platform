import type { ReactNode } from 'react'

type CompactMetric = {
  label: string
  tone?: string
  value: ReactNode
}

export function CompactMetrics({ items }: { items: CompactMetric[] }) {
  const visibleItems = items.filter((item) => item.value !== null && item.value !== undefined && item.value !== '')

  if (visibleItems.length === 0) {
    return null
  }

  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--border)] pb-2 text-xs">
      {visibleItems.map((item) => (
        <div className="flex items-baseline gap-1.5" key={item.label}>
          <span className={`font-semibold ${item.tone ?? 'text-[var(--foreground)]'}`}>{item.value}</span>
          <span className="text-[var(--muted)]">{item.label}</span>
        </div>
      ))}
    </div>
  )
}
