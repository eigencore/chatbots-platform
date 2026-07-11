import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { apiRequest, ApiError, getActorHeaders, getApiBaseUrl, getWorkspaceId } from '../../lib/api-client'
import {
  ChatMessageSchema,
  ConversationSchema,
  StreamErrorSchema,
  StreamMessageEndSchema,
  StreamMessageStartSchema,
  StreamTextDeltaSchema,
  StreamToolResultSchema,
  StreamToolUseStartSchema,
  StreamUsageSchema,
  type ChatMessage,
  type Conversation,
  type ConversationStatus,
  type StreamUsage,
} from './ai-chat.schema'

const ConversationsResponseSchema = z.array(ConversationSchema)
const ChatMessagesResponseSchema = z.array(ChatMessageSchema)
const DeleteConversationResponseSchema = z.object({ status: z.literal('archived') })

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
  stopReason: string | null
  text: string
  tools: StreamingToolCall[]
  usage: StreamUsage | null
}

export type StreamHandlers = {
  onEvent?: (state: StreamingChatState) => void
}

async function fetchConversations(filters: ChatFilters): Promise<Conversation[]> {
  const conversations = await apiRequest('/api/v1/conversations', { responseSchema: ConversationsResponseSchema })
  const normalizedQuery = filters.query.trim().toLowerCase()

  return conversations.filter((conversation) => {
    const matchesStatus = filters.status === 'all' || conversation.status === filters.status
    const matchesQuery = normalizedQuery.length === 0 || [conversation.title, conversation.agentId].some((value) => value.toLowerCase().includes(normalizedQuery))
    return matchesStatus && matchesQuery
  })
}

async function createConversation(values: CreateConversationValues): Promise<Conversation> {
  return apiRequest('/api/v1/conversations', { body: values, method: 'POST', responseSchema: ConversationSchema })
}

async function updateConversation(conversationId: string, values: UpdateConversationValues): Promise<Conversation> {
  return apiRequest(`/api/v1/conversations/${conversationId}`, { body: values, method: 'PATCH', responseSchema: ConversationSchema })
}

async function deleteConversation(conversationId: string): Promise<void> {
  await apiRequest(`/api/v1/conversations/${conversationId}`, { method: 'DELETE', responseSchema: DeleteConversationResponseSchema })
}

async function fetchMessages(conversationId: string): Promise<ChatMessage[]> {
  return apiRequest(`/api/v1/conversations/${conversationId}/messages`, { responseSchema: ChatMessagesResponseSchema })
}

export async function sendChatMessageStream(
  conversationId: string,
  content: string,
  signal: AbortSignal,
  handlers: StreamHandlers = {},
): Promise<StreamingChatState> {
  const headers = new Headers()
  headers.set('Content-Type', 'application/json')
  headers.set('X-Workspace-ID', getWorkspaceId())
  for (const [key, value] of Object.entries(getActorHeaders())) headers.set(key, value)

  const response = await fetch(`${getApiBaseUrl()}/api/v1/conversations/${conversationId}/messages`, {
    body: JSON.stringify({ content }),
    credentials: 'include',
    headers,
    method: 'POST',
    signal,
  })

  if (!response.ok) {
    const message = await readErrorMessage(response)
    throw new ApiError(message, response.status >= 400 && response.status < 500 ? 'client' : 'server', response.status)
  }

  if (!response.body) {
    throw new ApiError('Streaming response was empty', 'parse', response.status)
  }

  return readSseStream(response.body, handlers)
}

async function readSseStream(body: ReadableStream<Uint8Array>, handlers: StreamHandlers): Promise<StreamingChatState> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let state: StreamingChatState = { assistantMessageId: null, model: null, stopReason: null, text: '', tools: [], usage: null }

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
    case 'message_start': {
      const parsed = StreamMessageStartSchema.parse(payload)
      return { ...state, assistantMessageId: parsed.id, model: parsed.model }
    }
    case 'text_delta': {
      const parsed = StreamTextDeltaSchema.parse(payload)
      return { ...state, text: `${state.text}${parsed.delta}` }
    }
    case 'tool_use_start': {
      const parsed = StreamToolUseStartSchema.parse(payload)
      return { ...state, tools: [...state.tools, { id: parsed.id, name: parsed.name, pending: true }] }
    }
    case 'tool_result': {
      const parsed = StreamToolResultSchema.parse(payload)
      return {
        ...state,
        tools: state.tools.map((tool) => tool.id === parsed.toolUseId ? { ...tool, content: parsed.content, input: parsed.input, isError: parsed.isError ?? false, pending: false } : tool),
      }
    }
    case 'usage':
      return { ...state, usage: StreamUsageSchema.parse(payload) }
    case 'message_end': {
      const parsed = StreamMessageEndSchema.parse(payload)
      return { ...state, assistantMessageId: parsed.id, stopReason: parsed.stopReason }
    }
    case 'error':
      throw new Error(StreamErrorSchema.parse(payload).error)
    default:
      return state
  }
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const payload = z.object({ error: z.string() }).safeParse(await response.json())
    return payload.success ? payload.data.error : `Request failed with ${response.status}`
  } catch {
    return `Request failed with ${response.status}`
  }
}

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
  return useMutation({ mutationFn: createConversation, onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['ai-chat'] }) })
}

export function useUpdateChatConversation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ conversationId, values }: { conversationId: string; values: UpdateConversationValues }) => updateConversation(conversationId, values),
    onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['ai-chat'] }),
  })
}

export function useDeleteChatConversation() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: deleteConversation, onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['ai-chat'] }) })
}
