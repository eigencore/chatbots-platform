import { describe, expect, it } from 'vitest'
import type { ChatMessage } from './ai-chat.schema'
import { collectToolActivity, formatTurnDuration, groupChatTurns } from './ai-chat-view'

describe('AI chat message presentation', () => {
  it('groups assistant and tool messages into one turn', () => {
    const messages = [
      message('user-1', 'user', [{ text: 'Check payment', type: 'text' }]),
      message('assistant-1', 'assistant', [{ id: 'tool-1', input: { id: 'PAY-1' }, name: 'payment_status', type: 'tool_use' }]),
      message('tool-1', 'tool', [{ content: { status: 'paid' }, toolUseId: 'tool-1', type: 'tool_result' }]),
      message('assistant-2', 'assistant', [{ text: 'Payment is complete.', type: 'text' }]),
      message('user-2', 'user', [{ text: 'Thanks', type: 'text' }]),
    ]

    const turns = groupChatTurns(messages)

    expect(turns.map((turn) => turn.role)).toEqual(['user', 'assistant', 'user'])
    expect(turns[1]?.messages.map((item) => item.id)).toEqual(['assistant-1', 'tool-1', 'assistant-2'])
  })

  it('merges tool calls and results into compact activity records', () => {
    const messages = [
      message('assistant-1', 'assistant', [{ id: 'tool-1', input: { id: 'PAY-1' }, name: 'payment_status', type: 'tool_use' }]),
      message('tool-1', 'tool', [{ content: { status: 'failed' }, isError: true, toolUseId: 'tool-1', type: 'tool_result' }]),
    ]

    expect(collectToolActivity(messages)).toEqual([{
      id: 'tool-1',
      input: { id: 'PAY-1' },
      isError: true,
      name: 'payment_status',
      result: { status: 'failed' },
    }])
  })

  it('formats elapsed assistant turn time for thought disclosure', () => {
    const messages = [
      { ...message('assistant-1', 'assistant', []), createdAt: '2026-07-17T12:00:00.000Z' },
      { ...message('assistant-2', 'assistant', []), createdAt: '2026-07-17T12:00:02.200Z' },
    ]

    expect(formatTurnDuration(messages)).toBe('2s')
    expect(formatTurnDuration([messages[0]!])).toBe('<1s')
  })
})

function message(id: string, role: ChatMessage['role'], contentJson: ChatMessage['contentJson']): ChatMessage {
  return {
    contentJson,
    conversationId: 'conversation-1',
    createdAt: '2026-07-17T12:00:00Z',
    id,
    inputTokens: null,
    model: role === 'assistant' ? 'anthropic/claude-sonnet-4-5' : null,
    outputTokens: null,
    role,
    stopReason: null,
  }
}
