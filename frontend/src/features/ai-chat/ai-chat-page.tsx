import { Archive, Bot, MessageSquareText, Plus, Search, Send, Square, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardHeader } from '../../components/ui/card'
import { Drawer } from '../../components/ui/drawer'
import { EmptyState } from '../../components/ui/empty-state'
import { Input } from '../../components/ui/input'
import { Select } from '../../components/ui/select'
import { Skeleton } from '../../components/ui/skeleton'
import { Textarea } from '../../components/ui/textarea'
import { getWorkspaceId } from '../../lib/api-client'
import { useAgents } from '../agents/agents.api'
import { PageHeader } from '../shared/page-header'
import type { Agent } from '../agents/agent.schema'
import type { ChatMessage, Conversation, ConversationStatus, MessagePart } from './ai-chat.schema'
import {
  sendChatMessageStream,
  useChatConversations,
  useChatMessages,
  useCreateChatConversation,
  useDeleteChatConversation,
  useUpdateChatConversation,
  type StreamingChatState,
} from './ai-chat.api'

type StatusFilter = ConversationStatus | 'all'

const statusOptions: Array<{ label: string; value: StatusFilter }> = [
  { label: 'All statuses', value: 'all' },
  { label: 'Active', value: 'active' },
  { label: 'Archived', value: 'archived' },
]

const statusClassName: Record<ConversationStatus, string> = {
  active: 'border-[var(--success)] text-[var(--success)]',
  archived: 'border-[var(--muted)] text-[var(--muted)]',
}

const EMPTY_CONVERSATIONS: Conversation[] = []
const EMPTY_MESSAGES: ChatMessage[] = []
const EMPTY_AGENTS: Agent[] = []

