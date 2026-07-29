/**
 * BNPL API client — talks to the mock-server (localhost:3001).
 * Auth token is read from localStorage and sent as Bearer.
 */

const MOCK_BASE_URL = import.meta.env.VITE_MOCK_API_URL ?? 'http://localhost:3001'

export class BnplError extends Error {
  readonly status: number | null
  constructor(message: string, status: number | null = null) {
    super(message)
    this.name = 'BnplError'
    this.status = status
  }
}

function getToken(): string | null {
  try {
    return localStorage.getItem('bnpl_token')
  } catch {
    return null
  }
}

export async function bnplFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init?.headers as Record<string, string> ?? {}),
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  let response: Response
  try {
    response = await fetch(`${MOCK_BASE_URL}${path}`, { ...init, headers })
  } catch {
    throw new BnplError('Cannot reach BNPL server — is it running on :3001?', null)
  }

  const text = await response.text()
  const payload = text.trim().length > 0 ? JSON.parse(text) : null

  if (!response.ok) {
    const message = payload && typeof payload === 'object' && 'error' in payload
      ? String(payload.error)
      : `Request failed with ${response.status}`
    throw new BnplError(message, response.status)
  }

  return payload as T
}
