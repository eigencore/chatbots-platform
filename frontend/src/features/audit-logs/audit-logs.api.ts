import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { apiRequest, getWorkspaceId } from '../../lib/api-client'
import { AuditEventApiSchema, AuditLogSchema, type AuditAction, type AuditEventApi, type AuditLog, type AuditResourceType, type AuditSeverity } from './audit-log.schema'

const AuditLogsResponseSchema = z.array(AuditEventApiSchema)

type AuditLogFilters = {
  action: AuditAction | 'all'
  query: string
  resourceType: AuditResourceType | 'all'
  severity: AuditSeverity | 'all'
}

async function fetchAuditLogs(filters: AuditLogFilters): Promise<AuditLog[]> {
  const params = new URLSearchParams({ limit: '500' })
  if (filters.action !== 'all') params.set('action', filters.action)
  if (filters.resourceType !== 'all') params.set('resource_type', filters.resourceType)

  const logs = (await apiRequest(`/api/v1/audit-events?${params.toString()}`, { responseSchema: AuditLogsResponseSchema })).map(fromAuditEventApi)
  const normalizedQuery = filters.query.trim().toLowerCase()

  return logs.filter((log) => {
    const matchesSeverity = filters.severity === 'all' || log.severity === filters.severity
    const matchesQuery = normalizedQuery.length === 0 || [log.actor, log.resourceName, log.resourceId, log.requestId, log.ipAddress, log.workspace, log.payload].some((value) => value.toLowerCase().includes(normalizedQuery))
    return matchesSeverity && matchesQuery
  })
}

export function fromAuditEventApi(event: AuditEventApi): AuditLog {
  return AuditLogSchema.parse({
    action: event.action,
    actor: event.actorEmail,
    id: event.id,
    ipAddress: event.ipAddress,
    payload: JSON.stringify(event.payloadJson, null, 2),
    requestId: event.requestId,
    resourceId: event.resourceId,
    resourceName: event.resourceName,
    resourceType: event.resourceType,
    severity: event.severity,
    timestamp: event.createdAt,
    workspace: event.workspaceId,
  })
}

export function useAuditLogs(filters: AuditLogFilters) {
  return useQuery({ queryFn: () => fetchAuditLogs(filters), queryKey: ['audit-logs', getWorkspaceId(), filters] })
}
