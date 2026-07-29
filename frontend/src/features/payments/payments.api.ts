import { z } from 'zod'
import { bnplFetch } from '../../lib/bnpl-client'

// ── Schemas ─────────────────────────────────────────────────────────

export const InstallmentStatusSchema = z.enum([
  'upcoming', 'due', 'paid', 'overdue', 'failed',
])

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

export const OrderSchema = z.object({
  id: z.string(),
  userId: z.string(),
  merchantId: z.string(),
  merchantName: z.string(),
  items: z.array(z.object({
    sku: z.string(),
    name: z.string(),
    qty: z.number().int().positive(),
    unitPrice: z.number().int().nonnegative(),
  })),
  subtotal: z.number().int().nonnegative(),
  shipping: z.number().int().nonnegative(),
  tax: z.number().int().nonnegative(),
  totalAmount: z.number().int().nonnegative(),
  plan: z.string(),
  status: z.string(),
  installmentCount: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const TransactionSchema = z.object({
  id: z.string(),
  userId: z.string(),
  type: z.string(),
  direction: z.enum(['debit', 'credit']),
  amount: z.number().int().nonnegative(),
  description: z.string(),
  referenceType: z.string().nullable(),
  referenceId: z.string().nullable(),
  createdAt: z.string(),
})

export const PaginatedSchema = <T extends z.ZodTypeAny>(item: T) =>
  z.object({
    data: z.array(item),
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  })

// ── Types ───────────────────────────────────────────────────────────

export type Installment = z.infer<typeof InstallmentSchema>
export type Order = z.infer<typeof OrderSchema>
export type Transaction = z.infer<typeof TransactionSchema>
export type InstallmentStatus = z.infer<typeof InstallmentStatusSchema>

/** Installment enriched with its parent order's merchant name */
export type UpcomingInstallment = Installment & {
  merchantName: string
  orderStatus: string
}

// ── API functions ───────────────────────────────────────────────────

const UPCOMING_STATUSES: InstallmentStatus[] = ['due', 'overdue', 'upcoming']

/**
 * Fetch all active orders for a user, then fetch installments for each.
 * Flatten, filter to due/overdue/upcoming, sort by dueDate ascending.
 */
export async function fetchUpcomingInstallments(userId: string): Promise<UpcomingInstallment[]> {
  // 1. Fetch all user orders (request a high limit to get everything)
  const ordersRaw = await bnplFetch<unknown>(
    `/api/v1/users/${userId}/orders?limit=100`,
  )
  const ordersPage = PaginatedSchema(OrderSchema).parse(ordersRaw)
  const activeOrders = ordersPage.data.filter((o) => o.status === 'active')

  // 2. Fetch installments for each active order in parallel
  const installmentsByOrder = await Promise.all(
    activeOrders.map(async (order) => {
      const instRaw = await bnplFetch<unknown>(
        `/api/v1/orders/${order.id}/installments`,
      )
      const parsed = z.object({ data: z.array(InstallmentSchema) }).parse(instRaw)
      return parsed.data.map((inst) => ({
        ...inst,
        merchantName: order.merchantName,
        orderStatus: order.status,
      }))
    }),
  )

  // 3. Flatten, filter, sort
  return installmentsByOrder
    .flat()
    .filter((inst) => UPCOMING_STATUSES.includes(inst.status))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
}

/**
 * Fetch payment-type transactions for a user (paginated).
 */
export async function fetchTransactions(userId: string): Promise<Transaction[]> {
  const raw = await bnplFetch<unknown>(
    `/api/v1/users/${userId}/transactions?type=payment&limit=50`,
  )
  const page = PaginatedSchema(TransactionSchema).parse(raw)
  return page.data
}

/**
 * Pay a single installment. Returns the server response with updated installment.
 */
export async function payInstallment(installmentId: string): Promise<{
  status: string
  installment: Installment
  pointsEarned: number
}> {
  const raw = await bnplFetch<unknown>(
    `/api/v1/installments/${installmentId}/pay`,
    { method: 'POST', body: JSON.stringify({}) },
  )
  return z.object({
    status: z.string(),
    installment: InstallmentSchema,
    pointsEarned: z.number(),
  }).parse(raw)
}
