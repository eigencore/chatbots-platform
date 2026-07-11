import { Bot, BrainCircuit, GitBranch, Plus, Search, Wrench } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardHeader } from '../../components/ui/card'
import { Drawer } from '../../components/ui/drawer'
import { EmptyState } from '../../components/ui/empty-state'
import { Input } from '../../components/ui/input'
import { Skeleton } from '../../components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { isDatabaseUnavailableError } from '../../lib/api-client'
import { PageHeader } from '../shared/page-header'
import { AgentFormDrawer } from './agent-form-drawer'
import type { Agent } from './agent.schema'
import { useAgent, useAgents, useDeleteAgent } from './agents.api'

export function AgentsPage() {
  const [query, setQuery] = useState('')
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null)
  const [formMode, setFormMode] = useState<'create' | 'edit' | null>(null)
  const [editingAgent, setEditingAgent] = useState<Agent | null>(null)
  const agentsQuery = useAgents({ query })
  const deleteAgent = useDeleteAgent()
  const selectedAgentQuery = useAgent(selectedAgentId)
  const selectedAgent = selectedAgentQuery.data ?? agentsQuery.data?.find((agent) => agent.id === selectedAgentId) ?? null
  const summary = useMemo(() => buildSummary(agentsQuery.data ?? []), [agentsQuery.data])

  return (
    <div>
      <PageHeader
        actions={
          <Button onClick={() => setFormMode('create')} variant="primary">
            <Plus className="h-4 w-4" />
            New agent
          </Button>
        }
        description="Configure agents with prompts, models, tools, skills and delegation rules."
        eyebrow="Build"
        title="Agents"
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard icon={Bot} label="Agents" tone="text-[var(--accent)]" value={String(summary.total)} />
        <SummaryCard icon={BrainCircuit} label="Skills linked" tone="text-[var(--success)]" value={String(summary.skills)} />
        <SummaryCard icon={Wrench} label="Tools linked" tone="text-[var(--warning)]" value={String(summary.tools)} />
        <SummaryCard icon={GitBranch} label="Subagents" tone="text-[var(--accent)]" value={String(summary.subagents)} />
      </div>

      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-semibold">Workspace agents</h2>
              <p className="text-sm text-[var(--muted)]">Same configuration surface as the current platform, with a cleaner layout.</p>
            </div>
            <Badge>{agentsQuery.data?.length ?? 0} visible</Badge>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
            <Input
              className="pl-9"
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search agents..."
              value={query}
            />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {agentsQuery.isLoading ? <AgentsSkeleton /> : null}
          {agentsQuery.isError ? (
            <div className="p-4">
              <EmptyState
                description={
                  isDatabaseUnavailableError(agentsQuery.error)
                    ? 'The API is reachable, but storage is not configured. Set DATABASE_URL on the backend and retry.'
                    : agentsQuery.error.message
                }
                title={isDatabaseUnavailableError(agentsQuery.error) ? 'Database unavailable' : 'Could not load agents'}
              />
            </div>
          ) : null}
          {agentsQuery.data?.length === 0 ? (
            <div className="p-4">
              <EmptyState
                action={<Button onClick={() => setQuery('')} variant="secondary">Clear search</Button>}
                description="Try another search query. New agents will appear here once created."
                title="No agents found"
              />
            </div>
          ) : null}
          {agentsQuery.data && agentsQuery.data.length > 0 ? (
            <div className="overflow-x-auto">
              <Table className="min-w-[820px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Model</TableHead>
                    <TableHead>Prompt</TableHead>
                    <TableHead>Skills</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {agentsQuery.data.map((agent) => (
                    <TableRow className="hover:bg-[var(--primary-soft)]" key={agent.id}>
                      <TableCell onClick={() => setSelectedAgentId(agent.id)}>
                        <div className="flex items-start gap-3">
                          <div
                            className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius)] text-xs font-semibold text-white"
                            style={{ backgroundColor: agent.color }}
                          >
                            {agent.icon.slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <div className="font-medium text-[var(--foreground)]">{agent.name}</div>
                            <div className="mt-1 max-w-80 truncate text-xs text-[var(--muted)]">{agent.description}</div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="text-[var(--muted)]">{formatModel(agent.model)}</TableCell>
                      <TableCell className="text-[var(--muted)]">
                        {agent.promptName}
                        {agent.promptVersion ? <span className="ml-1 font-mono text-xs">v{agent.promptVersion}</span> : null}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1.5">
                          {agent.skillIds.length === 0 ? (
                            <span className="text-sm text-[var(--muted)]">-</span>
                          ) : (
                            agent.skillIds.slice(0, 2).map((skillId) => <Badge key={skillId}>{skillId}</Badge>)
                          )}
                          {agent.skillIds.length > 2 ? <Badge>+{agent.skillIds.length - 2}</Badge> : null}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button onClick={() => setSelectedAgentId(agent.id)} size="sm" variant="ghost">View</Button>
                          <Button
                            onClick={() => {
                              setEditingAgent(agent)
                              setFormMode('edit')
                            }}
                            size="sm"
                            variant="secondary"
                          >
                            Edit
                          </Button>
                          <Button
                            disabled={deleteAgent.isPending}
                            onClick={() => {
                              void deleteAgent.mutateAsync(agent.id).then(() => toast.success('Agent archived')).catch((error: unknown) => {
                                toast.error(error instanceof Error ? error.message : 'Could not archive agent')
                              })
                            }}
                            size="sm"
                            variant="ghost"
                          >
                            Archive
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <AgentDrawer
        agent={selectedAgent}
        onClose={() => setSelectedAgentId(null)}
        onEdit={(agent) => {
          setSelectedAgentId(null)
          setEditingAgent(agent)
          setFormMode('edit')
        }}
      />
      <AgentFormDrawer
        agent={formMode === 'edit' ? editingAgent : null}
        mode={formMode ?? 'create'}
        onClose={() => {
          setFormMode(null)
          setEditingAgent(null)
        }}
        open={formMode !== null}
      />
    </div>
  )
}

type SummaryCardProps = {
  icon: typeof Bot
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

function AgentsSkeleton() {
  return (
    <div className="space-y-3 p-4">
      {Array.from({ length: 4 }).map((_, index) => (
        <Skeleton className="h-14 w-full" key={index} />
      ))}
    </div>
  )
}

function AgentDrawer({ agent, onClose, onEdit }: { agent: Agent | null; onClose: () => void; onEdit: (agent: Agent) => void }) {
  return (
    <Drawer onClose={onClose} open={agent !== null} title={agent?.name ?? 'Agent'}>
      {agent ? (
        <div className="space-y-6">
          <p className="text-sm leading-6 text-[var(--muted)]">{agent.description}</p>
          <DetailGrid
            items={[
              ['Model', agent.model],
              ['Prompt', `${agent.promptName}${agent.promptVersion ? ` v${agent.promptVersion}` : ''}`],
              ['Max steps', String(agent.maxSteps)],
              ['Temperature', agent.temperature === null ? 'default' : String(agent.temperature)],
              ['Routing', agent.routingMode],
              ['Updated', new Date(agent.updatedAt).toLocaleString()],
            ]}
          />
          <TagSection items={agent.skillIds} title="Skills" />
          <TagSection items={agent.toolIds} title="Tools" />
          <TagSection items={agent.mcpServerIds} title="MCP servers" />
          <TagSection items={agent.kbIds} title="Knowledge bases" />
          <TagSection items={agent.subagentIds} title="Subagents" />
          <div className="flex gap-2 border-t border-[var(--border)] pt-5">
            <Button onClick={() => onEdit(agent)} variant="primary">Edit agent</Button>
            <Button onClick={() => toast.info(`Architecture view queued for ${agent.name}`)} variant="secondary">View architecture</Button>
          </div>
        </div>
      ) : null}
    </Drawer>
  )
}

function DetailGrid({ items }: { items: Array<[string, string]> }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {items.map(([label, value]) => (
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3" key={label}>
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--muted)]">{label}</div>
          <div className="mt-2 text-sm text-[var(--foreground)]">{value}</div>
        </div>
      ))}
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

function buildSummary(agents: Agent[]) {
  const total = agents.length
  const skills = new Set(agents.flatMap((agent) => agent.skillIds)).size
  const tools = new Set(agents.flatMap((agent) => agent.toolIds)).size
  const subagents = new Set(agents.flatMap((agent) => agent.subagentIds)).size

  return { skills, subagents, tools, total }
}

function formatModel(model: string): string {
  const [, ...rest] = model.split('/')
  return rest.length > 0 ? rest.join('/') : model
}
