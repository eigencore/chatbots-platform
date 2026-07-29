/**
 * Cheo widget — SSE streaming client.
 *
 * Mirrors the existing frontend pattern: raw `fetch` + ReadableStream reader
 * + manual SSE frame parsing. No EventSource, no libraries.
 *
 * Returns an AbortController synchronously so the caller can cancel mid-stream.
 */

import type {
  ContextStore,
  SessionPayload,
  StreamCallbacks,
  ToolPayload,
} from '../types'

/* ── Public API ───────────────────────────────────────────────────────── */

/**
 * POST a message to the agent-service and stream the SSE response.
 *
 * @returns AbortController — call `.abort()` to cancel the stream.
 */
export function streamMessage(
  agentUrl: string,
  message: string,
  sessionId: string | null,
  context: ContextStore,
  callbacks: StreamCallbacks,
): AbortController {
  const controller = new AbortController()

  // Fire and forget — the async work runs in the background.
  void runStream(agentUrl, message, sessionId, context, callbacks, controller)

  return controller
}

/* ── Internal ─────────────────────────────────────────────────────────── */

async function runStream(
  agentUrl: string,
  message: string,
  sessionId: string | null,
  context: ContextStore,
  callbacks: StreamCallbacks,
  controller: AbortController,
): Promise<void> {
  try {
    const body = buildRequestBody(message, sessionId, context)

    const response = await fetch(`${agentUrl}/v1/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    })

    if (!response.ok) {
      const errorText = await response.text().catch(
        () => `HTTP ${response.status}`,
      )
      callbacks.onError?.(errorText)
      return
    }

    if (!response.body) {
      callbacks.onError?.('La respuesta del servidor estaba vacía.')
      return
    }

    await readSseStream(response.body, callbacks)
  } catch (err: unknown) {
    // User cancelled — not an error.
    if (err instanceof DOMException && err.name === 'AbortError') return
    callbacks.onError?.(
      err instanceof Error ? err.message : 'Error desconocido en la conexión.',
    )
  }
}

/**
 * Build the JSON request body, including context fields only when present.
 */
function buildRequestBody(
  message: string,
  sessionId: string | null,
  ctx: ContextStore,
): Record<string, unknown> {
  const body: Record<string, unknown> = { message }

  if (sessionId) {
    body.session_id = sessionId
  }

  const contextObj: Record<string, unknown> = {}
  if (ctx.page) contextObj.page = ctx.page
  if (ctx.pageData) contextObj.page_data = ctx.pageData
  if (ctx.userId) contextObj.user_id = ctx.userId
  if (ctx.app) contextObj.app = ctx.app

  if (Object.keys(contextObj).length > 0) {
    body.context = contextObj
  }

  return body
}

/**
 * Read the ReadableStream, buffer chunks, split on blank-line boundaries
 * (SSE frame separator), and dispatch each complete frame.
 */
async function readSseStream(
  body: ReadableStream<Uint8Array>,
  cb: StreamCallbacks,
): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })

      // SSE frames are separated by a blank line (\n\n or \r\n\r\n).
      const frames = buffer.split(/\r?\n\r?\n/)
      buffer = frames.pop() ?? ''

      for (const frame of frames) {
        if (frame.trim().length === 0 || frame.startsWith(':')) continue
        processFrame(frame, cb)
      }
    }

    // Flush any trailing frame left in the buffer.
    if (buffer.trim().length > 0 && !buffer.startsWith(':')) {
      processFrame(buffer, cb)
    }
  } finally {
    reader.releaseLock()
  }
}

/**
 * Parse a single SSE frame: extract `event:` and `data:` fields,
 * then dispatch to the appropriate callback.
 */
function processFrame(frame: string, cb: StreamCallbacks): void {
  const lines = frame.split('\n')
  let eventType = ''
  const dataLines: string[] = []

  for (const line of lines) {
    if (line.startsWith('event:')) {
      eventType = line.slice('event:'.length).trim()
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice('data:'.length).trim())
    }
  }

  if (!eventType || dataLines.length === 0) return

  // Per SSE spec, multi-line `data:` fields are joined with \n.
  const rawData = dataLines.join('\n')

  switch (eventType) {
    case 'session': {
      const payload = JSON.parse(rawData) as SessionPayload
      cb.onSession?.(payload.session_id)
      break
    }
    case 'delta': {
      // Delta data is a JSON string chunk.
      const chunk = JSON.parse(rawData)
      cb.onDelta?.(typeof chunk === 'string' ? chunk : String(chunk))
      break
    }
    case 'tool': {
      const payload = JSON.parse(rawData) as ToolPayload
      cb.onTool?.(payload)
      break
    }
    case 'done': {
      const fullReply = JSON.parse(rawData)
      cb.onDone?.(typeof fullReply === 'string' ? fullReply : String(fullReply))
      break
    }
    case 'error': {
      const parsed = JSON.parse(rawData)
      cb.onError?.(
        typeof parsed === 'string' ? parsed : 'Error en el stream del servidor.',
      )
      break
    }
    default:
      // Unknown event type — ignore.
      break
  }
}
