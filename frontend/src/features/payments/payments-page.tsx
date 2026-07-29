import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { CalendarClock, CheckCircle2, CreditCard, Receipt } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Card, CardContent } from '../../components/ui/card'
import { Badge } from '../../components/ui/badge'
import { Skeleton } from '../../components/ui/skeleton'
import { EmptyState } from '../../components/ui/empty-state'
import { formatCents, formatCentsShort } from '../../components/shared/money'
import { formatDate, formatRelative } from '../../components/shared/date'
import { useAuth } from '../auth/auth-context'
import {
  fetchUpcomingInstallments,
  fetchTransactions,
  payInstallment,
  type UpcomingInstallment,
  type Transaction,
  type InstallmentStatus,
} from './payments.api'

// ── Status badge helpers ────────────────────────────────────────────

const installmentStatusStyles: Record<InstallmentStatus, string> = {
  upcoming: 'border-[var(--muted)] text-[var(--muted)]',
  due: 'border-[var(--warning)] text-[var(--warning)]',
  overdue: 'border-[var(--danger)] text-[var(--danger)]',
  paid: 'border-[var(--success)] text-[var(--success)]',
  failed: 'border-[var(--danger)] text-[var(--danger)]',
}

function InstallmentStatusBadge({ status }: { status: InstallmentStatus }) {
  const labelMap: Record<InstallmentStatus, string> = {
    upcoming: 'Próxima',
    due: 'Por vencer',
    overdue: 'Vencida',
    paid: 'Pagada',
    failed: 'Fallida',
  }
  return (
    <Badge className={installmentStatusStyles[status]}>
      {labelMap[status]}
    </Badge>
  )
}

// ── Section: Próximos pagos ─────────────────────────────────────────

function UpcomingInstallmentsSection({ userId }: { userId: string }) {
  const queryClient = useQueryClient()
  const [payingId, setPayingId] = useState<string | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['payments', 'upcoming', userId],
    queryFn: () => fetchUpcomingInstallments(userId),
  })

  const payMutation = useMutation({
    mutationFn: (installmentId: string) => payInstallment(installmentId),
    onMutate: (installmentId) => setPayingId(installmentId),
    onSuccess: () => {
      toast.success('Pago realizado', {
        description: `Cuota pagada correctamente`,
      })
      queryClient.invalidateQueries({ queryKey: ['payments', 'upcoming', userId] })
      queryClient.invalidateQueries({ queryKey: ['payments', 'transactions', userId] })
      setPayingId(null)
    },
    onError: (error: Error) => {
      toast.error('Error al procesar el pago', {
        description: error.message,
      })
      setPayingId(null)
    },
  })

  const installments = data ?? []

  if (isLoading) {
    return (
      <section className="space-y-3">
        <SectionTitle icon={<CalendarClock className="h-4 w-4" />} title="Próximos pagos" />
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
      </section>
    )
  }

  if (installments.length === 0) {
    return (
      <section className="space-y-3">
        <SectionTitle icon={<CalendarClock className="h-4 w-4" />} title="Próximos pagos" />
        <EmptyState
          title="No tienes pagos pendientes"
          description="Cuando tengas cuotas próximas a vencer, aparecerán aquí para que las gestiones."
        />
      </section>
    )
  }

  // Summary: total outstanding
  const totalDue = installments
    .filter((i) => i.status === 'due' || i.status === 'overdue')
    .reduce((sum, i) => sum + i.amountDue, 0)

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <SectionTitle icon={<CalendarClock className="h-4 w-4" />} title="Próximos pagos" />
        {totalDue > 0 && (
          <span className="text-xs text-[var(--muted)]">
            Total por pagar:{' '}
            <span className="font-semibold text-[var(--danger)]">{formatCents(totalDue)}</span>
          </span>
        )}
      </div>

      <div className="space-y-2">
        {installments.map((inst) => (
          <UpcomingInstallmentCard
            key={inst.id}
            installment={inst}
            isPaying={payingId === inst.id}
            canPay={inst.status === 'due' || inst.status === 'overdue'}
            onPay={() => payMutation.mutate(inst.id)}
          />
        ))}
      </div>
    </section>
  )
}

