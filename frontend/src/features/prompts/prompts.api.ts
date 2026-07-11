import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import {
  PromptAuditEventSchema,
  PromptFormSchema,
  PromptSchema,
  PromptVersionSchema,
  type Prompt,
  type PromptAuditEvent,
  type PromptFormValues,
  type PromptStatus,
  type PromptVersion,
} from './prompt.schema'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:18080'
const PromptsResponseSchema = z.array(PromptSchema)
const PromptVersionsResponseSchema = z.array(PromptVersionSchema)
const PromptAuditResponseSchema = z.array(PromptAuditEventSchema)

type PromptFilters = {
  folder: string
  query: string
  status: PromptStatus | 'all'
}

function headers(): HeadersInit {
  return {
    'Content-Type': 'application/json',
    'X-Actor-Email': 'local-dev@chatbots-platform.local',
    'X-Actor-ID': 'local-dev',
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, { ...options, headers: { ...headers(), ...options?.headers } })
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    throw new Error(payload?.error ?? `Request failed with ${response.status}`)
  }
  return response.json() as Promise<T>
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
    status: parsed.status,
    tags: parsed.tags,
    template: parsed.template,
    variables: parsed.variables,
  }
}

async function fetchPrompts(filters: PromptFilters): Promise<Prompt[]> {
  const prompts = PromptsResponseSchema.parse(await request<unknown>('/api/v1/prompts'))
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
  return PromptSchema.parse(
    await request('/api/v1/prompts', {
      body: JSON.stringify(toBackendPayload(values)),
      method: 'POST',
    }),
  )
}

async function updatePrompt(promptId: string, values: PromptFormValues): Promise<Prompt> {
  return PromptSchema.parse(
    await request(`/api/v1/prompts/${promptId}`, {
      body: JSON.stringify(toBackendPayload(values)),
      method: 'PATCH',
    }),
  )
}

async function deletePrompt(promptId: string): Promise<void> {
  await request(`/api/v1/prompts/${promptId}`, { method: 'DELETE' })
}

async function fetchPromptVersions(promptId: string): Promise<PromptVersion[]> {
  return PromptVersionsResponseSchema.parse(await request<unknown>(`/api/v1/prompts/${promptId}/versions`))
}

async function fetchPromptAudit(promptId: string): Promise<PromptAuditEvent[]> {
  return PromptAuditResponseSchema.parse(await request<unknown>(`/api/v1/prompts/${promptId}/audit`))
}

export function usePrompts(filters: PromptFilters) {
  return useQuery({
    queryFn: () => fetchPrompts(filters),
    queryKey: ['prompts', filters],
  })
}

export function usePromptVersions(promptId: string | null) {
  return useQuery({
    enabled: Boolean(promptId),
    queryFn: () => fetchPromptVersions(promptId ?? ''),
    queryKey: ['prompts', promptId, 'versions'],
  })
}

export function usePromptAudit(promptId: string | null) {
  return useQuery({
    enabled: Boolean(promptId),
    queryFn: () => fetchPromptAudit(promptId ?? ''),
    queryKey: ['prompts', promptId, 'audit'],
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
