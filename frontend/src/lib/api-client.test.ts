import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { ApiError, apiRequest, isDatabaseUnavailableError, setWorkspaceId } from './api-client'

afterEach(() => {
  setWorkspaceId('')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('apiRequest', () => {
  it('sends workspace and actor headers and parses the response schema', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    setWorkspaceId('support-lab')

    const result = await apiRequest('/api/v1/example', { responseSchema: z.object({ ok: z.boolean() }) })

    expect(result).toEqual({ ok: true })
    const request = fetchMock.mock.calls[0]
    expect(request?.[0]).toBe('http://localhost:18080/api/v1/example')
    expect(request?.[1]?.headers).toBeInstanceOf(Headers)
    expect(request?.[1]?.credentials).toBe('include')
    const headers = request?.[1]?.headers as Headers
    expect(headers.get('X-Workspace-ID')).toBe('support-lab')
    expect(headers.get('X-Actor-ID')).toBe('local-dev')
  })

  it('falls back to the env workspace when route scope is cleared', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    setWorkspaceId('')

    await apiRequest('/api/v1/example', { responseSchema: z.object({ ok: z.boolean() }) })

    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Headers
    expect(headers.get('X-Workspace-ID')).toBe('default')
  })

  it('normalizes database unavailable responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify({ error: 'DATABASE_URL is not configured' }), { status: 503 }),
      ),
    )

    try {
      await apiRequest('/api/v1/agents', { responseSchema: z.array(z.never()) })
      throw new Error('Expected apiRequest to reject')
    } catch (error) {
      expect(error).toMatchObject({ kind: 'database-unavailable', status: 503 })
      expect(isDatabaseUnavailableError(error)).toBe(true)
    }
  })

  it('normalizes network failures', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new Error('failed to fetch')))

    await expect(apiRequest('/api/v1/agents', { responseSchema: z.array(z.never()) })).rejects.toBeInstanceOf(ApiError)
    await expect(apiRequest('/api/v1/agents', { responseSchema: z.array(z.never()) })).rejects.toMatchObject({ kind: 'network' })
  })

  it('redirects unauthorized domain requests to login with the return path', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 })),
    )
    // Auth bypass (VITE_AUTH_MODE=mock) skips the redirect — disable it for this test.
    vi.stubEnv('VITE_AUTH_MODE', 'jwt')
    const assign = vi.fn()
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { assign, pathname: '/dashboard/eigencore/default/agents', search: '?q=agents' },
    })

    await expect(apiRequest('/api/v1/agents', { responseSchema: z.array(z.never()) })).rejects.toMatchObject({ status: 401 })
    expect(assign).toHaveBeenCalledWith('/login?returnTo=%2Fdashboard%2Feigencore%2Fdefault%2Fagents%3Fq%3Dagents')
  })

  it('can suppress unauthorized redirects for auth bootstrap requests', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 })),
    )
    const assign = vi.fn()
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { assign, pathname: '/login', search: '' },
    })

    await expect(apiRequest('/api/v1/auth/me', { responseSchema: z.never(), suppressUnauthorizedRedirect: true })).rejects.toMatchObject({ status: 401 })
    expect(assign).not.toHaveBeenCalled()
  })
})
