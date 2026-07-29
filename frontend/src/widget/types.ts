/**
 * Cheo widget — shared type definitions.
 *
 * No runtime imports here; this file is type-only.
 */

/* ── Configuration ────────────────────────────────────────────────────── */

export type WidgetPosition = 'bottom-right' | 'bottom-left'

export interface WidgetConfig {
  agentUrl: string
  position?: WidgetPosition
}

/* ── Context store ────────────────────────────────────────────────────── */

/**
 * Internal representation — every field is always present, using `null`
 * for "not set". This avoids `exactOptionalPropertyTypes` friction.
 */
export interface ContextStore {
  page: string | null
  pageData: Record<string, unknown> | null
  userId: string | null
  app: string | null
}

/**
 * Public-facing shape accepted by `Cheo('setContext', …)`.
 * All properties are optional; callers pass only what they have.
 */
export interface ChatContext {
  page?: string
  pageData?: Record<string, unknown>
  userId?: string
  app?: string
}

export interface UserInfo {
  id: string
  name: string
  email: string
}

/* ── Chat messages ────────────────────────────────────────────────────── */

export type MessageRole = 'user' | 'assistant'

export interface ToolCall {
  tool: string
  args: Record<string, unknown> | null
  output: unknown
}

export interface ChatMessage {
  id: string
  role: MessageRole
  content: string
  toolCalls: ToolCall[]
  isError: boolean
}

/* ── SSE event payloads ───────────────────────────────────────────────── */

export interface SessionPayload {
  session_id: string
}

export interface ToolPayload {
  tool: string
  args: Record<string, unknown> | null
  output: unknown
}

export interface StreamCallbacks {
  onSession?: (sessionId: string) => void
  onDelta?: (chunk: string) => void
  onTool?: (event: ToolPayload) => void
  onDone?: (fullReply: string) => void
  onError?: (message: string) => void
}
