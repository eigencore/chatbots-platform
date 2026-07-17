import { z } from 'zod'

const DEFAULT_API_BASE_URL = 'http://localhost:18080'
const DEFAULT_WORKSPACE_ID = 'default'
const DEFAULT_ORG_SLUG = 'eigencore'
const DEFAULT_ACTOR_ID = 'local-dev'
const DEFAULT_ACTOR_EMAIL = 'local-dev@chatbots-platform.local'
let activeWorkspaceId: string | null = null

const ErrorResponseSchema = z.object({ error: z.string() })

export type ApiErrorKind = 'network' | 'client' | 'server' | 'database-unavailable' | 'parse'

export class ApiError extends Error {
  readonly kind: ApiErrorKind
  readonly status: number | null

  constructor(message: string, kind: ApiErrorKind, status: number | null = null) {
    super(message)
    this.name = 'ApiError'
    this.kind = kind
    this.status = status
  }
}

type ApiRequestOptions<TSchema extends z.ZodType> = {
  body?: unknown
  headers?: HeadersInit
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  responseSchema: TSchema
  suppressUnauthorizedRedirect?: boolean
}

export function getApiBaseUrl(): string {
  return import.meta.env.VITE_API_BASE_URL ?? DEFAULT_API_BASE_URL
}

export function getWorkspaceId(): string {
  return activeWorkspaceId ?? import.meta.env.VITE_WORKSPACE_ID ?? import.meta.env.VITE_WORKSPACE_SLUG ?? DEFAULT_WORKSPACE_ID
}

export function setWorkspaceId(workspaceId: string): void {
  activeWorkspaceId = workspaceId.trim().length > 0 ? workspaceId : null
}

export function getDefaultOrgSlug(): string {
  return import.meta.env.VITE_ORG_SLUG ?? DEFAULT_ORG_SLUG
}

export function getDefaultWorkspaceSlug(): string {
  return import.meta.env.VITE_WORKSPACE_SLUG ?? import.meta.env.VITE_WORKSPACE_ID ?? DEFAULT_WORKSPACE_ID
}

export function getActorHeaders(): Record<string, string> {
  return {
    'X-Actor-Email': import.meta.env.VITE_ACTOR_EMAIL ?? DEFAULT_ACTOR_EMAIL,
    'X-Actor-ID': import.meta.env.VITE_ACTOR_ID ?? DEFAULT_ACTOR_ID,
  }
}

export function isDatabaseUnavailableError(error: unknown): boolean {
  return error instanceof ApiError && error.kind === 'database-unavailable'
}

/** When auth mode is mock, never redirect to login on 401s. */
function isAuthBypassed(): boolean {
  return import.meta.env.VITE_AUTH_MODE === 'mock'
}

export async function apiRequest<TSchema extends z.ZodType>(
  path: string,
  options: ApiRequestOptions<TSchema>,
): Promise<z.infer<TSchema>> {
  const headers = new Headers(options.headers)
  headers.set('Content-Type', 'application/json')
  headers.set('X-Workspace-ID', getWorkspaceId())

  for (const [key, value] of Object.entries(getActorHeaders())) {
    headers.set(key, value)
  }

  let response: Response
  try {
    const requestInit: RequestInit = {
      credentials: 'include',
      headers,
      method: options.method ?? 'GET',
    }
    if (options.body !== undefined) {
      requestInit.body = JSON.stringify(options.body)
    }
    response = await fetch(`${getApiBaseUrl()}${path}`, requestInit)
  } catch (error) {
    throw new ApiError(error instanceof Error ? error.message : 'Network request failed', 'network')
  }

  const payload = await parseJson(response)

  if (!response.ok) {
    if (response.status === 401 && !options.suppressUnauthorizedRedirect && !isAuthBypassed()) {
      redirectToLogin()
    }
    throw buildApiError(response.status, payload)
  }

  const parsed = options.responseSchema.safeParse(payload)
  if (!parsed.success) {
    throw new ApiError('API response did not match the expected schema', 'parse', response.status)
  }

  return parsed.data
}

function redirectToLogin(): void {
  if (typeof window === 'undefined') return
  if (window.location.pathname === '/login' || window.location.pathname === '/register') return

  const returnTo = `${window.location.pathname}${window.location.search}`
  window.location.assign(`/login?returnTo=${encodeURIComponent(returnTo)}`)
}

async function parseJson(response: Response): Promise<unknown> {
  const text = await response.text()
  if (text.trim().length === 0) {
    return null
  }

  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new ApiError('API response was not valid JSON', 'parse', response.status)
  }
}

function buildApiError(status: number, payload: unknown): ApiError {
  const message = ErrorResponseSchema.safeParse(payload).success
    ? ErrorResponseSchema.parse(payload).error
    : `Request failed with ${status}`

  if (status === 503 && message === 'DATABASE_URL is not configured') {
    return new ApiError(message, 'database-unavailable', status)
  }

  if (status >= 400 && status < 500) {
    return new ApiError(message, 'client', status)
  }

  return new ApiError(message, 'server', status)
}
