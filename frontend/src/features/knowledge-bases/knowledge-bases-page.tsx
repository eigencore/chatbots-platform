import { Bot, Database, FileStack, Plus, Search, Server, Trash2 } from 'lucide-react'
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
  KnowledgeBase,
  KnowledgeBaseDocumentApi,
  KnowledgeBaseFormValues,
  KnowledgeBaseSearchMode,
  KnowledgeBaseSearchResponse,
  KnowledgeBaseSource,
  KnowledgeBaseStatus,
} from './knowledge-base.schema'
import {
  useCreateKnowledgeBase,
  useCreateKnowledgeBaseDocument,
  useDeleteKnowledgeBaseDocument,
  useKnowledgeBaseDocuments,
  useKnowledgeBases,
  useSearchKnowledgeBase,
  useUpdateKnowledgeBase,
} from './knowledge-bases.api'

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

const documentStatusClassName: Record<KnowledgeBaseDocumentApi['status'], string> = {
  dead_lettered: 'border-[var(--danger)] text-[var(--danger)]',
  failed: 'border-[var(--danger)] text-[var(--danger)]',
  pending: 'border-[var(--warning)] text-[var(--warning)]',
  processing: 'border-[var(--warning)] text-[var(--warning)]',
  ready: 'border-[var(--success)] text-[var(--success)]',
}

const EMPTY_KNOWLEDGE_BASES: KnowledgeBase[] = []
const EMPTY_DOCUMENTS: KnowledgeBaseDocumentApi[] = []

export function KnowledgeBasesPage() {
  const [activeView, setActiveView] = useState<'library' | 'documents' | 'rag'>('library')
  const [query, setQuery] = useState('')
  const [source, setSource] = useState<SourceFilter>('all')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [selectedKnowledgeBaseId, setSelectedKnowledgeBaseId] = useState<string | null>(null)
  const [editingKnowledgeBase, setEditingKnowledgeBase] = useState<KnowledgeBase | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const knowledgeBasesQuery = useKnowledgeBases({ query, source, status })
  const knowledgeBases = knowledgeBasesQuery.data ?? EMPTY_KNOWLEDGE_BASES
  const selectedKnowledgeBase = knowledgeBases.find((knowledgeBase) => knowledgeBase.id === selectedKnowledgeBaseId) ?? knowledgeBases[0] ?? null
  const summary = useMemo(() => buildSummary(knowledgeBases), [knowledgeBases])

  useEffect(() => {
    if (!selectedKnowledgeBaseId && knowledgeBases[0]) setSelectedKnowledgeBaseId(knowledgeBases[0].id)
  }, [knowledgeBases, selectedKnowledgeBaseId])

  return (
    <div>
      <PageHeader
        actions={<Button onClick={() => { setEditingKnowledgeBase(null); setFormOpen(true) }} variant="primary"><Plus className="h-4 w-4" />New knowledge base</Button>}
        description="Curate retrieval sources with pgvector hybrid search, per-KB embedding config and async document ingestion."
        eyebrow="Data"
        title="Knowledge Bases"
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard icon={Database} label="Knowledge bases" tone="text-[var(--accent)]" value={String(summary.total)} />
        <SummaryCard icon={FileStack} label="Documents" tone="text-[var(--success)]" value={formatNumber(summary.documents)} />
        <SummaryCard icon={Bot} label="Linked agents" tone="text-[var(--warning)]" value={String(summary.agents)} />
        <SummaryCard icon={Server} label="Chunks" tone="text-[var(--accent)]" value={formatNumber(summary.chunks)} />
      </div>

      <div className="mb-4 flex flex-wrap gap-2 border-b border-[var(--border)] pb-3">
        <TabButton active={activeView === 'library'} onClick={() => setActiveView('library')}>Library</TabButton>
        <TabButton active={activeView === 'documents'} onClick={() => setActiveView('documents')}>Documents</TabButton>
        <TabButton active={activeView === 'rag'} onClick={() => setActiveView('rag')}>RAG Search</TabButton>
      </div>

      {activeView === 'library' ? (
        <LibraryPanel
          knowledgeBases={knowledgeBases}
          isError={knowledgeBasesQuery.isError}
          isLoading={knowledgeBasesQuery.isLoading}
          onClearFilters={() => { setQuery(''); setSource('all'); setStatus('all') }}
          onEdit={(knowledgeBase) => { setEditingKnowledgeBase(knowledgeBase); setFormOpen(true) }}
          onSelect={setSelectedKnowledgeBaseId}
          query={query}
          setQuery={setQuery}
          setSource={setSource}
          setStatus={setStatus}
          source={source}
          status={status}
        />
      ) : null}

      {activeView === 'documents' ? <DocumentsPanel knowledgeBase={selectedKnowledgeBase} knowledgeBases={knowledgeBases} onSelectKnowledgeBase={setSelectedKnowledgeBaseId} /> : null}
      {activeView === 'rag' ? <RagSearchPanel knowledgeBase={selectedKnowledgeBase} knowledgeBases={knowledgeBases} onSelectKnowledgeBase={setSelectedKnowledgeBaseId} /> : null}

      <KnowledgeBaseDrawer knowledgeBase={selectedKnowledgeBase} onClose={() => setSelectedKnowledgeBaseId(null)} onEdit={(knowledgeBase) => { setEditingKnowledgeBase(knowledgeBase); setFormOpen(true) }} />
      <KnowledgeBaseFormDrawer knowledgeBase={editingKnowledgeBase} onClose={() => { setEditingKnowledgeBase(null); setFormOpen(false) }} open={formOpen} />
    </div>
  )
}

