import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { apiRequest, getWorkspaceId } from '../../lib/api-client'
import {
  KnowledgeBaseApiSchema,
  KnowledgeBaseDocumentApiSchema,
  KnowledgeBaseFormSchema,
  KnowledgeBaseSearchResponseSchema,
  KnowledgeBaseSchema,
  type KnowledgeBase,
  type KnowledgeBaseApi,
  type KnowledgeBaseDocumentApi,
  type KnowledgeBaseFormValues,
  type KnowledgeBaseSearchMode,
  type KnowledgeBaseSearchResponse,
  type KnowledgeBaseSource,
  type KnowledgeBaseStatus,
} from './knowledge-base.schema'

const KnowledgeBasesResponseSchema = z.array(KnowledgeBaseApiSchema)
const KnowledgeBaseDocumentsResponseSchema = z.array(KnowledgeBaseDocumentApiSchema)
const DeleteKnowledgeBaseResponseSchema = z.object({ status: z.literal('archived') })
const DeleteKnowledgeBaseDocumentResponseSchema = z.object({ status: z.literal('deleted') })

type KnowledgeBaseFilters = {
  query: string
  source: KnowledgeBaseSource | 'all'
  status: KnowledgeBaseStatus | 'all'
}

type CreateKnowledgeBaseDocumentValues = {
  content?: string
  mimeType?: string
  sourceUri?: string
  sourceType?: 'text' | 'url' | 'file'
  title: string
}

type SearchKnowledgeBaseValues = {
  efSearch?: number
  mode: KnowledgeBaseSearchMode
  query: string
  topK: number
}

async function createKnowledgeBase(values: KnowledgeBaseFormValues): Promise<KnowledgeBase> {
  const parsedValues = KnowledgeBaseFormSchema.parse(values)
  return fromKnowledgeBaseApi(
    await apiRequest('/api/v1/knowledge-bases', { body: toBackendPayload(parsedValues), method: 'POST', responseSchema: KnowledgeBaseApiSchema }),
  )
}

async function updateKnowledgeBase(knowledgeBaseId: string, values: KnowledgeBaseFormValues): Promise<KnowledgeBase> {
  const parsedValues = KnowledgeBaseFormSchema.parse(values)
  return fromKnowledgeBaseApi(
    await apiRequest(`/api/v1/knowledge-bases/${knowledgeBaseId}`, {
      body: toBackendPayload(parsedValues),
      method: 'PATCH',
      responseSchema: KnowledgeBaseApiSchema,
    }),
  )
}

async function deleteKnowledgeBase(knowledgeBaseId: string): Promise<void> {
  await apiRequest(`/api/v1/knowledge-bases/${knowledgeBaseId}`, { method: 'DELETE', responseSchema: DeleteKnowledgeBaseResponseSchema })
}

async function fetchKnowledgeBases(filters: KnowledgeBaseFilters): Promise<KnowledgeBase[]> {
  const knowledgeBases = (await apiRequest('/api/v1/knowledge-bases', { responseSchema: KnowledgeBasesResponseSchema })).map(fromKnowledgeBaseApi)
  const normalizedQuery = filters.query.trim().toLowerCase()

  return knowledgeBases.filter((knowledgeBase) => {
    const matchesSource = filters.source === 'all' || knowledgeBase.source === filters.source
    const matchesStatus = filters.status === 'all' || knowledgeBase.status === filters.status
    const matchesQuery = normalizedQuery.length === 0 || [
      knowledgeBase.name,
      knowledgeBase.description,
      knowledgeBase.owner,
      knowledgeBase.vectorStore,
      knowledgeBase.embeddingModel,
      ...knowledgeBase.tags,
      ...knowledgeBase.agents,
    ].some((value) => value.toLowerCase().includes(normalizedQuery))

    return matchesSource && matchesStatus && matchesQuery
  })
}

async function fetchKnowledgeBaseDocuments(knowledgeBaseId: string): Promise<KnowledgeBaseDocumentApi[]> {
  return apiRequest(`/api/v1/knowledge-bases/${knowledgeBaseId}/documents`, { responseSchema: KnowledgeBaseDocumentsResponseSchema })
}

async function createKnowledgeBaseDocument(knowledgeBaseId: string, values: CreateKnowledgeBaseDocumentValues): Promise<KnowledgeBaseDocumentApi> {
  return apiRequest(`/api/v1/knowledge-bases/${knowledgeBaseId}/documents`, {
    body: values,
    method: 'POST',
    responseSchema: KnowledgeBaseDocumentApiSchema,
  })
}

