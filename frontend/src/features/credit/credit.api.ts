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

export type CreditAccount = z.infer<typeof CreditAccountSchema>
export type CreditAccountStatus = CreditAccount['status']

// ── Fetcher ───────────────────────────────────────────────────────────

export async function fetchCredit(userId: string): Promise<CreditAccount> {
  const data = await bnplFetch<unknown>(`/api/v1/users/${userId}/credit`)
  return CreditAccountSchema.parse(data)
}
