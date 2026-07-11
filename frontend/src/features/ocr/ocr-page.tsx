import { FileScan, Gauge, Link2, Plus, Search, ScanText } from 'lucide-react'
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
import type {
  OcrBinding,
  OcrBindingConsumerType,
  OcrBindingFormValues,
  OcrBindingTrigger,
  OcrLowConfidenceAction,
  OcrPipeline,
  OcrPipelineFormValues,
  OcrPipelineStatus,
  OcrProvider,
} from './ocr.schema'
import { useCreateOcrBinding, useCreateOcrPipeline, useOcrBindings, useOcrPipelines, useUpdateOcrBinding, useUpdateOcrPipeline } from './ocr.api'

type StatusFilter = OcrPipelineStatus | 'all'
type ProviderFilter = OcrProvider | 'all'

const statusOptions: Array<{ label: string; value: StatusFilter }> = [
  { label: 'All statuses', value: 'all' },
  { label: 'Enabled', value: 'enabled' },
  { label: 'Draft', value: 'draft' },
  { label: 'Paused', value: 'paused' },
  { label: 'Failed', value: 'failed' },
]

const providerOptions: Array<{ label: string; value: ProviderFilter }> = [
  { label: 'All providers', value: 'all' },
  { label: 'Google Document AI', value: 'google_document_ai' },
  { label: 'Nutrient', value: 'nutrient' },
  { label: 'Tesseract', value: 'tesseract' },
  { label: 'Custom', value: 'custom' },
]

const statusClassName: Record<OcrPipelineStatus, string> = {
  draft: 'border-[var(--warning)] text-[var(--warning)]',
  enabled: 'border-[var(--success)] text-[var(--success)]',
  failed: 'border-[var(--danger)] text-[var(--danger)]',
  paused: 'border-[var(--muted)] text-[var(--muted)]',
}

const EMPTY_PIPELINES: OcrPipeline[] = []

