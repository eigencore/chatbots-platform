import { Bot, Boxes, PlugZap, Plus, Search, Wrench } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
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
import { Textarea } from '../../components/ui/textarea'
import { PageHeader } from '../shared/page-header'
import type { McpServer, McpServerAuth, McpServerFormValues, McpServerStatus, McpServerTransport } from './mcp-server.schema'
import { useCreateMcpServer, useMcpServers, useUpdateMcpServer } from './mcp-servers.api'

type StatusFilter = McpServerStatus | 'all'
type TransportFilter = McpServerTransport | 'all'

const statusOptions: Array<{ label: string; value: StatusFilter }> = [
  { label: 'All statuses', value: 'all' },
  { label: 'Healthy', value: 'healthy' },
  { label: 'Degraded', value: 'degraded' },
  { label: 'Offline', value: 'offline' },
  { label: 'Draft', value: 'draft' },
]

const transportOptions: Array<{ label: string; value: TransportFilter }> = [
  { label: 'All transports', value: 'all' },
  { label: 'HTTP', value: 'http' },
  { label: 'SSE', value: 'sse' },
  { label: 'STDIO', value: 'stdio' },
]

const statusClassName: Record<McpServerStatus, string> = {
  degraded: 'border-[var(--warning)] text-[var(--warning)]',
  draft: 'border-[var(--muted)] text-[var(--muted)]',
  healthy: 'border-[var(--success)] text-[var(--success)]',
  offline: 'border-[var(--danger)] text-[var(--danger)]',
}

const EMPTY_SERVERS: McpServer[] = []

