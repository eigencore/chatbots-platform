import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { apiRequest, getWorkspaceId } from '../../lib/api-client'
import { ToolApiSchema, ToolFormSchema, ToolSchema, type Tool, type ToolApi, type ToolFormValues, type ToolStatus } from './tool.schema'

const ToolsResponseSchema = z.array(ToolApiSchema)
const DeleteToolResponseSchema = z.object({ status: z.literal('archived') })
const InvocationConfigSchema = z.object({
  agents: z.array(z.string()).optional(),
  body: z.unknown().optional(),
  environment: z.enum(['production', 'staging', 'development']).optional(),
  expression: z.string().optional(),
  headers: z.record(z.string(), z.string()).optional(),
  mcpServerUrl: z.string().optional(),
  method: z.string().optional(),
  query: z.record(z.string(), z.string()).optional(),
  transform: z.string().optional(),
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
  const parsedValues = ToolFormSchema.parse(values)
  return fromToolApi(
    await apiRequest(`/api/v1/tools/${toolId}`, { body: toBackendPayload(parsedValues), method: 'PATCH', responseSchema: ToolApiSchema }),
  )
}

async function deleteTool(toolId: string): Promise<void> {
  await apiRequest(`/api/v1/tools/${toolId}`, { method: 'DELETE', responseSchema: DeleteToolResponseSchema })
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
        ...normalizeInvocationConfig(values),
      },
      invocationType: values.invocationType,
      outputSchemaJson: parseJsonInput(values.outputSchema),
      retryPolicyJson: {},
      secretRef: values.secretRef ?? '',
      timeoutMs: values.timeoutMs,
    },
  }
}

function normalizeInvocationConfig(values: ToolFormValues): Record<string, unknown> {
  if (values.invocationType === 'expression') {
    return { expression: stringConfig(values.invocationConfig.expression) }
  }

  if (values.invocationType === 'http') {
    return {
      body: parseJsonOptional(values.invocationConfig.body),
      headers: parseJsonObjectOptional(values.invocationConfig.headers),
      method: stringConfig(values.invocationConfig.method) || 'GET',
      query: parseJsonObjectOptional(values.invocationConfig.query),
      transform: stringConfig(values.invocationConfig.transform),
      url: stringConfig(values.invocationConfig.url),
    }
  }

  return {}
}

function parseJsonInput(value: string): unknown {
  try {
    return JSON.parse(value) as unknown
  } catch {
    throw new Error('Input schema must be valid JSON.')
  }
}

function parseJsonOptional(value: unknown): unknown {
  const text = stringConfig(value).trim()
  if (text.length === 0) return undefined
  return parseJsonInput(text)
}

function parseJsonObjectOptional(value: unknown): Record<string, string> | undefined {
  const parsed = parseJsonOptional(value)
  if (parsed === undefined) return undefined
  return z.record(z.string(), z.string()).parse(parsed)
}

function stringConfig(value: unknown): string {
  return typeof value === 'string' ? value : ''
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

export function useDeleteTool() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: deleteTool,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['tools'] })
    },
  })
}
