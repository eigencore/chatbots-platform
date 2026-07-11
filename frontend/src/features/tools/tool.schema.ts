import { z } from 'zod'

export const ToolStatusSchema = z.enum(['enabled', 'draft', 'disabled'])
export const ToolAuthModeSchema = z.enum(['service_account', 'api_key', 'oauth', 'none'])
export const ToolEnvironmentSchema = z.enum(['production', 'staging', 'development'])

export const ToolSchema = z.object({
  agents: z.array(z.string()),
  authMode: ToolAuthModeSchema,
  description: z.string(),
  environment: ToolEnvironmentSchema,
  id: z.string(),
  inputSchema: z.string(),
  name: z.string(),
  owner: z.string(),
  status: ToolStatusSchema,
  tags: z.array(z.string()),
  updatedAt: z.string(),
})

export const ToolFormSchema = ToolSchema.omit({ id: true, updatedAt: true })

export type Tool = z.infer<typeof ToolSchema>
export type ToolFormValues = z.infer<typeof ToolFormSchema>
export type ToolStatus = z.infer<typeof ToolStatusSchema>
export type ToolAuthMode = z.infer<typeof ToolAuthModeSchema>
export type ToolEnvironment = z.infer<typeof ToolEnvironmentSchema>