function LibraryPanel({
  isError,
  isLoading,
  knowledgeBases,
  onClearFilters,
  onEdit,
  onSelect,
  query,
  setQuery,
  setSource,
  setStatus,
  source,
  status,
}: {
  isError: boolean
  isLoading: boolean
  knowledgeBases: KnowledgeBase[]
  onClearFilters: () => void
  onEdit: (knowledgeBase: KnowledgeBase) => void
  onSelect: (knowledgeBaseId: string) => void
  query: string
  setQuery: (query: string) => void
  setSource: (source: SourceFilter) => void
  setStatus: (status: StatusFilter) => void
  source: SourceFilter
  status: StatusFilter
}) {
  return (
    <Card>
      <CardHeader className="space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold">Workspace retrieval sources</h2>
            <p className="text-sm text-[var(--muted)]">Track ingestion, chunks, ranking config and agent usage boundaries.</p>
          </div>
          <Badge>{knowledgeBases.length} visible</Badge>
        </div>
        <div className="grid gap-3 lg:grid-cols-[1fr_170px_170px]">
          <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" /><Input className="pl-9" onChange={(event) => setQuery(event.target.value)} placeholder="Search KBs, agents, owners, stores..." value={query} /></div>
          <Select onChange={(event) => setSource(event.target.value as SourceFilter)} value={source}>{sourceOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</Select>
          <Select onChange={(event) => setStatus(event.target.value as StatusFilter)} value={status}>{statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</Select>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {isLoading ? <KnowledgeBasesSkeleton /> : null}
        {isError ? <div className="p-4"><EmptyState description="The knowledge base request failed." title="Could not load knowledge bases" /></div> : null}
        {knowledgeBases.length === 0 && !isLoading && !isError ? <div className="p-4"><EmptyState action={<Button onClick={onClearFilters} variant="secondary">Clear filters</Button>} description="Try another source, status or search query." title="No knowledge bases found" /></div> : null}
        {knowledgeBases.length > 0 ? (
          <div className="overflow-x-auto">
            <Table className="min-w-[1100px]">
              <TableHeader><TableRow><TableHead>Knowledge base</TableHead><TableHead>Status</TableHead><TableHead>Source</TableHead><TableHead>Documents</TableHead><TableHead>Chunks</TableHead><TableHead>Embedding</TableHead><TableHead>FTS</TableHead><TableHead>Indexed</TableHead><TableHead /></TableRow></TableHeader>
              <TableBody>
                {knowledgeBases.map((knowledgeBase) => (
                  <TableRow className="cursor-pointer hover:bg-[var(--primary-soft)]" key={knowledgeBase.id} onClick={() => onSelect(knowledgeBase.id)}>
                    <TableCell><div className="font-medium text-[var(--foreground)]">{knowledgeBase.name}</div><div className="mt-1 max-w-[28rem] truncate text-xs text-[var(--muted)]">{knowledgeBase.description}</div></TableCell>
                    <TableCell><Badge className={statusClassName[knowledgeBase.status]}>{knowledgeBase.status}</Badge></TableCell>
                    <TableCell className="text-[var(--muted)]">{knowledgeBase.source}</TableCell>
                    <TableCell className="text-[var(--muted)]">{formatNumber(knowledgeBase.documentCount)}</TableCell>
                    <TableCell className="text-[var(--muted)]">{formatNumber(knowledgeBase.chunkCount)}</TableCell>
                    <TableCell className="font-mono text-xs text-[var(--muted)]">{knowledgeBase.embeddingProvider}/{knowledgeBase.embeddingModel} ({knowledgeBase.embeddingDims})</TableCell>
                    <TableCell className="text-[var(--muted)]">{knowledgeBase.ftsLanguage}</TableCell>
                    <TableCell className="text-[var(--muted)]">{knowledgeBase.lastIndexedAt ? new Date(knowledgeBase.lastIndexedAt).toLocaleDateString() : 'Never'}</TableCell>
                    <TableCell><Button onClick={(event) => { event.stopPropagation(); onEdit(knowledgeBase) }} size="sm" variant="ghost">Edit</Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

function DocumentsPanel({ knowledgeBase, knowledgeBases, onSelectKnowledgeBase }: { knowledgeBase: KnowledgeBase | null; knowledgeBases: KnowledgeBase[]; onSelectKnowledgeBase: (id: string) => void }) {
  const [title, setTitle] = useState('')
  const [sourceType, setSourceType] = useState<'text' | 'url'>('text')
  const [sourceUri, setSourceUri] = useState('')
  const [content, setContent] = useState('')
  const documentsQuery = useKnowledgeBaseDocuments(knowledgeBase?.id ?? null)
  const createDocument = useCreateKnowledgeBaseDocument()
  const deleteDocument = useDeleteKnowledgeBaseDocument()
  const documents = documentsQuery.data ?? EMPTY_DOCUMENTS

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!knowledgeBase || !title.trim()) return
    try {
      await createDocument.mutateAsync({
        knowledgeBaseId: knowledgeBase.id,
        values: {
          ...(content.trim() ? { content: content.trim() } : {}),
          mimeType: 'text/plain',
          ...(sourceUri.trim() ? { sourceUri: sourceUri.trim() } : {}),
          sourceType,
          title: title.trim(),
        },
      })
      setTitle('')
      setSourceUri('')
      setContent('')
      toast.success('Document queued for ingestion')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not add document')
    }
  }

  if (knowledgeBases.length === 0) return <Card><CardContent><EmptyState description="Create a knowledge base before adding documents." title="No knowledge bases" /></CardContent></Card>

  return (
    <Card>
      <CardHeader className="space-y-4">
        <div><h2 className="text-base font-semibold">Documents</h2><p className="text-sm text-[var(--muted)]">Add text or URL sources. Pending/processing documents auto-refresh every few seconds.</p></div>
        <Select onChange={(event) => onSelectKnowledgeBase(event.target.value)} value={knowledgeBase?.id ?? ''}>{knowledgeBases.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select>
      </CardHeader>
      <CardContent className="space-y-4">
        <form className="grid gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3" onSubmit={handleSubmit}>
          <div className="grid gap-3 md:grid-cols-[1fr_140px]"><Input onChange={(event) => setTitle(event.target.value)} placeholder="Document title" required value={title} /><Select onChange={(event) => setSourceType(event.target.value as 'text' | 'url')} value={sourceType}><option value="text">Text</option><option value="url">URL</option></Select></div>
          {sourceType === 'url' ? <Input onChange={(event) => setSourceUri(event.target.value)} placeholder="https://example.com/doc" value={sourceUri} /> : <Textarea onChange={(event) => setContent(event.target.value)} placeholder="Paste document content..." value={content} />}
          <Button disabled={createDocument.isPending || !knowledgeBase || !title.trim()} type="submit" variant="primary">{createDocument.isPending ? 'Adding...' : 'Add document'}</Button>
        </form>
        {documentsQuery.isLoading ? <KnowledgeBasesSkeleton /> : null}
        {documentsQuery.isError ? <EmptyState description="The documents request failed." title="Could not load documents" /> : null}
        {documents.length === 0 && !documentsQuery.isLoading && !documentsQuery.isError ? <EmptyState description="Add a document to queue asynchronous ingestion." title="No documents" /> : null}
        <div className="space-y-2">
          {documents.map((document) => (
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3" key={document.id}>
              <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
                <div><div className="font-medium text-[var(--foreground)]">{document.title}</div><div className="mt-1 text-xs text-[var(--muted)]">{document.sourceType} / {document.mimeType} / {formatNumber(document.chunkCount)} chunks / {document.sourceUri || 'inline text'}</div>{document.errorMessage ? <div className="mt-2 text-xs text-[var(--danger)]">{document.errorMessage}</div> : null}</div>
                <div className="flex flex-wrap gap-2"><Badge className={documentStatusClassName[document.status]}>{document.status}</Badge><Button disabled={deleteDocument.isPending || !knowledgeBase} onClick={() => knowledgeBase ? void deleteDocument.mutateAsync({ documentId: document.id, knowledgeBaseId: knowledgeBase.id }).then(() => toast.success('Document deleted')).catch((error: unknown) => toast.error(error instanceof Error ? error.message : 'Could not delete document')) : undefined} size="sm" variant="ghost"><Trash2 className="h-3.5 w-3.5" />Delete</Button></div>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

function RagSearchPanel({ knowledgeBase, knowledgeBases, onSelectKnowledgeBase }: { knowledgeBase: KnowledgeBase | null; knowledgeBases: KnowledgeBase[]; onSelectKnowledgeBase: (id: string) => void }) {
  const [ragQuery, setRagQuery] = useState('')
  const [mode, setMode] = useState<KnowledgeBaseSearchMode>('hybrid')
  const [topK, setTopK] = useState(8)
  const [response, setResponse] = useState<KnowledgeBaseSearchResponse | null>(null)
  const searchKnowledgeBase = useSearchKnowledgeBase()

  const handleSearch = async () => {
    if (!knowledgeBase || !ragQuery.trim()) return
    try {
      const result = await searchKnowledgeBase.mutateAsync({ knowledgeBaseId: knowledgeBase.id, values: { mode, query: ragQuery.trim(), topK } })
      setResponse(result)
      toast.success('Search completed')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Search failed')
    }
  }

  if (knowledgeBases.length === 0) return <Card><CardContent><EmptyState description="Create a knowledge base before testing retrieval." title="No knowledge bases" /></CardContent></Card>

  return (
    <Card>
      <CardHeader className="space-y-4">
        <div><h2 className="text-base font-semibold">RAG search</h2><p className="text-sm text-[var(--muted)]">Inspect fused scores and per-leg ranks to understand why each chunk matched.</p></div>
        <Select onChange={(event) => { onSelectKnowledgeBase(event.target.value); setResponse(null) }} value={knowledgeBase?.id ?? ''}>{knowledgeBases.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 lg:grid-cols-[1fr_150px_110px_auto]">
          <Input onChange={(event) => setRagQuery(event.target.value)} placeholder="Ask something about this KB..." value={ragQuery} />
          <Select onChange={(event) => setMode(event.target.value as KnowledgeBaseSearchMode)} value={mode}><option value="hybrid">Hybrid</option><option value="semantic">Semantic</option><option value="keyword">Keyword</option></Select>
          <Select onChange={(event) => setTopK(Number(event.target.value))} value={String(topK)}><option value="3">Top 3</option><option value="8">Top 8</option><option value="10">Top 10</option><option value="20">Top 20</option></Select>
          <Button disabled={!ragQuery.trim() || searchKnowledgeBase.isPending} onClick={() => void handleSearch()} type="button" variant="primary">{searchKnowledgeBase.isPending ? 'Searching...' : 'Search'}</Button>
        </div>
        <div className="space-y-2">
          {response?.results.map((result) => (
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3" key={result.chunkId}>
              <div className="flex flex-col justify-between gap-2 md:flex-row md:items-center"><div className="font-medium text-[var(--foreground)]">{result.documentName} / chunk {result.chunkIndex}</div><div className="flex flex-wrap gap-2"><Badge>score {result.score.toFixed(4)}</Badge><Badge>semantic {result.semanticRank ?? 'n/a'}</Badge><Badge>keyword {result.keywordRank ?? 'n/a'}</Badge></div></div>
              <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{result.content}</p>
            </div>
          ))}
          {response && response.results.length === 0 ? <EmptyState description={`No chunks matched in ${response.mode} mode.`} title="No results" /> : null}
          {!response ? <EmptyState description="Run a query to inspect matched chunks, fused score and per-leg ranks." title="No RAG results yet" /> : null}
        </div>
      </CardContent>
    </Card>
  )
}

function KnowledgeBaseDrawer({ knowledgeBase, onClose, onEdit }: { knowledgeBase: KnowledgeBase | null; onClose: () => void; onEdit: (knowledgeBase: KnowledgeBase) => void }) {
  return (
    <Drawer onClose={onClose} open={knowledgeBase !== null} size="workspace" title={knowledgeBase?.name ?? 'Knowledge base'}>
      {knowledgeBase ? (
        <div className="space-y-6">
          <div><div className="flex flex-wrap gap-2"><Badge className={statusClassName[knowledgeBase.status]}>{knowledgeBase.status}</Badge><Badge>{knowledgeBase.source}</Badge><Badge>{knowledgeBase.vectorStore}</Badge></div><p className="mt-4 text-sm leading-6 text-[var(--muted)]">{knowledgeBase.description}</p></div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><DetailItem label="Owner" value={knowledgeBase.owner} /><DetailItem label="Documents" value={formatNumber(knowledgeBase.documentCount)} /><DetailItem label="Chunks" value={formatNumber(knowledgeBase.chunkCount)} /><DetailItem label="Last indexed" value={knowledgeBase.lastIndexedAt ? new Date(knowledgeBase.lastIndexedAt).toLocaleString() : 'Never'} /></div>
          <div className="grid gap-3 sm:grid-cols-2"><DetailItem label="Embedding provider" value={knowledgeBase.embeddingProvider} /><DetailItem label="Embedding model" value={knowledgeBase.embeddingModel} /><DetailItem label="Embedding dims" value={String(knowledgeBase.embeddingDims)} /><DetailItem label="Chunking" value={`${knowledgeBase.chunkSize}/${knowledgeBase.chunkOverlap}`} /><DetailItem label="FTS language" value={knowledgeBase.ftsLanguage} /><DetailItem label="Vector store" value={knowledgeBase.vectorStore} /></div>
          <TagSection items={knowledgeBase.agents} title="Linked agents" />
          <TagSection items={knowledgeBase.tags} title="Tags" />
          <div className="flex gap-2 border-t border-[var(--border)] pt-5"><Button onClick={() => onEdit(knowledgeBase)} variant="primary">Edit source</Button></div>
        </div>
      ) : null}
    </Drawer>
  )
}

type KnowledgeBaseFormState = Omit<KnowledgeBaseFormValues, 'agents' | 'tags'> & { agents: string; tags: string }

const defaultKnowledgeBaseFormState: KnowledgeBaseFormState = {
  agents: '',
  chunkCount: 0,
  chunkOverlap: 50,
  chunkSize: 500,
  description: '',
  documentCount: 0,
  embeddingDims: 1536,
  embeddingModel: 'openai/text-embedding-3-small',
  embeddingProvider: 'openai',
  ftsLanguage: 'simple',
  name: '',
  owner: '',
  source: 'documents',
  status: 'draft',
  tags: '',
  vectorStore: 'pgvector',
}

function KnowledgeBaseFormDrawer({ knowledgeBase, onClose, open }: { knowledgeBase: KnowledgeBase | null; onClose: () => void; open: boolean }) {
  const [formState, setFormState] = useState<KnowledgeBaseFormState>(() => getKnowledgeBaseInitialState(knowledgeBase))
  const createKnowledgeBase = useCreateKnowledgeBase()
  const updateKnowledgeBase = useUpdateKnowledgeBase()
  const isSubmitting = createKnowledgeBase.isPending || updateKnowledgeBase.isPending

  useEffect(() => { if (open) setFormState(getKnowledgeBaseInitialState(knowledgeBase)) }, [knowledgeBase, open])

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
          <Field label="Status"><Select onChange={(event) => setFormState({ ...formState, status: event.target.value as KnowledgeBaseStatus })} value={formState.status}>{statusOptions.filter((option) => option.value !== 'all').map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</Select></Field>
          <Field label="Source"><Select onChange={(event) => setFormState({ ...formState, source: event.target.value as KnowledgeBaseSource })} value={formState.source}><option value="documents">Documents</option><option value="website">Website</option><option value="database">Database</option><option value="manual">Manual</option></Select></Field>
          <Field label="Embedding provider"><Select onChange={(event) => setFormState({ ...formState, embeddingProvider: event.target.value as 'openai' | 'google' })} value={formState.embeddingProvider}><option value="openai">OpenAI</option><option value="google">Google</option></Select></Field>
          <Field label="Embedding model"><Input required onChange={(event) => setFormState({ ...formState, embeddingModel: event.target.value })} value={formState.embeddingModel} /></Field>
          <Field label="Embedding dims"><Input max="1536" min="1" onChange={(event) => setFormState({ ...formState, embeddingDims: Number(event.target.value) })} type="number" value={formState.embeddingDims} /></Field>
          <Field label="Chunk size"><Input min="1" onChange={(event) => setFormState({ ...formState, chunkSize: Number(event.target.value) })} type="number" value={formState.chunkSize} /></Field>
          <Field label="Chunk overlap"><Input min="0" onChange={(event) => setFormState({ ...formState, chunkOverlap: Number(event.target.value) })} type="number" value={formState.chunkOverlap} /></Field>
          <Field label="FTS language"><Input required onChange={(event) => setFormState({ ...formState, ftsLanguage: event.target.value })} value={formState.ftsLanguage} /></Field>
        </div>
        <Field label="Agents"><Input onChange={(event) => setFormState({ ...formState, agents: event.target.value })} value={formState.agents} /></Field>
        <Field label="Tags"><Input onChange={(event) => setFormState({ ...formState, tags: event.target.value })} value={formState.tags} /></Field>
        <div className="flex gap-2 border-t border-[var(--border)] pt-5"><Button disabled={isSubmitting} type="submit" variant="primary">{isSubmitting ? 'Saving...' : knowledgeBase ? 'Save changes' : 'Create knowledge base'}</Button><Button disabled={isSubmitting} onClick={onClose} type="button" variant="secondary">Cancel</Button></div>
      </form>
    </Drawer>
  )
}

type SummaryCardProps = { icon: typeof Database; label: string; tone: string; value: string }

function SummaryCard({ icon: Icon, label, tone, value }: SummaryCardProps) {
  return <Card className="pixel-surface"><CardContent className="flex items-center gap-3 p-3"><div className="flex h-9 w-9 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)]"><Icon className={`h-4 w-4 ${tone}`} /></div><div><div className="text-xl font-semibold tracking-[-0.04em]">{value}</div><div className="text-xs text-[var(--muted)]">{label}</div></div></CardContent></Card>
}

function KnowledgeBasesSkeleton() {
  return <div className="space-y-3 p-4">{Array.from({ length: 4 }).map((_, index) => <Skeleton className="h-14 w-full" key={index} />)}</div>
}

function TabButton({ active, children, onClick }: { active: boolean; children: ReactNode; onClick: () => void }) {
  return <button className={`rounded-[var(--radius)] border px-3 py-1.5 text-sm ${active ? 'border-[var(--accent)] bg-[var(--primary-soft)] text-[var(--foreground)]' : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--foreground)]'}`} onClick={onClick} type="button">{children}</button>
}

function Field({ children, label }: { children: ReactNode; label: string }) {
  return <label className="block"><span className="mb-2 block text-sm font-medium text-[var(--foreground)]">{label}</span>{children}</label>
}

function getKnowledgeBaseInitialState(knowledgeBase: KnowledgeBase | null): KnowledgeBaseFormState {
  if (!knowledgeBase) return defaultKnowledgeBaseFormState
  return { ...knowledgeBase, agents: knowledgeBase.agents.join(', '), tags: knowledgeBase.tags.join(', ') }
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3"><div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--muted)]">{label}</div><div className="mt-2 text-sm text-[var(--foreground)]">{value}</div></div>
}

function TagSection({ items, title }: { items: string[]; title: string }) {
  return <section><h3 className="mb-3 text-sm font-semibold">{title}</h3><div className="flex flex-wrap gap-2">{items.length > 0 ? items.map((item) => <Badge key={item}>{item}</Badge>) : <span className="text-sm text-[var(--muted)]">None</span>}</div></section>
}

function buildSummary(knowledgeBases: KnowledgeBase[]) {
  const total = knowledgeBases.length
  const chunks = knowledgeBases.reduce((sum, knowledgeBase) => sum + knowledgeBase.chunkCount, 0)
  const documents = knowledgeBases.reduce((sum, knowledgeBase) => sum + knowledgeBase.documentCount, 0)
  const agents = new Set(knowledgeBases.flatMap((knowledgeBase) => knowledgeBase.agents)).size
  return { agents, chunks, documents, total }
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value)
}

function splitList(value: string): string[] {
  return value.split(',').map((item) => item.trim()).filter(Boolean)
}
