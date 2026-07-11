import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { apiRequest, getWorkspaceId } from '../../lib/api-client'
import { SkillApiSchema, SkillFormSchema, SkillSchema, type Skill, type SkillApi, type SkillFormValues, type SkillStatus } from './skill.schema'

const SkillsResponseSchema = z.array(SkillApiSchema)
const DeleteSkillResponseSchema = z.object({ status: z.literal('archived') })

type SkillFilters = {
  category: string
  query: string
  status: SkillStatus | 'all'
}

async function fetchSkills(filters: SkillFilters): Promise<Skill[]> {
  const skills = (await apiRequest('/api/v1/skills', { responseSchema: SkillsResponseSchema })).map(fromSkillApi)
  const normalizedQuery = filters.query.trim().toLowerCase()

  return skills.filter((skill) => {
    const matchesCategory = filters.category === 'all' || skill.category === filters.category
    const matchesStatus = filters.status === 'all' || skill.status === filters.status
    const matchesQuery = normalizedQuery.length === 0 || [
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
}

async function createSkill(values: SkillFormValues): Promise<Skill> {
  const parsedValues = SkillFormSchema.parse(values)
  return fromSkillApi(await apiRequest('/api/v1/skills', { body: toBackendPayload(parsedValues), method: 'POST', responseSchema: SkillApiSchema }))
}

async function updateSkill(skillId: string, values: SkillFormValues): Promise<Skill> {
  const parsedValues = SkillFormSchema.parse(values)
  return fromSkillApi(
    await apiRequest(`/api/v1/skills/${skillId}`, { body: toBackendPayload(parsedValues), method: 'PATCH', responseSchema: SkillApiSchema }),
  )
}

async function deleteSkill(skillId: string): Promise<void> {
  await apiRequest(`/api/v1/skills/${skillId}`, { method: 'DELETE', responseSchema: DeleteSkillResponseSchema })
}

export function fromSkillApi(skill: SkillApi): Skill {
  return SkillSchema.parse({
    agents: skill.agentIds,
    category: skill.category,
    description: skill.description,
    expectedContext: skill.expectedContext,
    id: skill.id,
    instructions: skill.instructions,
    name: skill.name,
    outputBehavior: skill.outputBehavior,
    owner: skill.owner,
    promptBindings: skill.promptBindings,
    relatedTools: skill.relatedToolIds,
    status: skill.status,
    tags: skill.tags,
    updatedAt: skill.updatedAt,
  })
}

function toBackendPayload(values: SkillFormValues) {
  return {
    agentIds: values.agents,
    category: values.category,
    description: values.description,
    expectedContext: values.expectedContext,
    instructions: values.instructions,
    name: values.name,
    outputBehavior: values.outputBehavior,
    owner: values.owner,
    promptBindings: values.promptBindings.map((binding) => ({ promptId: binding.promptId, role: binding.role })),
    relatedToolIds: values.relatedTools,
    status: values.status,
    tags: values.tags,
  }
}

export function useSkills(filters: SkillFilters) {
  return useQuery({ queryFn: () => fetchSkills(filters), queryKey: ['skills', getWorkspaceId(), filters] })
}

export function useCreateSkill() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: createSkill, onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['skills'] }) })
}

export function useUpdateSkill() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ skillId, values }: { skillId: string; values: SkillFormValues }) => updateSkill(skillId, values),
    onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['skills'] }),
  })
}

export function useDeleteSkill() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: deleteSkill, onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['skills'] }) })
}
