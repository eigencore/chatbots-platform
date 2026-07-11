import { describe, expect, it } from 'vitest'
import { fromContactApi } from './contacts.api'
import { ContactApiSchema, ContactSchema } from './contact.schema'

const validContactApi = {
  consent: 'granted',
  conversationCount: 3,
  createdAt: '2026-07-11T10:00:00Z',
  email: 'user@example.test',
  externalId: 'intercom-user-1',
  id: 'contact-1',
  lastSeenAt: null,
  name: 'User One',
  owner: 'CX Ops',
  phone: '+15550000000',
  primaryChannel: 'intercom',
  segments: ['vip'],
  status: 'active',
  tags: ['support'],
  updatedAt: '2026-07-11T10:05:00Z',
  workspaceId: 'default',
} as const

describe('Contact API schema', () => {
  it('maps consent and nullable dates into the UI shape', () => {
    const contact = fromContactApi(ContactApiSchema.parse(validContactApi))
    expect(ContactSchema.parse(contact).workspaceConsent).toBe('granted')
    expect(contact.lastSeenAt).toBe('')
  })
})
