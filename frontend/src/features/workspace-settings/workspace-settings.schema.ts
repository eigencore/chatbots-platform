import { z } from 'zod'

export const WorkspaceEnvironmentSchema = z.enum(['production', 'staging', 'development'])
export const WorkspaceRoutingModeSchema = z.enum(['direct', 'skill_router', 'agent_router'])

export const WorkspaceSettingsSchema = z.object({
  auditRetentionDays: z.number(),
  defaultModel: z.string(),
  environment: WorkspaceEnvironmentSchema,
  id: z.string(),
  langfuseTracing: z.boolean(),
  maxConversationTurns: z.number(),
  monthlyBudgetUsd: z.number(),
  name: z.string(),
  piiScrubbing: z.boolean(),
  readableId: z.string(),
  redisCache: z.boolean(),
  routingMode: WorkspaceRoutingModeSchema,
  toolTimeoutMs: z.number(),
  updatedAt: z.string(),
  webhookBaseUrl: z.string(),
})

export const WorkspaceSettingsFormSchema = WorkspaceSettingsSchema.omit({ id: true, updatedAt: true })

export type WorkspaceEnvironment = z.infer<typeof WorkspaceEnvironmentSchema>
export type WorkspaceRoutingMode = z.infer<typeof WorkspaceRoutingModeSchema>
export type WorkspaceSettings = z.infer<typeof WorkspaceSettingsSchema>
export type WorkspaceSettingsFormValues = z.infer<typeof WorkspaceSettingsFormSchema>
