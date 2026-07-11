import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { ToolFormSchema, ToolSchema, type Tool, type ToolFormValues, type ToolStatus } from './tool.schema'

let mockTools: Tool[] = [
  {
    agents: ['Support Core'],
    authMode: 'service_account',
    description: 'Reads payment status, installments and retry windows from the payments service.',
    environment: 'production',
    id: 'tool-payment-status',
    inputSchema: '{ customer_id: string, payment_id?: string }',
    name: 'payment_status',
    owner: 'Payments',
    status: 'enabled',
    tags: ['payments', 'read-only', 'support'],
    updatedAt: '2026-07-08T12:00:00Z',
  },
  {
    agents: ['Support Core'],
    authMode: 'service_account',
    description: 'Creates an escalation ticket with conversation context and policy reason.',
    environment: 'production',
    id: 'tool-ticket-escalation',
    inputSchema: '{ conversation_id: string, reason: string, priority: "low" | "normal" | "high" }',
    name: 'ticket_escalation',
    owner: 'CX Ops',
    status: 'enabled',
    tags: ['tickets', 'write', 'escalation'],
    updatedAt: '2026-07-07T15:10:00Z',
  },
  {
    agents: ['Risk Triage'],
    authMode: 'api_key',
    description: 'Retrieves risk score and reason codes for internal triage workflows.',
    environment: 'staging',
    id: 'tool-risk-score',
    inputSchema: '{ customer_id: string, case_id: string }',
    name: 'risk_score',
    owner: 'Risk',
    status: 'draft',
    tags: ['risk', 'internal'],
    updatedAt: '2026-07-06T19:30:00Z',
  },
  {
    agents: [],
    authMode: 'none',
    description: 'Legacy refund lookup kept for migration reference. Not exposed to agents.',
    environment: 'development',
    id: 'tool-refund-lookup-legacy',
    inputSchema: '{ refund_id: string }',
    name: 'refund_lookup_legacy',
    owner: 'Platform Ops',
    status: 'disabled',
    tags: ['legacy', 'refunds'],
    updatedAt: '2026-06-29T09:00:00Z',
  },
]

const ToolsResponseSchema = z.array(ToolSchema)

type ToolFilters = {
  query: string
  status: ToolStatus | 'all'
}

async function createTool(values: ToolFormValues): Promise<Tool> {
  await new Promise((resolve) => setTimeout(resolve, 160))
  const parsedValues = ToolFormSchema.parse(values)
  const tool = ToolSchema.parse({
    ...parsedValues,
    id: `tool-${parsedValues.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now()}`,
    updatedAt: new Date().toISOString(),
  })
  mockTools = [tool, ...mockTools]
  return tool
}

async function updateTool(toolId: string, values: ToolFormValues): Promise<Tool> {
  await new Promise((resolve) => setTimeout(resolve, 160))
  const parsedValues = ToolFormSchema.parse(values)
  const existingTool = mockTools.find((tool) => tool.id === toolId)

  if (!existingTool) {
    throw new Error('Tool not found')
  }

  const updatedTool = ToolSchema.parse({ ...existingTool, ...parsedValues, updatedAt: new Date().toISOString() })
  mockTools = mockTools.map((tool) => (tool.id === toolId ? updatedTool : tool))
  return updatedTool
}

async function fetchTools(filters: ToolFilters): Promise<Tool[]> {
  await new Promise((resolve) => setTimeout(resolve, 100))

  const normalizedQuery = filters.query.trim().toLowerCase()
  const filteredTools = mockTools.filter((tool) => {
    const matchesStatus = filters.status === 'all' || tool.status === filters.status
    const matchesQuery =
      normalizedQuery.length === 0 ||
      [tool.name, tool.description, tool.owner, tool.environment, tool.authMode, ...tool.tags, ...tool.agents].some((value) =>
        value.toLowerCase().includes(normalizedQuery),
      )

    return matchesStatus && matchesQuery
  })

  return ToolsResponseSchema.parse(filteredTools)
}

export function useTools(filters: ToolFilters) {
  return useQuery({
    queryFn: () => fetchTools(filters),
    queryKey: ['tools', filters],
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
