import { Bot, CheckCircle2, MessageSquareText, Plus, Search, Send, ShieldAlert } from 'lucide-react'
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
import { Textarea } from '../../components/ui/textarea'
import { PageHeader } from '../shared/page-header'
import type { ChatChannel, ChatConversation, ChatStatus } from './ai-chat.schema'
import { useChatConversations, useCreateChatConversation, useSendChatMessage, useUpdateChatStatus } from './ai-chat.api'

type StatusFilter = ChatStatus | 'all'
type ChannelFilter = ChatChannel | 'all'

const statusOptions: Array<{ label: string; value: StatusFilter }> = [
  { label: 'All statuses', value: 'all' },
  { label: 'Open', value: 'open' },
  { label: 'Resolved', value: 'resolved' },
  { label: 'Escalated', value: 'escalated' },
]

const channelOptions: Array<{ label: string; value: ChannelFilter }> = [
  { label: 'All channels', value: 'all' },
  { label: 'Intercom', value: 'intercom' },
  { label: 'Webchat', value: 'webchat' },
  { label: 'Slack', value: 'slack' },
  { label: 'API', value: 'api' },
]

const statusClassName: Record<ChatStatus, string> = {
  escalated: 'border-[var(--warning)] text-[var(--warning)]',
  open: 'border-[var(--success)] text-[var(--success)]',
  resolved: 'border-[var(--muted)] text-[var(--muted)]',
}

const EMPTY_CONVERSATIONS: ChatConversation[] = []

