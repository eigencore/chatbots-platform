import { AlertTriangle, Plus } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card, CardContent } from '../../components/ui/card'
import { CompactMetrics } from '../../components/ui/compact-metrics'
import { EmptyState } from '../../components/ui/empty-state'
import { Input } from '../../components/ui/input'
import { Select } from '../../components/ui/select'
import { Skeleton } from '../../components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { isDatabaseUnavailableError } from '../../lib/api-client'
import { PageHeader } from '../shared/page-header'
import { useOcrBindings, useOcrExtractors, useOcrRuns, useOcrTaxonomyClasses } from './ocr.api'
import type { OcrBuilderField, OcrFieldType, OcrRunApi, OcrRunStatus } from './ocr.schema'

const fieldTypeOptions: OcrFieldType[] = ['string', 'number', 'integer', 'boolean', 'date']

const runStatusClassName: Record<OcrRunStatus, string> = {
  dead_lettered: 'border-[var(--danger)] text-[var(--danger)]',
  failed: 'border-[var(--danger)] text-[var(--danger)]',
  needs_review: 'border-[var(--warning)] text-[var(--warning)]',
  queued: 'border-[var(--muted)] text-[var(--muted)]',
  running: 'border-[var(--warning)] text-[var(--warning)]',
  succeeded: 'border-[var(--success)] text-[var(--success)]',
}

