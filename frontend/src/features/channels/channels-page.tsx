import { Bot, Cable, Inbox, Plus, Search, Zap } from 'lucide-react'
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
import type { Channel, ChannelFormValues, ChannelProvider, ChannelStatus } from './channel.schema'
import { useChannels, useCreateChannel, useUpdateChannel } from './channels.api'

type StatusFilter = ChannelStatus | 'all'
type ProviderFilter = ChannelProvider | 'all'

const statusOptions: Array<{ label: string; value: StatusFilter }> = [
  { label: 'All statuses', value: 'all' },
  { label: 'Connected', value: 'connected' },
  { label: 'Degraded', value: 'degraded' },
  { label: 'Disabled', value: 'disabled' },
  { label: 'Draft', value: 'draft' },
]

const providerOptions: Array<{ label: string; value: ProviderFilter }> = [
  { label: 'All providers', value: 'all' },
  { label: 'Intercom', value: 'intercom' },
  { label: 'WhatsApp', value: 'whatsapp' },
  { label: 'Webchat', value: 'webchat' },
  { label: 'Slack', value: 'slack' },
  { label: 'API', value: 'api' },
]

const statusClassName: Record<ChannelStatus, string> = {
  connected: 'border-[var(--success)] text-[var(--success)]',
  degraded: 'border-[var(--warning)] text-[var(--warning)]',
  disabled: 'border-[var(--danger)] text-[var(--danger)]',
  draft: 'border-[var(--muted)] text-[var(--muted)]',
}

const EMPTY_CHANNELS: Channel[] = []

