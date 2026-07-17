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
    <div className="mb-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      {visibleItems.map((item) => (
        <div className="flex min-h-16 items-center justify-between rounded-[calc(var(--radius)+2px)] border border-[var(--border)] bg-[var(--card)] px-3 py-2 shadow-[0_1px_2px_rgb(0_0_0_/_2%)]" key={item.label}>
          <div>
            <div className="text-[10px] text-[var(--muted)]">{item.label}</div>
            <div className={`mt-0.5 text-xl font-medium tracking-[-0.03em] ${item.tone ?? 'text-[var(--foreground)]'}`}>{item.value}</div>
          </div>
          <svg aria-hidden="true" className={`h-7 w-14 opacity-80 ${item.tone ?? 'text-[var(--muted)]'}`} viewBox="0 0 56 28">
            <path d="M1 23.5h54" fill="none" stroke="currentColor" strokeOpacity=".12" />
            <path d="M1 21 11 20 20 14 30 15 40 8 55 7" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.25" />
            <circle cx="55" cy="7" fill="currentColor" r="1.75" />
          </svg>
        </div>
      ))}
    </div>
  )
}
