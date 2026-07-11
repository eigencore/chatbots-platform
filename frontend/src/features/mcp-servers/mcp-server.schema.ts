import { z } from 'zod'

export const McpServerStatusSchema = z.enum(['healthy', 'degraded', 'offline', 'draft'])
export const McpServerTransportSchema = z.enum(['stdio', 'http', 'sse'])
export const McpServerAuthSchema = z.enum(['none', 'api_key', 'oauth', 'service_account'])

export const McpServerSchema = z.object({
  agents: z.array(z.string()),
  authMode: McpServerAuthSchema,
  description: z.string(),
  endpoint: z.string(),
  id: z.string(),
  lastHeartbeatAt: z.string(),
  name: z.string(),
  owner: z.string(),
  status: McpServerStatusSchema,
  tags: z.array(z.string()),
  toolCount: z.number(),
  transport: McpServerTransportSchema,
})

export const McpServerApiSchema = z.object({
  agentIds: z.array(z.string()),
  authMode: McpServerAuthSchema,
  createdAt: z.string(),
  description: z.string(),
  endpoint: z.string(),
  id: z.string(),
  lastHeartbeatAt: z.string().nullable(),
  name: z.string(),
  owner: z.string(),
  secretRef: z.string().nullable(),
  slug: z.string(),
  status: McpServerStatusSchema,
  tags: z.array(z.string()),
  toolCount: z.number(),
  transport: McpServerTransportSchema,
  updatedAt: z.string(),
  workspaceId: z.string(),
})

export const McpServerFormSchema = McpServerSchema.omit({ id: true, lastHeartbeatAt: true })

export type McpServer = z.infer<typeof McpServerSchema>
export type McpServerApi = z.infer<typeof McpServerApiSchema>
export type McpServerFormValues = z.infer<typeof McpServerFormSchema>
export type McpServerStatus = z.infer<typeof McpServerStatusSchema>
export type McpServerTransport = z.infer<typeof McpServerTransportSchema>
export type McpServerAuth = z.infer<typeof McpServerAuthSchema>
