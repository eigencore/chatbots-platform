import { describe, expect, it } from 'vitest'
import { fromSkillApi } from './skills.api'
import { SkillApiSchema, SkillSchema } from './skill.schema'

const validSkillApi = {
  agentIds: ['agent-support-core'],
  category: 'Support',
  createdAt: '2026-07-11T10:00:00Z',
  description: 'Handles support questions.',
  expectedContext: 'Conversation history.',
  id: 'skill-support',
  instructions: 'Answer clearly.',
  name: 'Support',
  outputBehavior: 'Concise answer.',
  owner: 'CX Ops',
  promptBindings: [{ promptId: 'prompt-support', promptName: 'support', promptVersion: 'v1', role: 'primary' }],
  relatedToolIds: ['tool-ticket'],
  slug: 'support',
  status: 'active',
  tags: ['support'],
  updatedAt: '2026-07-11T10:05:00Z',
  workspaceId: 'default',
} as const

describe('Skill API schema', () => {
  it('maps documented backend responses into the UI shape', () => {
    const skill = fromSkillApi(SkillApiSchema.parse(validSkillApi))
    expect(SkillSchema.parse(skill).agents).toEqual(['agent-support-core'])
    expect(skill.relatedTools).toEqual(['tool-ticket'])
  })
})