export function ChannelsPage() {
  const [provider, setProvider] = useState<ProviderFilter>('all')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null)
  const [editingChannel, setEditingChannel] = useState<Channel | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const channelsQuery = useChannels({ provider, query, status })
  const channels = channelsQuery.data ?? EMPTY_CHANNELS
  const selectedChannel = channels.find((channel) => channel.id === selectedChannelId) ?? null
  const summary = useMemo(() => buildSummary(channels), [channels])

  return (
    <div>
      <PageHeader
        actions={<Button onClick={() => { setEditingChannel(null); setFormOpen(true) }} variant="primary"><Plus className="h-4 w-4" />New channel</Button>}
        description="Route channel events into the right workspace agent with clear webhook, inbox and ownership boundaries."
        eyebrow="Channels"
        title="Channels"
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard icon={Cable} label="Channels" tone="text-[var(--accent)]" value={String(summary.total)} />
        <SummaryCard icon={Zap} label="Connected" tone="text-[var(--success)]" value={String(summary.connected)} />
        <SummaryCard icon={Inbox} label="Events 24h" tone="text-[var(--warning)]" value={formatNumber(summary.events)} />
        <SummaryCard icon={Bot} label="Agents" tone="text-[var(--accent)]" value={String(summary.agents)} />
      </div>

      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-semibold">Workspace channels</h2>
              <p className="text-sm text-[var(--muted)]">Connect external inboxes to runtime agents and monitor webhook flow.</p>
            </div>
            <Badge>{channels.length} visible</Badge>
          </div>
          <div className="grid gap-3 lg:grid-cols-[1fr_170px_170px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
              <Input className="pl-9" onChange={(event) => setQuery(event.target.value)} placeholder="Search channels, inboxes, agents..." value={query} />
            </div>
            <Select onChange={(event) => setProvider(event.target.value as ProviderFilter)} value={provider}>
              {providerOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Select>
            <Select onChange={(event) => setStatus(event.target.value as StatusFilter)} value={status}>
              {statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Select>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {channelsQuery.isLoading ? <ChannelsSkeleton /> : null}
          {channelsQuery.isError ? <div className="p-4"><EmptyState description="The channels request failed." title="Could not load channels" /></div> : null}
          {channels.length === 0 && !channelsQuery.isLoading && !channelsQuery.isError ? (
            <div className="p-4">
              <EmptyState
                action={<Button onClick={() => { setProvider('all'); setQuery(''); setStatus('all') }} variant="secondary">Clear filters</Button>}
                description="Try another provider, status or search query."
                title="No channels found"
              />
            </div>
          ) : null}
          {channels.length > 0 ? (
            <div className="overflow-x-auto">
              <Table className="min-w-[920px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Channel</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Provider</TableHead>
                    <TableHead>Agent</TableHead>
                    <TableHead>Inbox</TableHead>
                    <TableHead>Events 24h</TableHead>
                    <TableHead>Last event</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {channels.map((channel) => (
                    <TableRow className="cursor-pointer hover:bg-[var(--primary-soft)]" key={channel.id} onClick={() => setSelectedChannelId(channel.id)}>
                      <TableCell>
                        <div className="font-medium text-[var(--foreground)]">{channel.name}</div>
                        <div className="mt-1 max-w-[28rem] truncate text-xs text-[var(--muted)]">{channel.description}</div>
                      </TableCell>
                      <TableCell><Badge className={statusClassName[channel.status]}>{channel.status}</Badge></TableCell>
                      <TableCell className="text-[var(--muted)]">{channel.provider}</TableCell>
                      <TableCell className="text-[var(--muted)]">{channel.agent}</TableCell>
                      <TableCell className="text-[var(--muted)]">{channel.inbox}</TableCell>
                      <TableCell className="text-[var(--muted)]">{formatNumber(channel.eventCount24h)}</TableCell>
                      <TableCell className="text-[var(--muted)]">{new Date(channel.lastEventAt).toLocaleString()}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <ChannelDrawer channel={selectedChannel} onClose={() => setSelectedChannelId(null)} onEdit={(channel) => { setSelectedChannelId(null); setEditingChannel(channel); setFormOpen(true) }} />
      <ChannelFormDrawer channel={editingChannel} onClose={() => { setEditingChannel(null); setFormOpen(false) }} open={formOpen} />
    </div>
  )
}

type SummaryCardProps = { icon: typeof Cable; label: string; tone: string; value: string }

function SummaryCard({ icon: Icon, label, tone, value }: SummaryCardProps) {
  return <Card className="pixel-surface"><CardContent className="flex items-center gap-3 p-3"><div className="flex h-9 w-9 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)]"><Icon className={`h-4 w-4 ${tone}`} /></div><div><div className="text-xl font-semibold tracking-[-0.04em]">{value}</div><div className="text-xs text-[var(--muted)]">{label}</div></div></CardContent></Card>
}

function ChannelsSkeleton() {
  return <div className="space-y-3 p-4">{Array.from({ length: 4 }).map((_, index) => <Skeleton className="h-14 w-full" key={index} />)}</div>
}

function ChannelDrawer({ channel, onClose, onEdit }: { channel: Channel | null; onClose: () => void; onEdit: (channel: Channel) => void }) {
  return (
    <Drawer onClose={onClose} open={channel !== null} title={channel?.name ?? 'Channel'}>
      {channel ? (
        <div className="space-y-6">
          <div><div className="flex flex-wrap gap-2"><Badge className={statusClassName[channel.status]}>{channel.status}</Badge><Badge>{channel.provider}</Badge></div><p className="mt-4 text-sm leading-6 text-[var(--muted)]">{channel.description}</p></div>
          <div className="grid gap-3 sm:grid-cols-2"><DetailItem label="Owner" value={channel.owner} /><DetailItem label="Agent" value={channel.agent} /><DetailItem label="Inbox" value={channel.inbox} /><DetailItem label="Events 24h" value={formatNumber(channel.eventCount24h)} /></div>
          <DetailBlock title="Webhook URL" value={channel.webhookUrl} />
          <TagSection items={channel.tags} title="Tags" />
          <div className="flex gap-2 border-t border-[var(--border)] pt-5"><Button onClick={() => onEdit(channel)} variant="primary">Edit channel</Button><Button onClick={() => toast.success(`Webhook verification sent for ${channel.name}`)} variant="secondary">Verify webhook</Button></div>
        </div>
      ) : null}
    </Drawer>
  )
}

type ChannelFormState = Omit<ChannelFormValues, 'tags'> & { tags: string }

const defaultChannelFormState: ChannelFormState = {
  agent: 'Support Core',
  description: '',
  eventCount24h: 0,
  inbox: '',
  name: '',
  owner: '',
  provider: 'intercom',
  status: 'draft',
  tags: '',
  webhookUrl: 'https://',
}

function ChannelFormDrawer({ channel, onClose, open }: { channel: Channel | null; onClose: () => void; open: boolean }) {
  const [formState, setFormState] = useState<ChannelFormState>(() => getChannelInitialState(channel))
  const createChannel = useCreateChannel()
  const updateChannel = useUpdateChannel()
  const isSubmitting = createChannel.isPending || updateChannel.isPending

  useEffect(() => { if (open) setFormState(getChannelInitialState(channel)) }, [channel, open])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values: ChannelFormValues = { ...formState, tags: splitList(formState.tags) }
    try {
      if (channel) {
        await updateChannel.mutateAsync({ channelId: channel.id, values })
        toast.success('Channel updated')
      } else {
        await createChannel.mutateAsync(values)
        toast.success('Channel created')
      }
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save channel')
    }
  }

  return (
    <Drawer onClose={onClose} open={open} title={channel ? 'Edit channel' : 'New channel'}>
      <form className="space-y-4" onSubmit={handleSubmit}>
        <Field label="Name"><Input required onChange={(event) => setFormState({ ...formState, name: event.target.value })} value={formState.name} /></Field>
        <Field label="Description"><Textarea required onChange={(event) => setFormState({ ...formState, description: event.target.value })} value={formState.description} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Owner"><Input required onChange={(event) => setFormState({ ...formState, owner: event.target.value })} value={formState.owner} /></Field>
          <Field label="Agent"><Input required onChange={(event) => setFormState({ ...formState, agent: event.target.value })} value={formState.agent} /></Field>
          <Field label="Inbox"><Input required onChange={(event) => setFormState({ ...formState, inbox: event.target.value })} value={formState.inbox} /></Field>
          <Field label="Events 24h"><Input min="0" onChange={(event) => setFormState({ ...formState, eventCount24h: Number(event.target.value) })} type="number" value={formState.eventCount24h} /></Field>
          <Field label="Provider"><Select onChange={(event) => setFormState({ ...formState, provider: event.target.value as ChannelProvider })} value={formState.provider}><option value="intercom">Intercom</option><option value="whatsapp">WhatsApp</option><option value="webchat">Webchat</option><option value="slack">Slack</option><option value="api">API</option></Select></Field>
          <Field label="Status"><Select onChange={(event) => setFormState({ ...formState, status: event.target.value as ChannelStatus })} value={formState.status}><option value="connected">Connected</option><option value="degraded">Degraded</option><option value="disabled">Disabled</option><option value="draft">Draft</option></Select></Field>
        </div>
        <Field label="Webhook URL"><Input required onChange={(event) => setFormState({ ...formState, webhookUrl: event.target.value })} value={formState.webhookUrl} /></Field>
        <Field label="Tags"><Input onChange={(event) => setFormState({ ...formState, tags: event.target.value })} value={formState.tags} /></Field>
        <div className="flex gap-2 border-t border-[var(--border)] pt-5"><Button disabled={isSubmitting} type="submit" variant="primary">{isSubmitting ? 'Saving...' : channel ? 'Save changes' : 'Create channel'}</Button><Button disabled={isSubmitting} onClick={onClose} type="button" variant="secondary">Cancel</Button></div>
      </form>
    </Drawer>
  )
}

function Field({ children, label }: { children: ReactNode; label: string }) {
  return <label className="block"><span className="mb-2 block text-sm font-medium text-[var(--foreground)]">{label}</span>{children}</label>
}

function getChannelInitialState(channel: Channel | null): ChannelFormState {
  if (!channel) return defaultChannelFormState
  return { ...channel, tags: channel.tags.join(', ') }
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3"><div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--muted)]">{label}</div><div className="mt-2 text-sm text-[var(--foreground)]">{value}</div></div>
}

function DetailBlock({ title, value }: { title: string; value: string }) {
  return <section><h3 className="mb-2 text-sm font-semibold">{title}</h3><div className="break-all rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 font-mono text-sm text-[var(--muted)]">{value}</div></section>
}

function TagSection({ items, title }: { items: string[]; title: string }) {
  return <section><h3 className="mb-3 text-sm font-semibold">{title}</h3><div className="flex flex-wrap gap-2">{items.length > 0 ? items.map((item) => <Badge key={item}>{item}</Badge>) : <span className="text-sm text-[var(--muted)]">None</span>}</div></section>
}

function buildSummary(channels: Channel[]) {
  const total = channels.length
  const connected = channels.filter((channel) => channel.status === 'connected').length
  const events = channels.reduce((sum, channel) => sum + channel.eventCount24h, 0)
  const agents = new Set(channels.map((channel) => channel.agent)).size
  return { agents, connected, events, total }
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value)
}

function splitList(value: string): string[] {
  return value.split(',').map((item) => item.trim()).filter(Boolean)
}
