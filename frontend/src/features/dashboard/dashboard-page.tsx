import { CompactMetrics } from '../../components/ui/compact-metrics'
import { PageHeader } from '../shared/page-header'

const stats = [
  { label: 'production agents', tone: 'text-[var(--accent)]', value: '12' },
  { label: 'indexed sources', tone: 'text-[var(--warning)]', value: '48' },
  { label: 'containment', tone: 'text-[var(--success)]', value: '83%' },
  { label: 'healthy checks', tone: 'text-[var(--success)]', value: '99.2%' },
]

export function DashboardPage() {
  return (
    <div>
      <PageHeader
        description="A lightweight command center for building, testing and operating production AI systems."
        eyebrow="EigenCore"
        title="AI Platform"
      />
      <CompactMetrics items={stats} />
    </div>
  )
}
