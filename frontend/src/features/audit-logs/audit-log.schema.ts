import { z } from 'zod'

export const AuditSeveritySchema = z.enum(['info', 'warning', 'critical'])
export const AuditActionSchema = z.enum(['created', 'updated', 'deleted', 'executed', 'failed', 'authenticated'])
export const AuditResourceTypeSchema = z.enum(['agent', 'skill', 'prompt', 'tool', 'ocr', 'knowledge_base', 'channel', 'mcp_server', 'contact', 'auth'])

export const AuditLogSchema = z.object({
  action: AuditActionSchema,
  actor: z.string(),
  id: z.string(),
  ipAddress: z.string(),
  payload: z.string(),
  requestId: z.string(),
  resourceId: z.string(),
  resourceName: z.string(),
  resourceType: AuditResourceTypeSchema,
  severity: AuditSeveritySchema,
  timestamp: z.string(),
  workspace: z.string(),
})

export const AuditEventApiSchema = z.object({
  action: AuditActionSchema,
  actorEmail: z.string(),
  actorId: z.string(),
  createdAt: z.string(),
  id: z.string(),
  ipAddress: z.string(),
  payloadJson: z.unknown(),
  requestId: z.string(),
  resourceId: z.string(),
  resourceName: z.string(),
  resourceType: AuditResourceTypeSchema,
  severity: AuditSeveritySchema,
  workspaceId: z.string(),
})

export type AuditAction = z.infer<typeof AuditActionSchema>
export type AuditLog = z.infer<typeof AuditLogSchema>
export type AuditEventApi = z.infer<typeof AuditEventApiSchema>
export type AuditResourceType = z.infer<typeof AuditResourceTypeSchema>
export type AuditSeverity = z.infer<typeof AuditSeveritySchema>
