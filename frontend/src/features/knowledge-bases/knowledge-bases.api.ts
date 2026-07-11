import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import {
  KnowledgeBaseFormSchema,
  KnowledgeBaseSchema,
  type KnowledgeBase,
  type KnowledgeBaseFormValues,
  type KnowledgeBaseSource,
  type KnowledgeBaseStatus,
} from './knowledge-base.schema'

let mockKnowledgeBases: KnowledgeBase[] = [
  {
    agents: ['Support Core', 'Escalation Policy'],
    chunkCount: 18420,
    description: 'Production support policies, repayment flows, refunds, delays and escalation criteria.',
    embeddingModel: 'text-embedding-3-large',
    id: 'kb-support-policy',
    lastIndexedAt: '2026-07-08T11:30:00Z',
    name: 'Support Policy Library',
    owner: 'CX Ops',
    source: 'documents',
    status: 'ready',
    tags: ['support', 'policy', 'production'],
    vectorStore: 'vespa/support-policy',
  },
  {
    agents: ['Risk Triage'],
    chunkCount: 5720,
    description: 'Risk playbooks, fraud reason codes and analyst handoff requirements for internal review.',
    embeddingModel: 'text-embedding-3-small',
    id: 'kb-risk-playbook',
    lastIndexedAt: '2026-07-08T09:45:00Z',
    name: 'Risk Playbook',
    owner: 'Risk',
    source: 'manual',
    status: 'indexing',
    tags: ['risk', 'internal'],
    vectorStore: 'vespa/risk-playbook',
  },
  {
    agents: ['Ops QA'],
    chunkCount: 2130,
    description: 'Conversation QA rubric, coaching examples and failure category definitions.',
    embeddingModel: 'text-embedding-3-small',
    id: 'kb-quality-rubric',
    lastIndexedAt: '2026-07-05T16:10:00Z',
    name: 'Quality Rubric',
    owner: 'Quality',
    source: 'documents',
    status: 'ready',
    tags: ['qa', 'rubric'],
    vectorStore: 'vespa/quality-rubric',
  },
  {
    agents: [],
    chunkCount: 0,
    description: 'Public help center crawl used for grounding answers with customer-facing language.',
    embeddingModel: 'text-embedding-3-large',
    id: 'kb-help-center',
    lastIndexedAt: '2026-07-02T08:20:00Z',
    name: 'Help Center Crawl',
    owner: 'Platform Ops',
    source: 'website',
    status: 'failed',
    tags: ['web', 'help-center'],
    vectorStore: 'vespa/help-center',
  },
]

const KnowledgeBasesResponseSchema = z.array(KnowledgeBaseSchema)

type KnowledgeBaseFilters = {
  query: string
  source: KnowledgeBaseSource | 'all'
  status: KnowledgeBaseStatus | 'all'
}

async function createKnowledgeBase(values: KnowledgeBaseFormValues): Promise<KnowledgeBase> {
  await new Promise((resolve) => setTimeout(resolve, 160))
  const parsedValues = KnowledgeBaseFormSchema.parse(values)
  const knowledgeBase = KnowledgeBaseSchema.parse({
    ...parsedValues,
    id: `kb-${parsedValues.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now()}`,
    lastIndexedAt: new Date().toISOString(),
  })
  mockKnowledgeBases = [knowledgeBase, ...mockKnowledgeBases]
  return knowledgeBase
}

async function updateKnowledgeBase(knowledgeBaseId: string, values: KnowledgeBaseFormValues): Promise<KnowledgeBase> {
  await new Promise((resolve) => setTimeout(resolve, 160))
  const parsedValues = KnowledgeBaseFormSchema.parse(values)
  const existingKnowledgeBase = mockKnowledgeBases.find((knowledgeBase) => knowledgeBase.id === knowledgeBaseId)

  if (!existingKnowledgeBase) {
    throw new Error('Knowledge base not found')
  }

  const updatedKnowledgeBase = KnowledgeBaseSchema.parse({ ...existingKnowledgeBase, ...parsedValues })
  mockKnowledgeBases = mockKnowledgeBases.map((knowledgeBase) => (knowledgeBase.id === knowledgeBaseId ? updatedKnowledgeBase : knowledgeBase))
  return updatedKnowledgeBase
}

async function fetchKnowledgeBases(filters: KnowledgeBaseFilters): Promise<KnowledgeBase[]> {
  await new Promise((resolve) => setTimeout(resolve, 100))

  const normalizedQuery = filters.query.trim().toLowerCase()
  const filteredKnowledgeBases = mockKnowledgeBases.filter((knowledgeBase) => {
    const matchesSource = filters.source === 'all' || knowledgeBase.source === filters.source
    const matchesStatus = filters.status === 'all' || knowledgeBase.status === filters.status
    const matchesQuery =
      normalizedQuery.length === 0 ||
      [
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

  return KnowledgeBasesResponseSchema.parse(filteredKnowledgeBases)
}

export function useKnowledgeBases(filters: KnowledgeBaseFilters) {
  return useQuery({
    queryFn: () => fetchKnowledgeBases(filters),
    queryKey: ['knowledge-bases', filters],
  })
}

export function useCreateKnowledgeBase() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: createKnowledgeBase, onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] }) })
}

export function useUpdateKnowledgeBase() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ knowledgeBaseId, values }: { knowledgeBaseId: string; values: KnowledgeBaseFormValues }) =>
      updateKnowledgeBase(knowledgeBaseId, values),
    onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] }),
  })
}
