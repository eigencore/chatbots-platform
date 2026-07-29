import { z } from 'zod'
import { bnplFetch } from '../../lib/bnpl-client'

// ── Shared domain enums ─────────────────────────────────────────────
export const OrderStatusSchema = z.enum([
  'pending', 'approved', 'active', 'completed', 'defaulted', 'cancelled',
])
export const OrderPlanSchema = z.enum([
  'pay_in_4', 'pay_in_30', 'monthly_3', 'monthly_6', 'monthly_12',
])
export const InstallmentStatusSchema = z.enum([
  'upcoming', 'due', 'paid', 'overdue', 'failed',
])
export const ShipmentStatusSchema = z.enum([
  'preparing', 'shipped', 'in_transit', 'out_for_delivery',
  'delivered', 'returned', 'failed',
])
export const CarrierSchema = z.enum(['dhl', 'fedex', 'ups', 'estafeta', 'local'])

// ── Order ───────────────────────────────────────────────────────────
export const OrderItemSchema = z.object({
  sku: z.string(),
  name: z.string(),
  qty: z.number().int().positive(),
  unitPrice: z.number().int().nonnegative(),
})

export const FinancingSchema = z.object({
  principal: z.number().int().nonnegative(),
  interest: z.number().int().nonnegative(),
  fees: z.number().int().nonnegative(),
  apr: z.number(),
  termMonths: z.number().int(),
})

export const OrderSchema = z.object({
  id: z.string(),
  userId: z.string(),
  merchantId: z.string(),
  merchantName: z.string(),
  items: z.array(OrderItemSchema),
  subtotal: z.number().int().nonnegative(),
  shipping: z.number().int().nonnegative(),
  tax: z.number().int().nonnegative(),
  totalAmount: z.number().int().nonnegative(),
  plan: OrderPlanSchema,
  status: OrderStatusSchema,
  financing: FinancingSchema,
  installmentCount: z.number().int(),
  refundRequested: z.boolean(),
  refundReason: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const PaginatedOrdersSchema = z.object({
  data: z.array(OrderSchema),
  page: z.number().int(),
  limit: z.number().int(),
  total: z.number().int(),
  totalPages: z.number().int(),
})

// ── Installment ─────────────────────────────────────────────────────
export const InstallmentSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  userId: z.string(),
  number: z.number().int().positive(),
  amountDue: z.number().int().nonnegative(),
  principal: z.number().int().nonnegative(),
  interest: z.number().int().nonnegative(),
  fees: z.number().int().nonnegative(),
  dueDate: z.string(),
  paidDate: z.string().nullable(),
  status: InstallmentStatusSchema,
  paymentMethodId: z.string().nullable(),
  externalReference: z.string().nullable(),
})

export const InstallmentsResponseSchema = z.object({
  data: z.array(InstallmentSchema),
})

// ── Shipment ────────────────────────────────────────────────────────
export const ShipmentEventSchema = z.object({
  status: z.string(),
  description: z.string(),
  location: z.string(),
  timestamp: z.string(),
})

export const ShipmentAddressSchema = z.object({
  line1: z.string(),
  city: z.string(),
  state: z.string(),
  zip: z.string(),
  country: z.string(),
})

export const ShipmentSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  userId: z.string(),
  carrier: CarrierSchema,
  trackingNumber: z.string(),
  status: ShipmentStatusSchema,
  address: ShipmentAddressSchema,
  estimatedDelivery: z.string().nullable(),
  shippedAt: z.string().nullable(),
  deliveredAt: z.string().nullable(),
  events: z.array(ShipmentEventSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
})

// ── Pay installment response ────────────────────────────────────────
export const PayInstallmentResponseSchema = z.object({
  status: z.string(),
  installment: InstallmentSchema,
  pointsEarned: z.number().int(),
})

