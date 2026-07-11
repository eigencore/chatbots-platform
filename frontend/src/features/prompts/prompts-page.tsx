import { Archive, Code2, FileText, Folder, Plus, Search } from 'lucide-react'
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
import { isDatabaseUnavailableError } from '../../lib/api-client'
import { PageHeader } from '../shared/page-header'
import { useCreateSkill } from '../skills/skills.api'
import { FolderTree } from './folder-tree'
import { folderMatches } from './folder-utils'
import { PromptFormDrawer } from './prompt-form-drawer'
import type { Prompt, PromptStatus } from './prompt.schema'
import { useDeletePrompt, usePromptAudit, usePrompts, usePromptVersions } from './prompts.api'

type StatusFilter = PromptStatus | 'all'

const statusOptions: Array<{ label: string; value: StatusFilter }> = [
  { label: 'All statuses', value: 'all' },
  { label: 'Published', value: 'published' },
  { label: 'Draft', value: 'draft' },
  { label: 'Archived', value: 'archived' },
]

const statusClassName: Record<PromptStatus, string> = {
  archived: 'border-[var(--muted)] text-[var(--muted)]',
  draft: 'border-[var(--warning)] text-[var(--warning)]',
  published: 'border-[var(--success)] text-[var(--success)]',
}

const EMPTY_PROMPTS: Prompt[] = []

