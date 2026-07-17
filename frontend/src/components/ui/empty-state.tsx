import type { ReactNode } from 'react'
import { Card, CardContent } from './card'

type EmptyStateProps = {
  action?: ReactNode
  description: string
  title: string
}

export function EmptyState({ action, description, title }: EmptyStateProps) {
  return (
    <Card className="pixel-surface">
      <CardContent className="flex min-h-40 flex-col items-start justify-center gap-3">
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="mt-1 max-w-lg text-xs leading-5 text-[var(--muted)]">{description}</p>
        </div>
        {action}
      </CardContent>
    </Card>
  )
}
