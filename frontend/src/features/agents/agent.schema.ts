import { z } from 'zod'

export const AgentRoutingModeSchema = z.enum(['direct', 'tool_use', 'planner', 'router', 'structured'])

export const AgentSchema = z.object({
  color: z.string(),
  description: z.string(),
  enableKbPreretrieval: z.boolean(),
  icon: z.string(),
  id: z.string(),
  kbIds: z.array(z.string()),
  maxSteps: z.number().int().min(1).max(50),
  mcpServerIds: z.array(z.string()),
  model: z.string(),
  name: z.string(),
  promptName: z.string(),
  promptVersion: z.number().int().positive().nullable(),
  routingMode: AgentRoutingModeSchema,
  skillIds: z.array(z.string()),
  soulEnabled: z.boolean(),
  soulModel: z.string().nullable(),
  soulPromptName: z.string().nullable(),
  soulPromptVersion: z.number().int().positive().nullable(),
  soulTemperature: z.number().min(0).max(2).nullable(),
  subagentIds: z.array(z.string()),
  temperature: z.number().min(0).max(2).nullable(),
  toolIds: z.array(z.string()),
  updatedAt: z.string(),
})

export const AgentFormSchema = AgentSchema.omit({ id: true, updatedAt: true })

export const AgentVersionApiSchema = z.object({
  configJson: z.unknown(),
  id: z.string(),
  maxSteps: z.number().int(),
  modelId: z.string(),
  promptRef: z.string(),
  promptVersion: z.number().int().nullable(),
  responseMode: z.string(),
  routingMode: AgentRoutingModeSchema,
  temperature: z.number().nullable(),
  version: z.number().int(),
})

export const AgentApiSchema = z.object({
  color: z.string(),
  createdAt: z.string(),
  description: z.string(),
  icon: z.string(),
  id: z.string(),
  latestVersion: AgentVersionApiSchema,
  name: z.string(),
  owner: z.string(),
  slug: z.string(),
  status: z.string(),
  updatedAt: z.string(),
  workspaceId: z.string(),
})

export type Agent = z.infer<typeof AgentSchema>
export type AgentApi = z.infer<typeof AgentApiSchema>
export type AgentFormValues = z.infer<typeof AgentFormSchema>
export type AgentRoutingMode = z.infer<typeof AgentRoutingModeSchema>
