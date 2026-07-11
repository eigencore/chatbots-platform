import { z } from 'zod'

export const ChatStatusSchema = z.enum(['open', 'resolved', 'escalated'])
export const ChatChannelSchema = z.enum(['intercom', 'webchat', 'slack', 'api'])
export const ChatMessageRoleSchema = z.enum(['user', 'assistant', 'system'])

export const ChatMessageSchema = z.object({
  content: z.string(),
  id: z.string(),
  role: ChatMessageRoleSchema,
  timestamp: z.string(),
})

export const ChatConversationSchema = z.object({
  agent: z.string(),
  channel: ChatChannelSchema,
  contact: z.string(),
  costUsd: z.number(),
  id: z.string(),
  lastActivityAt: z.string(),
  latencyMs: z.number(),
  messages: z.array(ChatMessageSchema),
  status: ChatStatusSchema,
  tags: z.array(z.string()),
  title: z.string(),
})

export type ChatChannel = z.infer<typeof ChatChannelSchema>
export type ChatConversation = z.infer<typeof ChatConversationSchema>
export type ChatMessage = z.infer<typeof ChatMessageSchema>
export type ChatStatus = z.infer<typeof ChatStatusSchema>
