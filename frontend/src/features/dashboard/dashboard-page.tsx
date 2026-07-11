import { Bot, Database, Gauge, ShieldCheck } from 'lucide-react'
import { Card, CardContent } from '../../components/ui/card'
import { PageHeader } from '../shared/page-header'

const stats = [
  { color: 'text-[var(--accent)]', icon: Bot, label: 'Production agents', value: '12' },
  { color: 'text-[var(--warning)]', icon: Database, label: 'Indexed sources', value: '48' },
  { color: 'text-[var(--success)]', icon: Gauge, label: 'Containment', value: '83%' },
  { color: 'text-[var(--success)]', icon: ShieldCheck, label: 'Healthy checks', value: '99.2%' },
]

export function DashboardPage() {
  return (
    <div>
      <PageHeader
        description="A lightweight command center for building, testing and operating production AI systems."
        eyebrow="EigenCore"
        title="AI Platform"
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon
          return (
            <Card className="pixel-surface" key={stat.label}>
              <CardContent>
                <Icon className={`mb-5 h-5 w-5 ${stat.color}`} />
                <div className="text-3xl font-semibold tracking-[-0.04em]">{stat.value}</div>
                <div className="mt-1 text-sm text-[var(--muted)]">{stat.label}</div>
              </CardContent>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
