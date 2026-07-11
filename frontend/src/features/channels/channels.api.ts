import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { apiRequest, getWorkspaceId } from '../../lib/api-client'
import { ChannelApiSchema, ChannelFormSchema, ChannelSchema, type Channel, type ChannelApi, type ChannelFormValues, type ChannelProvider, type ChannelStatus } from './channel.schema'

const ChannelsResponseSchema = z.array(ChannelApiSchema)
const DeleteChannelResponseSchema = z.object({ status: z.literal('disabled') })

type ChannelFilters = {
  provider: ChannelProvider | 'all'
  query: string
  status: ChannelStatus | 'all'
}

async function createChannel(values: ChannelFormValues): Promise<Channel> {
  const parsedValues = ChannelFormSchema.parse(values)
  return fromChannelApi(await apiRequest('/api/v1/channels', { body: toBackendPayload(parsedValues), method: 'POST', responseSchema: ChannelApiSchema }))
}

async function updateChannel(channelId: string, values: ChannelFormValues): Promise<Channel> {
  const parsedValues = ChannelFormSchema.parse(values)
  return fromChannelApi(
    await apiRequest(`/api/v1/channels/${channelId}`, { body: toBackendPayload(parsedValues), method: 'PATCH', responseSchema: ChannelApiSchema }),
  )
}

async function deleteChannel(channelId: string): Promise<void> {
  await apiRequest(`/api/v1/channels/${channelId}`, { method: 'DELETE', responseSchema: DeleteChannelResponseSchema })
}

async function fetchChannels(filters: ChannelFilters): Promise<Channel[]> {
  const channels = (await apiRequest('/api/v1/channels', { responseSchema: ChannelsResponseSchema })).map(fromChannelApi)
  const normalizedQuery = filters.query.trim().toLowerCase()

  return channels.filter((channel) => {
    const matchesProvider = filters.provider === 'all' || channel.provider === filters.provider
    const matchesStatus = filters.status === 'all' || channel.status === filters.status
    const matchesQuery = normalizedQuery.length === 0 || [channel.name, channel.description, channel.owner, channel.agent, channel.inbox, channel.provider, ...channel.tags].some((value) => value.toLowerCase().includes(normalizedQuery))

    return matchesProvider && matchesStatus && matchesQuery
  })
}

export function fromChannelApi(channel: ChannelApi): Channel {
  return ChannelSchema.parse({
    agent: channel.agentId,
    description: channel.description,
    eventCount24h: channel.eventCount24h,
    id: channel.id,
    inbox: channel.inbox,
    lastEventAt: channel.lastEventAt ?? '',
    name: channel.name,
    owner: channel.owner,
    provider: channel.provider,
    status: channel.status,
    tags: channel.tags,
    webhookUrl: channel.webhookUrl,
  })
}

function toBackendPayload(values: ChannelFormValues) {
  return {
    agentId: values.agent,
    description: values.description,
    inbox: values.inbox,
    name: values.name,
    owner: values.owner,
    provider: values.provider,
    status: values.status,
    tags: values.tags,
  }
}

export function useChannels(filters: ChannelFilters) {
  return useQuery({ queryFn: () => fetchChannels(filters), queryKey: ['channels', getWorkspaceId(), filters] })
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

export function useDeleteChannel() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: deleteChannel, onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['channels'] }) })
}