export function McpServersPage() {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [transport, setTransport] = useState<TransportFilter>('all')
  const [selectedServerId, setSelectedServerId] = useState<string | null>(null)
  const [editingServer, setEditingServer] = useState<McpServer | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const serversQuery = useMcpServers({ query, status, transport })
  const servers = serversQuery.data ?? EMPTY_SERVERS
  const selectedServer = servers.find((server) => server.id === selectedServerId) ?? null
  const summary = useMemo(() => buildSummary(servers), [servers])

  return (
    <div>
      <PageHeader
        actions={
          <Button onClick={() => { setEditingServer(null); setFormOpen(true) }} variant="primary">
            <Plus className="h-4 w-4" />
            New MCP server
          </Button>
        }
        description="Register external tool surfaces with explicit transport, auth, health and agent exposure."
        eyebrow="Data"
        title="MCP Servers"
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard icon={Boxes} label="Servers" tone="text-[var(--accent)]" value={String(summary.total)} />
        <SummaryCard icon={PlugZap} label="Healthy" tone="text-[var(--success)]" value={String(summary.healthy)} />
        <SummaryCard icon={Wrench} label="Tools exposed" tone="text-[var(--warning)]" value={String(summary.tools)} />
        <SummaryCard icon={Bot} label="Linked agents" tone="text-[var(--accent)]" value={String(summary.agents)} />
      </div>

      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-semibold">Workspace MCP servers</h2>
              <p className="text-sm text-[var(--muted)]">Keep agent-accessible tool gateways observable before wiring them into skills.</p>
            </div>
            <Badge>{servers.length} visible</Badge>
          </div>
          <div className="grid gap-3 lg:grid-cols-[1fr_170px_170px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
              <Input className="pl-9" onChange={(event) => setQuery(event.target.value)} placeholder="Search MCP servers, endpoints, agents..." value={query} />
            </div>
            <Select onChange={(event) => setTransport(event.target.value as TransportFilter)} value={transport}>
              {transportOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Select>
            <Select onChange={(event) => setStatus(event.target.value as StatusFilter)} value={status}>
              {statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Select>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {serversQuery.isLoading ? <ServersSkeleton /> : null}
          {serversQuery.isError ? <div className="p-4"><EmptyState description="The MCP server request failed." title="Could not load MCP servers" /></div> : null}
          {servers.length === 0 && !serversQuery.isLoading && !serversQuery.isError ? (
            <div className="p-4">
              <EmptyState
                action={<Button onClick={() => { setQuery(''); setStatus('all'); setTransport('all') }} variant="secondary">Clear filters</Button>}
                description="Try another transport, status or search query."
                title="No MCP servers found"
              />
            </div>
          ) : null}
          {servers.length > 0 ? (
            <div className="overflow-x-auto">
              <Table className="min-w-[960px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Server</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Transport</TableHead>
                    <TableHead>Auth</TableHead>
                    <TableHead>Tools</TableHead>
                    <TableHead>Agents</TableHead>
                    <TableHead>Heartbeat</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {servers.map((server) => (
                    <TableRow className="cursor-pointer hover:bg-[var(--primary-soft)]" key={server.id} onClick={() => setSelectedServerId(server.id)}>
                      <TableCell>
                        <div className="font-medium text-[var(--foreground)]">{server.name}</div>
                        <div className="mt-1 max-w-[28rem] truncate font-mono text-xs text-[var(--muted)]">{server.endpoint}</div>
                      </TableCell>
                      <TableCell><Badge className={statusClassName[server.status]}>{server.status}</Badge></TableCell>
                      <TableCell className="text-[var(--muted)]">{server.transport}</TableCell>
                      <TableCell className="text-[var(--muted)]">{server.authMode}</TableCell>
                      <TableCell className="text-[var(--muted)]">{server.toolCount}</TableCell>
                      <TableCell className="text-[var(--muted)]">{server.agents.length}</TableCell>
                      <TableCell className="text-[var(--muted)]">{new Date(server.lastHeartbeatAt).toLocaleString()}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <McpServerDrawer onClose={() => setSelectedServerId(null)} onEdit={(server) => { setSelectedServerId(null); setEditingServer(server); setFormOpen(true) }} server={selectedServer} />
      <McpServerFormDrawer onClose={() => { setEditingServer(null); setFormOpen(false) }} open={formOpen} server={editingServer} />
    </div>
  )
}

type SummaryCardProps = { icon: typeof Boxes; label: string; tone: string; value: string }

function SummaryCard({ icon: Icon, label, tone, value }: SummaryCardProps) {
  return (
    <Card className="pixel-surface"><CardContent className="flex items-center gap-3 p-3"><div className="flex h-9 w-9 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)]"><Icon className={`h-4 w-4 ${tone}`} /></div><div><div className="text-xl font-semibold tracking-[-0.04em]">{value}</div><div className="text-xs text-[var(--muted)]">{label}</div></div></CardContent></Card>
  )
}

function ServersSkeleton() {
  return <div className="space-y-3 p-4">{Array.from({ length: 4 }).map((_, index) => <Skeleton className="h-14 w-full" key={index} />)}</div>
}

function McpServerDrawer({ onClose, onEdit, server }: { onClose: () => void; onEdit: (server: McpServer) => void; server: McpServer | null }) {
  return (
    <Drawer onClose={onClose} open={server !== null} title={server?.name ?? 'MCP server'}>
      {server ? (
        <div className="space-y-6">
          <div><div className="flex flex-wrap gap-2"><Badge className={statusClassName[server.status]}>{server.status}</Badge><Badge>{server.transport}</Badge><Badge>{server.authMode}</Badge></div><p className="mt-4 text-sm leading-6 text-[var(--muted)]">{server.description}</p></div>
          <div className="grid gap-3 sm:grid-cols-2"><DetailItem label="Owner" value={server.owner} /><DetailItem label="Tools" value={String(server.toolCount)} /><DetailItem label="Heartbeat" value={new Date(server.lastHeartbeatAt).toLocaleString()} /></div>
          <DetailBlock title="Endpoint" value={server.endpoint} />
          <TagSection items={server.agents} title="Linked agents" />
          <TagSection items={server.tags} title="Tags" />
          <div className="flex gap-2 border-t border-[var(--border)] pt-5"><Button onClick={() => onEdit(server)} variant="primary">Edit server</Button><Button onClick={() => toast.success(`Connection test started for ${server.name}`)} variant="secondary">Test connection</Button></div>
        </div>
      ) : null}
    </Drawer>
  )
}

type McpServerFormState = Omit<McpServerFormValues, 'agents' | 'tags'> & { agents: string; tags: string }

const defaultMcpServerFormState: McpServerFormState = {
  agents: '',
  authMode: 'service_account',
  description: '',
  endpoint: 'https://',
  name: '',
  owner: '',
  status: 'draft',
  tags: '',
  toolCount: 0,
  transport: 'http',
}

function McpServerFormDrawer({ onClose, open, server }: { onClose: () => void; open: boolean; server: McpServer | null }) {
  const [formState, setFormState] = useState<McpServerFormState>(() => getMcpInitialState(server))
  const createServer = useCreateMcpServer()
  const updateServer = useUpdateMcpServer()
  const isSubmitting = createServer.isPending || updateServer.isPending

  useEffect(() => { if (open) setFormState(getMcpInitialState(server)) }, [open, server])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values: McpServerFormValues = { ...formState, agents: splitList(formState.agents), tags: splitList(formState.tags) }
    try {
      if (server) {
        await updateServer.mutateAsync({ serverId: server.id, values })
        toast.success('MCP server updated')
      } else {
        await createServer.mutateAsync(values)
        toast.success('MCP server created')
      }
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save MCP server')
    }
  }

  return (
    <Drawer onClose={onClose} open={open} title={server ? 'Edit MCP server' : 'New MCP server'}>
      <form className="space-y-4" onSubmit={handleSubmit}>
        <Field label="Name"><Input required onChange={(event) => setFormState({ ...formState, name: event.target.value })} value={formState.name} /></Field>
        <Field label="Description"><Textarea required onChange={(event) => setFormState({ ...formState, description: event.target.value })} value={formState.description} /></Field>
        <Field label="Endpoint"><Input required onChange={(event) => setFormState({ ...formState, endpoint: event.target.value })} value={formState.endpoint} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Owner"><Input required onChange={(event) => setFormState({ ...formState, owner: event.target.value })} value={formState.owner} /></Field>
          <Field label="Tools"><Input min="0" onChange={(event) => setFormState({ ...formState, toolCount: Number(event.target.value) })} type="number" value={formState.toolCount} /></Field>
          <Field label="Status"><Select onChange={(event) => setFormState({ ...formState, status: event.target.value as McpServerStatus })} value={formState.status}><option value="healthy">Healthy</option><option value="degraded">Degraded</option><option value="offline">Offline</option><option value="draft">Draft</option></Select></Field>
          <Field label="Transport"><Select onChange={(event) => setFormState({ ...formState, transport: event.target.value as McpServerTransport })} value={formState.transport}><option value="http">HTTP</option><option value="sse">SSE</option><option value="stdio">STDIO</option></Select></Field>
          <Field label="Auth"><Select onChange={(event) => setFormState({ ...formState, authMode: event.target.value as McpServerAuth })} value={formState.authMode}><option value="none">None</option><option value="api_key">API key</option><option value="oauth">OAuth</option><option value="service_account">Service account</option></Select></Field>
        </div>
        <Field label="Agents"><Input onChange={(event) => setFormState({ ...formState, agents: event.target.value })} value={formState.agents} /></Field>
        <Field label="Tags"><Input onChange={(event) => setFormState({ ...formState, tags: event.target.value })} value={formState.tags} /></Field>
        <div className="flex gap-2 border-t border-[var(--border)] pt-5"><Button disabled={isSubmitting} type="submit" variant="primary">{isSubmitting ? 'Saving...' : server ? 'Save changes' : 'Create server'}</Button><Button disabled={isSubmitting} onClick={onClose} type="button" variant="secondary">Cancel</Button></div>
      </form>
    </Drawer>
  )
}

function Field({ children, label }: { children: ReactNode; label: string }) {
  return <label className="block"><span className="mb-2 block text-sm font-medium text-[var(--foreground)]">{label}</span>{children}</label>
}

function getMcpInitialState(server: McpServer | null): McpServerFormState {
  if (!server) return defaultMcpServerFormState
  return { ...server, agents: server.agents.join(', '), tags: server.tags.join(', ') }
}

function splitList(value: string): string[] {
  return value.split(',').map((item) => item.trim()).filter(Boolean)
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3"><div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--muted)]">{label}</div><div className="mt-2 text-sm text-[var(--foreground)]">{value}</div></div>
}

function DetailBlock({ title, value }: { title: string; value: string }) {
  return <section><h3 className="mb-2 text-sm font-semibold">{title}</h3><div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 font-mono text-sm text-[var(--muted)]">{value}</div></section>
}

function TagSection({ items, title }: { items: string[]; title: string }) {
  return <section><h3 className="mb-3 text-sm font-semibold">{title}</h3><div className="flex flex-wrap gap-2">{items.length > 0 ? items.map((item) => <Badge key={item}>{item}</Badge>) : <span className="text-sm text-[var(--muted)]">None</span>}</div></section>
}

function buildSummary(servers: McpServer[]) {
  const total = servers.length
  const healthy = servers.filter((server) => server.status === 'healthy').length
  const tools = servers.reduce((sum, server) => sum + server.toolCount, 0)
  const agents = new Set(servers.flatMap((server) => server.agents)).size
  return { agents, healthy, tools, total }
}
