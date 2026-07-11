import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { ApiError, apiRequest, isDatabaseUnavailableError } from './api-client'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('apiRequest', () => {
  it('sends workspace and actor headers and parses the response schema', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await apiRequest('/api/v1/example', { responseSchema: z.object({ ok: z.boolean() }) })

    expect(result).toEqual({ ok: true })
    const request = fetchMock.mock.calls[0]
    expect(request?.[0]).toBe('http://localhost:18080/api/v1/example')
    expect(request?.[1]?.headers).toBeInstanceOf(Headers)
    const headers = request?.[1]?.headers as Headers
    expect(headers.get('X-Workspace-ID')).toBe('default')
    expect(headers.get('X-Actor-ID')).toBe('local-dev')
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
})
