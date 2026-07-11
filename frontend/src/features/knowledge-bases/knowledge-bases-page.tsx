import { Bot, Database, FileStack, Plus, Search, Server } from 'lucide-react'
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
import type { KnowledgeBase, KnowledgeBaseFormValues, KnowledgeBaseSource, KnowledgeBaseStatus } from './knowledge-base.schema'
import { useCreateKnowledgeBase, useKnowledgeBases, useUpdateKnowledgeBase } from './knowledge-bases.api'

type StatusFilter = KnowledgeBaseStatus | 'all'
type SourceFilter = KnowledgeBaseSource | 'all'

const statusOptions: Array<{ label: string; value: StatusFilter }> = [
  { label: 'All statuses', value: 'all' },
  { label: 'Ready', value: 'ready' },
  { label: 'Indexing', value: 'indexing' },
  { label: 'Failed', value: 'failed' },
  { label: 'Draft', value: 'draft' },
  { label: 'Archived', value: 'archived' },
]

const sourceOptions: Array<{ label: string; value: SourceFilter }> = [
  { label: 'All sources', value: 'all' },
  { label: 'Documents', value: 'documents' },
  { label: 'Website', value: 'website' },
  { label: 'Database', value: 'database' },
  { label: 'Manual', value: 'manual' },
]

const statusClassName: Record<KnowledgeBaseStatus, string> = {
  archived: 'border-[var(--muted)] text-[var(--muted)]',
  draft: 'border-[var(--muted)] text-[var(--muted)]',
  failed: 'border-[var(--danger)] text-[var(--danger)]',
  indexing: 'border-[var(--warning)] text-[var(--warning)]',
  ready: 'border-[var(--success)] text-[var(--success)]',
}

const EMPTY_KNOWLEDGE_BASES: KnowledgeBase[] = []

