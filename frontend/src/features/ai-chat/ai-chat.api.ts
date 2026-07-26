import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { ApiError, getWorkspaceId } from '../../lib/api-client'
import type { Agent } from './ai-chat.schema'
import {
  ChatMessageSchema,
  ConversationSchema,
  type ChatMessage,
  type Conversation,
  type ConversationStatus,
  type StreamUsage,
} from './ai-chat.schema'

export type ChatFilters = {
  query: string
  status: ConversationStatus | 'all'
}

export type CreateConversationValues = {
  agentId: string
  title?: string
}

export type UpdateConversationValues = {
  status?: ConversationStatus
  title?: string
}

export type StreamingToolCall = {
  content?: unknown
  id: string
  input?: unknown
  isError?: boolean
  name: string
  pending: boolean
}

export type StreamingChatState = {
  assistantMessageId: string | null
  model: string | null
  sessionId: string | null
  stopReason: string | null
  text: string
  tools: StreamingToolCall[]
  usage: StreamUsage | null
}

export type StreamHandlers = {
  onEvent?: (state: StreamingChatState) => void
}

// ---------------------------------------------------------------------------
// Local store — conversations + messages persisted in sessionStorage.
//
// The agent-service is stateless (no /api/v1/conversations), so the UI's
// sidebar and history are backed by the browser. This keeps the existing
// AiChatPage view untouched while it talks to the real agent loop.
// ---------------------------------------------------------------------------

const STORAGE_KEY = 'agent-chat-state'
const AGENT_API_URL = import.meta.env.VITE_AGENT_API_URL ?? 'http://localhost:8000'

// `sessionId` is the agent-service session this local conversation maps to.
// Optional: set after the first turn, from the stream's `session` event.
const StoreEntrySchema = z.object({ conversation: ConversationSchema, messages: z.array(ChatMessageSchema), sessionId: z.string().optional() })
const StoreSchema = z.record(z.string(), StoreEntrySchema)

// Derived from the schema (single source of truth) so the parsed store type and
// the in-memory type never drift under exactOptionalPropertyTypes.
type StoreShape = z.infer<typeof StoreSchema>

function emptyState(): StreamingChatState {
  return { assistantMessageId: null, model: null, sessionId: null, stopReason: null, text: '', tools: [], usage: null }
}

function loadStore(): StoreShape {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = StoreSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : {}
  } catch {
    return {}
  }
}

// In-memory cache mirrored from sessionStorage so reads are synchronous.
let cache: StoreShape = loadStore()

function writeStore(store: StoreShape): void {
  cache = store
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(store))
  } catch {
    // Quota / serialization errors: degrade silently — the UI re-reads what it can.
  }
}

function nowIso(): string {
  return new Date().toISOString()
}

function uuid(): string {
  return crypto.randomUUID()
}

// ---------------------------------------------------------------------------
// Conversations + messages (local)
// ---------------------------------------------------------------------------

async function fetchConversations(filters: ChatFilters): Promise<Conversation[]> {
  const store = cache
  let conversations = Object.values(store).map((entry) => entry.conversation)
  conversations.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

  const normalizedQuery = filters.query.trim().toLowerCase()
  return conversations.filter((conversation) => {
    const matchesStatus = filters.status === 'all' || conversation.status === filters.status
    const matchesQuery = normalizedQuery.length === 0 || [conversation.title, conversation.agentId].some((value) => value.toLowerCase().includes(normalizedQuery))
    return matchesStatus && matchesQuery
  })
}

async function createConversation(values: CreateConversationValues): Promise<Conversation> {
  const id = uuid()
  const timestamp = nowIso()
  const conversation: Conversation = ConversationSchema.parse({
    agentId: values.agentId,
    createdAt: timestamp,
    id,
    status: 'active',
    title: values.title?.trim() || 'New chat',
    updatedAt: timestamp,
    workspaceId: 'local',
  })
  const store = { ...cache }
  store[id] = { conversation, messages: [] }
  writeStore(store)
  return conversation
}

