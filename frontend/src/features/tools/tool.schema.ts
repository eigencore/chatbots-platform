import { z } from 'zod'

export const ToolStatusSchema = z.enum(['enabled', 'draft', 'disabled', 'archived'])
export const ToolAuthModeSchema = z.enum(['service_account', 'api_key', 'oauth', 'none', 'secret_ref'])
export const ToolEnvironmentSchema = z.enum(['production', 'staging', 'development'])
export const ToolInvocationTypeSchema = z.enum(['http', 'expression', 'internal', 'mcp', 'cloud_task', 'pubsub', 'mock'])

export const ToolSchema = z.object({
  agents: z.array(z.string()),
  authMode: ToolAuthModeSchema,
  description: z.string(),
  environment: ToolEnvironmentSchema,
  id: z.string(),
  inputSchema: z.string(),
  invocationConfig: z.record(z.string(), z.unknown()),
  invocationType: ToolInvocationTypeSchema,
  name: z.string(),
  owner: z.string(),
  outputSchema: z.string(),
  secretRef: z.string().nullable(),
  status: ToolStatusSchema,
  tags: z.array(z.string()),
  timeoutMs: z.number().int(),
  updatedAt: z.string(),
})

export const ToolFormSchema = ToolSchema.omit({ id: true, updatedAt: true })

export const ToolVersionApiSchema = z.object({
  authMode: ToolAuthModeSchema,
  id: z.string(),
  inputSchemaJson: z.unknown(),
  invocationConfigJson: z.unknown(),
  invocationType: ToolInvocationTypeSchema,
  outputSchemaJson: z.unknown(),
  retryPolicyJson: z.unknown(),
  secretRef: z.string().nullable(),
  timeoutMs: z.number().int(),
  version: z.number().int(),
})

export const ToolApiSchema = z.object({
  createdAt: z.string(),
  description: z.string(),
  id: z.string(),
  latestVersion: ToolVersionApiSchema,
  name: z.string(),
  owner: z.string(),
  slug: z.string(),
  status: ToolStatusSchema,
  tags: z.array(z.string()),
  updatedAt: z.string(),
  workspaceId: z.string(),
})

export type Tool = z.infer<typeof ToolSchema>
export type ToolApi = z.infer<typeof ToolApiSchema>
export type ToolFormValues = z.infer<typeof ToolFormSchema>
export type ToolStatus = z.infer<typeof ToolStatusSchema>
export type ToolAuthMode = z.infer<typeof ToolAuthModeSchema>
export type ToolEnvironment = z.infer<typeof ToolEnvironmentSchema>
export type ToolInvocationType = z.infer<typeof ToolInvocationTypeSchema>
