import { z } from 'zod'

export const ChannelStatusSchema = z.enum(['connected', 'degraded', 'disabled', 'draft'])
export const ChannelProviderSchema = z.enum(['intercom', 'whatsapp', 'webchat', 'slack', 'api'])

export const ChannelSchema = z.object({
  agent: z.string(),
  description: z.string(),
  eventCount24h: z.number(),
  id: z.string(),
  inbox: z.string(),
  lastEventAt: z.string(),
  name: z.string(),
  owner: z.string(),
  provider: ChannelProviderSchema,
  status: ChannelStatusSchema,
  tags: z.array(z.string()),
  webhookUrl: z.string(),
})

export const ChannelFormSchema = ChannelSchema.omit({ id: true, lastEventAt: true })

export type Channel = z.infer<typeof ChannelSchema>
export type ChannelFormValues = z.infer<typeof ChannelFormSchema>
export type ChannelStatus = z.infer<typeof ChannelStatusSchema>
export type ChannelProvider = z.infer<typeof ChannelProviderSchema>
