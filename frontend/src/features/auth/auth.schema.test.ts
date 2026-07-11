import { describe, expect, it } from 'vitest'
import { LoginFormSchema, MeSchema, RegisterFormSchema, SessionResponseSchema } from './auth.schema'

describe('auth schemas', () => {
  it('accepts documented /auth/me responses', () => {
    const me = MeSchema.parse({
      orgs: [{
        id: 'org-1',
        name: 'EigenCore',
        role: 'owner',
        slug: 'eigencore',
        workspaces: [{ createdAt: '2026-07-11T10:00:00Z', id: 'workspace-1', name: 'Main', organizationId: 'org-1', timezone: 'UTC' }],
      }],
      user: { createdAt: '2026-07-11T10:00:00Z', email: 'owner@example.test', id: 'user-1', name: 'Owner', status: 'active' },
    })

    expect(me.orgs[0]?.workspaces[0]?.id).toBe('workspace-1')
  })

  it('validates login, register, and session shapes', () => {
    expect(LoginFormSchema.parse({ email: 'user@example.test', password: 'secret' }).email).toBe('user@example.test')
    expect(RegisterFormSchema.parse({ email: 'user@example.test', name: 'User', password: '0123456789' }).password).toHaveLength(10)
    expect(SessionResponseSchema.parse({
      expiresAt: '2026-08-11T10:00:00Z',
      token: 'opaque-token',
      user: { createdAt: '2026-07-11T10:00:00Z', email: 'user@example.test', id: 'user-1', name: 'User', status: 'active' },
    }).token).toBe('opaque-token')
  })
})
