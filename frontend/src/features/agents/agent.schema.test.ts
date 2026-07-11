import { describe, expect, it } from 'vitest'
import { AgentApiSchema, AgentSchema } from './agent.schema'
import { fromAgentApi } from './agents.api'

const validAgentApi = {
  color: '#4A70A9',
  createdAt: '2026-07-08T13:00:00Z',
  description: 'Primary support agent.',
  icon: 'robot',
  id: 'agent-support-core',
  latestVersion: {
    configJson: {
      enableKbPreretrieval: true,
      kbIds: ['kb-support'],
      mcpServerIds: [],
      skillIds: ['skill-support'],
      soulEnabled: false,
      toolIds: ['tool-payment-status'],
    },
    id: 'agent-version-1',
    maxSteps: 10,
    modelId: 'anthropic/claude-sonnet-4-5',
    promptRef: 'support-core',
    promptVersion: 2,
    responseMode: 'text',
    routingMode: 'tool_use',
    temperature: 0.2,
    version: 1,
  },
  name: 'Support Core',
  owner: 'Platform Ops',
  slug: 'support-core',
  status: 'active',
  updatedAt: '2026-07-08T14:00:00Z',
  workspaceId: 'default',
}

describe('AgentApiSchema', () => {
  it('accepts the documented backend agent response', () => {
    expect(AgentApiSchema.parse(validAgentApi).latestVersion.promptRef).toBe('support-core')
  })
})

describe('AgentSchema transform', () => {
  it('maps backend agent responses into the UI agent shape', () => {
    const agent = fromAgentApi(AgentApiSchema.parse(validAgentApi))
    expect(AgentSchema.parse(agent).toolIds).toEqual(['tool-payment-status'])
    expect(agent.model).toBe('anthropic/claude-sonnet-4-5')
  })
})
