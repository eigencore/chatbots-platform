import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { ContactFormSchema, ContactSchema, type Contact, type ContactChannel, type ContactFormValues, type ContactStatus } from './contact.schema'

let mockContacts: Contact[] = [
  {
    conversationCount: 18,
    email: 'mariana.r@example.com',
    externalId: 'intercom-user-48291',
    id: 'contact-mariana',
    lastSeenAt: '2026-07-08T14:05:00Z',
    name: 'Mariana R.',
    owner: 'CX Ops',
    primaryChannel: 'intercom',
    segments: ['vip', 'payments'],
    status: 'active',
    tags: ['late-payment', 'support'],
    workspaceConsent: 'granted',
  },
  {
    conversationCount: 6,
    email: 'risk.ops@example.com',
    externalId: 'slack-risk-ops',
    id: 'contact-risk-ops',
    lastSeenAt: '2026-07-08T12:30:00Z',
    name: 'Risk Ops',
    owner: 'Risk',
    primaryChannel: 'slack',
    segments: ['internal', 'risk'],
    status: 'active',
    tags: ['analyst', 'internal'],
    workspaceConsent: 'unknown',
  },
  {
    conversationCount: 2,
    email: 'visitor@example.com',
    externalId: 'webchat-anon-0192',
    id: 'contact-web-visitor',
    lastSeenAt: '2026-07-07T17:10:00Z',
    name: 'Anonymous visitor',
    owner: 'Growth',
    primaryChannel: 'webchat',
    segments: ['prospect'],
    status: 'active',
    tags: ['pricing'],
    workspaceConsent: 'unknown',
  },
  {
    conversationCount: 0,
    email: 'blocked@example.com',
    externalId: 'whatsapp-legacy-77',
    id: 'contact-blocked',
    lastSeenAt: '2026-06-30T09:00:00Z',
    name: 'Blocked Contact',
    owner: 'Platform Ops',
    primaryChannel: 'whatsapp',
    segments: ['legacy'],
    status: 'blocked',
    tags: ['blocked'],
    workspaceConsent: 'revoked',
  },
]

const ContactsResponseSchema = z.array(ContactSchema)

type ContactFilters = {
  channel: ContactChannel | 'all'
  query: string
  status: ContactStatus | 'all'
}

async function fetchContacts(filters: ContactFilters): Promise<Contact[]> {
  await new Promise((resolve) => setTimeout(resolve, 100))
  const normalizedQuery = filters.query.trim().toLowerCase()
  const filteredContacts = mockContacts.filter((contact) => {
    const matchesChannel = filters.channel === 'all' || contact.primaryChannel === filters.channel
    const matchesStatus = filters.status === 'all' || contact.status === filters.status
    const matchesQuery =
      normalizedQuery.length === 0 ||
      [contact.name, contact.email, contact.externalId, contact.owner, ...contact.tags, ...contact.segments].some((value) =>
        value.toLowerCase().includes(normalizedQuery),
      )

    return matchesChannel && matchesStatus && matchesQuery
  })

  return ContactsResponseSchema.parse(filteredContacts)
}

async function createContact(values: ContactFormValues): Promise<Contact> {
  await new Promise((resolve) => setTimeout(resolve, 160))
  const parsedValues = ContactFormSchema.parse(values)
  const contact = ContactSchema.parse({
    ...parsedValues,
    id: `contact-${parsedValues.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now()}`,
    lastSeenAt: new Date().toISOString(),
  })
  mockContacts = [contact, ...mockContacts]
  return contact
}

async function updateContact(contactId: string, values: ContactFormValues): Promise<Contact> {
  await new Promise((resolve) => setTimeout(resolve, 160))
  const parsedValues = ContactFormSchema.parse(values)
  const existingContact = mockContacts.find((contact) => contact.id === contactId)

  if (!existingContact) throw new Error('Contact not found')

  const updatedContact = ContactSchema.parse({ ...existingContact, ...parsedValues })
  mockContacts = mockContacts.map((contact) => (contact.id === contactId ? updatedContact : contact))
  return updatedContact
}

export function useContacts(filters: ContactFilters) {
  return useQuery({ queryFn: () => fetchContacts(filters), queryKey: ['contacts', filters] })
}

export function useCreateContact() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: createContact, onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['contacts'] }) })
}

export function useUpdateContact() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ contactId, values }: { contactId: string; values: ContactFormValues }) => updateContact(contactId, values),
    onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['contacts'] }),
  })
}