export function KnowledgeBasesPage() {
  const [activeView, setActiveView] = useState<'library' | 'connectors' | 'rag'>('library')
  const [query, setQuery] = useState('')
  const [source, setSource] = useState<SourceFilter>('all')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [selectedKnowledgeBaseId, setSelectedKnowledgeBaseId] = useState<string | null>(null)
  const [editingKnowledgeBase, setEditingKnowledgeBase] = useState<KnowledgeBase | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const knowledgeBasesQuery = useKnowledgeBases({ query, source, status })
  const knowledgeBases = knowledgeBasesQuery.data ?? EMPTY_KNOWLEDGE_BASES
  const selectedKnowledgeBase = knowledgeBases.find((knowledgeBase) => knowledgeBase.id === selectedKnowledgeBaseId) ?? null
  const summary = useMemo(() => buildSummary(knowledgeBases), [knowledgeBases])

  return (
    <div>
      <PageHeader
        actions={
          <Button onClick={() => { setEditingKnowledgeBase(null); setFormOpen(true) }} variant="primary">
            <Plus className="h-4 w-4" />
            New knowledge base
          </Button>
        }
        description="Curate retrieval sources with explicit indexing status, embedding model and agent usage boundaries."
        eyebrow="Data"
        title="Knowledge Bases"
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard icon={Database} label="Knowledge bases" tone="text-[var(--accent)]" value={String(summary.total)} />
        <SummaryCard icon={FileStack} label="Indexed chunks" tone="text-[var(--success)]" value={formatNumber(summary.chunks)} />
        <SummaryCard icon={Bot} label="Linked agents" tone="text-[var(--warning)]" value={String(summary.agents)} />
        <SummaryCard icon={Server} label="Vector stores" tone="text-[var(--accent)]" value={String(summary.vectorStores)} />
      </div>

      <div className="mb-4 flex flex-wrap gap-2 border-b border-[var(--border)] pb-3">
        <TabButton active={activeView === 'library'} onClick={() => setActiveView('library')}>Library</TabButton>
        <TabButton active={activeView === 'connectors'} onClick={() => setActiveView('connectors')}>Connectors</TabButton>
        <TabButton active={activeView === 'rag'} onClick={() => setActiveView('rag')}>RAG Test</TabButton>
      </div>

      {activeView === 'library' ? <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-semibold">Workspace retrieval sources</h2>
              <p className="text-sm text-[var(--muted)]">Track what agents can retrieve, when it was indexed and where embeddings live.</p>
            </div>
            <Badge>{knowledgeBases.length} visible</Badge>
          </div>
          <div className="grid gap-3 lg:grid-cols-[1fr_170px_170px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
              <Input
                className="pl-9"
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search KBs, agents, owners, stores..."
                value={query}
              />
            </div>
            <Select onChange={(event) => setSource(event.target.value as SourceFilter)} value={source}>
              {sourceOptions.map((option) => (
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
          {knowledgeBasesQuery.isLoading ? <KnowledgeBasesSkeleton /> : null}
          {knowledgeBasesQuery.isError ? (
            <div className="p-4">
              <EmptyState description="The knowledge base request failed. API errors will be normalized here." title="Could not load knowledge bases" />
            </div>
          ) : null}
          {knowledgeBases.length === 0 && !knowledgeBasesQuery.isLoading && !knowledgeBasesQuery.isError ? (
            <div className="p-4">
              <EmptyState
                action={
                  <Button
                    onClick={() => {
                      setQuery('')
                      setSource('all')
                      setStatus('all')
                    }}
                    variant="secondary"
                  >
                    Clear filters
                  </Button>
                }
                description="Try another source, status or search query. New retrieval sources will appear here once created."
                title="No knowledge bases found"
              />
            </div>
          ) : null}
          {knowledgeBases.length > 0 ? (
            <div className="overflow-x-auto">
              <Table className="min-w-[980px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Knowledge base</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Chunks</TableHead>
                    <TableHead>Vector store</TableHead>
                    <TableHead>Agents</TableHead>
                    <TableHead>Indexed</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {knowledgeBases.map((knowledgeBase) => (
                    <TableRow
                      className="cursor-pointer hover:bg-[var(--primary-soft)]"
                      key={knowledgeBase.id}
                      onClick={() => setSelectedKnowledgeBaseId(knowledgeBase.id)}
                    >
                      <TableCell>
                        <div className="font-medium text-[var(--foreground)]">{knowledgeBase.name}</div>
                        <div className="mt-1 max-w-[28rem] truncate text-xs text-[var(--muted)]">{knowledgeBase.description}</div>
                      </TableCell>
                      <TableCell><Badge className={statusClassName[knowledgeBase.status]}>{knowledgeBase.status}</Badge></TableCell>
                      <TableCell className="text-[var(--muted)]">{knowledgeBase.source}</TableCell>
                      <TableCell className="text-[var(--muted)]">{formatNumber(knowledgeBase.chunkCount)}</TableCell>
                      <TableCell className="font-mono text-xs text-[var(--muted)]">{knowledgeBase.vectorStore}</TableCell>
                      <TableCell className="text-[var(--muted)]">{knowledgeBase.agents.length}</TableCell>
                      <TableCell className="text-[var(--muted)]">{new Date(knowledgeBase.lastIndexedAt).toLocaleDateString()}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
        </CardContent>
      </Card> : null}

      {activeView === 'connectors' ? <KnowledgeBaseConnectorsPanel knowledgeBases={knowledgeBases} /> : null}
      {activeView === 'rag' ? <KnowledgeBaseRagPanel knowledgeBases={knowledgeBases} /> : null}

      <KnowledgeBaseDrawer
        knowledgeBase={selectedKnowledgeBase}
        onClose={() => setSelectedKnowledgeBaseId(null)}
        onEdit={(knowledgeBase) => { setSelectedKnowledgeBaseId(null); setEditingKnowledgeBase(knowledgeBase); setFormOpen(true) }}
      />
      <KnowledgeBaseFormDrawer
        knowledgeBase={editingKnowledgeBase}
        onClose={() => { setEditingKnowledgeBase(null); setFormOpen(false) }}
        open={formOpen}
      />
    </div>
  )
}

type SummaryCardProps = {
  icon: typeof Database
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

function KnowledgeBasesSkeleton() {
  return (
    <div className="space-y-3 p-4">
      {Array.from({ length: 4 }).map((_, index) => (
        <Skeleton className="h-14 w-full" key={index} />
      ))}
    </div>
  )
}

function KnowledgeBaseConnectorsPanel({ knowledgeBases }: { knowledgeBases: KnowledgeBase[] }) {
  const [selectedKnowledgeBaseId, setSelectedKnowledgeBaseId] = useState(knowledgeBases[0]?.id ?? '')
  const selectedKnowledgeBase = knowledgeBases.find((knowledgeBase) => knowledgeBase.id === selectedKnowledgeBaseId) ?? knowledgeBases[0] ?? null
  const [connectorsByKb, setConnectorsByKb] = useState<Record<string, KbConnector[]>>({})
  const [connectorName, setConnectorName] = useState('')
  const [connectorCollectionId, setConnectorCollectionId] = useState('')
  const connectors = selectedKnowledgeBase ? connectorsByKb[selectedKnowledgeBase.id] ?? [] : []

  useEffect(() => {
    if (!selectedKnowledgeBaseId && knowledgeBases[0]) setSelectedKnowledgeBaseId(knowledgeBases[0].id)
    setConnectorsByKb((current) => {
      const next = { ...current }
      for (const knowledgeBase of knowledgeBases) {
        next[knowledgeBase.id] ??= getInitialConnectors(knowledgeBase)
      }
      return next
    })
  }, [knowledgeBases, selectedKnowledgeBaseId])

  const setConnectors = (nextConnectors: KbConnector[]) => {
    if (!selectedKnowledgeBase) return
    setConnectorsByKb({ ...connectorsByKb, [selectedKnowledgeBase.id]: nextConnectors })
  }

  const handleAddConnector = () => {
    if (!selectedKnowledgeBase || !connectorName.trim()) return
    setConnectors([
      {
        collectionId: connectorCollectionId.trim() || 'default',
        id: `connector-${Date.now()}`,
        lastSyncAt: null,
        name: connectorName.trim(),
        status: 'pending',
        type: 'guru',
        webhookUrl: `/webhook/guru/${selectedKnowledgeBase.id}-${Date.now()}`,
      },
      ...connectors,
    ])
    setConnectorName('')
    setConnectorCollectionId('')
    toast.success('Connector added')
  }

  if (knowledgeBases.length === 0) {
    return <Card><CardContent><EmptyState description="Create a knowledge base before adding connectors." title="No knowledge bases" /></CardContent></Card>
  }

  return (
    <Card>
      <CardHeader className="space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold">Data connectors</h2>
            <p className="text-sm text-[var(--muted)]">Attach source systems, copy webhooks and run syncs for the selected knowledge base.</p>
          </div>
          <Badge>{connectors.length} connectors</Badge>
        </div>
        <Select onChange={(event) => setSelectedKnowledgeBaseId(event.target.value)} value={selectedKnowledgeBase?.id ?? ''}>
          {knowledgeBases.map((knowledgeBase) => <option key={knowledgeBase.id} value={knowledgeBase.id}>{knowledgeBase.name}</option>)}
        </Select>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 md:grid-cols-[1fr_180px_auto]">
          <Input onChange={(event) => setConnectorName(event.target.value)} placeholder="Connector name" value={connectorName} />
          <Input onChange={(event) => setConnectorCollectionId(event.target.value)} placeholder="Collection ID" value={connectorCollectionId} />
          <Button disabled={!connectorName.trim()} onClick={handleAddConnector} type="button" variant="secondary">Add connector</Button>
        </div>
        <div className="space-y-2">
          {connectors.length > 0 ? connectors.map((connector) => (
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3" key={connector.id}>
              <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
                <div>
                  <div className="font-medium text-[var(--foreground)]">{connector.name}</div>
                  <div className="mt-1 text-xs text-[var(--muted)]">{connector.type} / collection {connector.collectionId} / {connector.lastSyncAt ? new Date(connector.lastSyncAt).toLocaleString() : 'never synced'}</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge className={connector.status === 'completed' ? 'border-[var(--success)] text-[var(--success)]' : 'border-[var(--warning)] text-[var(--warning)]'}>{connector.status}</Badge>
                  <Button onClick={() => { void navigator.clipboard.writeText(connector.webhookUrl); toast.success('Webhook copied') }} size="sm" variant="ghost">Copy webhook</Button>
                  <Button
                    onClick={() => {
                      setConnectors(connectors.map((item) => item.id === connector.id ? { ...item, lastSyncAt: new Date().toISOString(), status: 'completed' } : item))
                      toast.success('Connector sync completed')
                    }}
                    size="sm"
                    variant="secondary"
                  >
                    Sync now
                  </Button>
                  <Button onClick={() => { setConnectors(connectors.filter((item) => item.id !== connector.id)); toast.success('Connector removed') }} size="sm" variant="ghost">Delete</Button>
                </div>
              </div>
            </div>
          )) : <EmptyState description="Add a connector to simulate Guru or document sync into this knowledge base." title="No connectors" />}
        </div>
      </CardContent>
    </Card>
  )
}

function KnowledgeBaseRagPanel({ knowledgeBases }: { knowledgeBases: KnowledgeBase[] }) {
  const [selectedKnowledgeBaseId, setSelectedKnowledgeBaseId] = useState(knowledgeBases[0]?.id ?? '')
  const selectedKnowledgeBase = knowledgeBases.find((knowledgeBase) => knowledgeBase.id === selectedKnowledgeBaseId) ?? knowledgeBases[0] ?? null
  const [ragQuery, setRagQuery] = useState('')
  const [ragRankProfile, setRagRankProfile] = useState<'keyword' | 'semantic' | 'hybrid'>('hybrid')
  const [ragTopK, setRagTopK] = useState(5)
  const [ragResults, setRagResults] = useState<RagResult[]>([])

  useEffect(() => {
    if (!selectedKnowledgeBaseId && knowledgeBases[0]) setSelectedKnowledgeBaseId(knowledgeBases[0].id)
    setRagResults([])
  }, [knowledgeBases, selectedKnowledgeBaseId])

  const handleSearch = () => {
    if (!selectedKnowledgeBase || !ragQuery.trim()) return
    const connectors = getInitialConnectors(selectedKnowledgeBase)
    setRagResults(
      Array.from({ length: ragTopK }).map((_, index) => ({
        chunk: `Mock retrieved passage ${index + 1} from ${selectedKnowledgeBase.name}. Query: "${ragQuery.trim()}".`,
        id: `main-hit-${index}`,
        score: Number((0.94 - index * 0.06).toFixed(2)),
        source: connectors[index % Math.max(connectors.length, 1)]?.name ?? selectedKnowledgeBase.source,
      })),
    )
    toast.success('RAG search completed')
  }

  if (knowledgeBases.length === 0) {
    return <Card><CardContent><EmptyState description="Create a knowledge base before testing retrieval." title="No knowledge bases" /></CardContent></Card>
  }

  return (
    <Card>
      <CardHeader className="space-y-4">
        <div>
          <h2 className="text-base font-semibold">RAG test</h2>
          <p className="text-sm text-[var(--muted)]">Query the selected knowledge base and inspect mock retrieved chunks.</p>
        </div>
        <Select onChange={(event) => setSelectedKnowledgeBaseId(event.target.value)} value={selectedKnowledgeBase?.id ?? ''}>
          {knowledgeBases.map((knowledgeBase) => <option key={knowledgeBase.id} value={knowledgeBase.id}>{knowledgeBase.name}</option>)}
        </Select>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 lg:grid-cols-[1fr_150px_110px_auto]">
          <Input onChange={(event) => setRagQuery(event.target.value)} placeholder="Ask something about this KB..." value={ragQuery} />
          <Select onChange={(event) => setRagRankProfile(event.target.value as 'keyword' | 'semantic' | 'hybrid')} value={ragRankProfile}>
            <option value="keyword">Keyword</option>
            <option value="semantic">Semantic</option>
            <option value="hybrid">Hybrid</option>
          </Select>
          <Select onChange={(event) => setRagTopK(Number(event.target.value))} value={String(ragTopK)}>
            <option value="3">Top 3</option>
            <option value="5">Top 5</option>
            <option value="10">Top 10</option>
          </Select>
          <Button disabled={!ragQuery.trim()} onClick={handleSearch} type="button" variant="primary">Search</Button>
        </div>
        <div className="space-y-2">
          {ragResults.length > 0 ? ragResults.map((result) => (
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3" key={result.id}>
              <div className="flex items-center justify-between gap-3">
                <div className="font-mono text-xs text-[var(--accent)]">score {result.score} / {ragRankProfile}</div>
                <Badge>{result.source}</Badge>
              </div>
              <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{result.chunk}</p>
            </div>
          )) : <EmptyState description="Run a query to inspect mock retrieved chunks and ranking mode." title="No RAG results yet" />}
        </div>
      </CardContent>
    </Card>
  )
}

function KnowledgeBaseDrawer({
  knowledgeBase,
  onClose,
  onEdit,
}: {
  knowledgeBase: KnowledgeBase | null
  onClose: () => void
  onEdit: (knowledgeBase: KnowledgeBase) => void
}) {
  const [activeTab, setActiveTab] = useState<'overview' | 'connectors' | 'rag'>('overview')
  const [connectors, setConnectors] = useState<KbConnector[]>([])
  const [connectorName, setConnectorName] = useState('')
  const [connectorCollectionId, setConnectorCollectionId] = useState('')
  const [ragQuery, setRagQuery] = useState('')
  const [ragRankProfile, setRagRankProfile] = useState<'keyword' | 'semantic' | 'hybrid'>('hybrid')
  const [ragTopK, setRagTopK] = useState(5)
  const [ragResults, setRagResults] = useState<RagResult[]>([])

  useEffect(() => {
    if (knowledgeBase) {
      setActiveTab('overview')
      setConnectors(getInitialConnectors(knowledgeBase))
      setConnectorName('')
      setConnectorCollectionId('')
      setRagQuery('')
      setRagResults([])
    }
  }, [knowledgeBase])

  const handleAddConnector = () => {
    if (!connectorName.trim() || !knowledgeBase) return

    setConnectors([
      {
        collectionId: connectorCollectionId.trim() || 'default',
        id: `connector-${Date.now()}`,
        lastSyncAt: null,
        name: connectorName.trim(),
        status: 'pending',
        type: 'guru',
        webhookUrl: `/webhook/guru/${knowledgeBase.id}-${Date.now()}`,
      },
      ...connectors,
    ])
    setConnectorName('')
    setConnectorCollectionId('')
    toast.success('Connector added')
  }

  const handleSyncConnector = (connectorId: string) => {
    setConnectors((current) =>
      current.map((connector) =>
        connector.id === connectorId ? { ...connector, lastSyncAt: new Date().toISOString(), status: 'completed' } : connector,
      ),
    )
    toast.success('Connector sync completed')
  }

  const handleRunRagSearch = () => {
    if (!ragQuery.trim() || !knowledgeBase) return

    setRagResults(
      Array.from({ length: ragTopK }).map((_, index) => ({
        chunk: `Mock retrieved passage ${index + 1} from ${knowledgeBase.name}. Query: "${ragQuery.trim()}".`,
        id: `hit-${index}`,
        score: Number((0.92 - index * 0.07).toFixed(2)),
        source: connectors[index % Math.max(connectors.length, 1)]?.name ?? knowledgeBase.source,
      })),
    )
    toast.success('RAG search completed')
  }

  return (
    <Drawer onClose={onClose} open={knowledgeBase !== null} size="workspace" title={knowledgeBase?.name ?? 'Knowledge base'}>
      {knowledgeBase ? (
        <div className="space-y-6">
          <div>
            <div className="flex flex-wrap gap-2">
              <Badge className={statusClassName[knowledgeBase.status]}>{knowledgeBase.status}</Badge>
              <Badge>{knowledgeBase.source}</Badge>
            </div>
            <p className="mt-4 text-sm leading-6 text-[var(--muted)]">{knowledgeBase.description}</p>
          </div>

          <div className="flex flex-wrap gap-2 border-b border-[var(--border)] pb-3">
            <TabButton active={activeTab === 'overview'} onClick={() => setActiveTab('overview')}>Overview</TabButton>
            <TabButton active={activeTab === 'connectors'} onClick={() => setActiveTab('connectors')}>Connectors ({connectors.length})</TabButton>
            <TabButton active={activeTab === 'rag'} onClick={() => setActiveTab('rag')}>RAG Test</TabButton>
          </div>

          {activeTab === 'overview' ? (
            <div className="space-y-6">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <DetailItem label="Owner" value={knowledgeBase.owner} />
                <DetailItem label="Chunks" value={formatNumber(knowledgeBase.chunkCount)} />
                <DetailItem label="Connectors" value={String(connectors.length)} />
                <DetailItem label="Last indexed" value={new Date(knowledgeBase.lastIndexedAt).toLocaleString()} />
              </div>
              <DetailBlock title="Embedding model" value={knowledgeBase.embeddingModel} />
              <DetailBlock title="Vector store" value={knowledgeBase.vectorStore} />
              <TagSection items={knowledgeBase.agents} title="Linked agents" />
              <TagSection items={knowledgeBase.tags} title="Tags" />
            </div>
          ) : null}

          {activeTab === 'connectors' ? (
            <div className="space-y-4">
              <div className="grid gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 md:grid-cols-[1fr_180px_auto]">
                <Input onChange={(event) => setConnectorName(event.target.value)} placeholder="Connector name" value={connectorName} />
                <Input onChange={(event) => setConnectorCollectionId(event.target.value)} placeholder="Collection ID" value={connectorCollectionId} />
                <Button disabled={!connectorName.trim()} onClick={handleAddConnector} type="button" variant="secondary">Add connector</Button>
              </div>
              <div className="space-y-2">
                {connectors.length > 0 ? connectors.map((connector) => (
                  <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3" key={connector.id}>
                    <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
                      <div>
                        <div className="font-medium text-[var(--foreground)]">{connector.name}</div>
                        <div className="mt-1 text-xs text-[var(--muted)]">{connector.type} / collection {connector.collectionId} / {connector.lastSyncAt ? new Date(connector.lastSyncAt).toLocaleString() : 'never synced'}</div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Badge className={connector.status === 'completed' ? 'border-[var(--success)] text-[var(--success)]' : 'border-[var(--warning)] text-[var(--warning)]'}>{connector.status}</Badge>
                        <Button onClick={() => { void navigator.clipboard.writeText(connector.webhookUrl); toast.success('Webhook copied') }} size="sm" variant="ghost">Copy webhook</Button>
                        <Button onClick={() => handleSyncConnector(connector.id)} size="sm" variant="secondary">Sync now</Button>
                        <Button onClick={() => { setConnectors(connectors.filter((item) => item.id !== connector.id)); toast.success('Connector removed') }} size="sm" variant="ghost">Delete</Button>
                      </div>
                    </div>
                  </div>
                )) : <EmptyState description="Add a connector to simulate Guru or document sync into this knowledge base." title="No connectors" />}
              </div>
            </div>
          ) : null}

          {activeTab === 'rag' ? (
            <div className="space-y-4">
              <div className="grid gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 lg:grid-cols-[1fr_150px_110px_auto]">
                <Input onChange={(event) => setRagQuery(event.target.value)} placeholder="Ask something about this KB..." value={ragQuery} />
                <Select onChange={(event) => setRagRankProfile(event.target.value as 'keyword' | 'semantic' | 'hybrid')} value={ragRankProfile}>
                  <option value="keyword">Keyword</option>
                  <option value="semantic">Semantic</option>
                  <option value="hybrid">Hybrid</option>
                </Select>
                <Select onChange={(event) => setRagTopK(Number(event.target.value))} value={String(ragTopK)}>
                  <option value="3">Top 3</option>
                  <option value="5">Top 5</option>
                  <option value="10">Top 10</option>
                </Select>
                <Button disabled={!ragQuery.trim()} onClick={handleRunRagSearch} type="button" variant="primary">Search</Button>
              </div>
              <div className="space-y-2">
                {ragResults.length > 0 ? ragResults.map((result) => (
                  <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3" key={result.id}>
                    <div className="flex items-center justify-between gap-3">
                      <div className="font-mono text-xs text-[var(--accent)]">score {result.score} / {ragRankProfile}</div>
                      <Badge>{result.source}</Badge>
                    </div>
                    <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{result.chunk}</p>
                  </div>
                )) : <EmptyState description="Run a query to inspect mock retrieved chunks and ranking mode." title="No RAG results yet" />}
              </div>
            </div>
          ) : null}

          <div className="flex gap-2 border-t border-[var(--border)] pt-5">
            <Button onClick={() => onEdit(knowledgeBase)} variant="primary">Edit source</Button>
            <Button onClick={() => toast.success(`Indexing started for ${knowledgeBase.name}`)} variant="secondary">Run indexing</Button>
          </div>
        </div>
      ) : null}
    </Drawer>
  )
}

type KbConnector = {
  collectionId: string
  id: string
  lastSyncAt: string | null
  name: string
  status: 'pending' | 'completed' | 'failed'
  type: 'guru' | 'documents' | 'website'
  webhookUrl: string
}

type RagResult = {
  chunk: string
  id: string
  score: number
  source: string
}

function getInitialConnectors(knowledgeBase: KnowledgeBase): KbConnector[] {
  if (knowledgeBase.source === 'manual') return []
  return [
    {
      collectionId: knowledgeBase.source === 'website' ? 'help-center' : 'policy-main',
      id: `${knowledgeBase.id}-connector-primary`,
      lastSyncAt: knowledgeBase.status === 'ready' ? knowledgeBase.lastIndexedAt : null,
      name: `${knowledgeBase.name} primary source`,
      status: knowledgeBase.status === 'failed' ? 'failed' : 'completed',
      type: knowledgeBase.source === 'website' ? 'website' : 'documents',
      webhookUrl: `/webhook/kb/${knowledgeBase.id}`,
    },
  ]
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

type KnowledgeBaseFormState = Omit<KnowledgeBaseFormValues, 'agents' | 'tags'> & { agents: string; tags: string }

const defaultKnowledgeBaseFormState: KnowledgeBaseFormState = {
  agents: '',
  chunkCount: 0,
  description: '',
  embeddingModel: 'text-embedding-3-small',
  name: '',
  owner: '',
  source: 'documents',
  status: 'draft',
  tags: '',
  vectorStore: 'vespa/',
}

function KnowledgeBaseFormDrawer({
  knowledgeBase,
  onClose,
  open,
}: {
  knowledgeBase: KnowledgeBase | null
  onClose: () => void
  open: boolean
}) {
  const [formState, setFormState] = useState<KnowledgeBaseFormState>(() => getKnowledgeBaseInitialState(knowledgeBase))
  const createKnowledgeBase = useCreateKnowledgeBase()
  const updateKnowledgeBase = useUpdateKnowledgeBase()
  const isSubmitting = createKnowledgeBase.isPending || updateKnowledgeBase.isPending

  useEffect(() => {
    if (open) setFormState(getKnowledgeBaseInitialState(knowledgeBase))
  }, [knowledgeBase, open])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values: KnowledgeBaseFormValues = { ...formState, agents: splitList(formState.agents), tags: splitList(formState.tags) }
    try {
      if (knowledgeBase) {
        await updateKnowledgeBase.mutateAsync({ knowledgeBaseId: knowledgeBase.id, values })
        toast.success('Knowledge base updated')
      } else {
        await createKnowledgeBase.mutateAsync(values)
        toast.success('Knowledge base created')
      }
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save knowledge base')
    }
  }

  return (
    <Drawer onClose={onClose} open={open} title={knowledgeBase ? 'Edit knowledge base' : 'New knowledge base'}>
      <form className="space-y-4" onSubmit={handleSubmit}>
        <Field label="Name"><Input required onChange={(event) => setFormState({ ...formState, name: event.target.value })} value={formState.name} /></Field>
        <Field label="Description"><Textarea required onChange={(event) => setFormState({ ...formState, description: event.target.value })} value={formState.description} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Owner"><Input required onChange={(event) => setFormState({ ...formState, owner: event.target.value })} value={formState.owner} /></Field>
          <Field label="Status"><Select onChange={(event) => setFormState({ ...formState, status: event.target.value as KnowledgeBaseStatus })} value={formState.status}><option value="ready">Ready</option><option value="indexing">Indexing</option><option value="failed">Failed</option><option value="draft">Draft</option></Select></Field>
          <Field label="Source"><Select onChange={(event) => setFormState({ ...formState, source: event.target.value as KnowledgeBaseSource })} value={formState.source}><option value="documents">Documents</option><option value="website">Website</option><option value="database">Database</option><option value="manual">Manual</option></Select></Field>
          <Field label="Chunks"><Input min="0" onChange={(event) => setFormState({ ...formState, chunkCount: Number(event.target.value) })} type="number" value={formState.chunkCount} /></Field>
        </div>
        <Field label="Embedding model"><Input required onChange={(event) => setFormState({ ...formState, embeddingModel: event.target.value })} value={formState.embeddingModel} /></Field>
        <Field label="Vector store"><Input required onChange={(event) => setFormState({ ...formState, vectorStore: event.target.value })} value={formState.vectorStore} /></Field>
        <Field label="Agents"><Input onChange={(event) => setFormState({ ...formState, agents: event.target.value })} value={formState.agents} /></Field>
        <Field label="Tags"><Input onChange={(event) => setFormState({ ...formState, tags: event.target.value })} value={formState.tags} /></Field>
        <div className="flex gap-2 border-t border-[var(--border)] pt-5"><Button disabled={isSubmitting} type="submit" variant="primary">{isSubmitting ? 'Saving...' : knowledgeBase ? 'Save changes' : 'Create knowledge base'}</Button><Button disabled={isSubmitting} onClick={onClose} type="button" variant="secondary">Cancel</Button></div>
      </form>
    </Drawer>
  )
}

function Field({ children, label }: { children: ReactNode; label: string }) {
  return <label className="block"><span className="mb-2 block text-sm font-medium text-[var(--foreground)]">{label}</span>{children}</label>
}

function getKnowledgeBaseInitialState(knowledgeBase: KnowledgeBase | null): KnowledgeBaseFormState {
  if (!knowledgeBase) return defaultKnowledgeBaseFormState
  return { ...knowledgeBase, agents: knowledgeBase.agents.join(', '), tags: knowledgeBase.tags.join(', ') }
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
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 font-mono text-sm text-[var(--muted)]">{value}</div>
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

function buildSummary(knowledgeBases: KnowledgeBase[]) {
  const total = knowledgeBases.length
  const chunks = knowledgeBases.reduce((sum, knowledgeBase) => sum + knowledgeBase.chunkCount, 0)
  const agents = new Set(knowledgeBases.flatMap((knowledgeBase) => knowledgeBase.agents)).size
  const vectorStores = new Set(knowledgeBases.map((knowledgeBase) => knowledgeBase.vectorStore)).size

  return { agents, chunks, total, vectorStores }
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value)
}

function splitList(value: string): string[] {
  return value.split(',').map((item) => item.trim()).filter(Boolean)
}