export function AiChatPage() {
  const queryClient = useQueryClient()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<StatusFilter>('active')
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null)
  const [newChatOpen, setNewChatOpen] = useState(false)
  const [draftMessage, setDraftMessage] = useState('')
  const [streamingState, setStreamingState] = useState<StreamingChatState | null>(null)
  const [isStreaming, setIsStreaming] = useState(false)
  const abortControllerRef = useRef<AbortController | null>(null)
  const conversationsQuery = useChatConversations({ query, status })
  const agentsQuery = useAgents({ query: '' })
  const conversations = conversationsQuery.data ?? EMPTY_CONVERSATIONS
  const agents = agentsQuery.data ?? EMPTY_AGENTS
  const selectedConversation = conversations.find((conversation) => conversation.id === selectedConversationId) ?? conversations[0] ?? null
  const messagesQuery = useChatMessages(selectedConversation?.id ?? null)
  const messages = messagesQuery.data ?? EMPTY_MESSAGES
  const updateConversation = useUpdateChatConversation()
  const deleteConversation = useDeleteChatConversation()
  const summary = useMemo(() => buildSummary(conversations), [conversations])

  useEffect(() => {
    if (!selectedConversationId && conversations[0]) setSelectedConversationId(conversations[0].id)
    if (selectedConversationId && conversations.length > 0 && !conversations.some((conversation) => conversation.id === selectedConversationId)) {
      setSelectedConversationId(conversations[0]?.id ?? null)
    }
  }, [conversations, selectedConversationId])

  const handleSendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedConversation || draftMessage.trim().length === 0 || isStreaming) return

    const content = draftMessage.trim()
    const abortController = new AbortController()
    abortControllerRef.current = abortController
    setDraftMessage('')
    setStreamingState({ assistantMessageId: null, model: null, stopReason: null, text: '', tools: [], usage: null })
    setIsStreaming(true)

    try {
      await sendChatMessageStream(selectedConversation.id, content, abortController.signal, { onEvent: setStreamingState })
      await queryClient.invalidateQueries({ queryKey: ['ai-chat-messages', getWorkspaceId(), selectedConversation.id] })
      await queryClient.invalidateQueries({ queryKey: ['ai-chat'] })
    } catch (error) {
      if (abortController.signal.aborted) {
        toast.info('Message stopped')
      } else {
        toast.error(error instanceof Error ? error.message : 'Could not send message')
      }
    } finally {
      setIsStreaming(false)
      abortControllerRef.current = null
    }
  }

  const handleStop = () => abortControllerRef.current?.abort()

  const handleRename = async () => {
    if (!selectedConversation) return
    const title = window.prompt('Conversation title', selectedConversation.title)?.trim()
    if (!title || title === selectedConversation.title) return
    try {
      await updateConversation.mutateAsync({ conversationId: selectedConversation.id, values: { title } })
      toast.success('Conversation renamed')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not rename conversation')
    }
  }

  const handleArchive = async () => {
    if (!selectedConversation) return
    try {
      await updateConversation.mutateAsync({ conversationId: selectedConversation.id, values: { status: 'archived' } })
      toast.success('Conversation archived')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not archive conversation')
    }
  }

  const handleDelete = async () => {
    if (!selectedConversation) return
    try {
      await deleteConversation.mutateAsync(selectedConversation.id)
      toast.success('Conversation deleted')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not delete conversation')
    }
  }

  return (
    <div>
      <PageHeader
        actions={<Button onClick={() => setNewChatOpen(true)} variant="primary"><Plus className="h-4 w-4" />New chat</Button>}
        description="Inspect persisted agent conversations, stream assistant turns and review tool activity."
        eyebrow="Channels"
        title="AI Chat"
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard icon={MessageSquareText} label="Conversations" tone="text-[var(--accent)]" value={String(summary.total)} />
        <SummaryCard icon={Bot} label="Active" tone="text-[var(--success)]" value={String(summary.active)} />
        <SummaryCard icon={Archive} label="Archived" tone="text-[var(--muted)]" value={String(summary.archived)} />
        <SummaryCard icon={Bot} label="Agents" tone="text-[var(--accent)]" value={String(new Set(conversations.map((conversation) => conversation.agentId)).size)} />
      </div>

      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-semibold">Conversation console</h2>
              <p className="text-sm text-[var(--muted)]">Streaming uses the documented SSE events and reloads persisted messages after each turn.</p>
            </div>
            <Badge>{conversations.length} visible</Badge>
          </div>
          <div className="grid gap-3 lg:grid-cols-[1fr_170px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
              <Input className="pl-9" onChange={(event) => setQuery(event.target.value)} placeholder="Search conversations or agent ids..." value={query} />
            </div>
            <Select onChange={(event) => setStatus(event.target.value as StatusFilter)} value={status}>
              {statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Select>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {conversationsQuery.isLoading ? <ChatSkeleton /> : null}
          {conversationsQuery.isError ? <div className="p-4"><EmptyState description="The conversations request failed." title="Could not load conversations" /></div> : null}
          {conversations.length === 0 && !conversationsQuery.isLoading && !conversationsQuery.isError ? (
            <div className="p-4"><EmptyState action={<Button onClick={() => { setQuery(''); setStatus('active') }} variant="secondary">Clear filters</Button>} description="Create a chat or try another status/search query." title="No conversations found" /></div>
          ) : null}
          {conversations.length > 0 ? (
            <div className="grid min-h-[620px] lg:grid-cols-[340px_minmax(0,1fr)]">
              <aside className="border-r border-[var(--border)]">
                {conversations.map((conversation) => (
                  <button
                    className={`block w-full border-b border-[var(--border)] p-4 text-left hover:bg-[var(--primary-soft)] ${conversation.id === selectedConversation?.id ? 'bg-[var(--primary-soft)]' : ''}`}
                    key={conversation.id}
                    onClick={() => { setSelectedConversationId(conversation.id); setStreamingState(null) }}
                    type="button"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="truncate font-medium text-[var(--foreground)]">{conversation.title}</div>
                      <Badge className={statusClassName[conversation.status]}>{conversation.status}</Badge>
                    </div>
                    <div className="mt-2 text-xs text-[var(--muted)]">{agentName(agents, conversation.agentId)} / {new Date(conversation.updatedAt).toLocaleString()}</div>
                  </button>
                ))}
              </aside>
              <section className="flex min-h-[620px] flex-col">
                {selectedConversation ? (
                  <>
                    <div className="flex flex-col justify-between gap-3 border-b border-[var(--border)] p-4 sm:flex-row sm:items-center">
                      <div>
                        <div className="font-semibold text-[var(--foreground)]">{selectedConversation.title}</div>
                        <div className="mt-1 text-xs text-[var(--muted)]">{agentName(agents, selectedConversation.agentId)} / {selectedConversation.agentId}</div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button disabled={isStreaming} onClick={() => void handleRename()} size="sm" variant="secondary">Rename</Button>
                        <Button disabled={isStreaming || selectedConversation.status === 'archived'} onClick={() => void handleArchive()} size="sm" variant="secondary"><Archive className="h-3.5 w-3.5" />Archive</Button>
                        <Button disabled={isStreaming} onClick={() => void handleDelete()} size="sm" variant="ghost"><Trash2 className="h-3.5 w-3.5" />Delete</Button>
                      </div>
                    </div>
                    <div className="flex-1 space-y-3 overflow-y-auto bg-[var(--background)] p-4">
                      {messagesQuery.isLoading ? <ChatSkeleton /> : null}
                      {messagesQuery.isError ? <EmptyState description="The messages request failed." title="Could not load messages" /> : null}
                      {messages.map((message) => <MessageBubble key={message.id} message={message} />)}
                      {streamingState ? <StreamingBubble state={streamingState} /> : null}
                      {messages.length === 0 && !messagesQuery.isLoading && !messagesQuery.isError && !streamingState ? <EmptyState description="Send the first user message to start the agent loop." title="No messages yet" /> : null}
                    </div>
                    <form className="border-t border-[var(--border)] p-4" onSubmit={handleSendMessage}>
                      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                        <Textarea disabled={selectedConversation.status === 'archived'} onChange={(event) => setDraftMessage(event.target.value)} placeholder="Send a message..." value={draftMessage} />
                        {isStreaming ? (
                          <Button onClick={handleStop} type="button" variant="secondary"><Square className="h-4 w-4" />Stop</Button>
                        ) : (
                          <Button disabled={selectedConversation.status === 'archived' || draftMessage.trim().length === 0} type="submit" variant="primary"><Send className="h-4 w-4" />Send</Button>
                        )}
                      </div>
                    </form>
                  </>
                ) : null}
              </section>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <NewChatDrawer agents={agents} onClose={() => setNewChatOpen(false)} onCreated={(conversation) => setSelectedConversationId(conversation.id)} open={newChatOpen} />
    </div>
  )
}

type SummaryCardProps = { icon: typeof MessageSquareText; label: string; tone: string; value: string }

function SummaryCard({ icon: Icon, label, tone, value }: SummaryCardProps) {
  return <Card className="pixel-surface"><CardContent className="flex items-center gap-3 p-3"><div className="flex h-9 w-9 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)]"><Icon className={`h-4 w-4 ${tone}`} /></div><div><div className="text-xl font-semibold tracking-[-0.04em]">{value}</div><div className="text-xs text-[var(--muted)]">{label}</div></div></CardContent></Card>
}

function ChatSkeleton() {
  return <div className="space-y-3 p-4">{Array.from({ length: 4 }).map((_, index) => <Skeleton className="h-14 w-full" key={index} />)}</div>
}

function MessageBubble({ message }: { message: ChatMessage }) {
  const isUser = message.role === 'user'
  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[82%] space-y-3 rounded-[var(--radius)] border p-3 text-sm leading-6 ${isUser ? 'border-[var(--accent)] bg-[var(--primary-soft)] text-[var(--foreground)]' : 'border-[var(--border)] bg-[var(--card)] text-[var(--foreground)]'}`}>
        {message.contentJson.map((part, index) => <MessagePartView key={`${message.id}-${index}`} part={part} />)}
        <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--muted-foreground)]">
          {message.role} / {message.model ?? 'no model'} / {message.inputTokens ?? 0}+{message.outputTokens ?? 0} tokens / {new Date(message.createdAt).toLocaleTimeString()}
        </div>
      </div>
    </div>
  )
}

function MessagePartView({ part }: { part: MessagePart }) {
  if (part.type === 'text') return <div className="whitespace-pre-wrap">{part.text}</div>
  if (part.type === 'tool_use') {
    return <ToolDetails title={`Tool use: ${part.name}`} value={part.input} />
  }
  return <ToolDetails title={`Tool result: ${part.toolUseId}${part.isError ? ' (error)' : ''}`} value={part.content} />
}

function StreamingBubble({ state }: { state: StreamingChatState }) {
  return (
    <div className="flex justify-start">
      <div className="max-w-[82%] space-y-3 rounded-[var(--radius)] border border-[var(--accent)] bg-[var(--card)] p-3 text-sm leading-6 text-[var(--foreground)]">
        <div className="whitespace-pre-wrap">{state.text || 'Thinking...'}</div>
        {state.tools.map((tool) => <ToolDetails key={tool.id} title={`${tool.pending ? 'Calling' : 'Tool'}: ${tool.name}`} value={{ input: tool.input, result: tool.content, pending: tool.pending }} />)}
        <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--muted-foreground)]">
          streaming / {state.model ?? 'model pending'} / {state.usage ? `${state.usage.inputTokens ?? 0}+${state.usage.outputTokens ?? 0} tokens / $${(state.usage.costUsd ?? 0).toFixed(4)}` : 'usage pending'}
        </div>
      </div>
    </div>
  )
}

function ToolDetails({ title, value }: { title: string; value: unknown }) {
  return (
    <details className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-2">
      <summary className="cursor-pointer text-xs font-medium text-[var(--muted)]">{title}</summary>
      <pre className="mt-2 max-h-72 overflow-auto text-xs text-[var(--foreground)]">{JSON.stringify(value, null, 2)}</pre>
    </details>
  )
}

type NewChatState = {
  agentId: string
  title: string
}

function NewChatDrawer({ agents, onClose, onCreated, open }: { agents: Agent[]; onClose: () => void; onCreated: (conversation: Conversation) => void; open: boolean }) {
  const [formState, setFormState] = useState<NewChatState>({ agentId: '', title: '' })
  const createConversation = useCreateChatConversation()

  useEffect(() => {
    if (open) setFormState({ agentId: agents[0]?.id ?? '', title: '' })
  }, [agents, open])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    try {
      const conversation = await createConversation.mutateAsync({ agentId: formState.agentId, ...(formState.title.trim() ? { title: formState.title.trim() } : {}) })
      onCreated(conversation)
      toast.success('Chat created')
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not create chat')
    }
  }

  return (
    <Drawer onClose={onClose} open={open} title="New chat">
      <form className="space-y-4" onSubmit={handleSubmit}>
        <Field label="Title"><Input onChange={(event) => setFormState({ ...formState, title: event.target.value })} placeholder="Optional" value={formState.title} /></Field>
        <Field label="Agent">
          <Select required onChange={(event) => setFormState({ ...formState, agentId: event.target.value })} value={formState.agentId}>
            <option value="" disabled>Select an agent</option>
            {agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
          </Select>
        </Field>
        <div className="flex gap-2 border-t border-[var(--border)] pt-5"><Button disabled={createConversation.isPending || formState.agentId.length === 0} type="submit" variant="primary">{createConversation.isPending ? 'Creating...' : 'Create chat'}</Button><Button disabled={createConversation.isPending} onClick={onClose} type="button" variant="secondary">Cancel</Button></div>
      </form>
    </Drawer>
  )
}

function Field({ children, label }: { children: ReactNode; label: string }) {
  return <label className="block"><span className="mb-2 block text-sm font-medium text-[var(--foreground)]">{label}</span>{children}</label>
}

function buildSummary(conversations: Conversation[]) {
  const total = conversations.length
  const active = conversations.filter((conversation) => conversation.status === 'active').length
  const archived = conversations.filter((conversation) => conversation.status === 'archived').length
  return { active, archived, total }
}

function agentName(agents: Agent[], agentId: string): string {
  return agents.find((agent) => agent.id === agentId)?.name ?? agentId
}
