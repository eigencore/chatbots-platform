import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CreditCard, Wallet, TrendingUp, Percent } from 'lucide-react'
import { useAuth } from '../auth/auth-context'
import { fetchCredit } from './credit.api'
import { Card, CardContent, CardHeader } from '../../components/ui/card'
import { Badge } from '../../components/ui/badge'
import { Skeleton } from '../../components/ui/skeleton'
import { EmptyState } from '../../components/ui/empty-state'
import { formatCents } from '../../components/shared/money'
import { formatDate } from '../../components/shared/date'
import { cn } from '../../lib/utils'

const STATUS_STYLES: Record<string, string> = {
  active: 'border-[var(--success)] text-[var(--success)]',
  frozen: 'border-[var(--warning)] text-[var(--warning)]',
  closed: 'border-[var(--danger)] text-[var(--danger)]',
}

function utilizationColor(pct: number): string {
  if (pct >= 70) return 'bg-[var(--danger)]'
  if (pct >= 30) return 'bg-[var(--warning)]'
  return 'bg-[var(--success)]'
}

function utilizationLabel(pct: number): string {
  if (pct >= 70) return 'Alto'
  if (pct >= 30) return 'Moderado'
  return 'Saludable'
}

export function CreditPage() {
  const { user } = useAuth()

  const { data: credit, isLoading, isError } = useQuery({
    queryKey: ['credit', user?.id],
    queryFn: () => fetchCredit(user!.id),
    enabled: !!user,
  })

  useEffect(() => {
    if (!user) return
    window.Cheo?.('setContext', {
      userId: user.id,
      page: 'credit',
      pageData: credit
        ? {
            status: credit.status,
            utilizationPct: credit.utilizationPct,
            outstandingBalance: credit.outstandingBalance,
            availableCredit: credit.availableCredit,
          }
        : {},
    })
  }, [user, credit])

  if (isLoading) return <CreditSkeleton />

  if (isError || !credit) {
    return (
      <EmptyState
        title="No se pudo cargar tu crédito"
        description="Ocurrió un error al obtener la información de tu cuenta de crédito. Intenta de nuevo más tarde."
      />
    )
  }

  const outstandingPct = credit.creditLimit > 0
    ? (credit.outstandingBalance / credit.creditLimit) * 100
    : 0
  const availablePct = 100 - outstandingPct

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Wallet className="h-5 w-5 text-[var(--primary)]" />
        <h1 className="text-lg font-semibold">Crédito</h1>
      </div>

      {/* ── Available credit (hero) ──────────────────────────────────── */}
      <Card className="border-[var(--primary)]/30 bg-gradient-to-br from-[var(--primary-soft)] to-[var(--card)]">
        <CardContent className="space-y-4 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--muted)]">
              Crédito disponible
            </span>
            <Badge
              className={cn('uppercase', STATUS_STYLES[credit.status] ?? '')}
            >
              {credit.status}
            </Badge>
          </div>
          <div>
            <p className="text-3xl font-bold tracking-tight text-[var(--primary)]">
              {formatCents(credit.availableCredit)}
            </p>
            <p className="mt-1 text-xs text-[var(--muted)]">
              de {formatCents(credit.creditLimit)} de límite total
            </p>
          </div>

          {/* Outstanding vs available visual bar */}
          <div>
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-[var(--subtle)]">
              <div
                className="h-full bg-[var(--foreground)]/20"
                style={{ width: `${outstandingPct}%` }}
              />
              <div
                className="h-full bg-[var(--primary)]"
                style={{ width: `${availablePct}%` }}
              />
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--muted)]">
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full bg-[var(--foreground)]/20" />
                Saldo {formatCents(credit.outstandingBalance)}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full bg-[var(--primary)]" />
                Disponible {formatCents(credit.availableCredit)}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ── Utilization ──────────────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-medium">
              <TrendingUp className="h-3.5 w-3.5" />
              Uso de crédito
            </span>
            <span className="text-xs font-semibold">
              {credit.utilizationPct.toFixed(1)}%
            </span>
          </div>
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="h-4 w-full overflow-hidden rounded-full bg-[var(--subtle)]">
            <div
              className={cn(
                'h-full rounded-full transition-all',
                utilizationColor(credit.utilizationPct),
              )}
              style={{ width: `${Math.min(credit.utilizationPct, 100)}%` }}
            />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-[var(--muted)]">
              Nivel: {utilizationLabel(credit.utilizationPct)}
            </span>
            <div className="flex items-center gap-3 text-[10px] text-[var(--muted)]">
              <span>&lt;30%</span>
              <span>30–70%</span>
              <span>≥70%</span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ── Summary stats ────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3">
        <Card>
          <CardContent className="space-y-1">
            <div className="flex items-center gap-1.5 text-[var(--muted)]">
              <CreditCard className="h-3.5 w-3.5" />
              <span className="text-[11px] font-medium">Saldo pendiente</span>
            </div>
            <p className="text-lg font-semibold">
              {formatCents(credit.outstandingBalance)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-1">
            <div className="flex items-center gap-1.5 text-[var(--muted)]">
              <Percent className="h-3.5 w-3.5" />
              <span className="text-[11px] font-medium">Tasa de interés</span>
            </div>
            <p className="text-lg font-semibold">
              {credit.interestRate.toFixed(2)}%
              <span className="ml-1 text-xs font-normal text-[var(--muted)]">
                APR
              </span>
            </p>
          </CardContent>
        </Card>
      </div>

      <p className="px-1 text-[11px] text-[var(--muted)]">
        Última actualización: {formatDate(credit.updatedAt)}
      </p>
    </div>
  )
}

function CreditSkeleton() {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Skeleton className="h-5 w-5 rounded" />
        <Skeleton className="h-5 w-24" />
      </div>
      <Card>
        <CardContent className="space-y-4 p-4">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-9 w-40" />
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3 w-full rounded-full" />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <Skeleton className="h-4 w-32" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-4 w-full rounded-full" />
        </CardContent>
      </Card>
      <div className="grid grid-cols-2 gap-3">
        <Card>
          <CardContent>
            <Skeleton className="h-4 w-20" />
            <Skeleton className="mt-2 h-6 w-24" />
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <Skeleton className="h-4 w-20" />
            <Skeleton className="mt-2 h-6 w-24" />
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