async function updateConversation(conversationId: string, values: UpdateConversationValues): Promise<Conversation> {
  const store = { ...cache }
  const entry = store[conversationId]
  if (!entry) throw new Error('Conversation not found')
  if (values.title !== undefined) entry.conversation.title = values.title
  if (values.status !== undefined) entry.conversation.status = values.status
  entry.conversation.updatedAt = nowIso()
  writeStore(store)
  return entry.conversation
}

async function deleteConversation(conversationId: string): Promise<void> {
  const store = { ...cache }
  delete store[conversationId]
  writeStore(store)
}

async function fetchMessages(conversationId: string): Promise<ChatMessage[]> {
  return cache[conversationId]?.messages ?? []
}

function appendMessages(conversationId: string, messages: ChatMessage[]): void {
  const store = { ...cache }
  const entry = store[conversationId]
  if (!entry) return
  entry.messages.push(...messages)
  entry.conversation.updatedAt = nowIso()
  writeStore(store)
}

// Bind this local conversation to its agent-service session, so later turns
// resend the id and the server reloads the thread's history (continuity).
function setSessionId(conversationId: string, sessionId: string): void {
  const store = { ...cache }
  const entry = store[conversationId]
  if (!entry || entry.sessionId === sessionId) return
  entry.sessionId = sessionId
  writeStore(store)
}

// ---------------------------------------------------------------------------
// Streaming: POST /v1/chat/stream against the agent-service.
//
// Translates the agent-service SSE protocol (delta/tool/done/error) into the
// StreamingChatState shape the AiChatPage view already consumes.
// ---------------------------------------------------------------------------

export async function sendChatMessageStream(
  conversationId: string,
  content: string,
  signal: AbortSignal,
  handlers: StreamHandlers = {},
): Promise<StreamingChatState> {
  // Continue the server-side thread when we already know its session id;
  // omit it on the first turn so the agent-service mints one (returned via the
  // stream's `session` event).
  const existingSessionId = cache[conversationId]?.sessionId
  const response = await fetch(`${AGENT_API_URL}/v1/chat/stream`, {
    body: JSON.stringify(existingSessionId ? { message: content, session_id: existingSessionId } : { message: content }),
    headers: { 'Content-Type': 'application/json' },
    method: 'POST',
    signal,
  })

  if (!response.ok) {
    throw new ApiError(await readErrorMessage(response), response.status >= 400 && response.status < 500 ? 'client' : 'server', response.status)
  }

  if (!response.body) {
    throw new ApiError('Streaming response was empty', 'parse', response.status)
  }

  const finalState = await readSseStream(response.body, handlers)

  // Bind the conversation to its server session on the first turn, so the next
  // message resends the id and the agent reloads this thread's history.
  if (finalState.sessionId) {
    setSessionId(conversationId, finalState.sessionId)
  }

  // Persist the turn locally so it survives navigation / reload.
  const timestamp = nowIso()
  const userMessage: ChatMessage = ChatMessageSchema.parse({
    contentJson: [{ type: 'text', text: content }],
    conversationId,
    createdAt: timestamp,
    id: uuid(),
    inputTokens: null,
    model: null,
    outputTokens: null,
    role: 'user',
    stopReason: null,
  })

  const assistantContentJson: ChatMessage['contentJson'] = []
  for (const tool of finalState.tools) {
    assistantContentJson.push({ type: 'tool_use', id: tool.id, input: tool.input ?? {}, name: tool.name })
    assistantContentJson.push({ content: tool.content, isError: tool.isError ?? false, toolUseId: tool.id, type: 'tool_result' })
  }
  if (finalState.text.length > 0) {
    assistantContentJson.push({ type: 'text', text: finalState.text })
  }

  const assistantMessage: ChatMessage = ChatMessageSchema.parse({
    contentJson: assistantContentJson,
    conversationId,
    createdAt: nowIso(),
    id: uuid(),
    inputTokens: null,
    model: null,
    outputTokens: null,
    role: 'assistant',
    stopReason: null,
  })

  appendMessages(conversationId, [userMessage, assistantMessage])
  return finalState
}

