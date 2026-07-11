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
      <CardContent className="flex min-h-56 flex-col items-start justify-center gap-4">
        <div>
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="mt-2 max-w-lg text-sm leading-6 text-[var(--muted)]">{description}</p>
        </div>
        {action}
      </CardContent>
    </Card>
  )
}
