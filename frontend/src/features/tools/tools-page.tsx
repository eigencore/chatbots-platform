import { Bot, KeyRound, Plus, Search, ShieldCheck, Wrench } from 'lucide-react'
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
import { isDatabaseUnavailableError } from '../../lib/api-client'
import { PageHeader } from '../shared/page-header'
import type { Tool, ToolAuthMode, ToolEnvironment, ToolFormValues, ToolStatus } from './tool.schema'
import { useCreateTool, useTool, useTools, useUpdateTool } from './tools.api'

type StatusFilter = ToolStatus | 'all'

const statusOptions: Array<{ label: string; value: StatusFilter }> = [
  { label: 'All statuses', value: 'all' },
  { label: 'Enabled', value: 'enabled' },
  { label: 'Draft', value: 'draft' },
  { label: 'Disabled', value: 'disabled' },
  { label: 'Archived', value: 'archived' },
]

const statusClassName: Record<ToolStatus, string> = {
  archived: 'border-[var(--muted)] text-[var(--muted)]',
  disabled: 'border-[var(--danger)] text-[var(--danger)]',
  draft: 'border-[var(--warning)] text-[var(--warning)]',
  enabled: 'border-[var(--success)] text-[var(--success)]',
}

export function ToolsPage() {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [selectedToolId, setSelectedToolId] = useState<string | null>(null)
  const [editingTool, setEditingTool] = useState<Tool | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const toolsQuery = useTools({ query, status })
  const selectedToolQuery = useTool(selectedToolId)
  const selectedTool = selectedToolQuery.data ?? toolsQuery.data?.find((tool) => tool.id === selectedToolId) ?? null
  const summary = useMemo(() => buildSummary(toolsQuery.data ?? []), [toolsQuery.data])

  return (
    <div>
      <PageHeader
        actions={
          <Button onClick={() => { setEditingTool(null); setFormOpen(true) }} variant="primary">
            <Plus className="h-4 w-4" />
            New tool
          </Button>
        }
        description="Manage typed production actions that agents can call with explicit ownership, auth and schema boundaries."
        eyebrow="Build"
        title="Tools"
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard icon={Wrench} label="Tools" tone="text-[var(--accent)]" value={String(summary.total)} />
        <SummaryCard icon={ShieldCheck} label="Enabled" tone="text-[var(--success)]" value={String(summary.enabled)} />
        <SummaryCard icon={Bot} label="Linked agents" tone="text-[var(--warning)]" value={String(summary.agents)} />
        <SummaryCard icon={KeyRound} label="Auth modes" tone="text-[var(--accent)]" value={String(summary.authModes)} />
      </div>

      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-semibold">Workspace tools</h2>
              <p className="text-sm text-[var(--muted)]">Capabilities exposed to agents, scoped by workspace and runtime safety.</p>
            </div>
            <Badge>{toolsQuery.data?.length ?? 0} visible</Badge>
          </div>
          <div className="grid gap-3 md:grid-cols-[1fr_180px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
              <Input
                className="pl-9"
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search tools, owners, agents..."
                value={query}
              />
            </div>
            <Select onChange={(event) => setStatus(event.target.value as StatusFilter)} value={status}>
              {statusOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {toolsQuery.isLoading ? <ToolsSkeleton /> : null}
          {toolsQuery.isError ? (
            <div className="p-4">
              <EmptyState
                description={
                  isDatabaseUnavailableError(toolsQuery.error)
                    ? 'The API is reachable, but storage is not configured. Set DATABASE_URL on the backend and retry.'
                    : toolsQuery.error.message
                }
                title={isDatabaseUnavailableError(toolsQuery.error) ? 'Database unavailable' : 'Could not load tools'}
              />
            </div>
          ) : null}
          {toolsQuery.data?.length === 0 ? (
            <div className="p-4">
              <EmptyState
                action={
                  <Button
                    onClick={() => {
                      setQuery('')
                      setStatus('all')
                    }}
                    variant="secondary"
                  >
                    Clear filters
                  </Button>
                }
                description="Try another status or search query. New tools will appear here once created."
                title="No tools found"
              />
            </div>
          ) : null}
          {toolsQuery.data && toolsQuery.data.length > 0 ? (
            <div className="overflow-x-auto">
              <Table className="min-w-[980px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Owner</TableHead>
                    <TableHead>Environment</TableHead>
                    <TableHead>Auth</TableHead>
                    <TableHead>Agents</TableHead>
                    <TableHead>Updated</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {toolsQuery.data.map((tool) => (
                    <TableRow
                      className="cursor-pointer hover:bg-[var(--primary-soft)]"
                      key={tool.id}
                      onClick={() => setSelectedToolId(tool.id)}
                    >
                      <TableCell>
                        <div className="font-medium text-[var(--foreground)]">{tool.name}</div>
                        <div className="mt-1 max-w-96 truncate text-xs text-[var(--muted)]">{tool.description}</div>
                      </TableCell>
                      <TableCell>
                        <Badge className={statusClassName[tool.status]}>{tool.status}</Badge>
                      </TableCell>
                      <TableCell className="text-[var(--muted)]">{tool.owner}</TableCell>
                      <TableCell className="text-[var(--muted)]">{tool.environment}</TableCell>
                      <TableCell className="text-[var(--muted)]">{tool.authMode}</TableCell>
                      <TableCell className="text-[var(--muted)]">{tool.agents.length}</TableCell>
                      <TableCell className="text-[var(--muted)]">{new Date(tool.updatedAt).toLocaleDateString()}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <ToolDrawer
        onClose={() => setSelectedToolId(null)}
        onEdit={(tool) => { setSelectedToolId(null); setEditingTool(tool); setFormOpen(true) }}
        tool={selectedTool}
      />
      <ToolFormDrawer onClose={() => { setEditingTool(null); setFormOpen(false) }} open={formOpen} tool={editingTool} />
    </div>
  )
}

type SummaryCardProps = {
  icon: typeof Wrench
  label: string
  tone: string
  value: string
}

function SummaryCard({ icon: Icon, label, tone, value }: SummaryCardProps) {
  return (
    <Card className="pixel-surface">
      <CardContent className="flex items-center gap-3 p-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)]">
          <Icon className={`h-4 w-4 ${tone}`} />
        </div>
        <div>
          <div className="text-xl font-semibold tracking-[-0.04em]">{value}</div>
          <div className="text-xs text-[var(--muted)]">{label}</div>
        </div>
      </CardContent>
    </Card>
  )
}

function ToolsSkeleton() {
  return (
    <div className="space-y-3 p-4">
      {Array.from({ length: 4 }).map((_, index) => (
        <Skeleton className="h-14 w-full" key={index} />
      ))}
    </div>
  )
}

function ToolDrawer({ onClose, onEdit, tool }: { onClose: () => void; onEdit: (tool: Tool) => void; tool: Tool | null }) {
  return (
    <Drawer onClose={onClose} open={tool !== null} title={tool?.name ?? 'Tool'}>
      {tool ? (
        <div className="space-y-6">
          <div>
            <Badge className={statusClassName[tool.status]}>{tool.status}</Badge>
            <p className="mt-4 text-sm leading-6 text-[var(--muted)]">{tool.description}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <DetailItem label="Owner" value={tool.owner} />
            <DetailItem label="Environment" value={tool.environment} />
            <DetailItem label="Auth mode" value={tool.authMode} />
            <DetailItem label="Updated" value={new Date(tool.updatedAt).toLocaleString()} />
          </div>
          <section>
            <h3 className="mb-3 text-sm font-semibold">Input schema</h3>
            <pre className="whitespace-pre-wrap rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-4 font-mono text-xs leading-5 text-[var(--muted)]">
              {tool.inputSchema}
            </pre>
          </section>
          <TagSection items={tool.agents} title="Linked agents" />
          <TagSection items={tool.tags} title="Tags" />
          <div className="flex gap-2 border-t border-[var(--border)] pt-5">
            <Button disabled onClick={() => onEdit(tool)} variant="primary">Edit tool</Button>
            <Button onClick={() => toast.success(`Contract test queued for ${tool.name}`)} variant="secondary">Test contract</Button>
          </div>
        </div>
      ) : null}
    </Drawer>
  )
}

type ToolFormState = {
  agents: string
  authMode: ToolAuthMode
  description: string
  environment: ToolEnvironment
  inputSchema: string
  name: string
  owner: string
  status: ToolStatus
  tags: string
}

const defaultToolFormState: ToolFormState = {
  agents: '',
  authMode: 'service_account',
  description: '',
  environment: 'production',
  inputSchema: '{\n  "type": "object",\n  "properties": {\n    "input": { "type": "string" }\n  }\n}',
  name: '',
  owner: '',
  status: 'draft',
  tags: '',
}

function ToolFormDrawer({ onClose, open, tool }: { onClose: () => void; open: boolean; tool: Tool | null }) {
  const [formState, setFormState] = useState<ToolFormState>(() => getToolInitialState(tool))
  const createTool = useCreateTool()
  const updateTool = useUpdateTool()
  const isSubmitting = createTool.isPending || updateTool.isPending

  useEffect(() => {
    if (open) {
      setFormState(getToolInitialState(tool))
    }
  }, [open, tool])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values: ToolFormValues = {
      ...formState,
      agents: splitList(formState.agents),
      tags: splitList(formState.tags),
    }

    try {
      if (tool) {
        await updateTool.mutateAsync({ toolId: tool.id, values })
        toast.success('Tool updated')
      } else {
        await createTool.mutateAsync(values)
        toast.success('Tool created')
      }
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save tool')
    }
  }

  return (
    <Drawer onClose={onClose} open={open} title={tool ? 'Edit tool' : 'New tool'}>
      <form className="space-y-4" onSubmit={handleSubmit}>
        <Field label="Name"><Input required onChange={(event) => setFormState({ ...formState, name: event.target.value })} value={formState.name} /></Field>
        <Field label="Description"><Textarea required onChange={(event) => setFormState({ ...formState, description: event.target.value })} value={formState.description} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Owner"><Input required onChange={(event) => setFormState({ ...formState, owner: event.target.value })} value={formState.owner} /></Field>
          <Field label="Status"><Select onChange={(event) => setFormState({ ...formState, status: event.target.value as ToolStatus })} value={formState.status}><option value="enabled">Enabled</option><option value="draft">Draft</option><option value="disabled">Disabled</option><option value="archived">Archived</option></Select></Field>
          <Field label="Environment"><Select onChange={(event) => setFormState({ ...formState, environment: event.target.value as ToolEnvironment })} value={formState.environment}><option value="production">Production</option><option value="staging">Staging</option><option value="development">Development</option></Select></Field>
          <Field label="Auth"><Select onChange={(event) => setFormState({ ...formState, authMode: event.target.value as ToolAuthMode })} value={formState.authMode}><option value="service_account">Service account</option><option value="api_key">API key</option><option value="oauth">OAuth</option><option value="secret_ref">Secret ref</option><option value="none">None</option></Select></Field>
        </div>
        <Field label="Input schema"><Textarea required onChange={(event) => setFormState({ ...formState, inputSchema: event.target.value })} value={formState.inputSchema} /></Field>
        <Field label="Agents"><Input onChange={(event) => setFormState({ ...formState, agents: event.target.value })} value={formState.agents} /></Field>
        <Field label="Tags"><Input onChange={(event) => setFormState({ ...formState, tags: event.target.value })} value={formState.tags} /></Field>
        <div className="flex gap-2 border-t border-[var(--border)] pt-5">
          <Button disabled={isSubmitting} type="submit" variant="primary">{isSubmitting ? 'Saving...' : tool ? 'Save changes' : 'Create tool'}</Button>
          <Button disabled={isSubmitting} onClick={onClose} type="button" variant="secondary">Cancel</Button>
        </div>
      </form>
    </Drawer>
  )
}

function Field({ children, label }: { children: ReactNode; label: string }) {
  return <label className="block"><span className="mb-2 block text-sm font-medium text-[var(--foreground)]">{label}</span>{children}</label>
}

function getToolInitialState(tool: Tool | null): ToolFormState {
  if (!tool) return defaultToolFormState
  return { ...tool, agents: tool.agents.join(', '), tags: tool.tags.join(', ') }
}

function splitList(value: string): string[] {
  return value.split(',').map((item) => item.trim()).filter(Boolean)
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3">
      <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--muted)]">{label}</div>
      <div className="mt-2 text-sm text-[var(--foreground)]">{value}</div>
    </div>
  )
}

function TagSection({ items, title }: { items: string[]; title: string }) {
  return (
    <section>
      <h3 className="mb-3 text-sm font-semibold">{title}</h3>
      <div className="flex flex-wrap gap-2">
        {items.length > 0 ? items.map((item) => <Badge key={item}>{item}</Badge>) : <span className="text-sm text-[var(--muted)]">None</span>}
      </div>
    </section>
  )
}

function buildSummary(tools: Tool[]) {
  const total = tools.length
  const enabled = tools.filter((tool) => tool.status === 'enabled').length
  const agents = new Set(tools.flatMap((tool) => tool.agents)).size
  const authModes = new Set(tools.map((tool) => tool.authMode)).size

  return { agents, authModes, enabled, total }
}
