import { z } from 'zod'

export const SkillStatusSchema = z.enum(['active', 'draft', 'archived'])
export const PromptBindingRoleSchema = z.enum(['primary', 'fallback', 'eval', 'router'])

export const PromptBindingSchema = z.object({
  promptId: z.string(),
  promptName: z.string(),
  promptVersion: z.string(),
  role: PromptBindingRoleSchema,
})

export const SkillSchema = z.object({
  agents: z.array(z.string()),
  category: z.string(),
  description: z.string(),
  expectedContext: z.string(),
  id: z.string(),
  instructions: z.string(),
  name: z.string(),
  outputBehavior: z.string(),
  owner: z.string(),
  promptBindings: z.array(PromptBindingSchema),
  relatedTools: z.array(z.string()),
  status: SkillStatusSchema,
  tags: z.array(z.string()),
  updatedAt: z.string(),
})

export const SkillApiSchema = z.object({
  agentIds: z.array(z.string()),
  category: z.string(),
  createdAt: z.string(),
  description: z.string(),
  expectedContext: z.string(),
  id: z.string(),
  instructions: z.string(),
  name: z.string(),
  outputBehavior: z.string(),
  owner: z.string(),
  promptBindings: z.array(PromptBindingSchema),
  relatedToolIds: z.array(z.string()),
  slug: z.string(),
  status: SkillStatusSchema,
  tags: z.array(z.string()),
  updatedAt: z.string(),
  workspaceId: z.string(),
})

export const SkillFormSchema = SkillSchema.omit({ id: true, updatedAt: true })

export type Skill = z.infer<typeof SkillSchema>
export type SkillApi = z.infer<typeof SkillApiSchema>
export type SkillFormValues = z.infer<typeof SkillFormSchema>
export type SkillStatus = z.infer<typeof SkillStatusSchema>
export type PromptBinding = z.infer<typeof PromptBindingSchema>
export type PromptBindingRole = z.infer<typeof PromptBindingRoleSchema>
