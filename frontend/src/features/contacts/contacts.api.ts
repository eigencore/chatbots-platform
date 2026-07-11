import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { apiRequest, getWorkspaceId } from '../../lib/api-client'
import { ContactApiSchema, ContactFormSchema, ContactSchema, type Contact, type ContactApi, type ContactChannel, type ContactFormValues, type ContactStatus } from './contact.schema'

const ContactsResponseSchema = z.array(ContactApiSchema)
const DeleteContactResponseSchema = z.object({ status: z.literal('archived') })

type ContactFilters = {
  channel: ContactChannel | 'all'
  query: string
  status: ContactStatus | 'all'
}

async function fetchContacts(filters: ContactFilters): Promise<Contact[]> {
  const contacts = (await apiRequest('/api/v1/contacts', { responseSchema: ContactsResponseSchema })).map(fromContactApi)
  const normalizedQuery = filters.query.trim().toLowerCase()

  return contacts.filter((contact) => {
    const matchesChannel = filters.channel === 'all' || contact.primaryChannel === filters.channel
    const matchesStatus = filters.status === 'all' || contact.status === filters.status
    const matchesQuery = normalizedQuery.length === 0 || [contact.name, contact.email, contact.phone, contact.externalId, contact.owner, ...contact.tags, ...contact.segments].some((value) => value.toLowerCase().includes(normalizedQuery))

    return matchesChannel && matchesStatus && matchesQuery
  })
}

async function createContact(values: ContactFormValues): Promise<Contact> {
  const parsedValues = ContactFormSchema.parse(values)
  return fromContactApi(await apiRequest('/api/v1/contacts', { body: toBackendPayload(parsedValues), method: 'POST', responseSchema: ContactApiSchema }))
}

async function updateContact(contactId: string, values: ContactFormValues): Promise<Contact> {
  const parsedValues = ContactFormSchema.parse(values)
  return fromContactApi(
    await apiRequest(`/api/v1/contacts/${contactId}`, { body: toBackendPayload(parsedValues), method: 'PATCH', responseSchema: ContactApiSchema }),
  )
}

async function deleteContact(contactId: string): Promise<void> {
  await apiRequest(`/api/v1/contacts/${contactId}`, { method: 'DELETE', responseSchema: DeleteContactResponseSchema })
}

export function fromContactApi(contact: ContactApi): Contact {
  return ContactSchema.parse({
    conversationCount: contact.conversationCount,
    email: contact.email,
    externalId: contact.externalId,
    id: contact.id,
    lastSeenAt: contact.lastSeenAt ?? '',
    name: contact.name,
    owner: contact.owner,
    phone: contact.phone,
    primaryChannel: contact.primaryChannel,
    segments: contact.segments,
    status: contact.status,
    tags: contact.tags,
    workspaceConsent: contact.consent,
  })
}

function toBackendPayload(values: ContactFormValues) {
  return {
    consent: values.workspaceConsent,
    email: values.email,
    externalId: values.externalId,
    name: values.name,
    owner: values.owner,
    phone: values.phone,
    primaryChannel: values.primaryChannel,
    segments: values.segments,
    status: values.status,
    tags: values.tags,
  }
}

export function useContacts(filters: ContactFilters) {
  return useQuery({ queryFn: () => fetchContacts(filters), queryKey: ['contacts', getWorkspaceId(), filters] })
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

export function useDeleteContact() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: deleteContact, onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['contacts'] }) })
}