// ── Types ───────────────────────────────────────────────────────────
export type Order = z.infer<typeof OrderSchema>
export type OrderItem = z.infer<typeof OrderItemSchema>
export type Financing = z.infer<typeof FinancingSchema>
export type PaginatedOrders = z.infer<typeof PaginatedOrdersSchema>
export type Installment = z.infer<typeof InstallmentSchema>
export type InstallmentsResponse = z.infer<typeof InstallmentsResponseSchema>
export type Shipment = z.infer<typeof ShipmentSchema>
export type ShipmentEvent = z.infer<typeof ShipmentEventSchema>
export type PayInstallmentResponse = z.infer<typeof PayInstallmentResponseSchema>

export type OrderStatus = z.infer<typeof OrderStatusSchema>
export type OrderPlan = z.infer<typeof OrderPlanSchema>
export type InstallmentStatus = z.infer<typeof InstallmentStatusSchema>
export type ShipmentStatus = z.infer<typeof ShipmentStatusSchema>

// ── API functions ───────────────────────────────────────────────────

/** GET /api/v1/users/:id/orders — paginated orders for a user */
export async function fetchOrders(userId: string, status?: string): Promise<PaginatedOrders> {
  const params = new URLSearchParams()
  if (status) params.set('status', status)
  const qs = params.toString()
  const path = `/api/v1/users/${userId}/orders${qs ? `?${qs}` : ''}`
  const data = await bnplFetch<unknown>(path)
  return PaginatedOrdersSchema.parse(data)
}

/** GET /api/v1/orders/:id */
export async function fetchOrder(orderId: string): Promise<Order> {
  const data = await bnplFetch<unknown>(`/api/v1/orders/${orderId}`)
  return OrderSchema.parse(data)
}

/** GET /api/v1/orders/:id/installments */
export async function fetchOrderInstallments(orderId: string): Promise<Installment[]> {
  const data = await bnplFetch<unknown>(`/api/v1/orders/${orderId}/installments`)
  return InstallmentsResponseSchema.parse(data).data
}

/** GET /api/v1/orders/:id/shipment — returns null if no shipment exists */
export async function fetchOrderShipment(orderId: string): Promise<Shipment | null> {
  try {
    const data = await bnplFetch<unknown>(`/api/v1/orders/${orderId}/shipment`)
    return ShipmentSchema.parse(data)
  } catch {
    // 404 means no shipment for this order
    return null
  }
}

/** POST /api/v1/installments/:id/pay */
export async function payInstallment(installmentId: string): Promise<PayInstallmentResponse> {
  const data = await bnplFetch<unknown>(`/api/v1/installments/${installmentId}/pay`, {
    method: 'POST',
  })
  return PayInstallmentResponseSchema.parse(data)
}

// ── Display helpers ─────────────────────────────────────────────────

const PLAN_LABELS: Record<OrderPlan, string> = {
  pay_in_4: 'Pagar en 4',
  pay_in_30: 'Pagar en 30 días',
  monthly_3: '3 mensualidades',
  monthly_6: '6 mensualidades',
  monthly_12: '12 mensualidades',
}

export function planLabel(plan: OrderPlan): string {
  return PLAN_LABELS[plan] ?? plan
}

const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Pendiente',
  approved: 'Aprobada',
  active: 'Activa',
  completed: 'Completada',
  defaulted: 'Vencida',
  cancelled: 'Cancelada',
}

export function orderStatusLabel(status: OrderStatus): string {
  return ORDER_STATUS_LABELS[status] ?? status
}

const INSTALLMENT_STATUS_LABELS: Record<InstallmentStatus, string> = {
  upcoming: 'Próxima',
  due: 'Por pagar',
  paid: 'Pagada',
  overdue: 'Vencida',
  failed: 'Fallida',
}

export function installmentStatusLabel(status: InstallmentStatus): string {
  return INSTALLMENT_STATUS_LABELS[status] ?? status
}

const SHIPMENT_STATUS_LABELS: Record<ShipmentStatus, string> = {
  preparing: 'Preparando',
  shipped: 'Enviado',
  in_transit: 'En tránsito',
  out_for_delivery: 'En reparto',
  delivered: 'Entregado',
  returned: 'Devuelto',
  failed: 'Fallido',
}

export function shipmentStatusLabel(status: ShipmentStatus): string {
  return SHIPMENT_STATUS_LABELS[status] ?? status
}
