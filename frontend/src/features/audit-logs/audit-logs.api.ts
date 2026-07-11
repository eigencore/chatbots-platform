import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { AuditLogSchema, type AuditAction, type AuditLog, type AuditResourceType, type AuditSeverity } from './audit-log.schema'

const mockAuditLogs: AuditLog[] = [
  {
    action: 'updated',
    actor: 'alejandro@eigencore.ai',
    id: 'audit-ocr-binding-updated',
    ipAddress: '190.73.21.44',
    payload: '{ "binding": "Invoice tool extraction", "minConfidence": 0.86, "lowConfidenceAction": "fallback_provider" }',
    requestId: 'req_8f43b21a',
    resourceId: 'binding-invoice-tool',
    resourceName: 'Invoice tool extraction',
    resourceType: 'ocr',
    severity: 'info',
    timestamp: '2026-07-08T15:20:00Z',
    workspace: 'main',
  },
  {
    action: 'executed',
    actor: 'support-core@runtime',
    id: 'audit-tool-executed',
    ipAddress: '35.237.10.12',
    payload: '{ "tool": "payment_status", "agent": "Support Core", "durationMs": 184 }',
    requestId: 'req_19a020ce',
    resourceId: 'tool-payment-status',
    resourceName: 'payment_status',
    resourceType: 'tool',
    severity: 'info',
    timestamp: '2026-07-08T14:58:00Z',
    workspace: 'main',
  },
  {
    action: 'failed',
    actor: 'agent-runtime@system',
    id: 'audit-channel-failed',
    ipAddress: '35.199.88.20',
    payload: '{ "channel": "WhatsApp Pilot", "reason": "webhook verification failed" }',
    requestId: 'req_70dd11ac',
    resourceId: 'channel-whatsapp-pilot',
    resourceName: 'WhatsApp Pilot',
    resourceType: 'channel',
    severity: 'warning',
    timestamp: '2026-07-08T13:05:00Z',
    workspace: 'main',
  },
  {
    action: 'deleted',
    actor: 'platform-admin@eigencore.ai',
    id: 'audit-prompt-deleted',
    ipAddress: '181.89.10.2',
    payload: '{ "prompt": "legacy-refund", "folder": "support/archive" }',
    requestId: 'req_aa1209be',
    resourceId: 'prompt-legacy-refund',
    resourceName: 'legacy-refund',
    resourceType: 'prompt',
    severity: 'critical',
    timestamp: '2026-07-07T19:10:00Z',
    workspace: 'support-lab',
  },
  {
    action: 'authenticated',
    actor: 'alejandro@eigencore.ai',
    id: 'audit-login',
    ipAddress: '190.73.21.44',
    payload: '{ "provider": "auth0", "mfa": true }',
    requestId: 'req_login_44ba',
    resourceId: 'user-alejandro',
    resourceName: 'Alejandro R.',
    resourceType: 'auth',
    severity: 'info',
    timestamp: '2026-07-07T15:00:00Z',
    workspace: 'main',
  },
]

const AuditLogsResponseSchema = z.array(AuditLogSchema)

type AuditLogFilters = {
  action: AuditAction | 'all'
  query: string
  resourceType: AuditResourceType | 'all'
  severity: AuditSeverity | 'all'
}

async function fetchAuditLogs(filters: AuditLogFilters): Promise<AuditLog[]> {
  await new Promise((resolve) => setTimeout(resolve, 100))
  const normalizedQuery = filters.query.trim().toLowerCase()
  const filteredLogs = mockAuditLogs.filter((log) => {
    const matchesAction = filters.action === 'all' || log.action === filters.action
    const matchesResourceType = filters.resourceType === 'all' || log.resourceType === filters.resourceType
    const matchesSeverity = filters.severity === 'all' || log.severity === filters.severity
    const matchesQuery =
      normalizedQuery.length === 0 ||
      [log.actor, log.resourceName, log.resourceId, log.requestId, log.ipAddress, log.workspace, log.payload].some((value) =>
        value.toLowerCase().includes(normalizedQuery),
      )

    return matchesAction && matchesResourceType && matchesSeverity && matchesQuery
  })

  return AuditLogsResponseSchema.parse(filteredLogs)
}

export function useAuditLogs(filters: AuditLogFilters) {
  return useQuery({ queryFn: () => fetchAuditLogs(filters), queryKey: ['audit-logs', filters] })
}
