/**
 * API client para el BNPL Mock Server (localhost:3001).
 * Separado del platform API client — sin auth, sin workspace headers.
 */

const MOCK_BASE_URL = import.meta.env.VITE_MOCK_API_BASE_URL ?? 'http://localhost:3001'

export class MockApiError extends Error {
  readonly status: number | null
  constructor(message: string, status: number | null = null) {
    super(message)
    this.name = 'MockApiError'
    this.status = status
  }
}

export async function mockFetch<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${MOCK_BASE_URL}${path}`, {
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
      ...init,
    })
  } catch {
    throw new MockApiError('Cannot reach mock server — is it running on :3001?', null)
  }

  const text = await response.text()
  const payload = text.trim().length > 0 ? JSON.parse(text) : null

  if (!response.ok) {
    const message = payload && typeof payload === 'object' && 'error' in payload
      ? String(payload.error)
      : `Request failed with ${response.status}`
    throw new MockApiError(message, response.status)
  }

  return payload as T
}
