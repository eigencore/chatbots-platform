import { describe, expect, it } from 'vitest'
import { PromptApiSchema, PromptAuditEventSchema, PromptSchema, PromptVersionSchema } from './prompt.schema'

const validPrompt = {
  agent: 'Support Core',
  description: 'Primary production prompt.',
  editorMode: 'markdown',
  folder: 'support/production',
  id: 'prompt-support-core',
  name: 'support-core',
  owner: 'Platform Ops',
  status: 'published',
  tags: ['support'],
  template: '# Role',
  updatedAt: '2026-07-08T13:20:00Z',
  variables: ['customer_name'],
  version: 'v14',
}

describe('PromptSchema', () => {
  it('accepts a valid prompt', () => {
    expect(PromptSchema.parse(validPrompt)).toEqual(validPrompt)
  })

  it('accepts optional git metadata from the backend', () => {
    const parsed = PromptSchema.parse({ ...validPrompt, gitCommitSha: 'abc123', versionId: 'ver-1' })
    expect(parsed.gitCommitSha).toBe('abc123')
    expect(parsed.versionId).toBe('ver-1')
  })

  it('accepts archived status', () => {
    expect(PromptSchema.parse({ ...validPrompt, status: 'archived' }).status).toBe('archived')
  })

  it('rejects an unknown status', () => {
    expect(() => PromptSchema.parse({ ...validPrompt, status: 'deleted' })).toThrow()
  })
})

describe('PromptApiSchema', () => {
  it('accepts the documented backend prompt response', () => {
    const prompt = {
      ...validPrompt,
      createdAt: '2026-07-08T13:00:00Z',
      gitCommitSha: null,
      slug: 'support-core',
      status: 'published',
      versionId: 'ver-1',
      workspaceId: 'default',
    }
    expect(PromptApiSchema.parse(prompt).status).toBe('published')
  })

  it('rejects the never-shipped "active" status the old contract documented', () => {
    expect(() => PromptApiSchema.parse({ ...validPrompt, createdAt: '2026-07-08T13:00:00Z', gitCommitSha: null, slug: 'support-core', status: 'active', versionId: 'ver-1', workspaceId: 'default' })).toThrow()
  })
})

describe('PromptVersionSchema', () => {
  it('accepts a version with a null git commit', () => {
    const version = {
      changeSummary: 'initial',
      createdAt: '2026-07-08T13:20:00Z',
      createdBy: 'local-dev',
      editorMode: 'markdown',
      gitCommitSha: null,
      id: 'ver-1',
      promptId: 'prompt-support-core',
      template: '# Role',
      variables: [],
      version: 'v1',
    }
    expect(PromptVersionSchema.parse(version).gitCommitSha).toBeNull()
  })
})

describe('PromptAuditEventSchema', () => {
  it('accepts an audit event with nullable references', () => {
    const event = {
      action: 'prompt.created',
      actorEmail: 'local-dev@chatbots-platform.local',
      actorId: 'local-dev',
      createdAt: '2026-07-08T13:20:00Z',
      diff: '',
      gitCommitSha: null,
      id: 'evt-1',
      promptId: null,
      promptVersionId: null,
    }
    expect(PromptAuditEventSchema.parse(event).promptId).toBeNull()
  })
})
