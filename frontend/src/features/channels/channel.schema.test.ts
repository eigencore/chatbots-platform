import { describe, expect, it } from 'vitest'
import { fromChannelApi } from './channels.api'
import { ChannelApiSchema, ChannelSchema } from './channel.schema'

const validChannelApi = {
  agentId: 'agent-support-core',
  configJson: { inboxId: 'inbox-1' },
  createdAt: '2026-07-11T10:00:00Z',
  description: 'Support inbox.',
  eventCount24h: 12,
  id: 'channel-intercom',
  inbox: 'Support',
  lastEventAt: null,
  name: 'Intercom Support',
  owner: 'CX Ops',
  provider: 'intercom',
  secretRef: null,
  slug: 'intercom-support',
  status: 'connected',
  tags: ['support'],
  updatedAt: '2026-07-11T10:05:00Z',
  webhookUrl: '/api/v1/channels/channel-intercom/webhook',
  workspaceId: 'default',
} as const

describe('Channel API schema', () => {
  it('maps nullable backend dates into the UI shape', () => {
    const channel = fromChannelApi(ChannelApiSchema.parse(validChannelApi))
    expect(ChannelSchema.parse(channel).agent).toBe('agent-support-core')
    expect(channel.lastEventAt).toBe('')
  })
})
