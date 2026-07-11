import { describe, expect, it } from 'vitest'
import { fromAuditEventApi } from './audit-logs.api'
import { AuditEventApiSchema, AuditLogSchema } from './audit-log.schema'

const validAuditEventApi = {
  action: 'created',
  actorEmail: 'local-dev@example.test',
  actorId: 'local-dev',
  createdAt: '2026-07-11T10:00:00Z',
  id: 'audit-1',
  ipAddress: '127.0.0.1',
  payloadJson: { name: 'Support' },
  requestId: 'req-1',
  resourceId: 'skill-support',
  resourceName: 'Support',
  resourceType: 'skill',
  severity: 'info',
  workspaceId: 'default',
} as const

describe('Audit event API schema', () => {
  it('maps documented backend responses into the UI log shape', () => {
    const log = fromAuditEventApi(AuditEventApiSchema.parse(validAuditEventApi))
    expect(AuditLogSchema.parse(log).timestamp).toBe('2026-07-11T10:00:00Z')
    expect(log.payload).toContain('Support')
  })
})
