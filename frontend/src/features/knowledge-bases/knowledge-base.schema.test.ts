import { describe, expect, it } from 'vitest'
import { fromKnowledgeBaseApi } from './knowledge-bases.api'
import { KnowledgeBaseApiSchema, KnowledgeBaseDocumentApiSchema, KnowledgeBaseSchema, KnowledgeBaseSearchResponseSchema } from './knowledge-base.schema'

const validKnowledgeBaseApi = {
  agentIds: ['agent-support-core'],
  chunkCount: 0,
  chunkOverlap: 50,
  chunkSize: 500,
  createdAt: '2026-07-11T10:00:00Z',
  description: 'Support docs.',
  documentCount: 1,
  embeddingDims: 1536,
  embeddingModel: 'openai/text-embedding-3-small',
  embeddingProvider: 'openai',
  ftsLanguage: 'simple',
  id: 'kb-support',
  lastIndexedAt: null,
  name: 'Support KB',
  owner: 'CX Ops',
  slug: 'support-kb',
  source: 'documents',
  status: 'ready',
  tags: ['support'],
  updatedAt: '2026-07-11T10:05:00Z',
  vectorStore: 'pgvector',
  workspaceId: 'default',
} as const

describe('Knowledge base API schema', () => {
  it('maps documented backend responses into the UI shape', () => {
    const knowledgeBase = fromKnowledgeBaseApi(KnowledgeBaseApiSchema.parse(validKnowledgeBaseApi))
    expect(KnowledgeBaseSchema.parse(knowledgeBase).agents).toEqual(['agent-support-core'])
    expect(knowledgeBase.embeddingDims).toBe(1536)
    expect(knowledgeBase.lastIndexedAt).toBe('')
  })

  it('accepts documented storage document responses', () => {
    expect(KnowledgeBaseDocumentApiSchema.parse({
      content: 'Hello',
      createdAt: '2026-07-11T10:00:00Z',
      id: 'doc-1',
      knowledgeBaseId: 'kb-support',
      mimeType: 'text/plain',
      chunkCount: 0,
      errorMessage: null,
      sourceType: 'text',
      sourceUri: '',
      status: 'pending',
      title: 'Doc',
      updatedAt: '2026-07-11T10:05:00Z',
    }).status).toBe('pending')
  })

  it('accepts documented search responses with per-leg ranks', () => {
    expect(KnowledgeBaseSearchResponseSchema.parse({
      mode: 'hybrid',
      results: [{
        chunkId: 'chunk-1',
        chunkIndex: 0,
        content: 'Refunds are processed in 5 business days.',
        documentId: 'doc-1',
        documentName: 'Refund Policy',
        keywordRank: 2,
        metadataJson: { section: 'refunds' },
        score: 0.0322,
        semanticRank: 1,
      }],
    }).results[0]?.semanticRank).toBe(1)
  })
})
