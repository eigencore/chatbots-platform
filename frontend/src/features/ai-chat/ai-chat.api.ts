import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { ChatConversationSchema, type ChatChannel, type ChatConversation, type ChatMessage, type ChatStatus } from './ai-chat.schema'

let mockConversations: ChatConversation[] = [
  {
    agent: 'Support Core',
    channel: 'intercom',
    contact: 'Mariana R.',
    costUsd: 0.18,
    id: 'chat-payment-delay',
    lastActivityAt: '2026-07-08T14:05:00Z',
    latencyMs: 1240,
    messages: [
      { content: 'My payment is marked late but I paid yesterday.', id: 'msg-1', role: 'user', timestamp: '2026-07-08T14:02:00Z' },
      {
        content: 'I can help check that. Please share the payment reference or the last four digits of the transaction.',
        id: 'msg-2',
        role: 'assistant',
        timestamp: '2026-07-08T14:02:08Z',
      },
      { content: 'Reference is PAY-8431.', id: 'msg-3', role: 'user', timestamp: '2026-07-08T14:04:00Z' },
    ],
    status: 'open',
    tags: ['payments', 'support'],
    title: 'Payment delay verification',
  },
  {
    agent: 'Risk Triage',
    channel: 'slack',
    contact: 'risk-ops',
    costUsd: 0.07,
    id: 'chat-risk-review',
    lastActivityAt: '2026-07-08T12:30:00Z',
    latencyMs: 980,
    messages: [
      { content: 'Summarize case RSK-1827 for analyst review.', id: 'msg-4', role: 'user', timestamp: '2026-07-08T12:27:00Z' },
      {
        content: 'Case RSK-1827 has two high-risk indicators and one missing verification artifact. Recommend manual review.',
        id: 'msg-5',
        role: 'assistant',
        timestamp: '2026-07-08T12:27:06Z',
      },
    ],
    status: 'escalated',
    tags: ['risk', 'internal'],
    title: 'Risk case summary',
  },
  {
    agent: 'Support Core',
    channel: 'webchat',
    contact: 'anonymous visitor',
    costUsd: 0.03,
    id: 'chat-web-pricing',
    lastActivityAt: '2026-07-07T17:10:00Z',
    latencyMs: 720,
    messages: [
      { content: 'Where can I see financing terms?', id: 'msg-6', role: 'user', timestamp: '2026-07-07T17:08:00Z' },
      {
        content: 'You can review financing terms before confirming checkout. Terms vary by merchant and eligibility.',
        id: 'msg-7',
        role: 'assistant',
        timestamp: '2026-07-07T17:08:04Z',
      },
    ],
    status: 'resolved',
    tags: ['web', 'pricing'],
    title: 'Financing terms question',
  },
]

const ConversationsResponseSchema = z.array(ChatConversationSchema)

type ChatFilters = {
  channel: ChatChannel | 'all'
  query: string
  status: ChatStatus | 'all'
}

type CreateConversationValues = {
  agent: string
  channel: ChatChannel
  contact: string
  message: string
  title: string
}

async function fetchConversations(filters: ChatFilters): Promise<ChatConversation[]> {
  await new Promise((resolve) => setTimeout(resolve, 100))

  const normalizedQuery = filters.query.trim().toLowerCase()
  const filteredConversations = mockConversations.filter((conversation) => {
    const matchesChannel = filters.channel === 'all' || conversation.channel === filters.channel
    const matchesStatus = filters.status === 'all' || conversation.status === filters.status
    const matchesQuery =
      normalizedQuery.length === 0 ||
      [
        conversation.title,
        conversation.contact,
        conversation.agent,
        conversation.channel,
        ...conversation.tags,
        ...conversation.messages.map((message) => message.content),
      ].some((value) => value.toLowerCase().includes(normalizedQuery))

    return matchesChannel && matchesStatus && matchesQuery
  })

  return ConversationsResponseSchema.parse(filteredConversations)
}

async function createConversation(values: CreateConversationValues): Promise<ChatConversation> {
  await new Promise((resolve) => setTimeout(resolve, 140))
  const now = new Date().toISOString()
  const conversation = ChatConversationSchema.parse({
    agent: values.agent,
    channel: values.channel,
    contact: values.contact,
    costUsd: 0.01,
    id: `chat-${values.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now()}`,
    lastActivityAt: now,
    latencyMs: 0,
    messages: [{ content: values.message, id: `msg-${Date.now()}`, role: 'user', timestamp: now }],
    status: 'open',
    tags: ['manual'],
    title: values.title,
  })
  mockConversations = [conversation, ...mockConversations]
  return conversation
}

async function sendMessage(conversationId: string, content: string): Promise<ChatConversation> {
  await new Promise((resolve) => setTimeout(resolve, 180))
  const existingConversation = mockConversations.find((conversation) => conversation.id === conversationId)

  if (!existingConversation) {
    throw new Error('Conversation not found')
  }

  const now = new Date().toISOString()
  const userMessage: ChatMessage = { content, id: `msg-user-${Date.now()}`, role: 'user', timestamp: now }
  const assistantMessage: ChatMessage = {
    content: `Mock ${existingConversation.agent} response: I received "${content}" and would answer using the configured prompts, skills and tools.`,
    id: `msg-assistant-${Date.now()}`,
    role: 'assistant',
    timestamp: new Date(Date.now() + 1000).toISOString(),
  }
  const updatedConversation = ChatConversationSchema.parse({
    ...existingConversation,
    costUsd: Number((existingConversation.costUsd + 0.02).toFixed(2)),
    lastActivityAt: now,
    latencyMs: 860,
    messages: [...existingConversation.messages, userMessage, assistantMessage],
    status: 'open',
  })
  mockConversations = mockConversations.map((conversation) => (conversation.id === conversationId ? updatedConversation : conversation))
  return updatedConversation
}

async function updateConversationStatus(conversationId: string, status: ChatStatus): Promise<ChatConversation> {
  await new Promise((resolve) => setTimeout(resolve, 100))
  const existingConversation = mockConversations.find((conversation) => conversation.id === conversationId)

  if (!existingConversation) {
    throw new Error('Conversation not found')
  }

  const updatedConversation = ChatConversationSchema.parse({ ...existingConversation, lastActivityAt: new Date().toISOString(), status })
  mockConversations = mockConversations.map((conversation) => (conversation.id === conversationId ? updatedConversation : conversation))
  return updatedConversation
}

export function useChatConversations(filters: ChatFilters) {
  return useQuery({
    queryFn: () => fetchConversations(filters),
    queryKey: ['ai-chat', filters],
  })
}

export function useCreateChatConversation() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: createConversation, onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['ai-chat'] }) })
}

export function useSendChatMessage() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ content, conversationId }: { content: string; conversationId: string }) => sendMessage(conversationId, content),
    onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['ai-chat'] }),
  })
}

export function useUpdateChatStatus() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ conversationId, status }: { conversationId: string; status: ChatStatus }) => updateConversationStatus(conversationId, status),
    onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['ai-chat'] }),
  })
}
