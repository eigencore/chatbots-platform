import { z } from 'zod'

// ── Enums ───────────────────────────────────────────────────────────
const ScenarioTag = z.enum([
  'double_payment', 'refund_pending', 'shipment_stuck', 'shipment_lost',
  'shipment_never_shipped', 'payment_not_reflected', 'missing_points',
  'partial_points', 'stale_tier', 'overdue_unnotified', 'failed_payment',
  'overcharged', 'phantom_order', 'cancelled_but_charged', 'payment_wrong_order',
])

const Tier = z.enum(['bronze', 'silver', 'gold', 'platinum'])

// ── Entities ────────────────────────────────────────────────────────
export const MockUser = z.object({
  id: z.string(),
  email: z.string(),
  phone: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  dob: z.string(),
  status: z.string(),
  kycStatus: z.string(),
  avatarUrl: z.string().nullable(),
  scenarioTags: z.array(ScenarioTag),
  createdAt: z.string(),
})
export type MockUser = z.infer<typeof MockUser>

export const MockCreditAccount = z.object({
  id: z.string(),
  userId: z.string(),
  creditLimit: z.number(),
  outstandingBalance: z.number(),
  availableCredit: z.number(),
  interestRate: z.number(),
  utilizationPct: z.number(),
  status: z.string(),
})
export type MockCreditAccount = z.infer<typeof MockCreditAccount>

export const MockMembership = z.object({
  id: z.string(),
  userId: z.string(),
  pointsBalance: z.number(),
  tier: Tier,
  tierProgress: z.object({
    current: z.number(),
    needed: z.number(),
    pct: z.number(),
  }),
  totalSpent: z.number(),
})
export type MockMembership = z.infer<typeof MockMembership>

const MockOrderItem = z.object({
  sku: z.string(),
  name: z.string(),
  qty: z.number(),
  unitPrice: z.number(),
})

export const MockOrder = z.object({
  id: z.string(),
  userId: z.string(),
  merchantId: z.string(),
  merchantName: z.string(),
  items: z.array(MockOrderItem),
  subtotal: z.number(),
  shipping: z.number(),
  tax: z.number(),
  totalAmount: z.number(),
  plan: z.string(),
  status: z.string(),
  installmentCount: z.number(),
  refundRequested: z.boolean(),
  refundReason: z.string().nullable(),
  createdAt: z.string(),
})
export type MockOrder = z.infer<typeof MockOrder>

export const MockInstallment = z.object({
  id: z.string(),
  orderId: z.string(),
  userId: z.string(),
  number: z.number(),
  amountDue: z.number(),
  principal: z.number(),
  interest: z.number(),
  fees: z.number(),
  dueDate: z.string(),
  paidDate: z.string().nullable(),
  status: z.string(),
  paymentMethodId: z.string().nullable(),
  externalReference: z.string().nullable(),
})
export type MockInstallment = z.infer<typeof MockInstallment>

export const MockTransaction = z.object({
  id: z.string(),
  userId: z.string(),
  type: z.string(),
  direction: z.string(),
  amount: z.number(),
  description: z.string(),
  referenceType: z.string().nullable(),
  referenceId: z.string().nullable(),
  createdAt: z.string(),
})
export type MockTransaction = z.infer<typeof MockTransaction>

export const MockShipment = z.object({
  id: z.string(),
  orderId: z.string(),
  userId: z.string(),
  carrier: z.string(),
  trackingNumber: z.string(),
  status: z.string(),
  estimatedDelivery: z.string().nullable(),
  shippedAt: z.string().nullable(),
  deliveredAt: z.string().nullable(),
  events: z.array(z.object({
    status: z.string(),
    description: z.string(),
    location: z.string(),
    timestamp: z.string(),
  })),
})
export type MockShipment = z.infer<typeof MockShipment>

export const MockScenario = z.object({
  tag: ScenarioTag,
  description: z.string(),
  userCount: z.number(),
  users: z.array(z.object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    allTags: z.array(z.string()),
  })),
})
export type MockScenario = z.infer<typeof MockScenario>

// ── Paginated response ──────────────────────────────────────────────
export function paginated<T extends z.ZodTypeAny>(schema: T) {
  return z.object({
    data: z.array(schema),
    page: z.number(),
    limit: z.number(),
    total: z.number(),
    totalPages: z.number(),
  })
}

// ── Scenario descriptions map ───────────────────────────────────────
export const SCENARIO_LABELS: Record<string, string> = {
  double_payment: 'Double Payment',
  refund_pending: 'Refund Pending',
  shipment_stuck: 'Shipment Stuck',
  shipment_lost: 'Shipment Lost',
  shipment_never_shipped: 'Never Shipped',
  payment_not_reflected: 'Payment Not Reflected',
  missing_points: 'Missing Points',
  partial_points: 'Partial Points',
  stale_tier: 'Stale Tier',
  overdue_unnotified: 'Overdue Unnotified',
  failed_payment: 'Failed Payment',
  overcharged: 'Overcharged',
  phantom_order: 'Phantom Order',
  cancelled_but_charged: 'Cancelled but Charged',
  payment_wrong_order: 'Payment Wrong Order',
}

export const SCENARIO_COLORS: Record<string, string> = {
  double_payment: 'border-[var(--warning)] text-[var(--warning)]',
  refund_pending: 'border-[var(--accent)] text-[var(--accent)]',
  shipment_stuck: 'border-[var(--warning)] text-[var(--warning)]',
  shipment_lost: 'border-[var(--danger)] text-[var(--danger)]',
  shipment_never_shipped: 'border-[var(--warning)] text-[var(--warning)]',
  payment_not_reflected: 'border-[var(--accent)] text-[var(--accent)]',
  missing_points: 'border-[var(--warning)] text-[var(--warning)]',
  partial_points: 'border-[var(--warning)] text-[var(--warning)]',
  stale_tier: 'border-[var(--accent)] text-[var(--accent)]',
  overdue_unnotified: 'border-[var(--danger)] text-[var(--danger)]',
  failed_payment: 'border-[var(--danger)] text-[var(--danger)]',
  overcharged: 'border-[var(--danger)] text-[var(--danger)]',
  phantom_order: 'border-[var(--danger)] text-[var(--danger)]',
  cancelled_but_charged: 'border-[var(--danger)] text-[var(--danger)]',
  payment_wrong_order: 'border-[var(--accent)] text-[var(--accent)]',
}
