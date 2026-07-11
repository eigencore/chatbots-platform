import { describe, expect, it } from 'vitest'
import { ToolApiSchema, ToolSchema } from './tool.schema'
import { fromToolApi } from './tools.api'

const validToolApi = {
  createdAt: '2026-07-08T13:00:00Z',
  description: 'Reads payment status.',
  id: 'tool-payment-status',
  latestVersion: {
    authMode: 'secret_ref',
    id: 'tool-version-1',
    inputSchemaJson: { properties: { paymentId: { type: 'string' } }, type: 'object' },
    invocationConfigJson: { agents: ['Support Core'], environment: 'production' },
    invocationType: 'http',
    outputSchemaJson: { type: 'object' },
    retryPolicyJson: {},
    secretRef: 'payments-api',
    timeoutMs: 30_000,
    version: 1,
  },
  name: 'payment_status',
  owner: 'Payments',
  slug: 'payment-status',
  status: 'enabled',
  tags: ['payments'],
  updatedAt: '2026-07-08T14:00:00Z',
  workspaceId: 'default',
}

describe('ToolApiSchema', () => {
  it('accepts the documented backend tool response', () => {
    expect(ToolApiSchema.parse(validToolApi).latestVersion.authMode).toBe('secret_ref')
  })
})

describe('ToolSchema transform', () => {
  it('maps backend tool responses into the UI tool shape', () => {
    const tool = fromToolApi(ToolApiSchema.parse(validToolApi))
    expect(ToolSchema.parse(tool).agents).toEqual(['Support Core'])
    expect(tool.invocationType).toBe('http')
    expect(tool.secretRef).toBe('payments-api')
    expect(tool.inputSchema).toContain('paymentId')
  })
})
