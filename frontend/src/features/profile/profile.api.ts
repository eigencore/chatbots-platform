import { z } from 'zod'
import { bnplFetch } from '../../lib/bnpl-client'

// ── Schemas ────────────────────────────────────────────────────────────

export const TierProgressSchema = z.object({
  current: z.number().int(),
  needed: z.number().int(),
  pct: z.number(),
})

export const MembershipSchema = z.object({
  id: z.string(),
  userId: z.string(),
  pointsBalance: z.number().int(),
  tier: z.enum(['bronze', 'silver', 'gold', 'platinum']),
  tierProgress: TierProgressSchema,
  totalSpent: z.number().int().nonnegative(),
  joinedAt: z.string(),
  updatedAt: z.string(),
})

export const PaymentMethodSchema = z.object({
  id: z.string(),
  userId: z.string(),
  type: z.enum(['card', 'bank_account']),
  brand: z.enum(['visa', 'mastercard', 'amex']).nullable(),
  bankName: z.string().nullable(),
  last4: z.string(),
  expiryMonth: z.number().int().min(1).max(12).nullable(),
  expiryYear: z.number().int().nullable(),
  isDefault: z.boolean(),
  createdAt: z.string(),
})

export const AddressSchema = z.object({
  id: z.string(),
  userId: z.string(),
  type: z.enum(['shipping', 'billing']),
  line1: z.string(),
  line2: z.string().nullable(),
  city: z.string(),
  state: z.string(),
  zip: z.string(),
  country: z.string(),
  isDefault: z.boolean(),
  createdAt: z.string(),
})

export const PaymentMethodListSchema = z.object({
  data: z.array(PaymentMethodSchema),
})

export const AddressListSchema = z.object({
  data: z.array(AddressSchema),
})

export type Membership = z.infer<typeof MembershipSchema>
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>
export type Address = z.infer<typeof AddressSchema>
export type Tier = Membership['tier']

export type ProfileData = {
  membership: Membership
  paymentMethods: PaymentMethod[]
  addresses: Address[]
}

// ── Fetcher ───────────────────────────────────────────────────────────

export async function fetchProfile(userId: string): Promise<ProfileData> {
  const [membershipRaw, paymentMethodsRaw, addressesRaw] = await Promise.all([
    bnplFetch<unknown>(`/api/v1/users/${userId}/membership`),
    bnplFetch<unknown>(`/api/v1/users/${userId}/payment-methods`),
    bnplFetch<unknown>(`/api/v1/users/${userId}/addresses`),
  ])

  return {
    membership: MembershipSchema.parse(membershipRaw),
    paymentMethods: PaymentMethodListSchema.parse(paymentMethodsRaw).data,
    addresses: AddressListSchema.parse(addressesRaw).data,
  }
}
