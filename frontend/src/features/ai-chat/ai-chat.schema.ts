import { z } from 'zod'

export const ConversationStatusSchema = z.enum(['active', 'archived'])
export const ChatMessageRoleSchema = z.enum(['user', 'assistant', 'tool'])

export const TextPartSchema = z.object({ type: z.literal('text'), text: z.string() })
export const ToolUsePartSchema = z.object({ type: z.literal('tool_use'), id: z.string(), input: z.unknown(), name: z.string() })
export const ToolResultPartSchema = z.object({
  content: z.unknown(),
  isError: z.boolean().optional(),
  toolUseId: z.string(),
  type: z.literal('tool_result'),
})
export const MessagePartSchema = z.discriminatedUnion('type', [TextPartSchema, ToolUsePartSchema, ToolResultPartSchema])

export const ConversationSchema = z.object({
  agentId: z.string(),
  createdAt: z.string(),
  id: z.string(),
  status: ConversationStatusSchema,
  title: z.string(),
  updatedAt: z.string(),
  workspaceId: z.string(),
})

export const ChatMessageSchema = z.object({
  contentJson: z.array(MessagePartSchema),
  conversationId: z.string(),
  createdAt: z.string(),
  id: z.string(),
  inputTokens: z.number().nullable(),
  model: z.string().nullable(),
  outputTokens: z.number().nullable(),
  role: ChatMessageRoleSchema,
  stopReason: z.string().nullable(),
})

export const StreamMessageStartSchema = z.object({ id: z.string(), model: z.string().nullable(), role: z.literal('assistant') })
export const StreamTextDeltaSchema = z.object({ delta: z.string() })
export const StreamToolUseStartSchema = z.object({ id: z.string(), name: z.string() })
export const StreamToolResultSchema = z.object({ content: z.unknown(), input: z.unknown(), isError: z.boolean().optional(), name: z.string(), toolUseId: z.string() })
export const StreamUsageSchema = z.object({ costUsd: z.number().nullable(), inputTokens: z.number().nullable(), model: z.string(), outputTokens: z.number().nullable() })
export const StreamMessageEndSchema = z.object({ id: z.string(), stopReason: z.string().nullable() })
export const StreamErrorSchema = z.object({ error: z.string() })

export type ChatMessage = z.infer<typeof ChatMessageSchema>
export type Conversation = z.infer<typeof ConversationSchema>
export type ConversationStatus = z.infer<typeof ConversationStatusSchema>
export type MessagePart = z.infer<typeof MessagePartSchema>
export type StreamUsage = z.infer<typeof StreamUsageSchema>

/** Minimal agent identity shown in the chat UI's agent selector. */
export type Agent = {
  color: string
  description: string
  icon: string
  id: string
  model: string
  name: string
}
