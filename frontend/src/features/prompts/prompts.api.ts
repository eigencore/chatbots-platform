import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { apiRequest, getWorkspaceId } from '../../lib/api-client'
import {
  PromptAuditEventSchema,
  PromptApiSchema,
  PromptFormSchema,
  PromptSchema,
  PromptVersionSchema,
  type Prompt,
  type PromptApi,
  type PromptAuditEvent,
  type PromptFormValues,
  type PromptStatus,
  type PromptVersion,
} from './prompt.schema'

const PromptsResponseSchema = z.array(PromptApiSchema)
const PromptVersionsResponseSchema = z.array(PromptVersionSchema)
const PromptAuditResponseSchema = z.array(PromptAuditEventSchema)
const DeletePromptResponseSchema = z.object({ status: z.literal('deleted') })

type PromptFilters = {
  folder: string
  query: string
  status: PromptStatus | 'all'
}

function toBackendPayload(values: PromptFormValues) {
  const parsed = PromptFormSchema.parse(values)
  return {
    agent: parsed.agent,
    description: parsed.description,
    editorMode: parsed.editorMode,
    folder: parsed.folder,
    name: parsed.name,
    owner: parsed.owner,
    status: parsed.status === 'published' ? 'active' : parsed.status,
    tags: parsed.tags,
    template: parsed.template,
    variables: parsed.variables,
  }
}

export function fromPromptApi(prompt: PromptApi): Prompt {
  return PromptSchema.parse({
    agent: prompt.agent,
    description: prompt.description,
    editorMode: prompt.editorMode,
    folder: prompt.folder,
    gitCommitSha: prompt.gitCommitSha,
    id: prompt.id,
    name: prompt.name,
    owner: prompt.owner,
    status: prompt.status === 'active' ? 'published' : prompt.status === 'deleted' ? 'archived' : prompt.status,
    tags: prompt.tags,
    template: prompt.template,
    updatedAt: prompt.updatedAt,
    variables: prompt.variables,
    version: prompt.version,
    versionId: prompt.versionId,
  })
}

async function fetchPrompts(filters: PromptFilters): Promise<Prompt[]> {
  const prompts = (await apiRequest('/api/v1/prompts', { responseSchema: PromptsResponseSchema })).map(fromPromptApi)
  const normalizedQuery = filters.query.trim().toLowerCase()
  return prompts.filter((prompt) => {
    const matchesStatus = filters.status === 'all' || prompt.status === filters.status
    const matchesFolder = filters.folder === 'all' || prompt.folder === filters.folder
    const matchesQuery =
      normalizedQuery.length === 0 ||
      [prompt.name, prompt.description, prompt.agent, prompt.owner, prompt.version, prompt.folder, ...prompt.tags].some((value) =>
        value.toLowerCase().includes(normalizedQuery),
      )

    return matchesStatus && matchesFolder && matchesQuery
  })
}

async function createPrompt(values: PromptFormValues): Promise<Prompt> {
  return fromPromptApi(await apiRequest('/api/v1/prompts', { body: toBackendPayload(values), method: 'POST', responseSchema: PromptApiSchema }))
}

async function updatePrompt(promptId: string, values: PromptFormValues): Promise<Prompt> {
  return fromPromptApi(
    await apiRequest(`/api/v1/prompts/${promptId}`, { body: toBackendPayload(values), method: 'PATCH', responseSchema: PromptApiSchema }),
  )
}

async function deletePrompt(promptId: string): Promise<void> {
  await apiRequest(`/api/v1/prompts/${promptId}`, { method: 'DELETE', responseSchema: DeletePromptResponseSchema })
}

async function fetchPromptVersions(promptId: string): Promise<PromptVersion[]> {
  return apiRequest(`/api/v1/prompts/${promptId}/versions`, { responseSchema: PromptVersionsResponseSchema })
}

async function fetchPromptAudit(promptId: string): Promise<PromptAuditEvent[]> {
  return apiRequest(`/api/v1/prompts/${promptId}/audit`, { responseSchema: PromptAuditResponseSchema })
}

export function usePrompts(filters: PromptFilters) {
  return useQuery({
    queryFn: () => fetchPrompts(filters),
    queryKey: ['prompts', getWorkspaceId(), filters],
  })
}

export function usePromptVersions(promptId: string | null) {
  return useQuery({
    enabled: Boolean(promptId),
    queryFn: () => fetchPromptVersions(promptId ?? ''),
    queryKey: ['prompts', getWorkspaceId(), promptId, 'versions'],
  })
}

export function usePromptAudit(promptId: string | null) {
  return useQuery({
    enabled: Boolean(promptId),
    queryFn: () => fetchPromptAudit(promptId ?? ''),
    queryKey: ['prompts', getWorkspaceId(), promptId, 'audit'],
  })
}

export function useCreatePrompt() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: createPrompt,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['prompts'] })
    },
  })
}

export function useUpdatePrompt() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ promptId, values }: { promptId: string; values: PromptFormValues }) => updatePrompt(promptId, values),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['prompts'] })
    },
  })
}

export function useDeletePrompt() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: deletePrompt,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['prompts'] })
    },
  })
}
