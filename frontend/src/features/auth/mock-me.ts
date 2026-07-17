import type { Me } from './auth.schema'

/**
 * Mock `Me` para desarrollo sin backend de Go.
 * Satisface el mismo schema que el endpoint /api/v1/auth/me devuelve.
 */
export const MOCK_ME: Me = {
  user: {
    id: 'local-dev',
    email: 'local-dev@chatbots-platform.local',
    name: 'Local Dev',
    status: 'active',
    createdAt: '2024-01-01T00:00:00.000Z',
  },
  orgs: [
    {
      id: 'org-default',
      slug: 'eigencore',
      name: 'EigenCore',
      role: 'owner',
      workspaces: [
        {
          id: 'main',
          organizationId: 'org-default',
          name: 'Main',
          timezone: 'UTC',
          createdAt: '2024-01-01T00:00:00.000Z',
        },
      ],
    },
  ],
}

export function isAuthMockMode(): boolean {
  return import.meta.env.VITE_AUTH_MODE === 'mock'
}
