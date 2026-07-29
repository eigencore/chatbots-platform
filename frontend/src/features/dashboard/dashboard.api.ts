import { z } from 'zod'
import { bnplFetch } from '../../lib/bnpl-client'

// ── Schemas ────────────────────────────────────────────────────────────

export const CreditAccountSchema = z.object({
  id: z.string(),
  userId: z.string(),
  creditLimit: z.number().int().nonnegative(),
  outstandingBalance: z.number().int().nonnegative(),
  availableCredit: z.number().int().nonnegative(),
  interestRate: z.number(),
  utilizationPct: z.number(),
  status: z.enum(['active', 'frozen', 'closed']),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const MembershipSchema = z.object({
  id: z.string(),
  userId: z.string(),
  pointsBalance: z.number().int(),
  tier: z.enum(['bronze', 'silver', 'gold', 'platinum']),
  tierProgress: z.object({
    current: z.number().int(),
    needed: z.number().int(),
    pct: z.number(),
  }),
  totalSpent: z.number().int().nonnegative(),
  joinedAt: z.string(),
  updatedAt: z.string(),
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
  plan: z.enum(['pay_in_4', 'pay_in_30', 'monthly_3', 'monthly_6', 'monthly_12']),
  status: z.enum(['pending', 'approved', 'active', 'completed', 'defaulted', 'cancelled']),
  installmentCount: z.number().int(),
  refundRequested: z.boolean(),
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

export type CreditAccount = z.infer<typeof CreditAccountSchema>
export type Membership = z.infer<typeof MembershipSchema>
export type Order = z.infer<typeof OrderSchema>
export type PaginatedOrders = z.infer<typeof PaginatedOrdersSchema>
export type OrderStatus = Order['status']
export type Tier = Membership['tier']

export type DashboardData = {
  credit: CreditAccount
  membership: Membership
  orders: PaginatedOrders
}

// ── Fetcher ───────────────────────────────────────────────────────────

export async function fetchDashboardData(userId: string): Promise<DashboardData> {
  const [creditRaw, membershipRaw, ordersRaw] = await Promise.all([
    bnplFetch<unknown>(`/api/v1/users/${userId}/credit`),
    bnplFetch<unknown>(`/api/v1/users/${userId}/membership`),
    bnplFetch<unknown>(`/api/v1/users/${userId}/orders?limit=3`),
  ])

  return {
    credit: CreditAccountSchema.parse(creditRaw),
    membership: MembershipSchema.parse(membershipRaw),
    orders: PaginatedOrdersSchema.parse(ordersRaw),
  }
}