export function OcrPage() {
  const [activeView, setActiveView] = useState<'builder' | 'runs' | 'resources'>('builder')
  const [fields, setFields] = useState<OcrBuilderField[]>([
    { description: 'Total amount shown on the document.', name: 'amount', required: true, type: 'number' },
    { description: 'ISO date when the document was issued.', name: 'issued_date', required: false, type: 'date' },
  ])
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>(['invoice'])
  const extractorsQuery = useOcrExtractors()
  const bindingsQuery = useOcrBindings()
  const runsQuery = useOcrRuns()
  const taxonomyQuery = useOcrTaxonomyClasses()
  const schemaPreview = useMemo(() => buildJsonSchema(fields), [fields])
  const runs = useMemo(() => runsQuery.data ?? [], [runsQuery.data])
  const summary = useMemo(() => buildRunSummary(runs), [runs])

  return (
    <div>
      <PageHeader
        actions={<Button disabled variant="primary"><Plus className="h-4 w-4" />Publish disabled</Button>}
        description="Define extractor fields as JSON Schema, bind them to taxonomy classes, and monitor OCR runs with latency, model cost and review state."
        eyebrow="Data"
        title="OCR"
      />

      <CompactMetrics items={[
        { label: 'extractors', tone: 'text-[var(--accent)]', value: extractorsQuery.data?.length ?? 0 },
        { label: 'runs', tone: 'text-[var(--success)]', value: runs.length },
        { label: 'avg latency', tone: 'text-[var(--warning)]', value: summary.averageLatencyMs === null ? '-' : `${summary.averageLatencyMs}ms` },
        { label: 'needs review', tone: 'text-[var(--danger)]', value: summary.needsReview },
      ]} />

      <Card>
        <div className="flex flex-wrap items-end gap-1 border-b border-[var(--border)] px-3 pt-2">
          <TabButton active={activeView === 'builder'} onClick={() => setActiveView('builder')}>Builder</TabButton>
          <TabButton active={activeView === 'runs'} onClick={() => setActiveView('runs')}>Runs</TabButton>
          <TabButton active={activeView === 'resources'} onClick={() => setActiveView('resources')}>Resources</TabButton>
        </div>

        {activeView === 'builder' ? (
          <CardContent className="grid gap-3 xl:grid-cols-[minmax(0,1.05fr)_minmax(360px,0.95fr)]">
            <section>
              <SectionHeader description="Fields compile to the structured-output JSON Schema." title="Extractor builder" />
              <div className="space-y-2">
                {fields.map((field, index) => (
                  <div className="grid gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-2 lg:grid-cols-[1fr_120px_92px]" key={`${field.name}-${index}`}>
                    <div className="grid gap-2 sm:grid-cols-[160px_1fr]">
                      <Input onChange={(event) => updateField(fields, setFields, index, { name: event.target.value })} placeholder="field_name" value={field.name} />
                      <Input onChange={(event) => updateField(fields, setFields, index, { description: event.target.value })} placeholder="Description" value={field.description} />
                    </div>
                    <Select onChange={(event) => updateField(fields, setFields, index, { type: event.target.value as OcrFieldType })} value={field.type}>{fieldTypeOptions.map((type) => <option key={type} value={type}>{type}</option>)}</Select>
                    <label className="flex items-center gap-2 text-xs text-[var(--muted)]"><input checked={field.required} onChange={(event) => updateField(fields, setFields, index, { required: event.target.checked })} type="checkbox" />Required</label>
                  </div>
                ))}
              </div>
              <Button className="mt-2" onClick={() => setFields([...fields, { description: '', name: '', required: false, type: 'string' }])} type="button" variant="secondary">Add field</Button>
            </section>
            <section>
              <SectionHeader description="Preview for the `outputSchemaJson` contract." title="JSON Schema preview" />
              <pre className="max-h-[26rem] overflow-auto rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 font-mono text-[11px] leading-5 text-[var(--muted)]">{JSON.stringify(schemaPreview, null, 2)}</pre>
            </section>
          </CardContent>
        ) : null}

        {activeView === 'runs' ? (
          <CardContent className="p-0">
            <div className="border-b border-[var(--border)] p-3"><SectionHeader description="Worker processing is asynchronous." title="Runs" /></div>
            <QueryState isError={runsQuery.isError} isLoading={runsQuery.isLoading} error={runsQuery.error} label="OCR runs" />
            {runs.length === 0 && !runsQuery.isLoading && !runsQuery.isError ? <div className="p-4"><EmptyState description="No OCR runs have been queued for this workspace." title="No runs yet" /></div> : null}
            {runs.length > 0 ? <RunsTable runs={runs} /> : null}
          </CardContent>
        ) : null}

        {activeView === 'resources' ? (
          <CardContent className="grid gap-3 xl:grid-cols-3">
            <section>
              <SectionHeader description="Selected IDs become binding trigger classes." title="Taxonomy" />
              <div className="grid gap-2">
                {(taxonomyQuery.data ?? []).map((item) => {
                  const selected = selectedClassIds.includes(item.id)
                  return <button className={`rounded-[var(--radius)] border p-2 text-left ${selected ? 'border-[var(--accent)] bg-[var(--primary-soft)]' : 'border-[var(--border)] bg-[var(--background)]'}`} key={item.id} onClick={() => setSelectedClassIds(toggleItem(selectedClassIds, item.id))} type="button"><div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">{item.name}</span><Badge>{item.slug}</Badge></div><p className="mt-1 text-xs text-[var(--muted)]">{item.description}</p></button>
                })}
              </div>
            </section>
            <section>
              <SectionHeader description="Current extractor definitions." title="Extractors" />
              <QueryState isError={extractorsQuery.isError} isLoading={extractorsQuery.isLoading} error={extractorsQuery.error} label="OCR extractors" />
              {(extractorsQuery.data ?? []).map((extractor) => <ResourceItem key={extractor.id} title={extractor.name} badge={extractor.latestVersion.provider} description={extractor.description} />)}
            </section>
            <section>
              <SectionHeader description="Consumers attached to extractors." title="Bindings" />
              <QueryState isError={bindingsQuery.isError} isLoading={bindingsQuery.isLoading} error={bindingsQuery.error} label="OCR bindings" />
              {(bindingsQuery.data ?? []).map((binding) => <ResourceItem key={binding.id} title={binding.name} badge={binding.trigger} description={`${binding.consumerType}: ${binding.consumerName}`} tags={binding.triggerClassIds} />)}
            </section>
          </CardContent>
        ) : null}
      </Card>
    </div>
  )
}

function QueryState({ error, isError, isLoading, label }: { error: Error | null; isError: boolean; isLoading: boolean; label: string }) {
  if (isLoading) return <div className="space-y-3 p-4"><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /></div>
  if (!isError) return null
  return <div className="p-4"><EmptyState description={isDatabaseUnavailableError(error) ? 'The API is reachable, but storage is not configured.' : (error?.message ?? 'Request failed')} title={isDatabaseUnavailableError(error) ? 'Database unavailable' : `Could not load ${label}`} /></div>
}