async function readSseStream(body: ReadableStream<Uint8Array>, handlers: StreamHandlers): Promise<StreamingChatState> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let state: StreamingChatState = emptyState()

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const frames = buffer.split(/\r?\n\r?\n/)
    buffer = frames.pop() ?? ''
    for (const frame of frames) {
      if (frame.trim().length === 0 || frame.startsWith(':')) continue
      state = applySseFrame(state, frame)
      handlers.onEvent?.(state)
    }
  }

  if (buffer.trim().length > 0 && !buffer.startsWith(':')) {
    state = applySseFrame(state, buffer)
    handlers.onEvent?.(state)
  }

  return state
}

function applySseFrame(state: StreamingChatState, frame: string): StreamingChatState {
  const event = frame.split('\n').find((line) => line.startsWith('event:'))?.slice('event:'.length).trim()
  const data = frame.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice('data:'.length).trim()).join('\n')
  if (!event || data.length === 0) return state

  const payload = JSON.parse(data) as unknown
  switch (event) {
    case 'session': {
      // First frame: the agent-service session id for this conversation.
      const parsed = z.object({ session_id: z.string() }).safeParse(payload)
      return parsed.success ? { ...state, sessionId: parsed.data.session_id } : state
    }
    case 'delta': {
      // data is a JSON string — one text chunk.
      const delta = typeof payload === 'string' ? payload : String(payload)
      return { ...state, text: `${state.text}${delta}` }
    }
    case 'tool': {
      // data is { tool, args, output } — the call arrives already resolved.
      const toolEvent = z.object({ tool: z.string(), args: z.record(z.string(), z.unknown()).optional(), output: z.unknown() }).parse(payload)
      return {
        ...state,
        tools: [...state.tools, { content: toolEvent.output, id: uuid(), input: toolEvent.args, isError: false, name: toolEvent.tool, pending: false }],
      }
    }
    case 'done':
      // data is the full reply string — already accumulated via deltas.
      return { ...state, stopReason: 'end_turn' }
    case 'error':
      throw new Error(typeof payload === 'string' ? payload : 'Stream error')
    default:
      return state
  }
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const payload = z.object({ detail: z.string().optional(), error: z.string().optional() }).safeParse(await response.json())
    return payload.success ? (payload.data.detail ?? payload.data.error ?? `Request failed with ${response.status}`) : `Request failed with ${response.status}`
  } catch {
    return `Request failed with ${response.status}`
  }
}

// ---------------------------------------------------------------------------
// Hooks — same names/signatures the AiChatPage already imports.
// Query keys match the prefixes the page invalidates after streaming/mutations.
// ---------------------------------------------------------------------------

export function useChatConversations(filters: ChatFilters) {
  return useQuery({ queryFn: () => fetchConversations(filters), queryKey: ['ai-chat', getWorkspaceId(), filters] })
}

export function useChatMessages(conversationId: string | null) {
  return useQuery({
    enabled: Boolean(conversationId),
    queryFn: () => fetchMessages(conversationId ?? ''),
    queryKey: ['ai-chat-messages', getWorkspaceId(), conversationId],
  })
}

export function useCreateChatConversation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: createConversation,
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ['ai-chat'] }) },
  })
}

export function useUpdateChatConversation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ conversationId, values }: { conversationId: string; values: UpdateConversationValues }) => updateConversation(conversationId, values),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ['ai-chat'] }) },
  })
}

export function useDeleteChatConversation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: deleteConversation,
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ['ai-chat'] }) },
  })
}

// Local stub — the agent-service has no /api/v1/agents endpoint. We return one
// hardcoded agent so the NewChatDrawer's <select> has something to show.
// The AiChatPage imports useAgents from this module (not from agents.api).
const LOCAL_AGENT: Agent = {
  color: 'var(--accent)',
  description: 'Local agent backed by the agent-service loop',
  icon: 'bot',
  id: 'agent-local',
  model: 'claude-sonnet-5',
  name: 'Agent (local)',
}

export function useAgents(_filters: { query: string }) {
  return useQuery({ queryFn: async () => [LOCAL_AGENT], queryKey: ['agents', 'local'] })
}
