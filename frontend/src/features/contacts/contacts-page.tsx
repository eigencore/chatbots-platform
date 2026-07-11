import { MessageSquareText, Plus, Search, ShieldCheck, Tags, Users } from 'lucide-react'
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
import { PageHeader } from '../shared/page-header'
import type { Contact, ContactChannel, ContactConsent, ContactFormValues, ContactStatus } from './contact.schema'
import { useContacts, useCreateContact, useUpdateContact } from './contacts.api'

type StatusFilter = ContactStatus | 'all'
type ChannelFilter = ContactChannel | 'all'

const statusOptions: Array<{ label: string; value: StatusFilter }> = [
  { label: 'All statuses', value: 'all' },
  { label: 'Active', value: 'active' },
  { label: 'Blocked', value: 'blocked' },
  { label: 'Archived', value: 'archived' },
]

const channelOptions: Array<{ label: string; value: ChannelFilter }> = [
  { label: 'All channels', value: 'all' },
  { label: 'Intercom', value: 'intercom' },
  { label: 'WhatsApp', value: 'whatsapp' },
  { label: 'Webchat', value: 'webchat' },
  { label: 'Slack', value: 'slack' },
  { label: 'API', value: 'api' },
]

const statusClassName: Record<ContactStatus, string> = {
  active: 'border-[var(--success)] text-[var(--success)]',
  archived: 'border-[var(--muted)] text-[var(--muted)]',
  blocked: 'border-[var(--danger)] text-[var(--danger)]',
}

const consentClassName: Record<ContactConsent, string> = {
  granted: 'border-[var(--success)] text-[var(--success)]',
  revoked: 'border-[var(--danger)] text-[var(--danger)]',
  unknown: 'border-[var(--warning)] text-[var(--warning)]',
}

const EMPTY_CONTACTS: Contact[] = []

