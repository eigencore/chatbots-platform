import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { apiRequest, getWorkspaceId } from '../../lib/api-client'
import { ToolApiSchema, ToolFormSchema, ToolSchema, type Tool, type ToolApi, type ToolFormValues, type ToolStatus } from './tool.schema'

const ToolsResponseSchema = z.array(ToolApiSchema)
const InvocationConfigSchema = z.object({
  agents: z.array(z.string()).optional(),
  bodyTemplate: z.string().optional(),
  environment: z.enum(['production', 'staging', 'development']).optional(),
  expression: z.string().optional(),
  headersTemplate: z.string().optional(),
  mcpServerUrl: z.string().optional(),
  method: z.string().optional(),
  responseTransform: z.string().optional(),
  url: z.string().optional(),
}).catchall(z.unknown())

type ToolFilters = {
  query: string
  status: ToolStatus | 'all'
}

async function createTool(values: ToolFormValues): Promise<Tool> {
  const parsedValues = ToolFormSchema.parse(values)
  return fromToolApi(await apiRequest('/api/v1/tools', { body: toBackendPayload(parsedValues), method: 'POST', responseSchema: ToolApiSchema }))
}

async function updateTool(toolId: string, values: ToolFormValues): Promise<Tool> {
  void toolId
  void values
  throw new Error('Tool updates are not available until PATCH /api/v1/tools/{id} is documented.')
}

async function fetchTool(toolId: string): Promise<Tool> {
  return fromToolApi(await apiRequest(`/api/v1/tools/${toolId}`, { responseSchema: ToolApiSchema }))
}

async function fetchTools(filters: ToolFilters): Promise<Tool[]> {
  const tools = (await apiRequest('/api/v1/tools', { responseSchema: ToolsResponseSchema })).map(fromToolApi)

  const normalizedQuery = filters.query.trim().toLowerCase()
  return tools.filter((tool) => {
    const matchesStatus = filters.status === 'all' || tool.status === filters.status
    const matchesQuery =
      normalizedQuery.length === 0 ||
      [tool.name, tool.description, tool.owner, tool.environment, tool.authMode, tool.invocationType, ...tool.tags, ...tool.agents].some((value) =>
        value.toLowerCase().includes(normalizedQuery),
      )

    return matchesStatus && matchesQuery
  })
}

export function fromToolApi(tool: ToolApi): Tool {
  const config = InvocationConfigSchema.parse(tool.latestVersion.invocationConfigJson)
  return ToolSchema.parse({
    agents: config.agents ?? [],
    authMode: tool.latestVersion.authMode,
    description: tool.description,
    environment: config.environment ?? 'production',
    id: tool.id,
    inputSchema: formatJson(tool.latestVersion.inputSchemaJson),
    invocationConfig: config,
    invocationType: tool.latestVersion.invocationType,
    name: tool.name,
    owner: tool.owner,
    outputSchema: formatJson(tool.latestVersion.outputSchemaJson),
    secretRef: tool.latestVersion.secretRef,
    status: tool.status,
    tags: tool.tags,
    timeoutMs: tool.latestVersion.timeoutMs,
    updatedAt: tool.updatedAt,
  })
}

function toBackendPayload(values: ToolFormValues) {
  return {
    description: values.description,
    name: values.name,
    owner: values.owner,
    status: values.status,
    tags: values.tags,
    version: {
      authMode: values.authMode,
      inputSchemaJson: parseJsonInput(values.inputSchema),
      invocationConfigJson: {
        agents: values.agents,
        environment: values.environment,
        ...values.invocationConfig,
      },
      invocationType: values.invocationType,
      outputSchemaJson: parseJsonInput(values.outputSchema),
      retryPolicyJson: {},
      secretRef: values.secretRef ?? '',
      timeoutMs: values.timeoutMs,
    },
  }
}

function parseJsonInput(value: string): unknown {
  try {
    return JSON.parse(value) as unknown
  } catch {
    throw new Error('Input schema must be valid JSON.')
  }
}

function formatJson(value: unknown): string {
  return JSON.stringify(value, null, 2)
}

export function useTools(filters: ToolFilters) {
  return useQuery({
    queryFn: () => fetchTools(filters),
    queryKey: ['tools', getWorkspaceId(), filters],
  })
}

export function useTool(toolId: string | null) {
  return useQuery({
    enabled: Boolean(toolId),
    queryFn: () => fetchTool(toolId ?? ''),
    queryKey: ['tools', getWorkspaceId(), toolId],
  })
}

export function useCreateTool() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: createTool,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['tools'] })
    },
  })
}

export function useUpdateTool() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ toolId, values }: { toolId: string; values: ToolFormValues }) => updateTool(toolId, values),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['tools'] })
    },
  })
}
