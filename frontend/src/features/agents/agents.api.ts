import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { apiRequest, getWorkspaceId } from '../../lib/api-client'
import { AgentApiSchema, AgentFormSchema, AgentSchema, type Agent, type AgentApi, type AgentFormValues } from './agent.schema'

const AgentsResponseSchema = z.array(AgentApiSchema)
const DeleteAgentResponseSchema = z.object({ status: z.literal('archived') })
const ConfigSchema = z.object({
  enableKbPreretrieval: z.boolean().optional(),
  kbIds: z.array(z.string()).optional(),
  mcpServerIds: z.array(z.string()).optional(),
  skillIds: z.array(z.string()).optional(),
  soulEnabled: z.boolean().optional(),
  soulModel: z.string().nullable().optional(),
  soulPromptName: z.string().nullable().optional(),
  soulPromptVersion: z.number().int().positive().nullable().optional(),
  soulTemperature: z.number().min(0).max(2).nullable().optional(),
  subagentIds: z.array(z.string()).optional(),
  toolIds: z.array(z.string()).optional(),
})

type AgentFilters = {
  query: string
}

async function fetchAgents(filters: AgentFilters): Promise<Agent[]> {
  const agents = (await apiRequest('/api/v1/agents', { responseSchema: AgentsResponseSchema })).map(fromAgentApi)

  const normalizedQuery = filters.query.trim().toLowerCase()
  return agents.filter((agent) => {
    return (
      normalizedQuery.length === 0 ||
      [agent.name, agent.description, agent.model, agent.promptName, ...agent.skillIds, ...agent.toolIds].some((value) =>
        value.toLowerCase().includes(normalizedQuery),
      )
    )
  })
}

async function createAgent(values: AgentFormValues): Promise<Agent> {
  const parsedValues = AgentFormSchema.parse(values)
  return fromAgentApi(await apiRequest('/api/v1/agents', { body: toBackendPayload(parsedValues), method: 'POST', responseSchema: AgentApiSchema }))
}

async function fetchAgent(agentId: string): Promise<Agent> {
  return fromAgentApi(await apiRequest(`/api/v1/agents/${agentId}`, { responseSchema: AgentApiSchema }))
}

async function updateAgent(agentId: string, values: AgentFormValues): Promise<Agent> {
  const parsedValues = AgentFormSchema.parse(values)
  return fromAgentApi(
    await apiRequest(`/api/v1/agents/${agentId}`, { body: toBackendPayload(parsedValues), method: 'PATCH', responseSchema: AgentApiSchema }),
  )
}

async function deleteAgent(agentId: string): Promise<void> {
  await apiRequest(`/api/v1/agents/${agentId}`, { method: 'DELETE', responseSchema: DeleteAgentResponseSchema })
}

export function fromAgentApi(agent: AgentApi): Agent {
  const config = ConfigSchema.parse(agent.latestVersion.configJson)
  return AgentSchema.parse({
    color: agent.color,
    description: agent.description,
    enableKbPreretrieval: config.enableKbPreretrieval ?? false,
    icon: agent.icon,
    id: agent.id,
    kbIds: config.kbIds ?? [],
    maxSteps: agent.latestVersion.maxSteps,
    mcpServerIds: config.mcpServerIds ?? [],
    model: agent.latestVersion.modelId,
    name: agent.name,
    promptName: agent.latestVersion.promptRef,
    promptVersion: agent.latestVersion.promptVersion,
    routingMode: agent.latestVersion.routingMode,
    skillIds: config.skillIds ?? [],
    soulEnabled: config.soulEnabled ?? false,
    soulModel: config.soulModel ?? null,
    soulPromptName: config.soulPromptName ?? null,
    soulPromptVersion: config.soulPromptVersion ?? null,
    soulTemperature: config.soulTemperature ?? null,
    subagentIds: config.subagentIds ?? [],
    temperature: agent.latestVersion.temperature,
    toolIds: config.toolIds ?? [],
    updatedAt: agent.updatedAt,
  })
}

function toBackendPayload(values: AgentFormValues) {
  return {
    color: values.color,
    description: values.description,
    icon: values.icon,
    name: values.name,
    version: {
      configJson: {
        enableKbPreretrieval: values.enableKbPreretrieval,
        kbIds: values.kbIds,
        mcpServerIds: values.mcpServerIds,
        skillIds: values.skillIds,
        soulEnabled: values.soulEnabled,
        soulModel: values.soulModel,
        soulPromptName: values.soulPromptName,
        soulPromptVersion: values.soulPromptVersion,
        soulTemperature: values.soulTemperature,
        subagentIds: values.subagentIds,
        toolIds: values.toolIds,
      },
      maxSteps: values.maxSteps,
      modelId: values.model,
      promptRef: values.promptName,
      promptVersion: values.promptVersion,
      routingMode: values.routingMode,
      temperature: values.temperature,
    },
  }
}

export function useAgents(filters: AgentFilters) {
  return useQuery({
    queryFn: () => fetchAgents(filters),
    queryKey: ['agents', getWorkspaceId(), filters],
  })
}

export function useAgent(agentId: string | null) {
  return useQuery({
    enabled: Boolean(agentId),
    queryFn: () => fetchAgent(agentId ?? ''),
    queryKey: ['agents', getWorkspaceId(), agentId],
  })
}

export function useCreateAgent() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: createAgent,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['agents'] })
    },
  })
}

export function useUpdateAgent() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ agentId, values }: { agentId: string; values: AgentFormValues }) => updateAgent(agentId, values),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['agents'] })
    },
  })
}

export function useDeleteAgent() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: deleteAgent,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['agents'] })
    },
  })
}
