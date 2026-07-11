import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { McpServerFormSchema, McpServerSchema, type McpServer, type McpServerFormValues, type McpServerStatus, type McpServerTransport } from './mcp-server.schema'

let mockMcpServers: McpServer[] = [
  {
    agents: ['Support Core'],
    authMode: 'service_account',
    description: 'Workspace payments tools exposed through an MCP gateway for read-only customer support actions.',
    endpoint: 'https://mcp.eigencore.dev/payments',
    id: 'mcp-payments',
    lastHeartbeatAt: '2026-07-08T13:50:00Z',
    name: 'Payments MCP',
    owner: 'Payments',
    status: 'healthy',
    tags: ['payments', 'support'],
    toolCount: 8,
    transport: 'http',
  },
  {
    agents: ['Risk Triage'],
    authMode: 'api_key',
    description: 'Risk scoring, case enrichment and analyst queue tools for internal triage workflows.',
    endpoint: 'https://mcp.eigencore.dev/risk',
    id: 'mcp-risk',
    lastHeartbeatAt: '2026-07-08T13:35:00Z',
    name: 'Risk MCP',
    owner: 'Risk',
    status: 'degraded',
    tags: ['risk', 'internal'],
    toolCount: 5,
    transport: 'sse',
  },
  {
    agents: ['Ops QA'],
    authMode: 'none',
    description: 'Local evaluator utilities for QA experiments and conversation sample inspection.',
    endpoint: 'local:qa-evaluator',
    id: 'mcp-qa-local',
    lastHeartbeatAt: '2026-07-07T17:15:00Z',
    name: 'QA Local Evaluator',
    owner: 'Quality',
    status: 'draft',
    tags: ['qa', 'local'],
    toolCount: 3,
    transport: 'stdio',
  },
  {
    agents: [],
    authMode: 'oauth',
    description: 'Legacy CRM connector retained for migration. Not currently exposed to production agents.',
    endpoint: 'https://mcp.eigencore.dev/crm-legacy',
    id: 'mcp-crm-legacy',
    lastHeartbeatAt: '2026-07-01T08:00:00Z',
    name: 'CRM Legacy MCP',
    owner: 'Platform Ops',
    status: 'offline',
    tags: ['legacy', 'crm'],
    toolCount: 11,
    transport: 'http',
  },
]

const McpServersResponseSchema = z.array(McpServerSchema)

type McpServerFilters = {
  query: string
  status: McpServerStatus | 'all'
  transport: McpServerTransport | 'all'
}

async function createMcpServer(values: McpServerFormValues): Promise<McpServer> {
  await new Promise((resolve) => setTimeout(resolve, 160))
  const parsedValues = McpServerFormSchema.parse(values)
  const server = McpServerSchema.parse({
    ...parsedValues,
    id: `mcp-${parsedValues.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now()}`,
    lastHeartbeatAt: new Date().toISOString(),
  })
  mockMcpServers = [server, ...mockMcpServers]
  return server
}

async function updateMcpServer(serverId: string, values: McpServerFormValues): Promise<McpServer> {
  await new Promise((resolve) => setTimeout(resolve, 160))
  const parsedValues = McpServerFormSchema.parse(values)
  const existingServer = mockMcpServers.find((server) => server.id === serverId)

  if (!existingServer) throw new Error('MCP server not found')

  const updatedServer = McpServerSchema.parse({ ...existingServer, ...parsedValues })
  mockMcpServers = mockMcpServers.map((server) => (server.id === serverId ? updatedServer : server))
  return updatedServer
}

async function fetchMcpServers(filters: McpServerFilters): Promise<McpServer[]> {
  await new Promise((resolve) => setTimeout(resolve, 100))

  const normalizedQuery = filters.query.trim().toLowerCase()
  const filteredServers = mockMcpServers.filter((server) => {
    const matchesStatus = filters.status === 'all' || server.status === filters.status
    const matchesTransport = filters.transport === 'all' || server.transport === filters.transport
    const matchesQuery =
      normalizedQuery.length === 0 ||
      [server.name, server.description, server.owner, server.endpoint, server.authMode, ...server.tags, ...server.agents].some((value) =>
        value.toLowerCase().includes(normalizedQuery),
      )

    return matchesStatus && matchesTransport && matchesQuery
  })

  return McpServersResponseSchema.parse(filteredServers)
}

export function useMcpServers(filters: McpServerFilters) {
  return useQuery({
    queryFn: () => fetchMcpServers(filters),
    queryKey: ['mcp-servers', filters],
  })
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