export function AiChatPage() {
  const [channel, setChannel] = useState<ChannelFilter>('all')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null)
  const [newChatOpen, setNewChatOpen] = useState(false)
  const [draftMessage, setDraftMessage] = useState('')
  const conversationsQuery = useChatConversations({ channel, query, status })
  const conversations = conversationsQuery.data ?? EMPTY_CONVERSATIONS
  const selectedConversation = conversations.find((conversation) => conversation.id === selectedConversationId) ?? conversations[0] ?? null
  const sendMessage = useSendChatMessage()
  const updateStatus = useUpdateChatStatus()
  const summary = useMemo(() => buildSummary(conversations), [conversations])

  useEffect(() => {
    if (!selectedConversationId && conversations[0]) {
      setSelectedConversationId(conversations[0].id)
    }
  }, [conversations, selectedConversationId])

  const handleSendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (!selectedConversation || draftMessage.trim().length === 0) {
      return
    }

    try {
      await sendMessage.mutateAsync({ content: draftMessage.trim(), conversationId: selectedConversation.id })
      setDraftMessage('')
      toast.success('Message sent')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not send message')
    }
  }

  const handleUpdateStatus = async (nextStatus: ChatStatus) => {
    if (!selectedConversation) return

    try {
      await updateStatus.mutateAsync({ conversationId: selectedConversation.id, status: nextStatus })
      toast.success(`Conversation marked ${nextStatus}`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update conversation')
    }
  }

  return (
    <div>
      <PageHeader
        actions={<Button onClick={() => setNewChatOpen(true)} variant="primary"><Plus className="h-4 w-4" />New chat</Button>}
        description="Inspect live agent conversations, test responses and move conversations through resolution states."
        eyebrow="Channels"
        title="AI Chat"
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard icon={MessageSquareText} label="Conversations" tone="text-[var(--accent)]" value={String(summary.total)} />
        <SummaryCard icon={Bot} label="Open" tone="text-[var(--success)]" value={String(summary.open)} />
        <SummaryCard icon={ShieldAlert} label="Escalated" tone="text-[var(--warning)]" value={String(summary.escalated)} />
        <SummaryCard icon={CheckCircle2} label="Cost" tone="text-[var(--accent)]" value={`$${summary.cost.toFixed(2)}`} />
      </div>

      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-semibold">Conversation console</h2>
              <p className="text-sm text-[var(--muted)]">Use this as a lightweight runtime inspector before wiring the real conversation API.</p>
            </div>
            <Badge>{conversations.length} visible</Badge>
          </div>
          <div className="grid gap-3 lg:grid-cols-[1fr_170px_170px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
              <Input className="pl-9" onChange={(event) => setQuery(event.target.value)} placeholder="Search conversations, contacts, messages..." value={query} />
            </div>
            <Select onChange={(event) => setChannel(event.target.value as ChannelFilter)} value={channel}>
              {channelOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Select>
            <Select onChange={(event) => setStatus(event.target.value as StatusFilter)} value={status}>
              {statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Select>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {conversationsQuery.isLoading ? <ChatSkeleton /> : null}
          {conversationsQuery.isError ? <div className="p-4"><EmptyState description="The AI chat request failed." title="Could not load conversations" /></div> : null}
          {conversations.length === 0 && !conversationsQuery.isLoading && !conversationsQuery.isError ? (
            <div className="p-4"><EmptyState action={<Button onClick={() => { setChannel('all'); setQuery(''); setStatus('all') }} variant="secondary">Clear filters</Button>} description="Try another channel, status or search query." title="No conversations found" /></div>
          ) : null}
          {conversations.length > 0 ? (
            <div className="grid min-h-[560px] lg:grid-cols-[340px_minmax(0,1fr)]">
              <aside className="border-r border-[var(--border)]">
                {conversations.map((conversation) => (
                  <button
                    className={`block w-full border-b border-[var(--border)] p-4 text-left hover:bg-[var(--primary-soft)] ${conversation.id === selectedConversation?.id ? 'bg-[var(--primary-soft)]' : ''}`}
                    key={conversation.id}
                    onClick={() => setSelectedConversationId(conversation.id)}
                    type="button"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="truncate font-medium text-[var(--foreground)]">{conversation.title}</div>
                      <Badge className={statusClassName[conversation.status]}>{conversation.status}</Badge>
                    </div>
                    <div className="mt-2 text-xs text-[var(--muted)]">{conversation.contact} / {conversation.channel}</div>
                    <div className="mt-2 line-clamp-2 text-xs leading-5 text-[var(--muted)]">
                      {conversation.messages.at(-1)?.content ?? 'No messages'}
                    </div>
                  </button>
                ))}
              </aside>
              <section className="flex min-h-[560px] flex-col">
                {selectedConversation ? (
                  <>
                    <div className="flex flex-col justify-between gap-3 border-b border-[var(--border)] p-4 sm:flex-row sm:items-center">
                      <div>
                        <div className="font-semibold text-[var(--foreground)]">{selectedConversation.title}</div>
                        <div className="mt-1 text-xs text-[var(--muted)]">
                          {selectedConversation.agent} / {selectedConversation.contact} / {selectedConversation.latencyMs}ms / ${selectedConversation.costUsd.toFixed(2)}
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <Button disabled={selectedConversation.status === 'resolved'} onClick={() => void handleUpdateStatus('resolved')} size="sm" variant="secondary">Resolve</Button>
                        <Button disabled={selectedConversation.status === 'escalated'} onClick={() => void handleUpdateStatus('escalated')} size="sm" variant="secondary">Escalate</Button>
                      </div>
                    </div>
                    <div className="flex-1 space-y-3 overflow-y-auto bg-[var(--background)] p-4">
                      {selectedConversation.messages.map((message) => <MessageBubble key={message.id} message={message} />)}
                    </div>
                    <form className="border-t border-[var(--border)] p-4" onSubmit={handleSendMessage}>
                      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                        <Textarea onChange={(event) => setDraftMessage(event.target.value)} placeholder="Send a test message..." value={draftMessage} />
                        <Button disabled={sendMessage.isPending || draftMessage.trim().length === 0} type="submit" variant="primary"><Send className="h-4 w-4" />Send</Button>
                      </div>
                    </form>
                  </>
                ) : null}
              </section>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <NewChatDrawer onClose={() => setNewChatOpen(false)} open={newChatOpen} />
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

function MessageBubble({ message }: { message: ChatConversation['messages'][number] }) {
  const isAssistant = message.role === 'assistant'
  return (
    <div className={`flex ${isAssistant ? 'justify-start' : 'justify-end'}`}>
      <div className={`max-w-[78%] rounded-[var(--radius)] border p-3 text-sm leading-6 ${isAssistant ? 'border-[var(--border)] bg-[var(--card)] text-[var(--muted)]' : 'border-[var(--accent)] bg-[var(--primary-soft)] text-[var(--foreground)]'}`}>
        <div>{message.content}</div>
        <div className="mt-2 font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--muted-foreground)]">{message.role} / {new Date(message.timestamp).toLocaleTimeString()}</div>
      </div>
    </div>
  )
}

type NewChatState = {
  agent: string
  channel: ChatChannel
  contact: string
  message: string
  title: string
}

const defaultNewChatState: NewChatState = {
  agent: 'Support Core',
  channel: 'intercom',
  contact: '',
  message: '',
  title: '',
}

function NewChatDrawer({ onClose, open }: { onClose: () => void; open: boolean }) {
  const [formState, setFormState] = useState<NewChatState>(defaultNewChatState)
  const createConversation = useCreateChatConversation()

  useEffect(() => {
    if (open) setFormState(defaultNewChatState)
  }, [open])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    try {
      await createConversation.mutateAsync(formState)
      toast.success('Chat created')
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not create chat')
    }
  }

  return (
    <Drawer onClose={onClose} open={open} title="New chat">
      <form className="space-y-4" onSubmit={handleSubmit}>
        <Field label="Title"><Input required onChange={(event) => setFormState({ ...formState, title: event.target.value })} value={formState.title} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Contact"><Input required onChange={(event) => setFormState({ ...formState, contact: event.target.value })} value={formState.contact} /></Field>
          <Field label="Agent"><Input required onChange={(event) => setFormState({ ...formState, agent: event.target.value })} value={formState.agent} /></Field>
          <Field label="Channel"><Select onChange={(event) => setFormState({ ...formState, channel: event.target.value as ChatChannel })} value={formState.channel}><option value="intercom">Intercom</option><option value="webchat">Webchat</option><option value="slack">Slack</option><option value="api">API</option></Select></Field>
        </div>
        <Field label="Initial message"><Textarea required onChange={(event) => setFormState({ ...formState, message: event.target.value })} value={formState.message} /></Field>
        <div className="flex gap-2 border-t border-[var(--border)] pt-5"><Button disabled={createConversation.isPending} type="submit" variant="primary">{createConversation.isPending ? 'Creating...' : 'Create chat'}</Button><Button disabled={createConversation.isPending} onClick={onClose} type="button" variant="secondary">Cancel</Button></div>
      </form>
    </Drawer>
  )
}

function Field({ children, label }: { children: ReactNode; label: string }) {
  return <label className="block"><span className="mb-2 block text-sm font-medium text-[var(--foreground)]">{label}</span>{children}</label>
}

function buildSummary(conversations: ChatConversation[]) {
  const total = conversations.length
  const open = conversations.filter((conversation) => conversation.status === 'open').length
  const escalated = conversations.filter((conversation) => conversation.status === 'escalated').length
  const cost = conversations.reduce((sum, conversation) => sum + conversation.costUsd, 0)
  return { cost, escalated, open, total }
}
