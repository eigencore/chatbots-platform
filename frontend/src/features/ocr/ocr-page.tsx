import { AlertTriangle, Clock, FileScan, Flag, Plus, ScanText } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardHeader } from '../../components/ui/card'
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

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard icon={ScanText} label="Extractors" tone="text-[var(--accent)]" value={String(extractorsQuery.data?.length ?? 0)} />
        <SummaryCard icon={FileScan} label="Runs" tone="text-[var(--success)]" value={String(runs.length)} />
        <SummaryCard icon={Clock} label="Avg latency" tone="text-[var(--warning)]" value={summary.averageLatencyMs === null ? '-' : `${summary.averageLatencyMs}ms`} />
        <SummaryCard icon={Flag} label="Needs review" tone="text-[var(--danger)]" value={String(summary.needsReview)} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(380px,0.9fr)]">
        <Card>
          <CardHeader>
            <h2 className="text-base font-semibold">Extractor builder</h2>
            <p className="text-sm text-[var(--muted)]">Fields compile to the structured-output JSON Schema passed to the multimodal model.</p>
          </CardHeader>
          <CardContent className="space-y-4">
            {fields.map((field, index) => (
              <div className="grid gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 lg:grid-cols-[1fr_130px_110px]" key={`${field.name}-${index}`}>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input onChange={(event) => updateField(fields, setFields, index, { name: event.target.value })} placeholder="field_name" value={field.name} />
                  <Input onChange={(event) => updateField(fields, setFields, index, { description: event.target.value })} placeholder="Description" value={field.description} />
                </div>
                <Select onChange={(event) => updateField(fields, setFields, index, { type: event.target.value as OcrFieldType })} value={field.type}>
                  {fieldTypeOptions.map((type) => <option key={type} value={type}>{type}</option>)}
                </Select>
                <label className="flex items-center gap-2 text-sm text-[var(--muted)]">
                  <input checked={field.required} onChange={(event) => updateField(fields, setFields, index, { required: event.target.checked })} type="checkbox" />
                  Required
                </label>
              </div>
            ))}
            <Button onClick={() => setFields([...fields, { description: '', name: '', required: false, type: 'string' }])} type="button" variant="secondary">Add field</Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="text-base font-semibold">JSON Schema preview</h2>
            <p className="text-sm text-[var(--muted)]">Preview for the documented `outputSchemaJson` contract.</p>
          </CardHeader>
          <CardContent>
            <pre className="max-h-[28rem] overflow-auto rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-4 font-mono text-xs leading-5 text-[var(--muted)]">
              {JSON.stringify(schemaPreview, null, 2)}
            </pre>
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <h2 className="text-base font-semibold">Taxonomy trigger classes</h2>
            <p className="text-sm text-[var(--muted)]">Real `GET /api/v1/ocr/taxonomy-classes`; selected IDs become binding trigger classes.</p>
          </CardHeader>
          <CardContent className="grid gap-3">
            {(taxonomyQuery.data ?? []).map((item) => {
              const selected = selectedClassIds.includes(item.id)
              return (
                <button className={`rounded-[var(--radius)] border p-3 text-left ${selected ? 'border-[var(--accent)] bg-[var(--primary-soft)]' : 'border-[var(--border)] bg-[var(--background)]'}`} key={item.id} onClick={() => setSelectedClassIds(toggleItem(selectedClassIds, item.id))} type="button">
                  <div className="flex items-center justify-between gap-3"><span className="font-medium">{item.name}</span><Badge>{item.slug}</Badge></div>
                  <p className="mt-2 text-sm text-[var(--muted)]">{item.description}</p>
                </button>
              )
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="text-base font-semibold">Runs</h2>
            <p className="text-sm text-[var(--muted)]">Real `GET /api/v1/ocr/runs`; worker processing is asynchronous.</p>
          </CardHeader>
          <CardContent className="p-0">
            <QueryState isError={runsQuery.isError} isLoading={runsQuery.isLoading} error={runsQuery.error} label="OCR runs" />
            {runs.length === 0 && !runsQuery.isLoading && !runsQuery.isError ? <div className="p-4"><EmptyState description="No OCR runs have been queued for this workspace." title="No runs yet" /></div> : null}
            {runs.length > 0 ? <RunsTable runs={runs} /> : null}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader>
          <h2 className="text-base font-semibold">Extractors and bindings</h2>
          <p className="text-sm text-[var(--muted)]">Real list endpoints from the current contract.</p>
        </CardHeader>
        <CardContent className="grid gap-4 xl:grid-cols-2">
          <div>
            <h3 className="mb-3 text-sm font-semibold">Extractors</h3>
            <QueryState isError={extractorsQuery.isError} isLoading={extractorsQuery.isLoading} error={extractorsQuery.error} label="OCR extractors" />
            {(extractorsQuery.data ?? []).map((extractor) => (
              <div className="mb-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3" key={extractor.id}>
                <div className="flex items-center justify-between gap-3"><span className="font-medium">{extractor.name}</span><Badge>{extractor.latestVersion.provider}</Badge></div>
                <p className="mt-2 text-sm text-[var(--muted)]">{extractor.description}</p>
              </div>
            ))}
          </div>
          <div>
            <h3 className="mb-3 text-sm font-semibold">Bindings</h3>
            <QueryState isError={bindingsQuery.isError} isLoading={bindingsQuery.isLoading} error={bindingsQuery.error} label="OCR bindings" />
            {(bindingsQuery.data ?? []).map((binding) => (
              <div className="mb-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3" key={binding.id}>
                <div className="flex items-center justify-between gap-3"><span className="font-medium">{binding.name}</span><Badge>{binding.trigger}</Badge></div>
                <p className="mt-2 text-sm text-[var(--muted)]">{binding.consumerType}: {binding.consumerName}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">{binding.triggerClassIds.map((classId) => <Badge key={classId}>{classId}</Badge>)}</div>
              </div>
            ))}
          </div>
        </CardContent>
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

function SummaryCard({ icon: Icon, label, tone, value }: { icon: typeof ScanText; label: string; tone: string; value: string }) {
  return <Card className="pixel-surface"><CardContent className="flex items-center gap-3 p-3"><div className="flex h-9 w-9 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)]"><Icon className={`h-4 w-4 ${tone}`} /></div><div><div className="text-xl font-semibold tracking-[-0.04em]">{value}</div><div className="text-xs text-[var(--muted)]">{label}</div></div></CardContent></Card>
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
