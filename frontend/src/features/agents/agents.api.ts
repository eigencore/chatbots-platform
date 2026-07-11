import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { AgentFormSchema, AgentSchema, type Agent, type AgentFormValues } from './agent.schema'

let mockAgents: Agent[] = [
  {
    color: '#4A70A9',
    description: 'Primary support agent for production conversations and escalation routing.',
    enableKbPreretrieval: true,
    icon: 'robot',
    id: 'agent-support-core',
    kbIds: ['kb-support-policies', 'kb-payments-faq'],
    maxSteps: 10,
    mcpServerIds: ['mcp-customer-data'],
    model: 'anthropic/claude-sonnet-4-5',
    name: 'Support Core',
    promptName: 'support-core',
    promptVersion: 14,
    routingMode: 'tool_use',
    skillIds: ['skill-payment-support', 'skill-escalation'],
    soulEnabled: false,
    soulModel: null,
    soulPromptName: null,
    soulPromptVersion: null,
    soulTemperature: null,
    subagentIds: ['agent-ops-qa'],
    temperature: 0.2,
    toolIds: ['tool-payment-status', 'tool-ticket-escalation'],
    updatedAt: '2026-07-08T14:30:00Z',
  },
  {
    color: '#D6A642',
    description: 'Internal triage assistant for risk review and policy checks before manual escalation.',
    enableKbPreretrieval: false,
    icon: 'shield',
    id: 'agent-risk-triage',
    kbIds: ['kb-risk-playbook'],
    maxSteps: 8,
    mcpServerIds: [],
    model: 'openai/gpt-4.1-mini',
    name: 'Risk Triage',
    promptName: 'risk-triage',
    promptVersion: 3,
    routingMode: 'structured',
    skillIds: ['skill-risk-review'],
    soulEnabled: true,
    soulModel: 'openai/gpt-4.1-mini',
    soulPromptName: 'risk-soul-router',
    soulPromptVersion: 2,
    soulTemperature: 0,
    subagentIds: [],
    temperature: null,
    toolIds: ['tool-risk-score'],
    updatedAt: '2026-07-07T18:10:00Z',
  },
  {
    color: '#4FB477',
    description: 'Quality monitor that samples conversations and flags policy drift.',
    enableKbPreretrieval: true,
    icon: 'check',
    id: 'agent-ops-qa',
    kbIds: ['kb-qa-rubric'],
    maxSteps: 6,
    mcpServerIds: [],
    model: 'google/gemini-2.5-flash',
    name: 'Ops QA',
    promptName: 'ops-qa',
    promptVersion: 8,
    routingMode: 'tool_use',
    skillIds: ['skill-quality-review'],
    soulEnabled: false,
    soulModel: null,
    soulPromptName: null,
    soulPromptVersion: null,
    soulTemperature: null,
    subagentIds: [],
    temperature: 0.1,
    toolIds: ['tool-conversation-sample', 'tool-quality-score'],
    updatedAt: '2026-07-06T09:45:00Z',
  },
]

const AgentsResponseSchema = z.array(AgentSchema)

type AgentFilters = {
  query: string
}

async function fetchAgents(filters: AgentFilters): Promise<Agent[]> {
  await new Promise((resolve) => setTimeout(resolve, 120))

  const normalizedQuery = filters.query.trim().toLowerCase()
  const filteredAgents = mockAgents.filter((agent) => {
    return (
      normalizedQuery.length === 0 ||
      [agent.name, agent.description, agent.model, agent.promptName, ...agent.skillIds, ...agent.toolIds].some((value) =>
        value.toLowerCase().includes(normalizedQuery),
      )
    )
  })

  return AgentsResponseSchema.parse(filteredAgents)
}

async function createAgent(values: AgentFormValues): Promise<Agent> {
  await new Promise((resolve) => setTimeout(resolve, 180))
  const parsedValues = AgentFormSchema.parse(values)
  const agent = AgentSchema.parse({
    ...parsedValues,
    id: `agent-${parsedValues.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now()}`,
    updatedAt: new Date().toISOString(),
  })
  mockAgents = [agent, ...mockAgents]
  return agent
}

async function updateAgent(agentId: string, values: AgentFormValues): Promise<Agent> {
  await new Promise((resolve) => setTimeout(resolve, 180))
  const parsedValues = AgentFormSchema.parse(values)
  const existingAgent = mockAgents.find((agent) => agent.id === agentId)

  if (!existingAgent) {
    throw new Error('Agent not found')
  }

  const updatedAgent = AgentSchema.parse({
    ...existingAgent,
    ...parsedValues,
    updatedAt: new Date().toISOString(),
  })
  mockAgents = mockAgents.map((agent) => (agent.id === agentId ? updatedAgent : agent))
  return updatedAgent
}

export function useAgents(filters: AgentFilters) {
  return useQuery({
    queryFn: () => fetchAgents(filters),
    queryKey: ['agents', filters],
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
