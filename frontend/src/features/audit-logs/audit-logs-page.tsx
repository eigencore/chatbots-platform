import { Download, FileClock, RefreshCw, Search, ShieldAlert, ShieldCheck, UserRound } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardHeader } from '../../components/ui/card'
import { Drawer } from '../../components/ui/drawer'
import { EmptyState } from '../../components/ui/empty-state'
import { Input } from '../../components/ui/input'
import { Select } from '../../components/ui/select'
import { Skeleton } from '../../components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { PageHeader } from '../shared/page-header'
import type { AuditAction, AuditLog, AuditResourceType, AuditSeverity } from './audit-log.schema'
import { useAuditLogs } from './audit-logs.api'

type ActionFilter = AuditAction | 'all'
type ResourceFilter = AuditResourceType | 'all'
type SeverityFilter = AuditSeverity | 'all'

const actionOptions: Array<{ label: string; value: ActionFilter }> = [
  { label: 'All actions', value: 'all' },
  { label: 'Created', value: 'created' },
  { label: 'Updated', value: 'updated' },
  { label: 'Deleted', value: 'deleted' },
  { label: 'Executed', value: 'executed' },
  { label: 'Failed', value: 'failed' },
  { label: 'Authenticated', value: 'authenticated' },
]

const resourceOptions: Array<{ label: string; value: ResourceFilter }> = [
  { label: 'All resources', value: 'all' },
  { label: 'Agent', value: 'agent' },
  { label: 'Skill', value: 'skill' },
  { label: 'Prompt', value: 'prompt' },
  { label: 'Tool', value: 'tool' },
  { label: 'OCR', value: 'ocr' },
  { label: 'Knowledge base', value: 'knowledge_base' },
  { label: 'Channel', value: 'channel' },
  { label: 'Auth', value: 'auth' },
]

const severityOptions: Array<{ label: string; value: SeverityFilter }> = [
  { label: 'All severities', value: 'all' },
  { label: 'Info', value: 'info' },
  { label: 'Warning', value: 'warning' },
  { label: 'Critical', value: 'critical' },
]

const severityClassName: Record<AuditSeverity, string> = {
  critical: 'border-[var(--danger)] text-[var(--danger)]',
  info: 'border-[var(--success)] text-[var(--success)]',
  warning: 'border-[var(--warning)] text-[var(--warning)]',
}

const EMPTY_LOGS: AuditLog[] = []

