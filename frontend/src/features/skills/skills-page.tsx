import { Bot, BrainCircuit, FolderKanban, Plus, Search, Tags } from 'lucide-react'
import { useMemo, useState } from 'react'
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
import { SkillFormDrawer } from './skill-form-drawer'
import type { Skill, SkillStatus } from './skill.schema'
import { useSkills } from './skills.api'

type StatusFilter = SkillStatus | 'all'

const statusOptions: Array<{ label: string; value: StatusFilter }> = [
  { label: 'All statuses', value: 'all' },
  { label: 'Active', value: 'active' },
  { label: 'Draft', value: 'draft' },
  { label: 'Archived', value: 'archived' },
]

const statusClassName: Record<SkillStatus, string> = {
  active: 'border-[var(--success)] text-[var(--success)]',
  archived: 'border-[var(--muted)] text-[var(--muted)]',
  draft: 'border-[var(--warning)] text-[var(--warning)]',
}

const EMPTY_SKILLS: Skill[] = []

export function SkillsPage() {
  const [category, setCategory] = useState('all')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [selectedSkillId, setSelectedSkillId] = useState<string | null>(null)
  const [editingSkill, setEditingSkill] = useState<Skill | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const skillsQuery = useSkills({ category, query, status })
  const skills = skillsQuery.data ?? EMPTY_SKILLS
  const selectedSkill = skills.find((skill) => skill.id === selectedSkillId) ?? null
  const summary = useMemo(() => buildSummary(skills), [skills])
  const categories = useMemo(() => ['all', ...Array.from(new Set(skills.map((skill) => skill.category)))], [skills])

  return (
    <div>
      <PageHeader
        actions={
          <Button
            onClick={() => {
              setEditingSkill(null)
              setFormOpen(true)
            }}
            variant="primary"
          >
            <Plus className="h-4 w-4" />
            New skill
          </Button>
        }
        description="Define reusable agent capabilities: instructions, expected context, output behavior and related resources."
        eyebrow="Build"
        title="Skills"
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard icon={BrainCircuit} label="Skills" tone="text-[var(--accent)]" value={String(summary.total)} />
        <SummaryCard icon={FolderKanban} label="Categories" tone="text-[var(--accent)]" value={String(summary.categories)} />
        <SummaryCard icon={Bot} label="Used by agents" tone="text-[var(--success)]" value={String(summary.agents)} />
        <SummaryCard icon={Tags} label="Tags" tone="text-[var(--warning)]" value={String(summary.tags)} />
      </div>

      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-semibold">Workspace skills</h2>
              <p className="text-sm text-[var(--muted)]">Reusable capabilities that agents compose with prompts and tools.</p>
            </div>
            <Badge>{skills.length} visible</Badge>
          </div>
          <div className="grid gap-3 lg:grid-cols-[1fr_180px_170px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
              <Input className="pl-9" onChange={(event) => setQuery(event.target.value)} placeholder="Search skills, categories, agents..." value={query} />
            </div>
            <Select onChange={(event) => setCategory(event.target.value)} value={category}>
              {categories.map((categoryName) => (
                <option key={categoryName} value={categoryName}>
                  {categoryName === 'all' ? 'All categories' : categoryName}
                </option>
              ))}
            </Select>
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
          {skillsQuery.isLoading ? <SkillsSkeleton /> : null}
          {skillsQuery.isError ? (
            <div className="p-4">
              <EmptyState description="The skills request failed. API errors will be normalized here." title="Could not load skills" />
            </div>
          ) : null}
          {skills.length === 0 && !skillsQuery.isLoading && !skillsQuery.isError ? (
            <div className="p-4">
              <EmptyState
                action={
                  <Button
                    onClick={() => {
                      setCategory('all')
                      setQuery('')
                      setStatus('all')
                    }}
                    variant="secondary"
                  >
                    Clear filters
                  </Button>
                }
                description="Try another category, status or search query. New skills will appear here once created."
                title="No skills found"
              />
            </div>
          ) : null}
          {skills.length > 0 ? (
            <div className="overflow-x-auto">
              <Table className="min-w-[820px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Skill</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Used by</TableHead>
                    <TableHead>Resources</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {skills.map((skill) => (
                    <TableRow className="hover:bg-[var(--primary-soft)]" key={skill.id}>
                      <TableCell onClick={() => setSelectedSkillId(skill.id)}>
                        <div className="font-medium text-[var(--foreground)]">{skill.name}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
                          <span>{skill.category}</span>
                          <span className="text-[var(--muted-foreground)]">/</span>
                          <span>{skill.owner}</span>
                        </div>
                        <div className="mt-1 max-w-[28rem] truncate text-xs text-[var(--muted)]">{skill.description}</div>
                      </TableCell>
                      <TableCell><Badge className={statusClassName[skill.status]}>{skill.status}</Badge></TableCell>
                      <TableCell className="text-[var(--muted)]">{skill.agents.length}</TableCell>
                      <TableCell className="text-[var(--muted)]">{skill.relatedTools.length} tools / {skill.promptBindings.length} prompts</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button onClick={() => setSelectedSkillId(skill.id)} size="sm" variant="ghost">View</Button>
                          <Button
                            onClick={() => {
                              setEditingSkill(skill)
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
          ) : null}
        </CardContent>
      </Card>

      <SkillDrawer
        onClose={() => setSelectedSkillId(null)}
        onEdit={(skill) => {
          setSelectedSkillId(null)
          setEditingSkill(skill)
          setFormOpen(true)
        }}
        skill={selectedSkill}
      />
      <SkillFormDrawer
        onClose={() => {
          setEditingSkill(null)
          setFormOpen(false)
        }}
        open={formOpen}
        skill={editingSkill}
      />
    </div>
  )
}

type SummaryCardProps = {
  icon: typeof BrainCircuit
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

function SkillsSkeleton() {
  return (
    <div className="space-y-3 p-4">
      {Array.from({ length: 4 }).map((_, index) => (
        <Skeleton className="h-14 w-full" key={index} />
      ))}
    </div>
  )
}

function SkillDrawer({ onClose, onEdit, skill }: { onClose: () => void; onEdit: (skill: Skill) => void; skill: Skill | null }) {
  return (
    <Drawer onClose={onClose} open={skill !== null} title={skill?.name ?? 'Skill'}>
      {skill ? (
        <div className="space-y-6">
          <div>
            <div className="flex flex-wrap gap-2">
              <Badge>{skill.category}</Badge>
              <Badge className={statusClassName[skill.status]}>{skill.status}</Badge>
            </div>
            <p className="mt-4 text-sm leading-6 text-[var(--muted)]">{skill.description}</p>
          </div>
          <DetailBlock title="Instructions" value={skill.instructions} />
          <DetailBlock title="Expected context" value={skill.expectedContext} />
          <DetailBlock title="Output behavior" value={skill.outputBehavior} />
          <TagSection items={skill.agents} title="Used by agents" />
          <TagSection items={skill.relatedTools} title="Related tools" />
          <PromptBindingSection skill={skill} />
          <TagSection items={skill.tags} title="Tags" />
          <div className="flex gap-2 border-t border-[var(--border)] pt-5">
            <Button onClick={() => onEdit(skill)} variant="primary">Edit skill</Button>
          </div>
        </div>
      ) : null}
    </Drawer>
  )
}

function DetailBlock({ title, value }: { title: string; value: string }) {
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 text-sm leading-6 text-[var(--muted)]">
        {value}
      </div>
    </section>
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

function PromptBindingSection({ skill }: { skill: Skill }) {
  return (
    <section>
      <h3 className="mb-3 text-sm font-semibold">Prompt bindings</h3>
      <div className="space-y-2">
        {skill.promptBindings.length > 0 ? (
          skill.promptBindings.map((binding) => (
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3" key={binding.promptId}>
              <div className="font-mono text-sm text-[var(--foreground)]">{binding.promptName}</div>
              <div className="mt-2 flex flex-wrap gap-2">
                <Badge>{binding.role}</Badge>
                <Badge>{binding.promptVersion}</Badge>
              </div>
            </div>
          ))
        ) : (
          <span className="text-sm text-[var(--muted)]">None</span>
        )}
      </div>
    </section>
  )
}

function buildSummary(skills: Skill[]) {
  const total = skills.length
  const categories = new Set(skills.map((skill) => skill.category)).size
  const agents = new Set(skills.flatMap((skill) => skill.agents)).size
  const tags = new Set(skills.flatMap((skill) => skill.tags)).size

  return { agents, categories, tags, total }
}
