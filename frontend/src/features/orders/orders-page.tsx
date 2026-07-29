import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { ChevronRight, Package } from 'lucide-react'
import { useAuth } from '../auth/auth-context'
import {
  fetchOrders,
  orderStatusLabel,
  planLabel,
  type Order,
  type OrderStatus,
} from './orders.api'
import { Badge } from '../../components/ui/badge'
import { Card } from '../../components/ui/card'
import { Skeleton } from '../../components/ui/skeleton'
import { EmptyState } from '../../components/ui/empty-state'
import { formatCents } from '../../components/shared/money'
import { formatDate } from '../../components/shared/date'
import { cn } from '../../lib/utils'

// ── Status badge colors ─────────────────────────────────────────────
const ORDER_STATUS_COLORS: Record<OrderStatus, string> = {
  pending: 'border-[var(--warning)] text-[var(--warning)]',
  approved: 'border-[var(--accent)] text-[var(--accent)]',
  active: 'border-[var(--accent)] text-[var(--accent)]',
  completed: 'border-[var(--success)] text-[var(--success)]',
  defaulted: 'border-[var(--danger)] text-[var(--danger)]',
  cancelled: 'border-[var(--muted)] text-[var(--muted)]',
}

function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return (
    <Badge className={ORDER_STATUS_COLORS[status]}>
      {orderStatusLabel(status)}
    </Badge>
  )
}

// ── Filter tabs ─────────────────────────────────────────────────────
type FilterTab = 'all' | 'active' | 'completed' | 'cancelled'

const FILTERS: { label: string; value: FilterTab; status?: string }[] = [
  { label: 'Todas', value: 'all' },
  { label: 'Activas', value: 'active', status: 'active' },
  { label: 'Completadas', value: 'completed', status: 'completed' },
  { label: 'Canceladas', value: 'cancelled', status: 'cancelled' },
]

function statusFilterFor(tab: FilterTab): string | undefined {
  return FILTERS.find((f) => f.value === tab)?.status
}

// ── Order card ──────────────────────────────────────────────────────
function OrderCard({ order }: { order: Order }) {
  return (
    <Card className="px-3 py-2.5 transition-colors hover:border-[var(--border-strong)]">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold text-[var(--foreground)]">
            {order.merchantName}
          </p>
          <p className="mt-0.5 text-[10px] text-[var(--muted)]">
            {formatDate(order.createdAt)}
          </p>
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-[var(--muted)]" />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <Badge className="border-[var(--primary)] text-[var(--primary)]">
          {planLabel(order.plan)}
        </Badge>
        <OrderStatusBadge status={order.status} />
      </div>
      <div className="mt-2 flex items-center justify-between">
        <span className="text-[10px] text-[var(--muted)]">
          {order.items.length} {order.items.length === 1 ? 'artículo' : 'artículos'}
        </span>
        <span className="text-sm font-semibold text-[var(--foreground)]">
          {formatCents(order.totalAmount)}
        </span>
      </div>
    </Card>
  )
}

// ── Skeleton ────────────────────────────────────────────────────────
function OrderCardSkeleton() {
  return (
    <Card className="px-3 py-2.5">
      <div className="flex items-center justify-between">
        <div className="flex-1 space-y-1.5">
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-2.5 w-20" />
        </div>
        <Skeleton className="h-4 w-4 rounded-full" />
      </div>
      <div className="mt-2 flex gap-1.5">
        <Skeleton className="h-4 w-20 rounded-full" />
        <Skeleton className="h-4 w-16 rounded-full" />
      </div>
      <div className="mt-2 flex items-center justify-between">
        <Skeleton className="h-2.5 w-16" />
        <Skeleton className="h-4 w-16" />
      </div>
    </Card>
  )
}

// ── Page ────────────────────────────────────────────────────────────
export function OrdersPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [activeTab, setActiveTab] = useState<FilterTab>('all')

  // Widget context
  useEffect(() => {
    if (!user) return
    window.Cheo?.('setContext', { userId: user.id, page: 'orders', pageData: {} })
  }, [user])

  const status = statusFilterFor(activeTab)

  const { data, isLoading } = useQuery({
    queryKey: ['orders', user?.id, status],
    queryFn: () => fetchOrders(user!.id, status),
    enabled: !!user,
  })

  const orders = data?.data ?? []

  return (
    <div className="space-y-4">
      {/* Header */}
      <div>
        <h1 className="text-lg font-semibold text-[var(--foreground)]">Mis Compras</h1>
        <p className="mt-0.5 text-xs text-[var(--muted)]">
          Revisa tus compras y paga tus cuotas
        </p>
      </div>

      {/* Filter tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {FILTERS.map((filter) => {
          const active = activeTab === filter.value
          return (
            <button
              key={filter.value}
              onClick={() => setActiveTab(filter.value)}
              className={cn(
                'shrink-0 rounded-full border px-3 py-1 text-[11px] font-medium transition-colors',
                active
                  ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:bg-[var(--subtle)]',
              )}
            >
              {filter.label}
            </button>
          )
        })}
      </div>

      {/* Content */}
      {isLoading ? (
        <div className="space-y-2.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <OrderCardSkeleton key={i} />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <EmptyState
          title="Aún no tienes compras"
          description="Cuando realices tu primera compra con BNPL aparecerá aquí."
          action={
            <Package className="h-8 w-8 text-[var(--muted)]" />
          }
        />
      ) : (
        <div className="space-y-2.5">
          {orders.map((order) => (
            <button
              key={order.id}
              onClick={() => navigate({ to: '/orders/$orderId', params: { orderId: order.id } })}
              className="block w-full text-left"
            >
              <OrderCard order={order} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
