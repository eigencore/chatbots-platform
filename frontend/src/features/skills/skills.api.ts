import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { SkillFormSchema, SkillSchema, type Skill, type SkillFormValues, type SkillStatus } from './skill.schema'

let mockSkills: Skill[] = [
  {
    agents: ['Support Core'],
    category: 'Support',
    description: 'Handles payment-related support conversations using policy context and payment tools.',
    expectedContext: 'Customer profile, payment status, workspace policy and conversation history.',
    id: 'skill-payment-support',
    instructions: 'Verify payment state before making commitments. Explain next steps clearly and escalate exceptions.',
    name: 'Payment Support',
    outputBehavior: 'Return a concise answer, required next action and escalation reason when applicable.',
    owner: 'CX Ops',
    promptBindings: [{ promptId: 'prompt-support-core', promptName: 'support-core', promptVersion: 'latest', role: 'primary' }],
    relatedTools: ['payment_status', 'ticket_escalation'],
    status: 'active',
    tags: ['payments', 'support'],
    updatedAt: '2026-07-08T10:15:00Z',
  },
  {
    agents: ['Risk Triage'],
    category: 'Risk',
    description: 'Classifies risk cases and prepares handoff evidence for analysts.',
    expectedContext: 'Case summary, risk playbook, customer profile and reason codes.',
    id: 'skill-risk-review',
    instructions: 'Identify category, cite evidence, avoid final decisions when policy confidence is low.',
    name: 'Risk Review',
    outputBehavior: 'Return risk category, evidence bullets and recommended next action.',
    owner: 'Risk',
    promptBindings: [{ promptId: 'prompt-risk-triage', promptName: 'risk-triage', promptVersion: 'v3', role: 'primary' }],
    relatedTools: ['risk_score'],
    status: 'draft',
    tags: ['risk', 'internal'],
    updatedAt: '2026-07-07T16:00:00Z',
  },
  {
    agents: ['Support Core'],
    category: 'Routing',
    description: 'Determines when a user request should be handled locally or delegated to a subagent.',
    expectedContext: 'Current agent, available subagents, conversation state and entry rules.',
    id: 'skill-escalation',
    instructions: 'Delegate only when the target agent has a better scoped capability. Otherwise answer directly.',
    name: 'Escalation Policy',
    outputBehavior: 'Return action, target agent and user-facing message when routing is needed.',
    owner: 'Platform Ops',
    promptBindings: [{ promptId: 'prompt-support-core', promptName: 'support-core', promptVersion: 'latest', role: 'router' }],
    relatedTools: ['ticket_escalation'],
    status: 'active',
    tags: ['routing', 'delegation'],
    updatedAt: '2026-07-06T14:30:00Z',
  },
  {
    agents: ['Ops QA'],
    category: 'Quality',
    description: 'Scores conversations against QA policy and flags low confidence responses.',
    expectedContext: 'Conversation transcript, QA rubric and agent policy.',
    id: 'skill-quality-review',
    instructions: 'Score objectively. Separate policy failure from style issue. Do not infer missing facts.',
    name: 'Conversation QA',
    outputBehavior: 'Return score, failure category and a concise remediation note.',
    owner: 'Quality',
    promptBindings: [{ promptId: 'prompt-ops-qa-legacy', promptName: 'ops-qa-legacy', promptVersion: 'v6', role: 'eval' }],
    relatedTools: ['conversation_sample', 'quality_score'],
    status: 'active',
    tags: ['qa', 'review'],
    updatedAt: '2026-07-05T12:20:00Z',
  },
]

const SkillsResponseSchema = z.array(SkillSchema)

type SkillFilters = {
  category: string
  query: string
  status: SkillStatus | 'all'
}

async function fetchSkills(filters: SkillFilters): Promise<Skill[]> {
  await new Promise((resolve) => setTimeout(resolve, 100))

  const normalizedQuery = filters.query.trim().toLowerCase()
  const filteredSkills = mockSkills.filter((skill) => {
    const matchesCategory = filters.category === 'all' || skill.category === filters.category
    const matchesStatus = filters.status === 'all' || skill.status === filters.status
    const matchesQuery =
      normalizedQuery.length === 0 ||
      [
        skill.name,
        skill.description,
        skill.category,
        skill.owner,
        ...skill.tags,
        ...skill.agents,
        ...skill.promptBindings.map((binding) => binding.promptName),
      ].some((value) => value.toLowerCase().includes(normalizedQuery))

    return matchesCategory && matchesStatus && matchesQuery
  })

  return SkillsResponseSchema.parse(filteredSkills)
}

async function createSkill(values: SkillFormValues): Promise<Skill> {
  await new Promise((resolve) => setTimeout(resolve, 160))
  const parsedValues = SkillFormSchema.parse(values)
  const skill = SkillSchema.parse({
    ...parsedValues,
    id: `skill-${parsedValues.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now()}`,
    updatedAt: new Date().toISOString(),
  })
  mockSkills = [skill, ...mockSkills]
  return skill
}

async function updateSkill(skillId: string, values: SkillFormValues): Promise<Skill> {
  await new Promise((resolve) => setTimeout(resolve, 160))
  const parsedValues = SkillFormSchema.parse(values)
  const existingSkill = mockSkills.find((skill) => skill.id === skillId)

  if (!existingSkill) {
    throw new Error('Skill not found')
  }

  const updatedSkill = SkillSchema.parse({
    ...existingSkill,
    ...parsedValues,
    updatedAt: new Date().toISOString(),
  })
  mockSkills = mockSkills.map((skill) => (skill.id === skillId ? updatedSkill : skill))
  return updatedSkill
}

export function useSkills(filters: SkillFilters) {
  return useQuery({
    queryFn: () => fetchSkills(filters),
    queryKey: ['skills', filters],
  })
}

export function useCreateSkill() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: createSkill,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['skills'] })
    },
  })
}

export function useUpdateSkill() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ skillId, values }: { skillId: string; values: SkillFormValues }) => updateSkill(skillId, values),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['skills'] })
    },
  })
}
