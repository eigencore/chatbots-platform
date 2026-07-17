import type { ChatMessage } from './ai-chat.schema'

export type ChatTurn = {
  id: string
  messages: ChatMessage[]
  role: 'assistant' | 'user'
}

export type ToolActivity = {
  id: string
  input?: unknown
  isError: boolean
  name: string
  result?: unknown
}

export function groupChatTurns(messages: ChatMessage[]): ChatTurn[] {
  const turns: ChatTurn[] = []

  for (const message of messages) {
    if (message.role === 'user') {
      turns.push({ id: message.id, messages: [message], role: 'user' })
      continue
    }

    const currentTurn = turns.at(-1)
    if (currentTurn?.role === 'assistant') {
      currentTurn.messages.push(message)
    } else {
      turns.push({ id: message.id, messages: [message], role: 'assistant' })
    }
  }

  return turns
}

export function collectToolActivity(messages: ChatMessage[]): ToolActivity[] {
  const activity = new Map<string, ToolActivity>()

  for (const message of messages) {
    for (const part of message.contentJson) {
      if (part.type === 'tool_use') {
        activity.set(part.id, {
          ...activity.get(part.id),
          id: part.id,
          input: part.input,
          isError: activity.get(part.id)?.isError ?? false,
          name: part.name,
        })
      }

      if (part.type === 'tool_result') {
        const existing = activity.get(part.toolUseId)
        activity.set(part.toolUseId, {
          id: part.toolUseId,
          input: existing?.input,
          isError: part.isError ?? false,
          name: existing?.name ?? 'Tool',
          result: part.content,
        })
      }
    }
  }

  return [...activity.values()]
}
