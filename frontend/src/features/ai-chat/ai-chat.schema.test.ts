import { afterEach, describe, expect, it, vi } from 'vitest'
import { setWorkspaceId } from '../../lib/api-client'
import { sendChatMessageStream } from './ai-chat.api'
import { ChatMessageSchema, ConversationSchema } from './ai-chat.schema'

afterEach(() => {
  setWorkspaceId('')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('AI chat schemas', () => {
  it('accepts documented conversation and message responses', () => {
    expect(ConversationSchema.parse({
      agentId: 'agent-support-core',
      createdAt: '2026-07-11T10:00:00Z',
      id: 'conv-1',
      status: 'active',
      title: 'Support chat',
      updatedAt: '2026-07-11T10:01:00Z',
      workspaceId: 'workspace-1',
    }).status).toBe('active')

    expect(ChatMessageSchema.parse({
      contentJson: [
        { text: 'Looking it up.', type: 'text' },
        { id: 'toolu-1', input: { id: 'PAY-1' }, name: 'payment_status', type: 'tool_use' },
        { content: { status: 'paid' }, toolUseId: 'toolu-1', type: 'tool_result' },
      ],
      conversationId: 'conv-1',
      createdAt: '2026-07-11T10:01:00Z',
      id: 'msg-1',
      inputTokens: 100,
      model: 'anthropic/claude-sonnet-4-5',
      outputTokens: 20,
      role: 'assistant',
      stopReason: 'end_turn',
    }).contentJson).toHaveLength(3)
  })
})

describe('sendChatMessageStream', () => {
  it('parses documented SSE events into streaming state', async () => {
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode([
          'event: message_start',
          'data: {"id":"msg-a","role":"assistant","model":"anthropic/claude-sonnet-4-5"}',
          '',
          'event: text_delta',
          'data: {"delta":"Hello"}',
          '',
          'event: tool_use_start',
          'data: {"id":"toolu-1","name":"payment_status"}',
          '',
          'event: tool_result',
          'data: {"toolUseId":"toolu-1","name":"payment_status","input":{"id":"PAY-1"},"content":{"status":"paid"}}',
          '',
          'event: usage',
          'data: {"model":"anthropic/claude-sonnet-4-5","inputTokens":10,"outputTokens":5,"costUsd":0.001}',
          '',
          'event: message_end',
          'data: {"id":"msg-a","stopReason":"end_turn"}',
          '',
        ].join('\n')))
        controller.close()
      },
    })
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(new Response(stream, { status: 200 })))
    setWorkspaceId('workspace-1')

    const states: string[] = []
    const result = await sendChatMessageStream('conv-1', 'hello', new AbortController().signal, {
      onEvent: (state) => states.push(state.text),
    })

    expect(result.text).toBe('Hello')
    expect(result.tools[0]).toMatchObject({ name: 'payment_status', pending: false })
    expect(result.usage?.costUsd).toBe(0.001)
    expect(result.stopReason).toBe('end_turn')
    expect(states).toContain('Hello')
  })
})