export function ContactsPage() {
  const [channel, setChannel] = useState<ChannelFilter>('all')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null)
  const [editingContact, setEditingContact] = useState<Contact | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const contactsQuery = useContacts({ channel, query, status })
  const contacts = contactsQuery.data ?? EMPTY_CONTACTS
  const selectedContact = contacts.find((contact) => contact.id === selectedContactId) ?? null
  const summary = useMemo(() => buildSummary(contacts), [contacts])

  return (
    <div>
      <PageHeader
        actions={<Button onClick={() => { setEditingContact(null); setFormOpen(true) }} variant="primary"><Plus className="h-4 w-4" />New contact</Button>}
        description="Unify people across channels, segments and conversations before routing them into agents."
        eyebrow="Channels"
        title="Contacts"
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard icon={Users} label="Contacts" tone="text-[var(--accent)]" value={String(summary.total)} />
        <SummaryCard icon={MessageSquareText} label="Conversations" tone="text-[var(--success)]" value={String(summary.conversations)} />
        <SummaryCard icon={ShieldCheck} label="Consent granted" tone="text-[var(--warning)]" value={String(summary.consentGranted)} />
        <SummaryCard icon={Tags} label="Segments" tone="text-[var(--accent)]" value={String(summary.segments)} />
      </div>

      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-semibold">Workspace contacts</h2>
              <p className="text-sm text-[var(--muted)]">Identity records used by channels, conversations and agent personalization.</p>
            </div>
            <Badge>{contacts.length} visible</Badge>
          </div>
          <div className="grid gap-3 lg:grid-cols-[1fr_170px_170px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
              <Input className="pl-9" onChange={(event) => setQuery(event.target.value)} placeholder="Search contacts, emails, ids, tags..." value={query} />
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
          {contactsQuery.isLoading ? <ContactsSkeleton /> : null}
          {contactsQuery.isError ? <div className="p-4"><EmptyState description="The contacts request failed." title="Could not load contacts" /></div> : null}
          {contacts.length === 0 && !contactsQuery.isLoading && !contactsQuery.isError ? (
            <div className="p-4"><EmptyState action={<Button onClick={() => { setChannel('all'); setQuery(''); setStatus('all') }} variant="secondary">Clear filters</Button>} description="Try another channel, status or search query." title="No contacts found" /></div>
          ) : null}
          {contacts.length > 0 ? (
            <div className="overflow-x-auto">
              <Table className="min-w-[980px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Contact</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Channel</TableHead>
                    <TableHead>Consent</TableHead>
                    <TableHead>Conversations</TableHead>
                    <TableHead>Segments</TableHead>
                    <TableHead>Last seen</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {contacts.map((contact) => (
                    <TableRow className="hover:bg-[var(--primary-soft)]" key={contact.id}>
                      <TableCell onClick={() => setSelectedContactId(contact.id)}>
                        <div className="font-medium text-[var(--foreground)]">{contact.name}</div>
                        <div className="mt-1 text-xs text-[var(--muted)]">{contact.email} / <span className="font-mono">{contact.externalId}</span></div>
                      </TableCell>
                      <TableCell><Badge className={statusClassName[contact.status]}>{contact.status}</Badge></TableCell>
                      <TableCell className="text-[var(--muted)]">{contact.primaryChannel}</TableCell>
                      <TableCell><Badge className={consentClassName[contact.workspaceConsent]}>{contact.workspaceConsent}</Badge></TableCell>
                      <TableCell className="text-[var(--muted)]">{contact.conversationCount}</TableCell>
                      <TableCell className="text-[var(--muted)]">{contact.segments.length}</TableCell>
                      <TableCell className="text-[var(--muted)]">{new Date(contact.lastSeenAt).toLocaleDateString()}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button onClick={() => setSelectedContactId(contact.id)} size="sm" variant="ghost">View</Button>
                          <Button onClick={() => { setEditingContact(contact); setFormOpen(true) }} size="sm" variant="secondary">Edit</Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <ContactDrawer
        contact={selectedContact}
        onClose={() => setSelectedContactId(null)}
        onEdit={(contact) => { setSelectedContactId(null); setEditingContact(contact); setFormOpen(true) }}
      />
      <ContactFormDrawer contact={editingContact} onClose={() => { setEditingContact(null); setFormOpen(false) }} open={formOpen} />
    </div>
  )
}

type SummaryCardProps = { icon: typeof Users; label: string; tone: string; value: string }

function SummaryCard({ icon: Icon, label, tone, value }: SummaryCardProps) {
  return <Card className="pixel-surface"><CardContent className="flex items-center gap-3 p-3"><div className="flex h-9 w-9 items-center justify-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)]"><Icon className={`h-4 w-4 ${tone}`} /></div><div><div className="text-xl font-semibold tracking-[-0.04em]">{value}</div><div className="text-xs text-[var(--muted)]">{label}</div></div></CardContent></Card>
}

function ContactsSkeleton() {
  return <div className="space-y-3 p-4">{Array.from({ length: 4 }).map((_, index) => <Skeleton className="h-14 w-full" key={index} />)}</div>
}

function ContactDrawer({ contact, onClose, onEdit }: { contact: Contact | null; onClose: () => void; onEdit: (contact: Contact) => void }) {
  return (
    <Drawer onClose={onClose} open={contact !== null} title={contact?.name ?? 'Contact'}>
      {contact ? (
        <div className="space-y-6">
          <div><div className="flex flex-wrap gap-2"><Badge className={statusClassName[contact.status]}>{contact.status}</Badge><Badge>{contact.primaryChannel}</Badge><Badge className={consentClassName[contact.workspaceConsent]}>{contact.workspaceConsent}</Badge></div><p className="mt-4 text-sm leading-6 text-[var(--muted)]">Unified contact profile for routing, personalization and conversation audit.</p></div>
          <div className="grid gap-3 sm:grid-cols-2"><DetailItem label="Email" value={contact.email} /><DetailItem label="Phone" value={contact.phone} /><DetailItem label="External ID" value={contact.externalId} /><DetailItem label="Owner" value={contact.owner} /><DetailItem label="Conversations" value={String(contact.conversationCount)} /><DetailItem label="Last seen" value={contact.lastSeenAt ? new Date(contact.lastSeenAt).toLocaleString() : 'Never'} /></div>
          <TagSection items={contact.segments} title="Segments" />
          <TagSection items={contact.tags} title="Tags" />
          <div className="flex flex-wrap gap-2 border-t border-[var(--border)] pt-5"><Button onClick={() => onEdit(contact)} variant="primary">Edit contact</Button><Button onClick={() => toast.success(`Chat started for ${contact.name}`)} variant="secondary">Start chat</Button><Button onClick={() => toast.success(`Profile synced for ${contact.name}`)} variant="secondary">Sync profile</Button><Button onClick={() => toast.success(`Export queued for ${contact.name}`)} variant="ghost">Export</Button></div>
        </div>
      ) : null}
    </Drawer>
  )
}

type ContactFormState = Omit<ContactFormValues, 'conversationCount' | 'segments' | 'tags'> & { conversationCount: string; segments: string; tags: string }

const defaultContactFormState: ContactFormState = {
  conversationCount: '0',
  email: '',
  externalId: '',
  name: '',
  owner: '',
  phone: '',
  primaryChannel: 'intercom',
  segments: '',
  status: 'active',
  tags: '',
  workspaceConsent: 'unknown',
}

function ContactFormDrawer({ contact, onClose, open }: { contact: Contact | null; onClose: () => void; open: boolean }) {
  const [formState, setFormState] = useState<ContactFormState>(() => getContactInitialState(contact))
  const createContact = useCreateContact()
  const updateContact = useUpdateContact()
  const isSubmitting = createContact.isPending || updateContact.isPending

  useEffect(() => { if (open) setFormState(getContactInitialState(contact)) }, [contact, open])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values: ContactFormValues = { ...formState, conversationCount: Number(formState.conversationCount), segments: splitList(formState.segments), tags: splitList(formState.tags) }
    try {
      if (contact) {
        await updateContact.mutateAsync({ contactId: contact.id, values })
        toast.success('Contact updated')
      } else {
        await createContact.mutateAsync(values)
        toast.success('Contact created')
      }
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save contact')
    }
  }

  return (
    <Drawer onClose={onClose} open={open} title={contact ? 'Edit contact' : 'New contact'}>
      <form className="space-y-4" onSubmit={handleSubmit}>
        <Field label="Name"><Input required onChange={(event) => setFormState({ ...formState, name: event.target.value })} value={formState.name} /></Field>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Email"><Input required type="email" onChange={(event) => setFormState({ ...formState, email: event.target.value })} value={formState.email} /></Field><Field label="Phone"><Input onChange={(event) => setFormState({ ...formState, phone: event.target.value })} value={formState.phone} /></Field><Field label="External ID"><Input required onChange={(event) => setFormState({ ...formState, externalId: event.target.value })} value={formState.externalId} /></Field><Field label="Owner"><Input required onChange={(event) => setFormState({ ...formState, owner: event.target.value })} value={formState.owner} /></Field><Field label="Conversations"><Input min="0" type="number" onChange={(event) => setFormState({ ...formState, conversationCount: event.target.value })} value={formState.conversationCount} /></Field><Field label="Channel"><Select onChange={(event) => setFormState({ ...formState, primaryChannel: event.target.value as ContactChannel })} value={formState.primaryChannel}><option value="intercom">Intercom</option><option value="whatsapp">WhatsApp</option><option value="webchat">Webchat</option><option value="slack">Slack</option><option value="api">API</option></Select></Field><Field label="Status"><Select onChange={(event) => setFormState({ ...formState, status: event.target.value as ContactStatus })} value={formState.status}><option value="active">Active</option><option value="blocked">Blocked</option><option value="archived">Archived</option></Select></Field><Field label="Consent"><Select onChange={(event) => setFormState({ ...formState, workspaceConsent: event.target.value as ContactConsent })} value={formState.workspaceConsent}><option value="granted">Granted</option><option value="revoked">Revoked</option><option value="unknown">Unknown</option></Select></Field></div>
        <Field label="Segments"><Input onChange={(event) => setFormState({ ...formState, segments: event.target.value })} value={formState.segments} /></Field>
        <Field label="Tags"><Input onChange={(event) => setFormState({ ...formState, tags: event.target.value })} value={formState.tags} /></Field>
        <div className="flex gap-2 border-t border-[var(--border)] pt-5"><Button disabled={isSubmitting} type="submit" variant="primary">{isSubmitting ? 'Saving...' : contact ? 'Save changes' : 'Create contact'}</Button><Button disabled={isSubmitting} onClick={onClose} type="button" variant="secondary">Cancel</Button></div>
      </form>
    </Drawer>
  )
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3"><div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--muted)]">{label}</div><div className="mt-2 break-all text-sm text-[var(--foreground)]">{value}</div></div>
}

function Field({ children, label }: { children: ReactNode; label: string }) {
  return <label className="block"><span className="mb-2 block text-sm font-medium text-[var(--foreground)]">{label}</span>{children}</label>
}

function TagSection({ items, title }: { items: string[]; title: string }) {
  return <section><h3 className="mb-3 text-sm font-semibold">{title}</h3><div className="flex flex-wrap gap-2">{items.length > 0 ? items.map((item) => <Badge key={item}>{item}</Badge>) : <span className="text-sm text-[var(--muted)]">None</span>}</div></section>
}

function getContactInitialState(contact: Contact | null): ContactFormState {
  if (!contact) return defaultContactFormState
  return { ...contact, conversationCount: String(contact.conversationCount), segments: contact.segments.join(', '), tags: contact.tags.join(', ') }
}

function buildSummary(contacts: Contact[]) {
  const total = contacts.length
  const conversations = contacts.reduce((sum, contact) => sum + contact.conversationCount, 0)
  const consentGranted = contacts.filter((contact) => contact.workspaceConsent === 'granted').length
  const segments = new Set(contacts.flatMap((contact) => contact.segments)).size
  return { consentGranted, conversations, segments, total }
}

function splitList(value: string): string[] {
  return value.split(',').map((item) => item.trim()).filter(Boolean)
}
