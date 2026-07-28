import { Archive, Check, ChevronRight, LoaderCircle, PanelLeft, Plus, Search, Send, Square, Trash2, Wrench, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card, CardContent } from '../../components/ui/card'
import { Drawer } from '../../components/ui/drawer'
import { EmptyState } from '../../components/ui/empty-state'
import { Input } from '../../components/ui/input'
import { MarkdownContent } from '../../components/ui/markdown-content'
import { Select } from '../../components/ui/select'
import { Skeleton } from '../../components/ui/skeleton'
import { Textarea } from '../../components/ui/textarea'
import { getWorkspaceId } from '../../lib/api-client'
import { useAgents } from './ai-chat.api'
import type { Agent } from './ai-chat.schema'
import type { ChatMessage, Conversation, ConversationStatus } from './ai-chat.schema'
import { collectToolActivity, formatTurnDuration, groupChatTurns, type ChatTurn, type ToolActivity } from './ai-chat-view'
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
  const [chatListOpen, setChatListOpen] = useState(true)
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
  const chatTurns = groupChatTurns(messages)
  const updateConversation = useUpdateChatConversation()
  const deleteConversation = useDeleteChatConversation()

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
    setStreamingState({ assistantMessageId: null, model: null, sessionId: null, stopReason: null, text: '', tools: [], usage: null })
    setIsStreaming(true)

    try {
      await sendChatMessageStream(selectedConversation.id, content, abortController.signal, { onEvent: setStreamingState })
    } catch (error) {
      if (abortController.signal.aborted) {
        toast.info('Message stopped')
      } else {
        toast.error(error instanceof Error ? error.message : 'Could not send message')
      }
    } finally {
      // Always refetch: the user message (and any completed steps) persist
      // server-side even when the stream errors or is stopped. Only then drop
      // the streaming bubble, or the answer renders twice.
      await queryClient.invalidateQueries({ queryKey: ['ai-chat-messages', getWorkspaceId(), selectedConversation.id] })
      await queryClient.invalidateQueries({ queryKey: ['ai-chat'] })
      setStreamingState(null)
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
    <div className="flex h-[calc(100vh-4.5rem)] min-h-[34rem] flex-col overflow-hidden">
      <div className="mb-2 flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
        <div className="min-w-0">
          <div className="text-[10px] font-medium text-[var(--accent)]">Channels</div>
          <h1 className="truncate text-base font-semibold tracking-[-0.02em] text-[var(--foreground)]">AI Chat</h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button onClick={() => setChatListOpen((open) => !open)} size="sm" variant={chatListOpen ? 'secondary' : 'ghost'}><PanelLeft className="h-4 w-4" />Chats</Button>
          <Button onClick={() => setNewChatOpen(true)} size="sm" variant="primary"><Plus className="h-4 w-4" />New</Button>
        </div>
      </div>

      <Card className="min-h-0 flex-1 overflow-hidden">
        <CardContent className="flex h-full min-h-0 flex-col p-0">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
            <div>
              <h2 className="max-w-[52vw] truncate text-sm font-semibold">{selectedConversation?.title ?? 'Conversation'}</h2>
              <p className="mt-0.5 truncate text-xs text-[var(--muted)]">{selectedConversation ? `${agentName(agents, selectedConversation.agentId)} / ${selectedConversation.agentId}` : `${conversations.length} chats`}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {selectedConversation ? <Badge className={statusClassName[selectedConversation.status]}>{selectedConversation.status}</Badge> : null}
              <Button disabled={isStreaming || !selectedConversation} onClick={() => void handleRename()} size="sm" variant="ghost">Rename</Button>
              <Button disabled={isStreaming || !selectedConversation || selectedConversation.status === 'archived'} onClick={() => void handleArchive()} size="sm" variant="ghost"><Archive className="h-3.5 w-3.5" />Archive</Button>
              <Button disabled={isStreaming || !selectedConversation} onClick={() => void handleDelete()} size="sm" variant="ghost"><Trash2 className="h-3.5 w-3.5" />Delete</Button>
            </div>
          </div>

          {conversationsQuery.isLoading ? <ChatSkeleton /> : null}
          {conversationsQuery.isError ? <div className="p-4"><EmptyState description="The conversations request failed." title="Could not load conversations" /></div> : null}
          {conversations.length === 0 && !conversationsQuery.isLoading && !conversationsQuery.isError ? (
            <div className="p-4"><EmptyState action={<Button onClick={() => { setQuery(''); setStatus('active') }} variant="secondary">Clear filters</Button>} description="Create a chat or try another status/search query." title="No conversations found" /></div>
          ) : null}
          {conversations.length > 0 ? (
            <div className={`grid min-h-0 flex-1 ${chatListOpen ? 'lg:grid-cols-[260px_minmax(0,1fr)]' : 'lg:grid-cols-[minmax(0,1fr)]'}`}>
              {chatListOpen ? (
                <aside className="min-h-0 overflow-hidden border-r border-[var(--border)]">
                  <div className="grid gap-2 border-b border-[var(--border)] p-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                      <Input className="pl-8" onChange={(event) => setQuery(event.target.value)} placeholder="Search chats" value={query} />
                    </div>
                    <Select onChange={(event) => setStatus(event.target.value as StatusFilter)} value={status}>
                      {statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </Select>
                  </div>
                  <div className="h-full overflow-y-auto pb-20">
                    {conversations.map((conversation) => (
                      <button
                        className={`block w-full border-b border-[var(--border)] px-3 py-2 text-left hover:bg-[var(--primary-soft)] ${conversation.id === selectedConversation?.id ? 'bg-[var(--primary-soft)]' : ''}`}
                        key={conversation.id}
                        onClick={() => {
                          setSelectedConversationId(conversation.id)
                          setStreamingState(null)
                          if (!window.matchMedia('(min-width: 1024px)').matches) setChatListOpen(false)
                        }}
                        type="button"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="truncate text-sm font-medium text-[var(--foreground)]">{conversation.title}</div>
                          <span className={`h-2 w-2 rounded-full ${conversation.status === 'active' ? 'bg-[var(--success)]' : 'bg-[var(--muted)]'}`} />
                        </div>
                        <div className="mt-1 truncate text-[11px] text-[var(--muted)]">{agentName(agents, conversation.agentId)} / {formatConversationDate(new Date(conversation.updatedAt))}</div>
                      </button>
                    ))}
                  </div>
                </aside>
              ) : null}
              <section className="flex min-h-0 flex-col">
                {selectedConversation ? (
                  <>
                    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-[var(--background)] px-4 py-5 sm:px-6">
                      {messagesQuery.isLoading ? <ChatSkeleton /> : null}
                      {messagesQuery.isError ? <EmptyState description="The messages request failed." title="Could not load messages" /> : null}
                      {chatTurns.map((turn) => <MessageTurn key={turn.id} turn={turn} />)}
                      {streamingState ? <StreamingBubble state={streamingState} /> : null}
                      {messages.length === 0 && !messagesQuery.isLoading && !messagesQuery.isError && !streamingState ? <EmptyState description="Send the first user message to start the agent loop." title="No messages yet" /> : null}
                    </div>
                    <form className="border-t border-[var(--border)] p-3" onSubmit={handleSendMessage}>
                      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                        <Textarea className="min-h-12 py-2" disabled={selectedConversation.status === 'archived'} onChange={(event) => setDraftMessage(event.target.value)} placeholder="Send a message..." value={draftMessage} />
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

function ChatSkeleton() {
  return <div className="space-y-3 p-4">{Array.from({ length: 4 }).map((_, index) => <Skeleton className="h-14 w-full" key={index} />)}</div>
}

function MessageTurn({ turn }: { turn: ChatTurn }) {
  if (turn.role === 'user') return <UserMessage message={turn.messages[0]} />
  return <AssistantTurn messages={turn.messages} />
}

function UserMessage({ message }: { message: ChatMessage | undefined }) {
  if (!message) return null

  const textParts = message.contentJson.filter((part) => part.type === 'text')
  return (
    <div className="mx-auto flex w-full max-w-5xl justify-end">
      <div className="max-w-[85%] rounded-[calc(var(--radius)+5px)] border border-[var(--accent)]/20 bg-[var(--primary-soft)] px-3 py-2.5 text-[var(--foreground)] shadow-[0_1px_1px_rgb(0_0_0_/_2%)]">
        {textParts.map((part, index) => <MarkdownContent className="chat-copy" key={`${message.id}-${index}`} value={part.text} />)}
        <div className="mt-1.5 text-right text-[10px] text-[var(--muted-foreground)]">{new Date(message.createdAt).toLocaleTimeString()}</div>
      </div>
    </div>
  )
}

function AssistantTurn({ messages }: { messages: ChatMessage[] }) {
  const activity = collectToolActivity(messages)
  const textParts = messages.flatMap((message) => message.role === 'assistant' ? message.contentJson.filter((part) => part.type === 'text') : [])
  const lastMessage = messages.at(-1)
  const model = messages.findLast((message) => message.role === 'assistant' && message.model)?.model ?? null
  const inputTokens = messages.reduce((total, message) => total + (message.inputTokens ?? 0), 0)
  const outputTokens = messages.reduce((total, message) => total + (message.outputTokens ?? 0), 0)

  return (
    <article className="mx-auto w-full max-w-5xl py-1">
      {activity.length > 0 ? <ToolActivitySummary activity={activity} duration={formatTurnDuration(messages)} /> : null}
      <div className="space-y-3 text-[var(--foreground)]">
        {textParts.map((part, index) => <MarkdownContent className="chat-copy" key={`${messages[0]?.id ?? 'assistant'}-${index}`} value={part.text} />)}
      </div>
      <MessageMeta {...(lastMessage ? { createdAt: lastMessage.createdAt } : {})} inputTokens={inputTokens} model={model} outputTokens={outputTokens} />
    </article>
  )
}

function StreamingBubble({ state }: { state: StreamingChatState }) {
  return (
    <article aria-live="polite" className="mx-auto w-full max-w-5xl py-1">
      <LiveActivity state={state} />
      {state.text ? <MarkdownContent className="chat-copy text-[var(--foreground)]" value={state.text} /> : null}
      {state.text ? <MessageMeta inputTokens={state.usage?.inputTokens ?? 0} model={state.model} outputTokens={state.usage?.outputTokens ?? 0} streaming /> : null}
    </article>
  )
}

function LiveActivity({ state }: { state: StreamingChatState }) {
  if (state.tools.length === 0) {
    return (
      <div className="mb-2 flex w-fit items-center gap-2 rounded-full bg-[var(--subtle)] px-2.5 py-1 text-[11px] text-[var(--muted)]">
        <LoaderCircle className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
        Thinking
      </div>
    )
  }

  return (
    <div className="mb-3 w-fit max-w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--subtle)] px-2.5 py-2 text-[11px] text-[var(--muted)]">
      <div className="mb-1.5 flex items-center gap-2 font-medium text-[var(--foreground)]">
        {state.tools.some((tool) => tool.pending) ? <LoaderCircle className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" /> : <Check className="h-3.5 w-3.5 text-[var(--success)]" />}
        Working with tools
      </div>
      <div className="space-y-1">
        {state.tools.map((tool) => (
          <div className="flex items-center gap-2" key={tool.id}>
            {tool.pending ? <LoaderCircle className="h-3 w-3 animate-spin text-[var(--accent)]" /> : tool.isError ? <X className="h-3 w-3 text-[var(--danger)]" /> : <Check className="h-3 w-3 text-[var(--success)]" />}
            <span className="truncate">{tool.pending ? 'Running' : tool.isError ? 'Failed' : 'Used'} <span className="font-medium text-[var(--foreground)]">{tool.name}</span></span>
          </div>
        ))}
      </div>
    </div>
  )
}

function ToolActivitySummary({ activity, duration }: { activity: ToolActivity[]; duration: string }) {
  const hasErrors = activity.some((item) => item.isError)
  return (
    <details className="group mb-3 max-w-2xl">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:text-[var(--deep)] [&::-webkit-details-marker]:hidden">
        <span>Thought for {duration}</span>
        <ChevronRight className="h-3 w-3 transition-transform group-open:rotate-90" />
      </summary>
      <div className="relative ml-1 mt-2 space-y-0 pl-6">
        <div aria-hidden="true" className="absolute bottom-3 left-[9px] top-3 w-px bg-[var(--border)]" />
        {activity.map((item) => <ToolActivityRow item={item} key={item.id} />)}
        <div className="relative flex min-h-7 items-center text-[11px] text-[var(--muted)]">
          <span className={`absolute -left-[22px] z-10 flex h-3.5 w-3.5 items-center justify-center rounded-full border bg-[var(--background)] ${hasErrors ? 'border-[var(--danger)] text-[var(--danger)]' : 'border-[var(--success)] text-[var(--success)]'}`}>
            {hasErrors ? <X className="h-2.5 w-2.5" /> : <Check className="h-2.5 w-2.5" />}
          </span>
          {hasErrors ? 'Done with errors' : 'Done'}
        </div>
      </div>
    </details>
  )
}

function ToolActivityRow({ item }: { item: ToolActivity }) {
  return (
    <details className="group/tool relative max-w-2xl pb-1">
      <summary className="flex min-h-7 cursor-pointer list-none items-center gap-1.5 text-[11px] text-[var(--muted)] hover:text-[var(--foreground)] [&::-webkit-details-marker]:hidden">
        <span className={`absolute -left-[22px] z-10 flex h-3.5 w-3.5 items-center justify-center rounded-full border bg-[var(--background)] ${item.isError ? 'border-[var(--danger)] text-[var(--danger)]' : 'border-[var(--border-strong)] text-[var(--muted)]'}`}>
          {item.isError ? <X className="h-2.5 w-2.5" /> : <Wrench className="h-2.5 w-2.5" />}
        </span>
        <span>{item.isError ? 'Failed' : 'Used'}</span>
        <span className="font-medium text-[var(--foreground)]">{item.name}</span>
        <ChevronRight className="ml-auto h-3 w-3 transition-transform group-open/tool:rotate-90" />
      </summary>
      <div className="grid gap-3 pb-3 pt-1 sm:grid-cols-2 sm:gap-6">
        <ToolPayload label="Input" value={item.input} />
        <ToolPayload label={item.isError ? 'Error' : 'Result'} value={item.result} />
      </div>
    </details>
  )
}

function ToolPayload({ label, value }: { label: string; value: unknown }) {
  return (
    <div className="min-w-0">
      <div className="mb-1 text-[9px] font-medium uppercase tracking-[0.08em] text-[var(--muted-foreground)]">{label}</div>
      <pre className="max-h-44 overflow-auto whitespace-pre-wrap break-all font-mono text-[10px] leading-4 text-[var(--muted)]">{formatToolValue(value)}</pre>
    </div>
  )
}

function MessageMeta({ createdAt, inputTokens, model, outputTokens, streaming = false }: { createdAt?: string; inputTokens: number; model: string | null; outputTokens: number; streaming?: boolean }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--muted-foreground)]">
      <span>{streaming ? 'Responding' : formatModelName(model)}</span>
      {streaming ? <LoaderCircle className="h-2.5 w-2.5 animate-spin" /> : null}
      {inputTokens + outputTokens > 0 ? <><span>·</span><span>{inputTokens}+{outputTokens} tokens</span></> : null}
      {createdAt ? <><span>·</span><span>{new Date(createdAt).toLocaleTimeString()}</span></> : null}
    </div>
  )
}

function formatModelName(model: string | null): string {
  if (!model) return 'Assistant'
  return model.split('/').at(-1) ?? model
}

function formatToolValue(value: unknown): string {
  if (value === undefined || value === null) return 'No data'
  if (typeof value === 'string') return value
  return JSON.stringify(value, null, 2)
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

function agentName(agents: Agent[], agentId: string): string {
  return agents.find((agent) => agent.id === agentId)?.name ?? agentId
}

function formatConversationDate(date: Date): string {
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffMin = Math.floor(diffMs / 60000)
  const diffHr = Math.floor(diffMin / 60)
  const isSameDay = date.toDateString() === now.toDateString()

  if (diffMin < 1) return 'just now'
  if (diffMin < 60) return `${diffMin}m ago`
  if (isSameDay) return `${diffHr}h ago`
  if (diffHr < 24) return 'yesterday'
  return date.toLocaleDateString()
}
