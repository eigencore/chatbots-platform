import { Badge } from './badge'

type StatusBadgeProps = {
  status: 'active' | 'draft' | 'paused'
}

const statusClassName: Record<StatusBadgeProps['status'], string> = {
  active: 'border-[var(--success)] text-[var(--success)]',
  draft: 'border-[var(--warning)] text-[var(--warning)]',
  paused: 'border-[var(--danger)] text-[var(--danger)]',
}

export function StatusBadge({ status }: StatusBadgeProps) {
  return <Badge className={statusClassName[status]}>{status}</Badge>
}
