import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { apiRequest, getWorkspaceId } from '../../lib/api-client'
import { McpServerApiSchema, McpServerFormSchema, McpServerSchema, type McpServer, type McpServerApi, type McpServerFormValues, type McpServerStatus, type McpServerTransport } from './mcp-server.schema'

const McpServersResponseSchema = z.array(McpServerApiSchema)
const DeleteMcpServerResponseSchema = z.object({ status: z.literal('offline') })

type McpServerFilters = {
  query: string
  status: McpServerStatus | 'all'
  transport: McpServerTransport | 'all'
}

async function createMcpServer(values: McpServerFormValues): Promise<McpServer> {
  const parsedValues = McpServerFormSchema.parse(values)
  return fromMcpServerApi(await apiRequest('/api/v1/mcp-servers', { body: toBackendPayload(parsedValues), method: 'POST', responseSchema: McpServerApiSchema }))
}

async function updateMcpServer(serverId: string, values: McpServerFormValues): Promise<McpServer> {
  const parsedValues = McpServerFormSchema.parse(values)
  return fromMcpServerApi(
    await apiRequest(`/api/v1/mcp-servers/${serverId}`, { body: toBackendPayload(parsedValues), method: 'PATCH', responseSchema: McpServerApiSchema }),
  )
}

async function deleteMcpServer(serverId: string): Promise<void> {
  await apiRequest(`/api/v1/mcp-servers/${serverId}`, { method: 'DELETE', responseSchema: DeleteMcpServerResponseSchema })
}

async function fetchMcpServers(filters: McpServerFilters): Promise<McpServer[]> {
  const servers = (await apiRequest('/api/v1/mcp-servers', { responseSchema: McpServersResponseSchema })).map(fromMcpServerApi)
  const normalizedQuery = filters.query.trim().toLowerCase()

  return servers.filter((server) => {
    const matchesStatus = filters.status === 'all' || server.status === filters.status
    const matchesTransport = filters.transport === 'all' || server.transport === filters.transport
    const matchesQuery = normalizedQuery.length === 0 || [server.name, server.description, server.owner, server.endpoint, server.authMode, ...server.tags, ...server.agents].some((value) => value.toLowerCase().includes(normalizedQuery))

    return matchesStatus && matchesTransport && matchesQuery
  })
}

export function fromMcpServerApi(server: McpServerApi): McpServer {
  return McpServerSchema.parse({
    agents: server.agentIds,
    authMode: server.authMode,
    description: server.description,
    endpoint: server.endpoint,
    id: server.id,
    lastHeartbeatAt: server.lastHeartbeatAt ?? '',
    name: server.name,
    owner: server.owner,
    status: server.status,
    tags: server.tags,
    toolCount: server.toolCount,
    transport: server.transport,
  })
}

function toBackendPayload(values: McpServerFormValues) {
  return {
    agentIds: values.agents,
    authMode: values.authMode,
    description: values.description,
    endpoint: values.endpoint,
    name: values.name,
    owner: values.owner,
    status: values.status,
    tags: values.tags,
    transport: values.transport,
  }
}

export function useMcpServers(filters: McpServerFilters) {
  return useQuery({ queryFn: () => fetchMcpServers(filters), queryKey: ['mcp-servers', getWorkspaceId(), filters] })
}

export function useCreateMcpServer() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: createMcpServer, onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['mcp-servers'] }) })
}

export function useUpdateMcpServer() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ serverId, values }: { serverId: string; values: McpServerFormValues }) => updateMcpServer(serverId, values),
    onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['mcp-servers'] }),
  })
}

export function useDeleteMcpServer() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: deleteMcpServer, onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['mcp-servers'] }) })
}
