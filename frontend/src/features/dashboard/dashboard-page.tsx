import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowRight, CreditCard, ShoppingBag, Wallet, Trophy } from 'lucide-react'
import { useAuth } from '../auth/auth-context'
import {
  fetchDashboardData,
  type CreditAccount,
  type Membership,
  type Order,
  type OrderStatus,
  type Tier,
} from './dashboard.api'
import { Card, CardContent, CardHeader } from '../../components/ui/card'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Skeleton } from '../../components/ui/skeleton'
import { EmptyState } from '../../components/ui/empty-state'
import { formatCents, formatCentsShort } from '../../components/shared/money'
import { formatDate } from '../../components/shared/date'
import { cn } from '../../lib/utils'

// ── Helpers ───────────────────────────────────────────────────────────

function utilizationColor(pct: number): string {
  if (pct >= 70) return 'bg-[var(--danger)]'
  if (pct >= 30) return 'bg-[var(--warning)]'
  return 'bg-[var(--success)]'
}

function utilizationTextColor(pct: number): string {
  if (pct >= 70) return 'text-[var(--danger)]'
  if (pct >= 30) return 'text-[var(--warning)]'
  return 'text-[var(--success)]'
}

const tierBadgeClass: Record<Tier, string> = {
  bronze: 'border-[#cd7f32] text-[#cd7f32]',
  silver: 'border-[#c0c0c0] text-[#c0c0c0]',
  gold: 'border-[#ffd700] text-[#ffd700]',
  platinum: 'border-[#e5e4e2] text-[#e5e4e2]',
}

const tierBarClass: Record<Tier, string> = {
  bronze: 'bg-[#cd7f32]',
  silver: 'bg-[#c0c0c0]',
  gold: 'bg-[#ffd700]',
  platinum: 'bg-[#e5e4e2]',
}

const orderStatusBadgeClass: Record<OrderStatus, string> = {
  active: 'border-[var(--accent)] text-[var(--accent)]',
  approved: 'border-[var(--accent)] text-[var(--accent)]',
  completed: 'border-[var(--success)] text-[var(--success)]',
  pending: 'border-[var(--warning)] text-[var(--warning)]',
  defaulted: 'border-[var(--danger)] text-[var(--danger)]',
  cancelled: 'border-[var(--danger)] text-[var(--danger)]',
}

// ── Credit Card ───────────────────────────────────────────────────────

function CreditSection({ credit }: { credit: CreditAccount }) {
  const pct = Math.min(100, Math.round(credit.utilizationPct))
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div className="flex items-center gap-2">
          <CreditCard className="size-4 text-[var(--muted)]" />
          <h2 className="text-sm font-semibold">Credit Account</h2>
        </div>
        <Badge className={cn('capitalize', credit.status === 'active'
          ? 'border-[var(--success)] text-[var(--success)]'
          : 'border-[var(--warning)] text-[var(--warning)]')}>
          {credit.status}
        </Badge>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {/* Available credit — hero number */}
        <div>
          <p className="text-xs text-[var(--muted)]">Available Credit</p>
          <p className="text-3xl font-bold tracking-tight text-[var(--foreground)]">
            {formatCents(credit.availableCredit)}
          </p>
        </div>

        {/* Limit & balance */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="text-xs text-[var(--muted)]">Credit Limit</p>
            <p className="text-sm font-semibold">{formatCents(credit.creditLimit)}</p>
          </div>
          <div>
            <p className="text-xs text-[var(--muted)]">Outstanding</p>
            <p className="text-sm font-semibold">{formatCents(credit.outstandingBalance)}</p>
          </div>
        </div>

        {/* Utilization bar */}
        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs text-[var(--muted)]">Utilization</span>
            <span className={cn('text-xs font-semibold', utilizationTextColor(credit.utilizationPct))}>
              {pct}%
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--primary-soft)]">
            <div
              className={cn('h-full rounded-full transition-all', utilizationColor(credit.utilizationPct))}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        <p className="text-xs text-[var(--muted)]">
          APR {credit.interestRate.toFixed(1)}%
        </p>
      </CardContent>
    </Card>
  )
}

// ── Membership Card ───────────────────────────────────────────────────

