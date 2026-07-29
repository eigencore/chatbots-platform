import { useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useParams, useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'
import {
  ArrowLeft,
  Clock,
  Truck,
  Package,
  MapPin,
} from 'lucide-react'
import { useAuth } from '../auth/auth-context'
import {
  fetchOrder,
  fetchOrderInstallments,
  fetchOrderShipment,
  payInstallment,
  orderStatusLabel,
  installmentStatusLabel,
  shipmentStatusLabel,
  planLabel,
  type Installment,
  type InstallmentStatus,
  type ShipmentStatus,
  type OrderStatus,
} from './orders.api'
import { Badge } from '../../components/ui/badge'
import { Card, CardContent } from '../../components/ui/card'
import { Button } from '../../components/ui/button'
import { Skeleton } from '../../components/ui/skeleton'
import { formatCents } from '../../components/shared/money'
import { formatDate, formatDateTime, formatRelative } from '../../components/shared/date'

// ── Status badge colors ─────────────────────────────────────────────
const ORDER_STATUS_COLORS: Record<OrderStatus, string> = {
  pending: 'border-[var(--warning)] text-[var(--warning)]',
  approved: 'border-[var(--accent)] text-[var(--accent)]',
  active: 'border-[var(--accent)] text-[var(--accent)]',
  completed: 'border-[var(--success)] text-[var(--success)]',
  defaulted: 'border-[var(--danger)] text-[var(--danger)]',
  cancelled: 'border-[var(--muted)] text-[var(--muted)]',
}

const INSTALLMENT_STATUS_COLORS: Record<InstallmentStatus, string> = {
  paid: 'border-[var(--success)] text-[var(--success)]',
  due: 'border-[var(--warning)] text-[var(--warning)]',
  overdue: 'border-[var(--danger)] text-[var(--danger)]',
  upcoming: 'border-[var(--muted)] text-[var(--muted)]',
  failed: 'border-[var(--danger)] text-[var(--danger)]',
}

const SHIPMENT_STATUS_COLORS: Record<ShipmentStatus, string> = {
  delivered: 'border-[var(--success)] text-[var(--success)]',
  in_transit: 'border-[var(--accent)] text-[var(--accent)]',
  out_for_delivery: 'border-[var(--accent)] text-[var(--accent)]',
  preparing: 'border-[var(--warning)] text-[var(--warning)]',
  shipped: 'border-[var(--accent)] text-[var(--accent)]',
  returned: 'border-[var(--danger)] text-[var(--danger)]',
  failed: 'border-[var(--danger)] text-[var(--danger)]',
}

function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return (
    <Badge className={ORDER_STATUS_COLORS[status]}>
      {orderStatusLabel(status)}
    </Badge>
  )
}

function InstallmentStatusBadge({ status }: { status: InstallmentStatus }) {
  return (
    <Badge className={INSTALLMENT_STATUS_COLORS[status]}>
      {installmentStatusLabel(status)}
    </Badge>
  )
}

function ShipmentStatusBadge({ status }: { status: ShipmentStatus }) {
  return (
    <Badge className={SHIPMENT_STATUS_COLORS[status]}>
      {shipmentStatusLabel(status)}
    </Badge>
  )
}

// ── Section title ───────────────────────────────────────────────────
function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
      {children}
    </h2>
  )
}

// ── Summary row ─────────────────────────────────────────────────────
function SummaryRow({
  label,
  value,
  bold = false,
}: {
  label: string
  value: string
  bold?: boolean
}) {
  return (
    <div className="flex items-center justify-between py-1">
      <span className={bold ? 'text-xs font-semibold text-[var(--foreground)]' : 'text-xs text-[var(--muted)]'}>
        {label}
      </span>
      <span className={bold ? 'text-xs font-semibold text-[var(--foreground)]' : 'text-xs text-[var(--foreground)]'}>
        {value}
      </span>
    </div>
  )
}

// ── Installment row ─────────────────────────────────────────────────
function InstallmentRow({
  installment,
  onPay,
  isPaying,
}: {
  installment: Installment
  onPay: () => void
  isPaying: boolean
}) {
  const canPay = installment.status === 'due' || installment.status === 'overdue'
  return (
    <div className="flex items-center justify-between gap-2 py-2.5 last:border-0">
      <div className="flex items-center gap-2.5">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--subtle)] text-[10px] font-semibold text-[var(--muted)]">
          {installment.number}
        </div>
        <div>
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-[var(--foreground)]">
              {formatCents(installment.amountDue)}
            </span>
            <InstallmentStatusBadge status={installment.status} />
          </div>
          <p className="mt-0.5 text-[10px] text-[var(--muted)]">
            {installment.status === 'paid' && installment.paidDate
              ? `Pagada ${formatDate(installment.paidDate)}`
              : `Vence ${formatDate(installment.dueDate)}`}
            {' '}
            <span className="text-[var(--muted)]">({formatRelative(installment.status === 'paid' ? installment.paidDate : installment.dueDate)})</span>
          </p>
        </div>
      </div>
      {canPay && (
        <Button
          variant="primary"
          size="sm"
          onClick={onPay}
          disabled={isPaying}
        >
          {isPaying ? '...' : 'Pagar'}
        </Button>
      )}
    </div>
  )
}

