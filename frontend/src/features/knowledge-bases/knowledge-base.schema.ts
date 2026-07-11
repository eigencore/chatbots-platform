import { z } from 'zod'

export const KnowledgeBaseStatusSchema = z.enum(['ready', 'indexing', 'failed', 'draft', 'archived'])
export const KnowledgeBaseSourceSchema = z.enum(['documents', 'website', 'database', 'manual'])

export const KnowledgeBaseSchema = z.object({
  agents: z.array(z.string()),
  chunkCount: z.number(),
  chunkOverlap: z.number(),
  chunkSize: z.number(),
  description: z.string(),
  documentCount: z.number(),
  embeddingDims: z.number(),
  embeddingModel: z.string(),
  embeddingProvider: z.enum(['openai', 'google']),
  ftsLanguage: z.string(),
  id: z.string(),
  lastIndexedAt: z.string(),
  name: z.string(),
  owner: z.string(),
  source: KnowledgeBaseSourceSchema,
  status: KnowledgeBaseStatusSchema,
  tags: z.array(z.string()),
  vectorStore: z.string(),
})

export const KnowledgeBaseApiSchema = z.object({
  agentIds: z.array(z.string()),
  chunkCount: z.number(),
  chunkOverlap: z.number(),
  chunkSize: z.number(),
  createdAt: z.string(),
  description: z.string(),
  documentCount: z.number(),
  embeddingDims: z.number(),
  embeddingModel: z.string(),
  embeddingProvider: z.enum(['openai', 'google']),
  ftsLanguage: z.string(),
  id: z.string(),
  lastIndexedAt: z.string().nullable(),
  name: z.string(),
  owner: z.string(),
  slug: z.string(),
  source: KnowledgeBaseSourceSchema,
  status: KnowledgeBaseStatusSchema,
  tags: z.array(z.string()),
  updatedAt: z.string(),
  vectorStore: z.string(),
  workspaceId: z.string(),
})

export const KnowledgeBaseDocumentApiSchema = z.object({
  content: z.string(),
  createdAt: z.string(),
  id: z.string(),
  knowledgeBaseId: z.string(),
  mimeType: z.string(),
  sourceUri: z.string(),
  chunkCount: z.number(),
  errorMessage: z.string().nullable(),
  sourceType: z.enum(['text', 'url', 'file']),
  status: z.enum(['pending', 'processing', 'ready', 'failed', 'dead_lettered']),
  title: z.string(),
  updatedAt: z.string(),
})

export const KnowledgeBaseSearchModeSchema = z.enum(['hybrid', 'semantic', 'keyword'])

export const KnowledgeBaseSearchResultSchema = z.object({
  chunkId: z.string(),
  chunkIndex: z.number(),
  content: z.string(),
  documentId: z.string(),
  documentName: z.string(),
  keywordRank: z.number().nullable(),
  metadataJson: z.unknown(),
  score: z.number(),
  semanticRank: z.number().nullable(),
})

export const KnowledgeBaseSearchResponseSchema = z.object({
  mode: KnowledgeBaseSearchModeSchema,
  results: z.array(KnowledgeBaseSearchResultSchema),
})

export const KnowledgeBaseFormSchema = KnowledgeBaseSchema.omit({ id: true, lastIndexedAt: true })

export type KnowledgeBase = z.infer<typeof KnowledgeBaseSchema>
export type KnowledgeBaseApi = z.infer<typeof KnowledgeBaseApiSchema>
export type KnowledgeBaseDocumentApi = z.infer<typeof KnowledgeBaseDocumentApiSchema>
export type KnowledgeBaseFormValues = z.infer<typeof KnowledgeBaseFormSchema>
export type KnowledgeBaseSearchMode = z.infer<typeof KnowledgeBaseSearchModeSchema>
export type KnowledgeBaseSearchResponse = z.infer<typeof KnowledgeBaseSearchResponseSchema>
export type KnowledgeBaseSearchResult = z.infer<typeof KnowledgeBaseSearchResultSchema>
export type KnowledgeBaseStatus = z.infer<typeof KnowledgeBaseStatusSchema>
export type KnowledgeBaseSource = z.infer<typeof KnowledgeBaseSourceSchema>
