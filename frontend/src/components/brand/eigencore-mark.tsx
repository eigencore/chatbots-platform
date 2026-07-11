import { cn } from '../../lib/utils'

type EigenCoreMarkProps = {
  className?: string
  showWordmark?: boolean
}

export function EigenCoreMark({ className, showWordmark = false }: EigenCoreMarkProps) {
  return (
    <div className={cn('flex items-center gap-3', className)}>
      <svg aria-label="EigenCore" className="h-8 w-8 shrink-0" viewBox="0 0 32 32" role="img">
        <rect width="32" height="32" fill="var(--background)" />
        <rect x="4" y="4" width="6" height="6" fill="#34527D" />
        <rect x="12" y="4" width="6" height="6" fill="#34527D" />
        <rect x="20" y="4" width="6" height="6" fill="#8FABD4" />
        <rect x="4" y="12" width="6" height="6" fill="#34527D" />
        <rect x="12" y="12" width="6" height="6" fill="#4A70A9" />
        <rect x="20" y="12" width="6" height="6" fill="#34527D" />
        <rect x="4" y="20" width="6" height="6" fill="#8FABD4" />
        <rect x="12" y="20" width="6" height="6" fill="#34527D" />
        <rect x="20" y="20" width="6" height="6" fill="#4A70A9" />
      </svg>
      {showWordmark ? (
        <div className="leading-none">
          <div className="text-sm font-semibold tracking-[-0.02em] text-[var(--foreground)]">EigenCore</div>
          <div className="mt-1 font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--muted)]">AI Platform</div>
        </div>
      ) : null}
    </div>
  )
}