// ── Shipment timeline event ─────────────────────────────────────────
function ShipmentEventItem({
  event,
  isLast,
}: {
  event: { status: string; description: string; location: string; timestamp: string }
  isLast: boolean
}) {
  return (
    <div className="flex gap-2.5">
      <div className="flex flex-col items-center">
        <div className="h-2 w-2 rounded-full bg-[var(--accent)]" />
        {!isLast && <div className="w-px flex-1 bg-[var(--border)]" />}
      </div>
      <div className={isLast ? 'pb-0' : 'pb-3'}>
        <p className="text-[11px] font-medium text-[var(--foreground)]">
          {event.description}
        </p>
        <p className="mt-0.5 text-[10px] text-[var(--muted)]">
          {event.location} · {formatDateTime(event.timestamp)}
        </p>
      </div>
    </div>
  )
}

// ── Skeletons ───────────────────────────────────────────────────────
function DetailSkeleton() {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Skeleton className="h-7 w-16" />
      </div>
      <Card>
        <CardContent className="space-y-2 py-3">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-4 w-28 rounded-full" />
        </CardContent>
      </Card>
      <Card>
        <CardContent className="space-y-2 py-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-4 w-full" />
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="space-y-2 py-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-4 w-full" />
          ))}
        </CardContent>
      </Card>
    </div>
  )
}