export function AuditLogsPage() {
  const [action, setAction] = useState<ActionFilter>('all')
  const [query, setQuery] = useState('')
  const [resourceType, setResourceType] = useState<ResourceFilter>('all')
  const [selectedLogId, setSelectedLogId] = useState<string | null>(null)
  const [severity, setSeverity] = useState<SeverityFilter>('all')
  const logsQuery = useAuditLogs({ action, query, resourceType, severity })
  const logs = logsQuery.data ?? EMPTY_LOGS
  const selectedLog = logs.find((log) => log.id === selectedLogId) ?? null
  const summary = useMemo(() => buildSummary(logs), [logs])

  return (
    <div>
      <PageHeader
        actions={
          <div className="flex gap-2">
            <Button onClick={() => { void logsQuery.refetch(); toast.success('Audit logs refreshed') }} variant="secondary"><RefreshCw className="h-4 w-4" />Refresh</Button>
            <Button onClick={() => toast.success('Audit export queued')} variant="primary"><Download className="h-4 w-4" />Export</Button>
          </div>
        }
        description="Immutable operational trail for admin changes, runtime executions, auth events and production failures."
        eyebrow="Operate"
        title="Audit Logs"
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard icon={FileClock} label="Events" tone="text-[var(--accent)]" value={String(summary.total)} />
        <SummaryCard icon={ShieldAlert} label="Critical" tone="text-[var(--danger)]" value={String(summary.critical)} />
        <SummaryCard icon={ShieldCheck} label="Warnings" tone="text-[var(--warning)]" value={String(summary.warning)} />
        <SummaryCard icon={UserRound} label="Actors" tone="text-[var(--success)]" value={String(summary.actors)} />
      </div>

      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-semibold">Workspace audit stream</h2>
              <p className="text-sm text-[var(--muted)]">Filter immutable events by actor, resource, action, severity or request id.</p>
            </div>
            <Badge>{logs.length} visible</Badge>
          </div>
          <div className="grid gap-3 xl:grid-cols-[1fr_160px_180px_170px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
              <Input className="pl-9" onChange={(event) => setQuery(event.target.value)} placeholder="Search actors, resources, request ids, payload..." value={query} />
            </div>
            <Select onChange={(event) => setSeverity(event.target.value as SeverityFilter)} value={severity}>
              {severityOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Select>
            <Select onChange={(event) => setResourceType(event.target.value as ResourceFilter)} value={resourceType}>
              {resourceOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Select>
            <Select onChange={(event) => setAction(event.target.value as ActionFilter)} value={action}>
              {actionOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Select>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {logsQuery.isLoading ? <AuditSkeleton /> : null}
          {logsQuery.isError ? <div className="p-4"><EmptyState description="The audit logs request failed." title="Could not load audit logs" /></div> : null}
          {logs.length === 0 && !logsQuery.isLoading && !logsQuery.isError ? (
            <div className="p-4"><EmptyState action={<Button onClick={() => { setAction('all'); setQuery(''); setResourceType('all'); setSeverity('all') }} variant="secondary">Clear filters</Button>} description="Try another severity, resource, action or search query." title="No audit events found" /></div>
          ) : null}
          {logs.length > 0 ? (
            <div className="overflow-x-auto">
              <Table className="min-w-[1080px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Event</TableHead>
                    <TableHead>Severity</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Resource</TableHead>
                    <TableHead>Request</TableHead>
                    <TableHead>IP</TableHead>
                    <TableHead>Timestamp</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.map((log) => (
                    <TableRow className="hover:bg-[var(--primary-soft)]" key={log.id}>
                      <TableCell onClick={() => setSelectedLogId(log.id)}>
                        <div className="font-medium text-[var(--foreground)]">{log.action}</div>
                        <div className="mt-1 text-xs text-[var(--muted)]">{log.workspace} / {log.resourceType}</div>
                      </TableCell>
                      <TableCell><Badge className={severityClassName[log.severity]}>{log.severity}</Badge></TableCell>
                      <TableCell className="text-[var(--muted)]">{log.actor}</TableCell>
                      <TableCell><div className="text-sm text-[var(--foreground)]">{log.resourceName}</div><div className="mt-1 font-mono text-xs text-[var(--muted)]">{log.resourceId}</div></TableCell>
                      <TableCell className="font-mono text-xs text-[var(--muted)]">{log.requestId}</TableCell>
                      <TableCell className="text-[var(--muted)]">{log.ipAddress}</TableCell>
                      <TableCell className="text-[var(--muted)]">{new Date(log.timestamp).toLocaleString()}</TableCell>
                      <TableCell className="text-right"><Button onClick={() => setSelectedLogId(log.id)} size="sm" variant="secondary">Inspect</Button></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <AuditDrawer log={selectedLog} onClose={() => setSelectedLogId(null)} />
    </div>
  )
}

type SummaryCardProps = { icon: typeof FileClock; label: string; tone: string; value: string }

function SummaryCard({ icon: Icon, label, tone, value }: SummaryCardProps) {
  return <Card className="pixel-surface"><CardContent className="flex items-center gap-3 p-3"><div className="flex h-9 w-9 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)]"><Icon className={`h-4 w-4 ${tone}`} /></div><div><div className="text-xl font-semibold tracking-[-0.04em]">{value}</div><div className="text-xs text-[var(--muted)]">{label}</div></div></CardContent></Card>
}

function AuditSkeleton() {
  return <div className="space-y-3 p-4">{Array.from({ length: 4 }).map((_, index) => <Skeleton className="h-14 w-full" key={index} />)}</div>
}

function AuditDrawer({ log, onClose }: { log: AuditLog | null; onClose: () => void }) {
  return (
    <Drawer onClose={onClose} open={log !== null} title={log ? `${log.action} / ${log.resourceType}` : 'Audit event'}>
      {log ? (
        <div className="space-y-6">
          <div><div className="flex flex-wrap gap-2"><Badge className={severityClassName[log.severity]}>{log.severity}</Badge><Badge>{log.action}</Badge><Badge>{log.resourceType}</Badge></div><p className="mt-4 text-sm leading-6 text-[var(--muted)]">Immutable event recorded for {log.resourceName} in workspace {log.workspace}.</p></div>
          <div className="grid gap-3 sm:grid-cols-2"><DetailItem label="Actor" value={log.actor} /><DetailItem label="Request ID" value={log.requestId} /><DetailItem label="IP address" value={log.ipAddress} /><DetailItem label="Timestamp" value={new Date(log.timestamp).toLocaleString()} /><DetailItem label="Resource ID" value={log.resourceId} /></div>
          <section><h3 className="mb-3 text-sm font-semibold">Payload</h3><pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-4 font-mono text-xs leading-5 text-[var(--muted)]">{formatPayload(log.payload)}</pre></section>
          <div className="flex flex-wrap gap-2 border-t border-[var(--border)] pt-5"><Button onClick={() => { void navigator.clipboard.writeText(log.requestId); toast.success('Request ID copied') }} variant="secondary">Copy request ID</Button><Button onClick={() => { void navigator.clipboard.writeText(log.payload); toast.success('Payload copied') }} variant="secondary">Copy payload</Button><Button onClick={() => toast.success(`Trace lookup queued for ${log.requestId}`)} variant="primary">Open trace</Button></div>
        </div>
      ) : null}
    </Drawer>
  )
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3"><div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--muted)]">{label}</div><div className="mt-2 break-all text-sm text-[var(--foreground)]">{value}</div></div>
}

function buildSummary(logs: AuditLog[]) {
  const total = logs.length
  const critical = logs.filter((log) => log.severity === 'critical').length
  const warning = logs.filter((log) => log.severity === 'warning').length
  const actors = new Set(logs.map((log) => log.actor)).size
  return { actors, critical, total, warning }
}

function formatPayload(payload: string): string {
  try {
    return JSON.stringify(JSON.parse(payload), null, 2)
  } catch {
    return payload
  }
}