export function OcrPage() {
  const [activeTab, setActiveTab] = useState<'playground' | 'extractors' | 'bindings'>('playground')
  const [provider, setProvider] = useState<ProviderFilter>('all')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [selectedPipelineId, setSelectedPipelineId] = useState<string | null>(null)
  const [editingPipeline, setEditingPipeline] = useState<OcrPipeline | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [bindingQuery, setBindingQuery] = useState('')
  const pipelinesQuery = useOcrPipelines({ provider, query, status })
  const bindingsQuery = useOcrBindings({ query: bindingQuery })
  const pipelines = pipelinesQuery.data ?? EMPTY_PIPELINES
  const bindings = bindingsQuery.data ?? []
  const selectedPipeline = pipelines.find((pipeline) => pipeline.id === selectedPipelineId) ?? null
  const summary = useMemo(() => buildSummary(pipelines), [pipelines])

  return (
    <div>
      <PageHeader
        actions={
          <Button onClick={() => { setEditingPipeline(null); setFormOpen(true) }} variant="primary">
            <Plus className="h-4 w-4" />
            New extractor
          </Button>
        }
        description="Build document extractors, test them in the playground, then bind them to tools, skills, agents, channels or KB ingestion."
        eyebrow="Data"
        title="OCR"
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard icon={ScanText} label="Extractors" tone="text-[var(--accent)]" value={String(summary.total)} />
        <SummaryCard icon={FileScan} label="Documents" tone="text-[var(--success)]" value={formatNumber(summary.documents)} />
        <SummaryCard icon={Gauge} label="Avg success" tone="text-[var(--warning)]" value={`${summary.averageSuccess.toFixed(1)}%`} />
        <SummaryCard icon={Link2} label="Bindings" tone="text-[var(--accent)]" value={String(bindings.length)} />
      </div>

      <div className="mb-4 flex flex-wrap gap-2 border-b border-[var(--border)] pb-3">
        <TabButton active={activeTab === 'playground'} onClick={() => setActiveTab('playground')}>Playground</TabButton>
        <TabButton active={activeTab === 'extractors'} onClick={() => setActiveTab('extractors')}>Extractors</TabButton>
        <TabButton active={activeTab === 'bindings'} onClick={() => setActiveTab('bindings')}>Bindings</TabButton>
      </div>

      {activeTab === 'playground' ? <OcrPlayground pipelines={pipelines} /> : null}
      {activeTab === 'bindings' ? (
        <OcrBindingsPanel
          bindings={bindings}
          isLoading={bindingsQuery.isLoading}
          onQueryChange={setBindingQuery}
          pipelines={pipelines}
          query={bindingQuery}
        />
      ) : null}

      {activeTab === 'extractors' ? <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-semibold">Reusable extractors</h2>
              <p className="text-sm text-[var(--muted)]">Define OCR contracts once, then bind them to tools, skills, agents or ingestion flows.</p>
            </div>
            <Badge>{pipelines.length} visible</Badge>
          </div>
          <div className="grid gap-3 lg:grid-cols-[1fr_190px_170px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
              <Input
                className="pl-9"
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search extractors, providers, agents..."
                value={query}
              />
            </div>
            <Select onChange={(event) => setProvider(event.target.value as ProviderFilter)} value={provider}>
              {providerOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </Select>
            <Select onChange={(event) => setStatus(event.target.value as StatusFilter)} value={status}>
              {statusOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </Select>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {pipelinesQuery.isLoading ? <OcrSkeleton /> : null}
          {pipelinesQuery.isError ? (
            <div className="p-4">
              <EmptyState description="The OCR request failed. API errors will be normalized here." title="Could not load OCR pipelines" />
            </div>
          ) : null}
          {pipelines.length === 0 && !pipelinesQuery.isLoading && !pipelinesQuery.isError ? (
            <div className="p-4">
              <EmptyState
                action={
                  <Button
                    onClick={() => {
                      setProvider('all')
                      setQuery('')
                      setStatus('all')
                    }}
                    variant="secondary"
                  >
                    Clear filters
                  </Button>
                }
                description="Try another provider, status or search query. New extractors will appear here once created."
                title="No extractors found"
              />
            </div>
          ) : null}
          {pipelines.length > 0 ? (
            <div className="overflow-x-auto">
              <Table className="min-w-[980px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Pipeline</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Provider</TableHead>
                    <TableHead>Inputs</TableHead>
                    <TableHead>Success</TableHead>
                    <TableHead>Latency</TableHead>
                    <TableHead>Agents</TableHead>
                    <TableHead>Updated</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pipelines.map((pipeline) => (
                    <TableRow
                      className="cursor-pointer hover:bg-[var(--primary-soft)]"
                      key={pipeline.id}
                      onClick={() => setSelectedPipelineId(pipeline.id)}
                    >
                      <TableCell>
                        <div className="font-medium text-[var(--foreground)]">{pipeline.name}</div>
                        <div className="mt-1 max-w-[28rem] truncate text-xs text-[var(--muted)]">{pipeline.description}</div>
                      </TableCell>
                      <TableCell><Badge className={statusClassName[pipeline.status]}>{pipeline.status}</Badge></TableCell>
                      <TableCell className="text-[var(--muted)]">{pipeline.provider}</TableCell>
                      <TableCell className="text-[var(--muted)]">{pipeline.inputTypes.join(', ')}</TableCell>
                      <TableCell className="text-[var(--muted)]">{pipeline.successRate.toFixed(1)}%</TableCell>
                      <TableCell className="text-[var(--muted)]">{pipeline.averageLatencyMs > 0 ? `${pipeline.averageLatencyMs}ms` : '-'}</TableCell>
                      <TableCell className="text-[var(--muted)]">{pipeline.agents.length}</TableCell>
                      <TableCell className="text-[var(--muted)]">{new Date(pipeline.updatedAt).toLocaleDateString()}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
        </CardContent>
      </Card> : null}

      <OcrDrawer
        onClose={() => setSelectedPipelineId(null)}
        onEdit={(pipeline) => { setSelectedPipelineId(null); setEditingPipeline(pipeline); setFormOpen(true) }}
        pipeline={selectedPipeline}
      />
      <OcrFormDrawer onClose={() => { setEditingPipeline(null); setFormOpen(false) }} open={formOpen} pipeline={editingPipeline} />
    </div>
  )
}

type SummaryCardProps = {
  icon: typeof ScanText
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

function OcrSkeleton() {
  return (
    <div className="space-y-3 p-4">
      {Array.from({ length: 4 }).map((_, index) => (
        <Skeleton className="h-14 w-full" key={index} />
      ))}
    </div>
  )
}

function OcrPlayground({ pipelines }: { pipelines: OcrPipeline[] }) {
  const [selectedPipelineId, setSelectedPipelineId] = useState(pipelines[0]?.id ?? '')
  const [imageUrl, setImageUrl] = useState('')
  const [showPrompt, setShowPrompt] = useState(false)
  const [runners, setRunners] = useState<OcrRunner[]>([
    { elapsedMs: null, model: 'claude-haiku-4-5', provider: 'google_document_ai', result: null, running: false },
    { elapsedMs: null, model: 'gpt-4.1-mini', provider: 'nutrient', result: null, running: false },
  ])
  const selectedPipeline = pipelines.find((pipeline) => pipeline.id === selectedPipelineId) ?? pipelines[0] ?? null
  const canRun = Boolean(selectedPipeline && imageUrl.trim())

  useEffect(() => {
    if (!selectedPipelineId && pipelines[0]) setSelectedPipelineId(pipelines[0].id)
  }, [pipelines, selectedPipelineId])

  const runRunner = (index: number) => {
    if (!selectedPipeline || !canRun) return
    setRunners((current) => current.map((runner, runnerIndex) => (runnerIndex === index ? { ...runner, result: null, running: true } : runner)))
    window.setTimeout(() => {
      setRunners((current) =>
        current.map((runner, runnerIndex) =>
          runnerIndex === index
            ? {
                ...runner,
                elapsedMs: 780 + index * 240,
                result: {
                  confidence: Number((0.96 - index * 0.04).toFixed(2)),
                  fields: selectedPipeline.outputFormat,
                  source: imageUrl.trim(),
                },
                running: false,
              }
            : runner,
        ),
      )
      toast.success(`Runner ${index + 1} completed`)
    }, 400)
  }

  const runBoth = () => {
    runRunner(0)
    runRunner(1)
  }

  return (
    <Card>
      <CardHeader className="space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold">OCR playground</h2>
            <p className="text-sm text-[var(--muted)]">Test one document against two model/provider configurations and compare structured output.</p>
          </div>
          <Button disabled={!canRun || runners.some((runner) => runner.running)} onClick={runBoth} variant="primary">Run both</Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
          <div className="space-y-3">
            <Field label="OCR type">
              <Select onChange={(event) => setSelectedPipelineId(event.target.value)} value={selectedPipeline?.id ?? ''}>
                {pipelines.map((pipeline) => <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>)}
              </Select>
            </Field>
            <Field label="Image or PDF URL">
              <Input onChange={(event) => setImageUrl(event.target.value)} placeholder="https://..." value={imageUrl} />
            </Field>
            <button
              className="flex min-h-52 w-full flex-col items-center justify-center rounded-[var(--radius)] border border-dashed border-[var(--border-strong)] bg-[var(--background)] p-4 text-center text-sm text-[var(--muted)]"
              onClick={() => toast.info('Mock upload: paste a URL to run the playground')}
              type="button"
            >
              <FileScan className="mb-3 h-8 w-8 text-[var(--accent)]" />
              Drop/upload mock area
              <span className="mt-1 text-xs text-[var(--muted-foreground)]">No file leaves the browser in this mock.</span>
            </button>
            {selectedPipeline ? (
              <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="font-mono text-xs text-[var(--muted)]">Prompt: ocr/{selectedPipeline.name.toLowerCase().replace(/\s+/g, '_')}</div>
                  <Button onClick={() => setShowPrompt((current) => !current)} size="sm" variant="ghost">{showPrompt ? 'Hide' : 'Show'}</Button>
                </div>
                {showPrompt ? <pre className="mt-3 whitespace-pre-wrap text-xs leading-5 text-[var(--muted)]">Extract fields as {selectedPipeline.outputFormat}. Return JSON with confidence and cite uncertain values.</pre> : null}
              </div>
            ) : null}
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            {runners.map((runner, index) => (
              <RunnerPanel
                index={index}
                key={index}
                onChange={(patch) => setRunners((current) => current.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)))}
                onRun={() => runRunner(index)}
                runner={runner}
                runDisabled={!canRun}
              />
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

type OcrRunner = {
  elapsedMs: number | null
  model: string
  provider: OcrProvider
  result: { confidence: number; fields: string; source: string } | null
  running: boolean
}

function RunnerPanel({
  index,
  onChange,
  onRun,
  runner,
  runDisabled,
}: {
  index: number
  onChange: (patch: Partial<OcrRunner>) => void
  onRun: () => void
  runner: OcrRunner
  runDisabled: boolean
}) {
  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <div className="font-semibold text-[var(--foreground)]">Model {index + 1}</div>
          <div className="text-xs text-[var(--muted)]">{runner.elapsedMs ? `${runner.elapsedMs}ms` : 'Not run yet'}</div>
        </div>
        <Button disabled={runDisabled || runner.running} onClick={onRun} size="sm" variant="secondary">{runner.running ? 'Running...' : 'Run'}</Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Provider">
          <Select onChange={(event) => onChange({ provider: event.target.value as OcrProvider })} value={runner.provider}>
            <option value="google_document_ai">Google</option>
            <option value="nutrient">Nutrient</option>
            <option value="tesseract">Tesseract</option>
            <option value="custom">Custom</option>
          </Select>
        </Field>
        <Field label="Model">
          <Input onChange={(event) => onChange({ model: event.target.value })} value={runner.model} />
        </Field>
      </div>
      <pre className="mt-4 min-h-44 whitespace-pre-wrap rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] p-3 font-mono text-xs leading-5 text-[var(--muted)]">
        {runner.result ? JSON.stringify(runner.result, null, 2) : 'Result JSON will appear here.'}
      </pre>
    </div>
  )
}

function OcrBindingsPanel({
  bindings,
  isLoading,
  onQueryChange,
  pipelines,
  query,
}: {
  bindings: OcrBinding[]
  isLoading: boolean
  onQueryChange: (value: string) => void
  pipelines: OcrPipeline[]
  query: string
}) {
  const [formOpen, setFormOpen] = useState(false)
  const [editingBinding, setEditingBinding] = useState<OcrBinding | null>(null)

  return (
    <Card>
      <CardHeader className="space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold">OCR bindings</h2>
            <p className="text-sm text-[var(--muted)]">Connect extractors to the process that consumes their structured output.</p>
          </div>
          <Button onClick={() => { setEditingBinding(null); setFormOpen(true) }} variant="primary"><Plus className="h-4 w-4" />New binding</Button>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
          <Input className="pl-9" onChange={(event) => onQueryChange(event.target.value)} placeholder="Search bindings, consumers, extractors..." value={query} />
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {isLoading ? <OcrSkeleton /> : null}
        {bindings.length === 0 && !isLoading ? (
          <div className="p-4">
            <EmptyState
              action={<Button onClick={() => setFormOpen(true)} variant="secondary">Create binding</Button>}
              description="Bind an extractor to a tool, skill, agent, channel event or KB ingestion process."
              title="No OCR bindings"
            />
          </div>
        ) : null}
        {bindings.length > 0 ? (
          <div className="overflow-x-auto">
            <Table className="min-w-[980px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Binding</TableHead>
                  <TableHead>Extractor</TableHead>
                  <TableHead>Consumer</TableHead>
                  <TableHead>Trigger</TableHead>
                  <TableHead>Confidence</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {bindings.map((binding) => (
                  <TableRow className="hover:bg-[var(--primary-soft)]" key={binding.id}>
                    <TableCell>
                      <div className="font-medium text-[var(--foreground)]">{binding.name}</div>
                      <div className="mt-1 text-xs text-[var(--muted)]">Low confidence: {binding.lowConfidenceAction}</div>
                    </TableCell>
                    <TableCell className="text-[var(--muted)]">{binding.extractorName}</TableCell>
                    <TableCell>
                      <div className="text-sm text-[var(--foreground)]">{binding.consumerName}</div>
                      <div className="mt-1 text-xs text-[var(--muted)]">{binding.consumerType}</div>
                    </TableCell>
                    <TableCell className="text-[var(--muted)]">{binding.trigger}</TableCell>
                    <TableCell className="text-[var(--muted)]">{Math.round(binding.minConfidence * 100)}%</TableCell>
                    <TableCell><Badge className={binding.enabled ? 'border-[var(--success)] text-[var(--success)]' : 'border-[var(--muted)] text-[var(--muted)]'}>{binding.enabled ? 'enabled' : 'disabled'}</Badge></TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button onClick={() => toast.success(`Dry run queued for ${binding.name}`)} size="sm" variant="ghost">Dry run</Button>
                        <Button onClick={() => { setEditingBinding(binding); setFormOpen(true) }} size="sm" variant="secondary">Edit</Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : null}
      </CardContent>
      <OcrBindingFormDrawer binding={editingBinding} onClose={() => { setEditingBinding(null); setFormOpen(false) }} open={formOpen} pipelines={pipelines} />
    </Card>
  )
}

type OcrBindingFormState = Omit<OcrBindingFormValues, 'enabled' | 'minConfidence'> & {
  enabled: 'true' | 'false'
  minConfidence: string
}

function OcrBindingFormDrawer({
  binding,
  onClose,
  open,
  pipelines,
}: {
  binding: OcrBinding | null
  onClose: () => void
  open: boolean
  pipelines: OcrPipeline[]
}) {
  const [formState, setFormState] = useState<OcrBindingFormState>(() => getBindingInitialState(binding, pipelines))
  const createBinding = useCreateOcrBinding()
  const updateBinding = useUpdateOcrBinding()
  const isSubmitting = createBinding.isPending || updateBinding.isPending

  useEffect(() => {
    if (open) setFormState(getBindingInitialState(binding, pipelines))
  }, [binding, open, pipelines])

  const selectedPipeline = pipelines.find((pipeline) => pipeline.id === formState.extractorId) ?? pipelines[0] ?? null

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values: OcrBindingFormValues = {
      ...formState,
      enabled: formState.enabled === 'true',
      extractorId: selectedPipeline?.id ?? formState.extractorId,
      extractorName: selectedPipeline?.name ?? formState.extractorName,
      minConfidence: Number(formState.minConfidence) / 100,
    }

    try {
      if (binding) {
        await updateBinding.mutateAsync({ bindingId: binding.id, values })
        toast.success('OCR binding updated')
      } else {
        await createBinding.mutateAsync(values)
        toast.success('OCR binding created')
      }
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save OCR binding')
    }
  }

  return (
    <Drawer onClose={onClose} open={open} title={binding ? 'Edit OCR binding' : 'New OCR binding'}>
      <form className="space-y-4" onSubmit={handleSubmit}>
        <Field label="Binding name"><Input required onChange={(event) => setFormState({ ...formState, name: event.target.value })} value={formState.name} /></Field>
        <Field label="Extractor">
          <Select onChange={(event) => {
            const pipeline = pipelines.find((item) => item.id === event.target.value)
            setFormState({ ...formState, extractorId: event.target.value, extractorName: pipeline?.name ?? '' })
          }} value={formState.extractorId}>
            {pipelines.map((pipeline) => <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>)}
          </Select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Consumer type"><Select onChange={(event) => setFormState({ ...formState, consumerType: event.target.value as OcrBindingConsumerType })} value={formState.consumerType}><option value="tool">Tool</option><option value="skill">Skill</option><option value="agent">Agent</option><option value="channel">Channel</option><option value="kb_ingestion">KB ingestion</option></Select></Field>
          <Field label="Consumer name"><Input required onChange={(event) => setFormState({ ...formState, consumerName: event.target.value })} value={formState.consumerName} /></Field>
          <Field label="Trigger"><Select onChange={(event) => setFormState({ ...formState, trigger: event.target.value as OcrBindingTrigger })} value={formState.trigger}><option value="attachment_received">Attachment received</option><option value="tool_call">Tool call</option><option value="manual_run">Manual run</option><option value="kb_document_ingested">KB document ingested</option><option value="channel_event">Channel event</option></Select></Field>
          <Field label="Low confidence action"><Select onChange={(event) => setFormState({ ...formState, lowConfidenceAction: event.target.value as OcrLowConfidenceAction })} value={formState.lowConfidenceAction}><option value="fallback_provider">Fallback provider</option><option value="ask_human">Ask human</option><option value="skip">Skip</option><option value="continue_with_warning">Continue with warning</option></Select></Field>
          <Field label="Min confidence %"><Input max="100" min="0" onChange={(event) => setFormState({ ...formState, minConfidence: event.target.value })} type="number" value={formState.minConfidence} /></Field>
          <Field label="Status"><Select onChange={(event) => setFormState({ ...formState, enabled: event.target.value as 'true' | 'false' })} value={formState.enabled}><option value="true">Enabled</option><option value="false">Disabled</option></Select></Field>
        </div>
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 text-xs leading-5 text-[var(--muted)]">
          This binding means: when <span className="text-[var(--foreground)]">{formState.trigger}</span> occurs, run <span className="text-[var(--foreground)]">{selectedPipeline?.name ?? 'the selected extractor'}</span> and pass output to <span className="text-[var(--foreground)]">{formState.consumerType}</span> <span className="text-[var(--foreground)]">{formState.consumerName || 'target'}</span>.
        </div>
        <div className="flex gap-2 border-t border-[var(--border)] pt-5"><Button disabled={isSubmitting || pipelines.length === 0} type="submit" variant="primary">{isSubmitting ? 'Saving...' : binding ? 'Save changes' : 'Create binding'}</Button><Button disabled={isSubmitting} onClick={onClose} type="button" variant="secondary">Cancel</Button></div>
      </form>
    </Drawer>
  )
}

function getBindingInitialState(binding: OcrBinding | null, pipelines: OcrPipeline[]): OcrBindingFormState {
  if (binding) {
    return { ...binding, enabled: binding.enabled ? 'true' : 'false', minConfidence: String(Math.round(binding.minConfidence * 100)) }
  }

  const firstPipeline = pipelines[0]
  return {
    consumerName: '',
    consumerType: 'tool',
    enabled: 'true',
    extractorId: firstPipeline?.id ?? '',
    extractorName: firstPipeline?.name ?? '',
    lowConfidenceAction: 'fallback_provider',
    minConfidence: '85',
    name: '',
    trigger: 'tool_call',
  }
}

function TabButton({ active, children, onClick }: { active: boolean; children: ReactNode; onClick: () => void }) {
  return (
    <button
      className={`rounded-[var(--radius)] border px-3 py-1.5 text-sm ${active ? 'border-[var(--accent)] bg-[var(--primary-soft)] text-[var(--foreground)]' : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--foreground)]'}`}
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  )
}

function OcrDrawer({ onClose, onEdit, pipeline }: { onClose: () => void; onEdit: (pipeline: OcrPipeline) => void; pipeline: OcrPipeline | null }) {
  return (
    <Drawer onClose={onClose} open={pipeline !== null} title={pipeline?.name ?? 'OCR extractor'}>
      {pipeline ? (
        <div className="space-y-6">
          <div>
            <div className="flex flex-wrap gap-2">
              <Badge className={statusClassName[pipeline.status]}>{pipeline.status}</Badge>
              <Badge>{pipeline.provider}</Badge>
            </div>
            <p className="mt-4 text-sm leading-6 text-[var(--muted)]">{pipeline.description}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <DetailItem label="Owner" value={pipeline.owner} />
            <DetailItem label="Output" value={pipeline.outputFormat} />
            <DetailItem label="Processed" value={formatNumber(pipeline.documentsProcessed)} />
            <DetailItem label="Updated" value={new Date(pipeline.updatedAt).toLocaleString()} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <DetailItem label="Success rate" value={`${pipeline.successRate.toFixed(1)}%`} />
            <DetailItem label="Avg latency" value={pipeline.averageLatencyMs > 0 ? `${pipeline.averageLatencyMs}ms` : 'No recent runs'} />
          </div>
          {pipeline.failureReason ? <DetailBlock title="Failure reason" value={pipeline.failureReason} /> : null}
          <TagSection items={pipeline.inputTypes} title="Input types" />
          <TagSection items={pipeline.agents} title="Linked agents" />
          <TagSection items={pipeline.tags} title="Tags" />
          <div className="flex gap-2 border-t border-[var(--border)] pt-5">
            <Button onClick={() => onEdit(pipeline)} variant="primary">Edit extractor</Button>
            <Button onClick={() => toast.success(`Test document submitted to ${pipeline.name}`)} variant="secondary">Run test document</Button>
          </div>
        </div>
      ) : null}
    </Drawer>
  )
}

type OcrFormState = Omit<OcrPipelineFormValues, 'agents' | 'inputTypes' | 'tags'> & { agents: string; inputTypes: string; tags: string }

const defaultOcrFormState: OcrFormState = {
  agents: '',
  averageLatencyMs: 0,
  description: '',
  documentsProcessed: 0,
  failureReason: null,
  inputTypes: 'pdf, jpg, png',
  name: '',
  outputFormat: 'structured_json',
  owner: '',
  provider: 'google_document_ai',
  status: 'draft',
  successRate: 0,
  tags: '',
}

function OcrFormDrawer({ onClose, open, pipeline }: { onClose: () => void; open: boolean; pipeline: OcrPipeline | null }) {
  const [formState, setFormState] = useState<OcrFormState>(() => getOcrInitialState(pipeline))
  const createPipeline = useCreateOcrPipeline()
  const updatePipeline = useUpdateOcrPipeline()
  const isSubmitting = createPipeline.isPending || updatePipeline.isPending

  useEffect(() => {
    if (open) setFormState(getOcrInitialState(pipeline))
  }, [open, pipeline])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values: OcrPipelineFormValues = {
      ...formState,
      agents: splitList(formState.agents),
      failureReason: formState.failureReason?.trim() ? formState.failureReason : null,
      inputTypes: splitList(formState.inputTypes),
      tags: splitList(formState.tags),
    }
    try {
      if (pipeline) {
        await updatePipeline.mutateAsync({ pipelineId: pipeline.id, values })
        toast.success('OCR pipeline updated')
      } else {
        await createPipeline.mutateAsync(values)
        toast.success('OCR pipeline created')
      }
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save OCR pipeline')
    }
  }

  return (
    <Drawer onClose={onClose} open={open} title={pipeline ? 'Edit OCR extractor' : 'New OCR extractor'}>
      <form className="space-y-4" onSubmit={handleSubmit}>
        <Field label="Name"><Input required onChange={(event) => setFormState({ ...formState, name: event.target.value })} value={formState.name} /></Field>
        <Field label="Description"><Textarea required onChange={(event) => setFormState({ ...formState, description: event.target.value })} value={formState.description} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Owner"><Input required onChange={(event) => setFormState({ ...formState, owner: event.target.value })} value={formState.owner} /></Field>
          <Field label="Status"><Select onChange={(event) => setFormState({ ...formState, status: event.target.value as OcrPipelineStatus })} value={formState.status}><option value="enabled">Enabled</option><option value="draft">Draft</option><option value="paused">Paused</option><option value="failed">Failed</option></Select></Field>
          <Field label="Provider"><Select onChange={(event) => setFormState({ ...formState, provider: event.target.value as OcrProvider })} value={formState.provider}><option value="google_document_ai">Google Document AI</option><option value="nutrient">Nutrient</option><option value="tesseract">Tesseract</option><option value="custom">Custom</option></Select></Field>
          <Field label="Output"><Input required onChange={(event) => setFormState({ ...formState, outputFormat: event.target.value })} value={formState.outputFormat} /></Field>
          <Field label="Documents"><Input min="0" onChange={(event) => setFormState({ ...formState, documentsProcessed: Number(event.target.value) })} type="number" value={formState.documentsProcessed} /></Field>
          <Field label="Success %"><Input min="0" max="100" onChange={(event) => setFormState({ ...formState, successRate: Number(event.target.value) })} type="number" value={formState.successRate} /></Field>
        </div>
        <Field label="Input types"><Input onChange={(event) => setFormState({ ...formState, inputTypes: event.target.value })} value={formState.inputTypes} /></Field>
        <Field label="Agents"><Input onChange={(event) => setFormState({ ...formState, agents: event.target.value })} value={formState.agents} /></Field>
        <Field label="Failure reason"><Input onChange={(event) => setFormState({ ...formState, failureReason: event.target.value })} value={formState.failureReason ?? ''} /></Field>
        <Field label="Tags"><Input onChange={(event) => setFormState({ ...formState, tags: event.target.value })} value={formState.tags} /></Field>
        <div className="flex gap-2 border-t border-[var(--border)] pt-5"><Button disabled={isSubmitting} type="submit" variant="primary">{isSubmitting ? 'Saving...' : pipeline ? 'Save changes' : 'Create extractor'}</Button><Button disabled={isSubmitting} onClick={onClose} type="button" variant="secondary">Cancel</Button></div>
      </form>
    </Drawer>
  )
}

function Field({ children, label }: { children: ReactNode; label: string }) {
  return <label className="block"><span className="mb-2 block text-sm font-medium text-[var(--foreground)]">{label}</span>{children}</label>
}

function getOcrInitialState(pipeline: OcrPipeline | null): OcrFormState {
  if (!pipeline) return defaultOcrFormState
  return { ...pipeline, agents: pipeline.agents.join(', '), inputTypes: pipeline.inputTypes.join(', '), tags: pipeline.tags.join(', ') }
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3">
      <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--muted)]">{label}</div>
      <div className="mt-2 text-sm text-[var(--foreground)]">{value}</div>
    </div>
  )
}

function DetailBlock({ title, value }: { title: string; value: string }) {
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 text-sm leading-6 text-[var(--danger)]">{value}</div>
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

function buildSummary(pipelines: OcrPipeline[]) {
  const total = pipelines.length
  const documents = pipelines.reduce((sum, pipeline) => sum + pipeline.documentsProcessed, 0)
  const agents = new Set(pipelines.flatMap((pipeline) => pipeline.agents)).size
  const pipelinesWithRuns = pipelines.filter((pipeline) => pipeline.documentsProcessed > 0)
  const averageSuccess =
    pipelinesWithRuns.length === 0 ? 0 : pipelinesWithRuns.reduce((sum, pipeline) => sum + pipeline.successRate, 0) / pipelinesWithRuns.length

  return { agents, averageSuccess, documents, total }
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value)
}

function splitList(value: string): string[] {
  return value.split(',').map((item) => item.trim()).filter(Boolean)
}
