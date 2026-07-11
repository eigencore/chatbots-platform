import { describe, expect, it } from 'vitest'
import { fromMcpServerApi } from './mcp-servers.api'
import { McpServerApiSchema, McpServerSchema } from './mcp-server.schema'

const validServerApi = {
  agentIds: ['agent-support-core'],
  authMode: 'api_key',
  createdAt: '2026-07-11T10:00:00Z',
  description: 'Payment tools.',
  endpoint: 'https://mcp.example.test/payments',
  headersJson: {},
  id: 'mcp-payments',
  lastCheckedAt: null,
  lastHeartbeatAt: null,
  name: 'Payments MCP',
  owner: 'Payments',
  secretRef: null,
  slug: 'payments-mcp',
  status: 'healthy',
  tags: ['payments'],
  timeoutMs: 10000,
  toolCount: 2,
  transport: 'http',
  updatedAt: '2026-07-11T10:05:00Z',
  workspaceId: 'default',
} as const

describe('MCP server API schema', () => {
  it('maps documented backend responses into the UI shape', () => {
    const server = fromMcpServerApi(McpServerApiSchema.parse(validServerApi))
    expect(McpServerSchema.parse(server).agents).toEqual(['agent-support-core'])
    expect(server.lastHeartbeatAt).toBe('')
  })
})