async function searchKnowledgeBase(knowledgeBaseId: string, values: SearchKnowledgeBaseValues): Promise<KnowledgeBaseSearchResponse> {
  return apiRequest(`/api/v1/knowledge-bases/${knowledgeBaseId}/search`, {
    body: values,
    method: 'POST',
    responseSchema: KnowledgeBaseSearchResponseSchema,
  })
}

async function deleteKnowledgeBaseDocument(knowledgeBaseId: string, documentId: string): Promise<void> {
  await apiRequest(`/api/v1/knowledge-bases/${knowledgeBaseId}/documents/${documentId}`, {
    method: 'DELETE',
    responseSchema: DeleteKnowledgeBaseDocumentResponseSchema,
  })
}

export function fromKnowledgeBaseApi(knowledgeBase: KnowledgeBaseApi): KnowledgeBase {
  return KnowledgeBaseSchema.parse({
    agents: knowledgeBase.agentIds,
    chunkCount: knowledgeBase.chunkCount,
    chunkOverlap: knowledgeBase.chunkOverlap,
    chunkSize: knowledgeBase.chunkSize,
    description: knowledgeBase.description,
    documentCount: knowledgeBase.documentCount,
    embeddingDims: knowledgeBase.embeddingDims,
    embeddingModel: knowledgeBase.embeddingModel,
    embeddingProvider: knowledgeBase.embeddingProvider,
    ftsLanguage: knowledgeBase.ftsLanguage,
    id: knowledgeBase.id,
    lastIndexedAt: knowledgeBase.lastIndexedAt ?? '',
    name: knowledgeBase.name,
    owner: knowledgeBase.owner,
    source: knowledgeBase.source,
    status: knowledgeBase.status,
    tags: knowledgeBase.tags,
    vectorStore: knowledgeBase.vectorStore,
  })
}

function toBackendPayload(values: KnowledgeBaseFormValues) {
  return {
    agentIds: values.agents,
    description: values.description,
    chunkOverlap: values.chunkOverlap,
    chunkSize: values.chunkSize,
    embeddingDims: values.embeddingDims,
    embeddingModel: values.embeddingModel,
    embeddingProvider: values.embeddingProvider,
    ftsLanguage: values.ftsLanguage,
    name: values.name,
    owner: values.owner,
    source: values.source,
    status: values.status,
    tags: values.tags,
  }
}

export function useKnowledgeBases(filters: KnowledgeBaseFilters) {
  return useQuery({ queryFn: () => fetchKnowledgeBases(filters), queryKey: ['knowledge-bases', getWorkspaceId(), filters] })
}

export function useKnowledgeBaseDocuments(knowledgeBaseId: string | null) {
  return useQuery({
    enabled: Boolean(knowledgeBaseId),
    queryFn: () => fetchKnowledgeBaseDocuments(knowledgeBaseId ?? ''),
    queryKey: ['knowledge-base-documents', getWorkspaceId(), knowledgeBaseId],
    refetchInterval: (query) => query.state.data?.some((document) => document.status === 'pending' || document.status === 'processing') ? 3000 : false,
  })
}

export function useCreateKnowledgeBase() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: createKnowledgeBase, onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] }) })
}

export function useUpdateKnowledgeBase() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ knowledgeBaseId, values }: { knowledgeBaseId: string; values: KnowledgeBaseFormValues }) => updateKnowledgeBase(knowledgeBaseId, values),
    onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] }),
  })
}

export function useDeleteKnowledgeBase() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: deleteKnowledgeBase, onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] }) })
}

export function useCreateKnowledgeBaseDocument() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ knowledgeBaseId, values }: { knowledgeBaseId: string; values: CreateKnowledgeBaseDocumentValues }) => createKnowledgeBaseDocument(knowledgeBaseId, values),
    onSuccess: async (_document, variables) => {
      await queryClient.invalidateQueries({ queryKey: ['knowledge-base-documents', getWorkspaceId(), variables.knowledgeBaseId] })
      await queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] })
    },
  })
}

export function useDeleteKnowledgeBaseDocument() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ documentId, knowledgeBaseId }: { documentId: string; knowledgeBaseId: string }) => deleteKnowledgeBaseDocument(knowledgeBaseId, documentId),
    onSuccess: async (_result, variables) => {
      await queryClient.invalidateQueries({ queryKey: ['knowledge-base-documents', getWorkspaceId(), variables.knowledgeBaseId] })
      await queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] })
    },
  })
}

export function useSearchKnowledgeBase() {
  return useMutation({
    mutationFn: ({ knowledgeBaseId, values }: { knowledgeBaseId: string; values: SearchKnowledgeBaseValues }) => searchKnowledgeBase(knowledgeBaseId, values),
  })
}