// ── Page ────────────────────────────────────────────────────────────
export function OrderDetailPage() {
  const { user } = useAuth()
  const { orderId } = useParams({ strict: false }) as { orderId: string }
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  // Parallel data fetch
  const orderQuery = useQuery({
    queryKey: ['order', orderId],
    queryFn: () => fetchOrder(orderId),
    enabled: !!orderId,
  })

  const installmentsQuery = useQuery({
    queryKey: ['order-installments', orderId],
    queryFn: () => fetchOrderInstallments(orderId),
    enabled: !!orderId,
  })

  const shipmentQuery = useQuery({
    queryKey: ['order-shipment', orderId],
    queryFn: () => fetchOrderShipment(orderId),
    enabled: !!orderId,
  })

  // Widget context
  useEffect(() => {
    if (!user || !orderId) return
    window.Cheo?.('setContext', {
      userId: user.id,
      page: 'order_detail',
      pageData: {
        orderId,
        orderStatus: orderQuery.data?.status ?? null,
      },
    })
  }, [user, orderId, orderQuery.data?.status])

  // Pay mutation
  const payMutation = useMutation({
    mutationFn: (installmentId: string) => payInstallment(installmentId),
    onSuccess: (data) => {
      toast.success('Pago realizado', {
        description: data.pointsEarned > 0
          ? `¡Ganaste ${data.pointsEarned} puntos!`
          : undefined,
      })
      queryClient.invalidateQueries({ queryKey: ['order-installments', orderId] })
      queryClient.invalidateQueries({ queryKey: ['order', orderId] })
    },
    onError: (error: Error) => {
      toast.error('Error al pagar', { description: error.message })
    },
  })

  const order = orderQuery.data
  const installments = installmentsQuery.data ?? []
  const shipment = shipmentQuery.data
  const isLoading = orderQuery.isLoading || installmentsQuery.isLoading || shipmentQuery.isLoading

  if (isLoading) {
    return <DetailSkeleton />
  }

  if (!order) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={() => navigate({ to: '/orders' })}>
          <ArrowLeft className="h-3.5 w-3.5" /> Volver
        </Button>
        <Card>
          <CardContent className="py-6 text-center">
            <p className="text-sm text-[var(--muted)]">No se encontró la orden.</p>
          </CardContent>
        </Card>
      </div>
    )
  }

  const financing = order.financing

  return (
    <div className="space-y-4">
      {/* Back button */}
      <button
        onClick={() => navigate({ to: '/orders' })}
        className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--muted)] transition-colors hover:text-[var(--foreground)]"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Volver a Mis Compras
      </button>

      {/* ── 1. Order header ─────────────────────────────────────────── */}
      <Card>
        <CardContent className="space-y-1.5 py-3">
          <h1 className="text-base font-semibold text-[var(--foreground)]">
            {order.merchantName}
          </h1>
          <p className="text-[10px] text-[var(--muted)]">
            Pedido del {formatDate(order.createdAt)}
          </p>
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <OrderStatusBadge status={order.status} />
            <Badge className="border-[var(--primary)] text-[var(--primary)]">
              {planLabel(order.plan)}
            </Badge>
          </div>
        </CardContent>
      </Card>

      {/* ── 2. Items list ───────────────────────────────────────────── */}
      <div className="space-y-1.5">
        <SectionTitle>Artículos</SectionTitle>
        <Card>
          <CardContent className="divide-y divide-[var(--border)] p-0">
            {order.items.map((item) => (
              <div key={item.sku} className="flex items-center justify-between gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-[var(--foreground)]">
                    {item.name}
                  </p>
                  <p className="mt-0.5 text-[10px] text-[var(--muted)]">
                    {item.qty} × {formatCents(item.unitPrice)}
                  </p>
                </div>
                <span className="text-xs font-semibold text-[var(--foreground)]">
                  {formatCents(item.unitPrice * item.qty)}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* ── 3. Summary ──────────────────────────────────────────────── */}
      <div className="space-y-1.5">
        <SectionTitle>Resumen</SectionTitle>
        <Card>
          <CardContent className="py-2">
            <SummaryRow label="Subtotal" value={formatCents(order.subtotal)} />
            <SummaryRow label="Envío" value={formatCents(order.shipping)} />
            <SummaryRow label="Impuestos" value={formatCents(order.tax)} />
            <div className="mt-1 border-t border-[var(--border)] pt-1">
              <SummaryRow label="Total" value={formatCents(order.totalAmount)} bold />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ── 4. Financing info ───────────────────────────────────────── */}
      <div className="space-y-1.5">
        <SectionTitle>Financiamiento</SectionTitle>
        <Card>
          <CardContent className="py-2">
            <SummaryRow label="Plan" value={planLabel(order.plan)} />
            <SummaryRow label="Plazo" value={`${financing.termMonths} meses`} />
            <SummaryRow label="Tasa (APR)" value={`${financing.apr.toFixed(1)}%`} />
            <SummaryRow label="Capital" value={formatCents(financing.principal)} />
            {financing.interest > 0 && (
              <SummaryRow label="Intereses" value={formatCents(financing.interest)} />
            )}
            {financing.fees > 0 && (
              <SummaryRow label="Comisiones" value={formatCents(financing.fees)} />
            )}
          </CardContent>
        </Card>
      </div>

      {/* ── 5. Installments ─────────────────────────────────────────── */}
      <div className="space-y-1.5">
        <SectionTitle>Cuotas</SectionTitle>
        <Card>
          <CardContent className="divide-y divide-[var(--border)] p-0 px-3">
            {installments.map((inst) => (
              <InstallmentRow
                key={inst.id}
                installment={inst}
                onPay={() => payMutation.mutate(inst.id)}
                isPaying={payMutation.isPending && payMutation.variables === inst.id}
              />
            ))}
            {installments.length === 0 && (
              <div className="py-3 text-center">
                <Clock className="mx-auto h-5 w-5 text-[var(--muted)]" />
                <p className="mt-1 text-[10px] text-[var(--muted)]">
                  Sin cuotas registradas
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ── 6. Shipment ─────────────────────────────────────────────── */}
      <div className="space-y-1.5">
        <SectionTitle>Envío</SectionTitle>
        {shipment ? (
          <Card>
            <CardContent className="space-y-3 py-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Truck className="h-4 w-4 text-[var(--muted)]" />
                  <span className="text-xs font-semibold uppercase text-[var(--muted)]">
                    {shipment.carrier}
                  </span>
                </div>
                <ShipmentStatusBadge status={shipment.status} />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-[var(--muted)]">Guía</span>
                  <span className="font-mono text-[11px] text-[var(--foreground)]">
                    {shipment.trackingNumber}
                  </span>
                </div>
                {shipment.estimatedDelivery && (
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-[var(--muted)]">Entrega estimada</span>
                    <span className="text-[11px] text-[var(--foreground)]">
                      {formatDate(shipment.estimatedDelivery)}
                    </span>
                  </div>
                )}
              </div>

              {/* Address */}
              <div className="flex items-start gap-1.5 rounded-[var(--radius)] bg-[var(--subtle)] px-2 py-1.5">
                <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-[var(--muted)]" />
                <div className="text-[10px] text-[var(--muted)]">
                  {shipment.address.line1}
                  {shipment.address.line1 && ', '}
                  {shipment.address.city}, {shipment.address.state} {shipment.address.zip}
                </div>
              </div>

              {/* Events timeline */}
              {shipment.events.length > 0 && (
                <div className="space-y-0">
                  <p className="mb-2 text-[10px] font-medium text-[var(--muted)]">
                    Historial de seguimiento
                  </p>
                  {[...shipment.events].reverse().map((event, idx) => (
                    <ShipmentEventItem
                      key={`${event.timestamp}-${idx}`}
                      event={event}
                      isLast={idx === shipment.events.length - 1}
                    />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        ) : shipmentQuery.isLoading ? (
          <Card>
            <CardContent className="space-y-2 py-3">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-3 w-2/3" />
              <Skeleton className="h-3 w-1/2" />
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="flex items-center gap-2 py-3">
              <Package className="h-4 w-4 text-[var(--muted)]" />
              <span className="text-[11px] text-[var(--muted)]">
                Sin información de envío disponible
              </span>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