export function PromptsPage() {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [folder, setFolder] = useState('all')
  const [selectedPromptId, setSelectedPromptId] = useState<string | null>(null)
  const [editingPrompt, setEditingPrompt] = useState<Prompt | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const promptsQuery = usePrompts({ folder: 'all', query, status })
  const createSkill = useCreateSkill()
  const allPrompts = promptsQuery.data ?? EMPTY_PROMPTS
  const visiblePrompts = useMemo(() => allPrompts.filter((prompt) => folderMatches(prompt.folder, folder)), [allPrompts, folder])
  const selectedPrompt = allPrompts.find((prompt) => prompt.id === selectedPromptId) ?? null
  const summary = useMemo(() => buildSummary(allPrompts), [allPrompts])
  const folders = useMemo(() => ['all', ...Array.from(new Set(allPrompts.map((prompt) => prompt.folder)))], [allPrompts])

  const handleCreateSkillFromPrompt = async (prompt: Prompt) => {
    try {
      await createSkill.mutateAsync({
        agents: prompt.agent ? [prompt.agent] : [],
        category: prompt.folder.split('/')[0] ?? 'General',
        description: `Skill created from prompt ${prompt.name}.`,
        expectedContext: prompt.variables.length > 0 ? `Requires: ${prompt.variables.join(', ')}.` : 'No required prompt variables detected.',
        instructions: prompt.description,
        name: `${titleCase(prompt.name)} Skill`,
        outputBehavior: 'Use the bound prompt as the primary behavior contract.',
        owner: prompt.owner,
        promptBindings: [{ promptId: prompt.id, promptName: prompt.name, promptVersion: 'latest', role: 'primary' }],
        relatedTools: [],
        status: 'draft',
        tags: prompt.tags,
      })
      toast.success('Skill created from prompt')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not create skill')
    }
  }

  return (
    <div>
      <PageHeader
        actions={
          <Button
            onClick={() => {
              setEditingPrompt(null)
              setFormOpen(true)
            }}
            variant="primary"
          >
            <Plus className="h-4 w-4" />
            New prompt
          </Button>
        }
        description="Version prompt contracts with folders, editor modes and explicit model-facing structure."
        eyebrow="Build"
        title="Prompts"
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard icon={FileText} label="Prompts" tone="text-[var(--accent)]" value={String(summary.total)} />
        <SummaryCard icon={Folder} label="Folders" tone="text-[var(--accent)]" value={String(summary.folders)} />
        <SummaryCard icon={Code2} label="Editor modes" tone="text-[var(--success)]" value={String(summary.editorModes)} />
        <SummaryCard icon={Archive} label="Archived" tone="text-[var(--muted)]" value={String(summary.archived)} />
      </div>

      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-semibold">Workspace prompts</h2>
              <p className="text-sm text-[var(--muted)]">Folders keep prompt libraries navigable as versions grow.</p>
            </div>
            <Badge>{visiblePrompts.length} visible</Badge>
          </div>
          <div className="grid gap-3 lg:grid-cols-[1fr_170px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
              <Input
                className="pl-9"
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search prompts, folders, agents, tags..."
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
          <div className="lg:hidden">
            <Select onChange={(event) => setFolder(event.target.value)} value={folder}>
              {folders.map((folderName) => (
                <option key={folderName} value={folderName}>
                  {folderName === 'all' ? 'All folders' : folderName}
                </option>
              ))}
            </Select>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {promptsQuery.isLoading ? <PromptsSkeleton /> : null}
          {promptsQuery.isError ? (
            <div className="p-4">
              <EmptyState
                description={
                  isDatabaseUnavailableError(promptsQuery.error)
                    ? 'The API is reachable, but storage is not configured. Set DATABASE_URL on the backend and retry.'
                    : promptsQuery.error.message
                }
                title={isDatabaseUnavailableError(promptsQuery.error) ? 'Database unavailable' : 'Could not load prompts'}
              />
            </div>
          ) : null}
          {allPrompts.length === 0 && !promptsQuery.isLoading && !promptsQuery.isError ? (
            <div className="p-4">
              <EmptyState
                action={
                  <Button
                    onClick={() => {
                      setFolder('all')
                      setQuery('')
                      setStatus('all')
                    }}
                    variant="secondary"
                  >
                    Clear filters
                  </Button>
                }
                description="Try another folder, status or search query. New prompts will appear here once created."
                title="No prompts found"
              />
            </div>
          ) : null}
          {allPrompts.length > 0 ? (
            <div className="grid gap-0 lg:grid-cols-[280px_minmax(0,1fr)]">
              <div className="hidden border-r border-[var(--border)] p-3 lg:block">
                <FolderTree onSelect={setFolder} prompts={allPrompts} selectedFolder={folder} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
                  <div>
                    <div className="text-sm font-medium text-[var(--foreground)]">{folder === 'all' ? 'All folders' : folder}</div>
                    <div className="text-xs text-[var(--muted)]">Includes prompts in nested subfolders.</div>
                  </div>
                  <Badge>{visiblePrompts.length} prompts</Badge>
                </div>
                {visiblePrompts.length === 0 ? (
                  <div className="p-4">
                    <EmptyState
                      action={<Button onClick={() => setFolder('all')} variant="secondary">Show all folders</Button>}
                      description="This folder has no prompts for the current filters. Pick another folder or clear filters."
                      title="No prompts in this folder"
                    />
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                  <Table className="min-w-[620px]">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Prompt</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Variables</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                      </TableHeader>
                      <TableBody>
                        {visiblePrompts.map((prompt) => (
                          <TableRow className="hover:bg-[var(--primary-soft)]" key={prompt.id}>
                            <TableCell onClick={() => setSelectedPromptId(prompt.id)}>
                              <div className="font-medium text-[var(--foreground)]">{prompt.name}</div>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
                                <span className="max-w-52 truncate font-mono">{prompt.folder}</span>
                                <span className="text-[var(--muted-foreground)]">/</span>
                                <span>{prompt.editorMode}</span>
                                <span className="text-[var(--muted-foreground)]">/</span>
                                <span className="font-mono">{prompt.version}</span>
                              </div>
                              <div className="mt-1 max-w-[28rem] truncate text-xs text-[var(--muted)]">{prompt.description}</div>
                            </TableCell>
                            <TableCell><Badge className={statusClassName[prompt.status]}>{prompt.status}</Badge></TableCell>
                            <TableCell className="text-[var(--muted)]">{prompt.variables.length}</TableCell>
                            <TableCell className="text-right">
                              <div className="flex justify-end gap-2">
                                 <Button onClick={() => setSelectedPromptId(prompt.id)} size="sm" variant="ghost">View</Button>
                                <Button disabled={createSkill.isPending} onClick={() => void handleCreateSkillFromPrompt(prompt)} size="sm" variant="ghost">Create skill</Button>
                                <Button
                                  onClick={() => {
                                    setEditingPrompt(prompt)
                                    setFormOpen(true)
                                  }}
                                  size="sm"
                                  variant="secondary"
                                >
                                  Edit
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <PromptDrawer
        onClose={() => setSelectedPromptId(null)}
        onEdit={(prompt) => {
          setSelectedPromptId(null)
          setEditingPrompt(prompt)
          setFormOpen(true)
        }}
        onCreateSkill={(prompt) => void handleCreateSkillFromPrompt(prompt)}
        prompt={selectedPrompt}
      />
      <PromptFormDrawer
        onClose={() => {
          setEditingPrompt(null)
          setFormOpen(false)
        }}
        open={formOpen}
        prompt={editingPrompt}
      />
    </div>
  )
}

type SummaryCardProps = {
  icon: typeof FileText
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

function PromptsSkeleton() {
  return (
    <div className="space-y-3 p-4">
      {Array.from({ length: 4 }).map((_, index) => (
        <Skeleton className="h-14 w-full" key={index} />
      ))}
    </div>
  )
}

function PromptDrawer({
  onClose,
  onCreateSkill,
  onEdit,
  prompt,
}: {
  onClose: () => void
  onCreateSkill: (prompt: Prompt) => void
  onEdit: (prompt: Prompt) => void
  prompt: Prompt | null
}) {
  const [expandedAuditEventId, setExpandedAuditEventId] = useState<string | null>(null)
  const versionsQuery = usePromptVersions(prompt?.id ?? null)
  const auditQuery = usePromptAudit(prompt?.id ?? null)
  const deletePrompt = useDeletePrompt()

  const handleDelete = async () => {
    if (!prompt) return
    try {
      await deletePrompt.mutateAsync(prompt.id)
      toast.success('Prompt deleted')
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not delete prompt')
    }
  }

  return (
    <Drawer onClose={onClose} open={prompt !== null} title={prompt?.name ?? 'Prompt'}>
      {prompt ? (
        <div className="space-y-6">
          <div>
            <div className="flex flex-wrap gap-2">
              <Badge>{prompt.folder}</Badge>
              <Badge>{prompt.editorMode}</Badge>
              <Badge className={statusClassName[prompt.status]}>{prompt.status}</Badge>
            </div>
            <p className="mt-4 text-sm leading-6 text-[var(--muted)]">{prompt.description}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <DetailItem label="Version" value={prompt.version} />
            <DetailItem label="Owner" value={prompt.owner} />
            <DetailItem label="Updated" value={new Date(prompt.updatedAt).toLocaleString()} />
            <DetailItem label="Git commit" value={prompt.gitCommitSha?.slice(0, 12) ?? 'Pending'} />
          </div>
          <section>
            <h3 className="mb-3 text-sm font-semibold">Template</h3>
            <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-4 font-mono text-xs leading-5 text-[var(--muted)]">
              {prompt.template}
            </pre>
          </section>
          <TagSection items={prompt.variables} title="Variables" />
          <TagSection items={prompt.tags} title="Tags" />
          <section>
            <h3 className="mb-3 text-sm font-semibold">Versions</h3>
            <div className="space-y-2">
              {versionsQuery.data?.map((version) => (
                <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3" key={version.id}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-mono text-xs text-[var(--foreground)]">{version.version}</div>
                    <div className="text-xs text-[var(--muted)]">{new Date(version.createdAt).toLocaleString()}</div>
                  </div>
                  <div className="mt-2 text-xs text-[var(--muted)]">By {version.createdBy || 'unknown'} / {version.gitCommitSha?.slice(0, 12) ?? 'pending commit'}</div>
                </div>
              ))}
              {versionsQuery.isLoading ? <div className="text-sm text-[var(--muted)]">Loading versions...</div> : null}
            </div>
          </section>
          <section>
            <h3 className="mb-3 text-sm font-semibold">Audit trail</h3>
            <div className="space-y-2">
              {auditQuery.data?.map((event) => (
                <div className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)]" key={event.id}>
                  <button
                    className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-[var(--primary-soft)]"
                    onClick={() => setExpandedAuditEventId((current) => (current === event.id ? null : event.id))}
                    type="button"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge>{event.action}</Badge>
                        <span className="truncate text-xs text-[var(--foreground)]">{event.actorEmail}</span>
                      </div>
                      <div className="mt-1 text-xs text-[var(--muted)]">{new Date(event.createdAt).toLocaleString()}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono text-[10px] text-[var(--muted)]">{event.gitCommitSha?.slice(0, 8) ?? 'pending'}</span>
                      <span className="text-xs text-[var(--accent)]">{expandedAuditEventId === event.id ? 'Hide' : 'Details'}</span>
                    </div>
                  </button>
                  {expandedAuditEventId === event.id ? (
                    <div className="border-t border-[var(--border)] p-3">
                      <div className="grid gap-2 sm:grid-cols-2">
                        <DetailItem label="Actor ID" value={event.actorId} />
                        <DetailItem label="Commit" value={event.gitCommitSha ?? 'pending'} />
                      </div>
                      {event.diff ? (
                        <pre className="mt-3 max-h-56 overflow-auto whitespace-pre-wrap rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] p-3 font-mono text-[10px] leading-4 text-[var(--muted)]">
                          {event.diff}
                        </pre>
                      ) : (
                        <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] p-3 text-xs text-[var(--muted)]">No diff available.</div>
                      )}
                    </div>
                  ) : null}
                </div>
              ))}
              {auditQuery.isLoading ? <div className="text-sm text-[var(--muted)]">Loading audit trail...</div> : null}
            </div>
          </section>
          <div className="flex gap-2 border-t border-[var(--border)] pt-5">
            <Button onClick={() => onEdit(prompt)} variant="primary">Edit prompt</Button>
            <Button onClick={() => onCreateSkill(prompt)} variant="secondary">Create skill</Button>
            <Button onClick={() => toast.success(`New version draft created for ${prompt.name}`)} variant="secondary">Create version</Button>
            <Button disabled={deletePrompt.isPending} onClick={() => void handleDelete()} variant="ghost">Delete</Button>
          </div>
        </div>
      ) : null}
    </Drawer>
  )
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

function buildSummary(prompts: Prompt[]) {
  const total = prompts.length
  const editorModes = new Set(prompts.map((prompt) => prompt.editorMode)).size
  const folders = new Set(prompts.map((prompt) => prompt.folder)).size
  const archived = prompts.filter((prompt) => prompt.status === 'archived').length

  return { archived, editorModes, folders, total }
}

function titleCase(value: string): string {
  return value
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(' ')
}
