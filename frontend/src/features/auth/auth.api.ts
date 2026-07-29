import { z } from 'zod'
import { bnplFetch } from '../../lib/bnpl-client'

export const UserSchema = z.object({
  id: z.string(),
  email: z.string(),
  phone: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  dob: z.string(),
  status: z.string(),
  kycStatus: z.string(),
  avatarUrl: z.string().nullable(),
  scenarioTags: z.array(z.string()),
  createdAt: z.string(),
})

export const LoginResponseSchema = z.object({
  token: z.string(),
  user: UserSchema,
})

export type User = z.infer<typeof UserSchema>

export async function login(email: string, password: string) {
  const data = await bnplFetch<unknown>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
  return LoginResponseSchema.parse(data)
}

export async function fetchMe() {
  const data = await bnplFetch<unknown>('/api/v1/auth/me')
  return z.object({ user: UserSchema }).parse(data).user
}