function UpcomingInstallmentCard({
  installment,
  isPaying,
  canPay,
  onPay,
}: {
  installment: UpcomingInstallment
  isPaying: boolean
  canPay: boolean
  onPay: () => void
}) {
  return (
    <Card>
      <CardContent className="flex items-center justify-between gap-3 p-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2">
            <InstallmentStatusBadge status={installment.status} />
            <span className="text-xs text-[var(--muted)]">
              Cuota {installment.number}
            </span>
          </div>
          <div className="truncate text-sm font-medium">
            {installment.merchantName}
          </div>
          <div className="flex items-center gap-1 text-xs text-[var(--muted)]">
            <CalendarClock className="h-3 w-3" />
            <span>{formatDate(installment.dueDate)}</span>
            <span className="text-[var(--muted-foreground)]">
              · {formatRelative(installment.dueDate)}
            </span>
          </div>
        </div>

        <div className="flex flex-col items-end gap-2">
          <span className="text-base font-semibold tabular-nums">
            {formatCents(installment.amountDue)}
          </span>
          {canPay && (
            <Button
              variant="primary"
              size="sm"
              disabled={isPaying}
              onClick={onPay}
            >
              {isPaying ? 'Procesando…' : 'Pagar'}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

// ── Section: Historial de pagos ─────────────────────────────────────

function TransactionHistorySection({ userId }: { userId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ['payments', 'transactions', userId],
    queryFn: () => fetchTransactions(userId),
  })

  const transactions = data ?? []

  if (isLoading) {
    return (
      <section className="space-y-3">
        <SectionTitle icon={<Receipt className="h-4 w-4" />} title="Historial de pagos" />
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      </section>
    )
  }

  if (transactions.length === 0) {
    return (
      <section className="space-y-3">
        <SectionTitle icon={<Receipt className="h-4 w-4" />} title="Historial de pagos" />
        <EmptyState
          title="Sin historial de pagos"
          description="Tus pagos realizados aparecerán aquí una vez que comiences a pagar tus cuotas."
        />
      </section>
    )
  }

  return (
    <section className="space-y-3">
      <SectionTitle icon={<Receipt className="h-4 w-4" />} title="Historial de pagos" />
      <Card>
        <div className="divide-y divide-[var(--border)]">
          {transactions.map((txn) => (
            <TransactionRow key={txn.id} txn={txn} />
          ))}
        </div>
      </Card>
    </section>
  )
}

function TransactionRow({ txn }: { txn: Transaction }) {
  const isCredit = txn.direction === 'credit'
  // Money leaving the user = debit (negative display)
  // Money coming back to user = credit (positive display)
  const sign = isCredit ? '+' : '−'
  const amountClass = isCredit
    ? 'text-[var(--success)]'
    : 'text-[var(--foreground)]'

  return (
    <div className="flex items-center justify-between gap-3 p-3">
      <div className="flex min-w-0 items-start gap-2.5">
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)]">
          {isCredit ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-[var(--success)]" />
          ) : (
            <CreditCard className="h-3.5 w-3.5 text-[var(--muted)]" />
          )}
        </div>
        <div className="min-w-0">
          <div className="truncate text-xs font-medium">{txn.description}</div>
          <div className="text-[11px] text-[var(--muted)]">
            {formatDate(txn.createdAt)}
          </div>
        </div>
      </div>
      <span className={`shrink-0 text-sm font-semibold tabular-nums ${amountClass}`}>
        {sign}
        {formatCentsShort(txn.amount)}
      </span>
    </div>
  )
}

// ── Shared ──────────────────────────────────────────────────────────

function SectionTitle({ icon, title }: { icon: React.ReactNode; title: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[var(--muted)]">{icon}</span>
      <h2 className="text-sm font-semibold">{title}</h2>
    </div>
  )
}

// ── Page ────────────────────────────────────────────────────────────

export function PaymentsPage() {
  const { user } = useAuth()

  useEffect(() => {
    if (!user) return
    window.Cheo?.('setContext', {
      userId: user.id,
      page: 'payments',
      pageData: {},
    })
  }, [user])

  if (!user) return null

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 p-4 pb-12">
      {/* Header */}
      <div>
        <h1 className="text-lg font-bold">Pagos</h1>
        <p className="mt-0.5 text-xs text-[var(--muted)]">
          Gestiona tus cuotas y revisa tu historial de pagos.
        </p>
      </div>

      {/* Upcoming installments */}
      <UpcomingInstallmentsSection userId={user.id} />

      {/* Transaction history */}
      <TransactionHistorySection userId={user.id} />
    </div>
  )
}