function MembershipSection({ membership }: { membership: Membership }) {
  const pct = Math.min(100, Math.round(membership.tierProgress.pct))
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div className="flex items-center gap-2">
          <Trophy className="size-4 text-[var(--muted)]" />
          <h2 className="text-sm font-semibold">Membership</h2>
        </div>
        <Badge className={cn('capitalize', tierBadgeClass[membership.tier])}>
          {membership.tier}
        </Badge>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {/* Points balance */}
        <div>
          <p className="text-xs text-[var(--muted)]">Points Balance</p>
          <p className="text-3xl font-bold tracking-tight text-[var(--foreground)]">
            {membership.pointsBalance.toLocaleString()}
          </p>
        </div>

        {/* Total spent */}
        <div>
          <p className="text-xs text-[var(--muted)]">Total Spent</p>
          <p className="text-sm font-semibold">{formatCentsShort(membership.totalSpent)}</p>
        </div>

        {/* Tier progress */}
        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs text-[var(--muted)]">Tier Progress</span>
            <span className="text-xs font-semibold text-[var(--foreground)]">
              {membership.tierProgress.current.toLocaleString()} / {membership.tierProgress.needed.toLocaleString()}
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--primary-soft)]">
            <div
              className={cn('h-full rounded-full transition-all', tierBarClass[membership.tier])}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        <p className="text-xs text-[var(--muted)]">
          Member since {formatDate(membership.joinedAt)}
        </p>
      </CardContent>
    </Card>
  )
}

// ── Recent Orders ─────────────────────────────────────────────────────

function RecentOrdersSection({ orders }: { orders: Order[] }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div className="flex items-center gap-2">
          <ShoppingBag className="size-4 text-[var(--muted)]" />
          <h2 className="text-sm font-semibold">Recent Orders</h2>
        </div>
        <Link to="/orders">
          <Button variant="ghost" size="sm">
            View all
            <ArrowRight className="size-3" />
          </Button>
        </Link>
      </CardHeader>
      <CardContent className="flex flex-col gap-1">
        {orders.length === 0 ? (
          <p className="py-6 text-center text-xs text-[var(--muted)]">No orders yet</p>
        ) : (
          orders.map((order) => (
            <Link
              key={order.id}
              to="/orders/$orderId"
              params={{ orderId: order.id }}
              className="flex items-center justify-between gap-3 rounded-[var(--radius)] px-2 py-2.5 transition-colors hover:bg-[var(--primary-soft)]"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{order.merchantName}</p>
                <p className="text-xs text-[var(--muted)]">{formatDate(order.createdAt)}</p>
              </div>
              <div className="flex flex-col items-end gap-1">
                <span className="text-sm font-semibold">{formatCents(order.totalAmount)}</span>
                <Badge className={cn('capitalize', orderStatusBadgeClass[order.status])}>
                  {order.status}
                </Badge>
              </div>
            </Link>
          ))
        )}
      </CardContent>
    </Card>
  )
}

// ── Skeleton ──────────────────────────────────────────────────────────

function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card>
          <CardHeader><Skeleton className="h-4 w-32" /></CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Skeleton className="h-9 w-40" />
            <div className="grid grid-cols-2 gap-3">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
            <Skeleton className="h-2 w-full" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader><Skeleton className="h-4 w-28" /></CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Skeleton className="h-9 w-32" />
            <Skeleton className="h-6 w-24" />
            <Skeleton className="h-2 w-full" />
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader><Skeleton className="h-4 w-32" /></CardHeader>
        <CardContent className="flex flex-col gap-1">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="flex items-center justify-between py-2.5">
              <div className="flex flex-col gap-1">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-20" />
              </div>
              <Skeleton className="h-5 w-16" />
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}

// ── Main Page ─────────────────────────────────────────────────────────

export function DashboardPage() {
  const { user } = useAuth()

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['dashboard', user?.id],
    queryFn: () => fetchDashboardData(user!.id),
    enabled: !!user,
  })

  useEffect(() => {
    if (!user) return
    window.Cheo?.('setContext', {
      userId: user.id,
      page: 'dashboard',
      pageData: {},
    })
  }, [user])

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-4">
      {/* Page title */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold tracking-tight">
            {user ? `Welcome back, ${user.firstName}` : 'Dashboard'}
          </h1>
          <p className="text-xs text-[var(--muted)]">Your account at a glance</p>
        </div>
      </div>

      {/* Loading */}
      {isLoading && <DashboardSkeleton />}

      {/* Error */}
      {isError && (
        <EmptyState
          title="Could not load dashboard"
          description={error instanceof Error ? error.message : 'Something went wrong. Please try again.'}
        />
      )}

      {/* Data */}
      {data && (
        <>
          {/* Credit + Membership — side by side on desktop */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <CreditSection credit={data.credit} />
            <MembershipSection membership={data.membership} />
          </div>

          {/* Recent orders */}
          <RecentOrdersSection orders={data.orders.data} />

          {/* Quick actions */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Link to="/orders">
              <Button variant="primary" className="w-full">
                <ShoppingBag className="size-4" />
                Ver todas mis compras
              </Button>
            </Link>
            <Link to="/payments">
              <Button variant="secondary" className="w-full">
                <Wallet className="size-4" />
                Ver mis pagos
              </Button>
            </Link>
          </div>
        </>
      )}
    </div>
  )
}