function RunsTable({ runs }: { runs: OcrRunApi[] }) {
  return (
    <div className="overflow-x-auto">
      <Table className="min-w-[720px]">
        <TableHeader><TableRow><TableHead>Source</TableHead><TableHead>Status</TableHead><TableHead>Model</TableHead><TableHead>Latency</TableHead><TableHead>Cost</TableHead><TableHead>Review</TableHead></TableRow></TableHeader>
        <TableBody>
          {runs.map((run) => {
            const needsReview = run.status === 'needs_review' || (run.confidence !== null && run.confidence < 0.8)
            return <TableRow key={run.id}><TableCell><div className="font-medium">{run.sourceType}</div><div className="text-xs text-[var(--muted)]">{run.sourceUri}</div></TableCell><TableCell><Badge className={runStatusClassName[run.status]}>{run.status}</Badge></TableCell><TableCell className="text-[var(--muted)]">{run.modelId ?? run.provider}</TableCell><TableCell className="text-[var(--muted)]">{run.latencyMs === null ? '-' : `${run.latencyMs}ms`}</TableCell><TableCell className="text-[var(--muted)]">{run.costUsd === null ? '-' : `$${run.costUsd.toFixed(4)}`}</TableCell><TableCell>{needsReview ? <Badge className="border-[var(--warning)] text-[var(--warning)]"><AlertTriangle className="h-3 w-3" />needs_review</Badge> : <span className="text-sm text-[var(--muted)]">-</span>}</TableCell></TableRow>
          })}
        </TableBody>
      </Table>
    </div>
  )
}

function TabButton({ active, children, onClick }: { active: boolean; children: ReactNode; onClick: () => void }) {
  return <button className={`relative -mb-px rounded-t-[var(--radius)] border border-b px-3 py-1.5 text-xs ${active ? 'border-[var(--border)] border-b-[var(--card)] bg-[var(--card)] text-[var(--foreground)]' : 'border-transparent text-[var(--muted)] hover:bg-[var(--primary-soft)] hover:text-[var(--foreground)]'}`} onClick={onClick} type="button">{children}</button>
}

function SectionHeader({ description, title }: { description: string; title: string }) {
  return <div className="mb-2"><h2 className="text-sm font-semibold">{title}</h2><p className="mt-0.5 text-xs text-[var(--muted)]">{description}</p></div>
}

function ResourceItem({ badge, description, tags = [], title }: { badge: string; description: string; tags?: string[]; title: string }) {
  return (
    <div className="mb-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-2">
      <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">{title}</span><Badge>{badge}</Badge></div>
      <p className="mt-1 text-xs text-[var(--muted)]">{description}</p>
      {tags.length > 0 ? <div className="mt-2 flex flex-wrap gap-1.5">{tags.map((tag) => <Badge key={tag}>{tag}</Badge>)}</div> : null}
    </div>
  )
}

function buildJsonSchema(fields: OcrBuilderField[]) {
  return {
    additionalProperties: false,
    properties: Object.fromEntries(fields.filter((field) => field.name.trim().length > 0).map((field) => [field.name, { description: field.description, type: field.type === 'date' ? 'string' : field.type, ...(field.type === 'date' ? { format: 'date' } : {}) }])),
    required: fields.filter((field) => field.required && field.name.trim().length > 0).map((field) => field.name),
    type: 'object',
  }
}

function buildRunSummary(runs: OcrRunApi[]) {
  const latencies = runs.map((run) => run.latencyMs).filter((latency): latency is number => latency !== null)
  const averageLatencyMs = latencies.length === 0 ? null : Math.round(latencies.reduce((sum, latency) => sum + latency, 0) / latencies.length)
  const needsReview = runs.filter((run) => run.status === 'needs_review' || (run.confidence !== null && run.confidence < 0.8)).length
  return { averageLatencyMs, needsReview }
}

function toggleItem(items: string[], item: string): string[] {
  return items.includes(item) ? items.filter((value) => value !== item) : [...items, item]
}

function updateField(fields: OcrBuilderField[], setFields: (fields: OcrBuilderField[]) => void, index: number, patch: Partial<OcrBuilderField>) {
  setFields(fields.map((field, fieldIndex) => (fieldIndex === index ? { ...field, ...patch } : field)))
}
