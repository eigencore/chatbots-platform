import { z } from 'zod'

export const ContactStatusSchema = z.enum(['active', 'blocked', 'archived'])
export const ContactChannelSchema = z.enum(['intercom', 'whatsapp', 'webchat', 'slack', 'api'])
export const ContactConsentSchema = z.enum(['granted', 'revoked', 'unknown'])

export const ContactSchema = z.object({
  conversationCount: z.number(),
  email: z.string(),
  externalId: z.string(),
  id: z.string(),
  lastSeenAt: z.string(),
  name: z.string(),
  owner: z.string(),
  phone: z.string(),
  primaryChannel: ContactChannelSchema,
  segments: z.array(z.string()),
  status: ContactStatusSchema,
  tags: z.array(z.string()),
  workspaceConsent: ContactConsentSchema,
})

export const ContactApiSchema = z.object({
  consent: ContactConsentSchema,
  conversationCount: z.number(),
  createdAt: z.string(),
  email: z.string(),
  externalId: z.string(),
  id: z.string(),
  lastSeenAt: z.string().nullable(),
  name: z.string(),
  owner: z.string(),
  phone: z.string(),
  primaryChannel: ContactChannelSchema,
  segments: z.array(z.string()),
  status: ContactStatusSchema,
  tags: z.array(z.string()),
  updatedAt: z.string(),
  workspaceId: z.string(),
})

export const ContactFormSchema = ContactSchema.omit({ id: true, lastSeenAt: true })

export type Contact = z.infer<typeof ContactSchema>
export type ContactApi = z.infer<typeof ContactApiSchema>
export type ContactChannel = z.infer<typeof ContactChannelSchema>
export type ContactConsent = z.infer<typeof ContactConsentSchema>
export type ContactFormValues = z.infer<typeof ContactFormSchema>
export type ContactStatus = z.infer<typeof ContactStatusSchema>
