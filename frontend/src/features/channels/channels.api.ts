import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { ChannelFormSchema, ChannelSchema, type Channel, type ChannelFormValues, type ChannelProvider, type ChannelStatus } from './channel.schema'

let mockChannels: Channel[] = [
  {
    agent: 'Support Core',
    description: 'Primary Intercom inbox for authenticated customer support conversations.',
    eventCount24h: 8420,
    id: 'channel-intercom-support',
    inbox: 'Customer Support',
    lastEventAt: '2026-07-08T13:55:00Z',
    name: 'Intercom Support',
    owner: 'CX Ops',
    provider: 'intercom',
    status: 'connected',
    tags: ['support', 'production'],
    webhookUrl: 'https://agent.eigencore.dev/agent/intercom/webhook',
  },
  {
    agent: 'Risk Triage',
    description: 'Internal Slack intake for risk analyst questions and case lookups.',
    eventCount24h: 126,
    id: 'channel-slack-risk',
    inbox: '#risk-ai-triage',
    lastEventAt: '2026-07-08T12:15:00Z',
    name: 'Slack Risk Triage',
    owner: 'Risk',
    provider: 'slack',
    status: 'connected',
    tags: ['risk', 'internal'],
    webhookUrl: 'https://agent.eigencore.dev/agent/slack/events',
  },
  {
    agent: 'Support Core',
    description: 'Embedded website chat for unauthenticated pre-support questions.',
    eventCount24h: 0,
    id: 'channel-webchat-beta',
    inbox: 'Marketing site',
    lastEventAt: '2026-07-06T16:20:00Z',
    name: 'Webchat Beta',
    owner: 'Growth',
    provider: 'webchat',
    status: 'draft',
    tags: ['web', 'beta'],
    webhookUrl: 'https://agent.eigencore.dev/agent/webchat/events',
  },
  {
    agent: 'Support Core',
    description: 'WhatsApp sandbox for support pilot. Webhook verification is currently unstable.',
    eventCount24h: 48,
    id: 'channel-whatsapp-pilot',
    inbox: 'WhatsApp Pilot',
    lastEventAt: '2026-07-08T10:05:00Z',
    name: 'WhatsApp Pilot',
    owner: 'CX Ops',
    provider: 'whatsapp',
    status: 'degraded',
    tags: ['support', 'pilot'],
    webhookUrl: 'https://agent.eigencore.dev/agent/whatsapp/webhook',
  },
]

const ChannelsResponseSchema = z.array(ChannelSchema)

type ChannelFilters = {
  provider: ChannelProvider | 'all'
  query: string
  status: ChannelStatus | 'all'
}

async function createChannel(values: ChannelFormValues): Promise<Channel> {
  await new Promise((resolve) => setTimeout(resolve, 160))
  const parsedValues = ChannelFormSchema.parse(values)
  const channel = ChannelSchema.parse({
    ...parsedValues,
    id: `channel-${parsedValues.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now()}`,
    lastEventAt: new Date().toISOString(),
  })
  mockChannels = [channel, ...mockChannels]
  return channel
}

async function updateChannel(channelId: string, values: ChannelFormValues): Promise<Channel> {
  await new Promise((resolve) => setTimeout(resolve, 160))
  const parsedValues = ChannelFormSchema.parse(values)
  const existingChannel = mockChannels.find((channel) => channel.id === channelId)

  if (!existingChannel) throw new Error('Channel not found')

  const updatedChannel = ChannelSchema.parse({ ...existingChannel, ...parsedValues })
  mockChannels = mockChannels.map((channel) => (channel.id === channelId ? updatedChannel : channel))
  return updatedChannel
}

async function fetchChannels(filters: ChannelFilters): Promise<Channel[]> {
  await new Promise((resolve) => setTimeout(resolve, 100))

  const normalizedQuery = filters.query.trim().toLowerCase()
  const filteredChannels = mockChannels.filter((channel) => {
    const matchesProvider = filters.provider === 'all' || channel.provider === filters.provider
    const matchesStatus = filters.status === 'all' || channel.status === filters.status
    const matchesQuery =
      normalizedQuery.length === 0 ||
      [channel.name, channel.description, channel.owner, channel.agent, channel.inbox, channel.provider, ...channel.tags].some((value) =>
        value.toLowerCase().includes(normalizedQuery),
      )

    return matchesProvider && matchesStatus && matchesQuery
  })

  return ChannelsResponseSchema.parse(filteredChannels)
}

export function useChannels(filters: ChannelFilters) {
  return useQuery({
    queryFn: () => fetchChannels(filters),
    queryKey: ['channels', filters],
  })
}

export function useCreateChannel() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: createChannel, onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['channels'] }) })
}

export function useUpdateChannel() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ channelId, values }: { channelId: string; values: ChannelFormValues }) => updateChannel(channelId, values),
    onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['channels'] }),
  })
}
