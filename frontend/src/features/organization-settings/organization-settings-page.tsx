import { Copy, KeyRound, MailPlus, RotateCcw, Save } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardHeader } from '../../components/ui/card'
import { CompactMetrics } from '../../components/ui/compact-metrics'
import { Drawer } from '../../components/ui/drawer'
import { EmptyState } from '../../components/ui/empty-state'
import { Input } from '../../components/ui/input'
import { Select } from '../../components/ui/select'
import { Skeleton } from '../../components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { Textarea } from '../../components/ui/textarea'
import { PageHeader } from '../shared/page-header'
import {
  useCancelOrganizationInvitation,
  useCreateOrganizationSecret,
  useInviteOrganizationMember,
  useOrganizationSettings,
  useRotateOrganizationSecret,
  useToggleOrganizationSecretStatus,
  useUpdateOrganization,
  useUpdateOrganizationMemberRole,
} from './organization-settings.api'
import type { OrganizationRole, OrganizationSettings, WorkspaceRole } from './organization-settings.schema'

const roleClassName: Record<OrganizationRole, string> = {
  admin: 'border-[var(--accent)] text-[var(--accent)]',
  member: 'border-[var(--success)] text-[var(--success)]',
  owner: 'border-[var(--warning)] text-[var(--warning)]',
}

const workspaceRoleClassName: Record<WorkspaceRole, string> = {
  admin: 'border-[var(--accent)] text-[var(--accent)]',
  member: 'border-[var(--success)] text-[var(--success)]',
  owner: 'border-[var(--warning)] text-[var(--warning)]',
  viewer: 'border-[var(--muted)] text-[var(--muted)]',
}

export function OrganizationSettingsPage() {
  const { data, error, isLoading } = useOrganizationSettings()
  const updateOrganization = useUpdateOrganization()
  const updateMemberRole = useUpdateOrganizationMemberRole()
  const inviteMember = useInviteOrganizationMember()
  const cancelInvitation = useCancelOrganizationInvitation()
  const createSecret = useCreateOrganizationSecret()
  const rotateSecret = useRotateOrganizationSecret()
  const toggleSecretStatus = useToggleOrganizationSecretStatus()
  const [inviteOpen, setInviteOpen] = useState(false)
  const [secretOpen, setSecretOpen] = useState(false)
  const [activeView, setActiveView] = useState<'general' | 'members' | 'secrets'>('general')

  const activeInvitations = useMemo(() => data?.invitations.filter((invitation) => invitation.status === 'pending') ?? [], [data])

  const handleCopyInvite = async (email: string) => {
    await navigator.clipboard.writeText(`You're invited to join ${data?.organization.name ?? 'this organization'} on EigenCore: ${window.location.origin}`)
    toast.success(`Invite message copied for ${email}`)
  }

  return (
    <div>
      <PageHeader
        actions={<Button onClick={() => setInviteOpen(true)} variant="primary"><MailPlus className="h-4 w-4" />Invite member</Button>}
        description="Organization-level identity, membership and access policy. Workspace-specific runtime remains scoped to each workspace."
        eyebrow="Admin"
        title="Organization Settings"
      />

      {isLoading ? <OrganizationSettingsSkeleton /> : null}
      {error ? <EmptyState description="The mock organization settings endpoint failed. Try refreshing this view." title="Could not load organization" /> : null}
      {data ? (
        <div className="space-y-4">
          <CompactMetrics items={[
            { label: 'readable id', tone: 'text-[var(--accent)]', value: data.organization.readableId },
            { label: 'members', tone: 'text-[var(--success)]', value: data.members.length },
            { label: 'pending invites', tone: 'text-[var(--warning)]', value: activeInvitations.length },
            { label: 'secrets', value: data.secrets.length },
          ]} />

          <Card>
            <div className="flex flex-wrap items-end gap-1 border-b border-[var(--border)] px-3 pt-2">
              <TabButton active={activeView === 'general'} onClick={() => setActiveView('general')}>General</TabButton>
              <TabButton active={activeView === 'members'} onClick={() => setActiveView('members')}>Members</TabButton>
              <TabButton active={activeView === 'secrets'} onClick={() => setActiveView('secrets')}>Secrets</TabButton>
            </div>

            {activeView === 'general' ? (
              <CardContent>
                <OrganizationProfileCard data={data} isSaving={updateOrganization.isPending} onSave={(values) => updateOrganization.mutate(values, { onSuccess: () => toast.success('Organization updated') })} />
              </CardContent>
            ) : null}

            {activeView === 'members' ? (
              <CardContent className="space-y-4">
                <MembersCard
                  data={data}
                  isUpdating={updateMemberRole.isPending}
                  onRoleChange={(userId, role) => updateMemberRole.mutate({ role, userId }, { onError: (mutationError) => toast.error(mutationError.message), onSuccess: () => toast.success('Member role updated') })}
                />
                <InvitationsCard
                  data={data}
                  isCancelling={cancelInvitation.isPending}
                  onCancel={(invitationId) => cancelInvitation.mutate(invitationId, { onSuccess: () => toast.success('Invitation cancelled') })}
                  onCopy={handleCopyInvite}
                />
              </CardContent>
            ) : null}

            {activeView === 'secrets' ? (
              <CardContent>
                <SecretsCard
                  data={data}
                  isUpdating={createSecret.isPending || rotateSecret.isPending || toggleSecretStatus.isPending}
                  onCreate={() => setSecretOpen(true)}
                  onRotate={(secretId, value) => rotateSecret.mutate({ secretId, value }, { onError: (mutationError) => toast.error(mutationError.message), onSuccess: () => toast.success('Secret rotated') })}
                  onToggle={(secretId) => toggleSecretStatus.mutate(secretId, { onSuccess: () => toast.success('Secret status updated') })}
                />
              </CardContent>
            ) : null}
          </Card>
        </div>
      ) : null}

      {data ? (
        <InviteMemberDrawer
          data={data}
          isInviting={inviteMember.isPending}
          onClose={() => setInviteOpen(false)}
          onInvite={(values) => inviteMember.mutate(values, { onSuccess: () => { toast.success('Invitation created'); setInviteOpen(false) } })}
          open={inviteOpen}
        />
      ) : null}
      {data ? (
        <SecretDrawer
          isCreating={createSecret.isPending}
          onClose={() => setSecretOpen(false)}
          onCreate={(values) => createSecret.mutate(values, { onError: (mutationError) => toast.error(mutationError.message), onSuccess: () => { toast.success('Secret reference created'); setSecretOpen(false) } })}
          open={secretOpen}
        />
      ) : null}
    </div>
  )
}

function OrganizationProfileCard({ data, isSaving, onSave }: { data: OrganizationSettings; isSaving: boolean; onSave: (values: { description: string | null; name: string; primaryDomain: string }) => void }) {
  const [name, setName] = useState(data.organization.name)
  const [primaryDomain, setPrimaryDomain] = useState(data.organization.primaryDomain)
  const [description, setDescription] = useState(data.organization.description ?? '')

  useEffect(() => {
    setName(data.organization.name)
    setPrimaryDomain(data.organization.primaryDomain)
    setDescription(data.organization.description ?? '')
  }, [data.organization])

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onSave({ description: description.trim() || null, name, primaryDomain })
  }

  return (
    <Card>
      <CardHeader>
        <h2 className="text-base font-semibold">Organization profile</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">Keep stable identifiers visible, while mutable profile fields stay easy to change.</p>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={handleSubmit}>
          <Field label="Name"><Input required maxLength={100} minLength={4} onChange={(event) => setName(event.target.value)} value={name} /></Field>
          <Field label="Primary domain"><Input required onChange={(event) => setPrimaryDomain(event.target.value)} value={primaryDomain} /></Field>
          <Field label="Description"><Textarea maxLength={500} onChange={(event) => setDescription(event.target.value)} value={description} /></Field>
          <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 text-sm">
            <div className="flex flex-wrap gap-2"><Badge>ID: {data.organization.id}</Badge><Badge>Slug: {data.organization.readableId}</Badge></div>
            <p className="mt-3 text-xs leading-5 text-[var(--muted)]">These IDs should remain URL-safe and backend-stable. Rename the display name without changing routing.</p>
          </div>
          <Button disabled={isSaving || !name.trim() || !primaryDomain.trim()} type="submit" variant="primary"><Save className="h-4 w-4" />Save profile</Button>
        </form>
      </CardContent>
    </Card>
  )
}

function MembersCard({ data, isUpdating, onRoleChange }: { data: OrganizationSettings; isUpdating: boolean; onRoleChange: (userId: string, role: OrganizationRole) => void }) {
  return (
    <Card>
      <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-base font-semibold">Organization members</h2>
          <p className="mt-1 text-sm text-[var(--muted)]">Org roles control administration. Workspace roles stay explicit per invite or workspace.</p>
        </div>
        <Badge>{data.members.length} members</Badge>
      </CardHeader>
      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <Table className="min-w-[760px]">
            <TableHeader><TableRow><TableHead>Member</TableHead><TableHead>Role</TableHead><TableHead>Primary</TableHead><TableHead>Joined</TableHead></TableRow></TableHeader>
            <TableBody>
              {data.members.map((member) => (
                <TableRow key={member.userId}>
                  <TableCell><div className="font-medium">{member.fullName}</div><div className="mt-1 text-xs text-[var(--muted)]">{member.email}</div></TableCell>
                  <TableCell>
                    {member.role === 'owner' ? <Badge className={roleClassName.owner}>owner</Badge> : (
                      <Select disabled={isUpdating} onChange={(event) => onRoleChange(member.userId, event.target.value as OrganizationRole)} value={member.role}>
                        <option value="admin">Admin</option><option value="member">Member</option>
                      </Select>
                    )}
                  </TableCell>
                  <TableCell>{member.isPrimary ? <Badge className="border-[var(--accent)] text-[var(--accent)]">primary</Badge> : <span className="text-[var(--muted)]">-</span>}</TableCell>
                  <TableCell className="text-[var(--muted)]">{new Date(member.joinedAt).toLocaleDateString()}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  )
}

function InvitationsCard({ data, isCancelling, onCancel, onCopy }: { data: OrganizationSettings; isCancelling: boolean; onCancel: (invitationId: string) => void; onCopy: (email: string) => void }) {
  return (
    <Card>
      <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-base font-semibold">Invitations</h2>
          <p className="mt-1 text-sm text-[var(--muted)]">Invite at org level and pre-assign the workspace access the user should receive on accept.</p>
        </div>
        <Badge>{data.invitations.filter((invitation) => invitation.status === 'pending').length} pending</Badge>
      </CardHeader>
      <CardContent className="p-0">
        {data.invitations.length === 0 ? <div className="p-4"><EmptyState description="Create an invite to grant organization and workspace access in one step." title="No invitations" /></div> : null}
        {data.invitations.length > 0 ? (
          <div className="overflow-x-auto">
            <Table className="min-w-[900px]">
              <TableHeader><TableRow><TableHead>Email</TableHead><TableHead>Org role</TableHead><TableHead>Workspace access</TableHead><TableHead>Status</TableHead><TableHead>Expires</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
              <TableBody>
                {data.invitations.map((invitation) => (
                  <TableRow key={invitation.id}>
                    <TableCell className="font-medium">{invitation.email}</TableCell>
                    <TableCell><Badge className={roleClassName[invitation.role]}>{invitation.role}</Badge></TableCell>
                    <TableCell><div className="flex flex-wrap gap-2">{invitation.workspaces.map((workspace) => <Badge className={workspaceRoleClassName[workspace.role]} key={workspace.workspaceId}>{workspace.workspaceReadableId}: {workspace.role}</Badge>)}</div></TableCell>
                    <TableCell><Badge>{invitation.status}</Badge></TableCell>
                    <TableCell className="text-[var(--muted)]">{new Date(invitation.expiresAt).toLocaleDateString()}</TableCell>
                    <TableCell className="text-right"><div className="flex justify-end gap-2"><Button onClick={() => void onCopy(invitation.email)} size="sm" variant="ghost"><Copy className="h-4 w-4" />Copy</Button><Button disabled={isCancelling || invitation.status !== 'pending'} onClick={() => onCancel(invitation.id)} size="sm" variant="secondary">Cancel</Button></div></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

function SecretsCard({ data, isUpdating, onCreate, onRotate, onToggle }: { data: OrganizationSettings; isUpdating: boolean; onCreate: () => void; onRotate: (secretId: string, value: string) => void; onToggle: (secretId: string) => void }) {
  const [rotatingSecretId, setRotatingSecretId] = useState<string | null>(null)
  const [secretValue, setSecretValue] = useState('')

  const handleRotate = (secretId: string) => {
    if (rotatingSecretId !== secretId) {
      setRotatingSecretId(secretId)
      setSecretValue('')
      return
    }
    onRotate(secretId, secretValue)
    setRotatingSecretId(null)
    setSecretValue('')
  }

  return (
    <Card>
      <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-base font-semibold">Organization secrets</h2>
          <p className="mt-1 text-sm text-[var(--muted)]">Store sensitive values as named references for channels, reports and future integrations. Values are never shown after save.</p>
        </div>
        <Button onClick={onCreate} size="sm" variant="secondary"><KeyRound className="h-4 w-4" />New secret</Button>
      </CardHeader>
      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <Table className="min-w-[900px]">
            <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Reference</TableHead><TableHead>Used by</TableHead><TableHead>Status</TableHead><TableHead>Rotated</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
            <TableBody>
              {data.secrets.map((secret) => (
                <TableRow key={secret.id}>
                  <TableCell><div className="font-medium">{secret.name}</div><div className="mt-1 text-xs text-[var(--muted)]">{secret.description}</div></TableCell>
                  <TableCell><code className="rounded-[var(--radius)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--accent)]">{secret.ref}</code></TableCell>
                  <TableCell><div className="flex flex-wrap gap-1.5">{secret.usedBy.map((usage) => <Badge key={usage}>{usage}</Badge>)}</div></TableCell>
                  <TableCell><Badge className={secret.status === 'active' ? 'border-[var(--success)] text-[var(--success)]' : 'border-[var(--muted)] text-[var(--muted)]'}>{secret.status}</Badge></TableCell>
                  <TableCell className="text-[var(--muted)]">{new Date(secret.lastRotatedAt).toLocaleDateString()}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex flex-wrap justify-end gap-2">
                      {rotatingSecretId === secret.id ? <Input className="h-8 max-w-52" onChange={(event) => setSecretValue(event.target.value)} placeholder="New secret value" type="password" value={secretValue} /> : null}
                      <Button disabled={isUpdating || (rotatingSecretId === secret.id && secretValue.trim().length < 8)} onClick={() => handleRotate(secret.id)} size="sm" variant="ghost"><RotateCcw className="h-4 w-4" />Rotate</Button>
                      <Button disabled={isUpdating} onClick={() => onToggle(secret.id)} size="sm" variant="secondary">{secret.status === 'active' ? 'Disable' : 'Enable'}</Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  )
}

function InviteMemberDrawer({ data, isInviting, onClose, onInvite, open }: { data: OrganizationSettings; isInviting: boolean; onClose: () => void; onInvite: (values: { email: string; role: OrganizationRole; workspaces: { role: WorkspaceRole; workspaceId: string }[] }) => void; open: boolean }) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<OrganizationRole>('member')
  const [assignments, setAssignments] = useState<Record<string, WorkspaceRole>>({})

  useEffect(() => {
    if (open) {
      setEmail('')
      setRole('member')
      setAssignments({ [data.workspaces[0]?.id ?? '']: 'member' })
    }
  }, [data.workspaces, open])

  const selectedAssignments = Object.entries(assignments).filter(([workspaceId]) => workspaceId)
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onInvite({ email, role, workspaces: selectedAssignments.map(([workspaceId, workspaceRole]) => ({ role: workspaceRole, workspaceId })) })
  }

  return (
    <Drawer onClose={onClose} open={open} size="workspace" title="Invite member">
      <form className="space-y-5" onSubmit={handleSubmit}>
        <Field label="Email"><Input required onChange={(event) => setEmail(event.target.value)} type="email" value={email} /></Field>
        <Field label="Organization role"><Select onChange={(event) => setRole(event.target.value as OrganizationRole)} value={role}><option value="admin">Admin</option><option value="member">Member</option></Select></Field>
        <div>
          <div className="mb-2 text-sm font-medium text-[var(--foreground)]">Workspace access</div>
          <div className="space-y-2">
            {data.workspaces.map((workspace) => {
              const selected = workspace.id in assignments
              return (
                <div className="grid gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 sm:grid-cols-[1fr_150px]" key={workspace.id}>
                  <label className="flex items-center gap-3 text-sm"><input checked={selected} onChange={(event) => setAssignments((current) => { const next = { ...current }; if (event.target.checked) next[workspace.id] = 'member'; else delete next[workspace.id]; return next })} type="checkbox" /><span><span className="block font-medium">{workspace.name}</span><span className="text-xs text-[var(--muted)]">{workspace.readableId} / {workspace.environment}</span></span></label>
                  <Select disabled={!selected} onChange={(event) => setAssignments((current) => ({ ...current, [workspace.id]: event.target.value as WorkspaceRole }))} value={assignments[workspace.id] ?? 'member'}><option value="admin">Admin</option><option value="member">Member</option><option value="viewer">Viewer</option></Select>
                </div>
              )
            })}
          </div>
        </div>
        <div className="flex gap-2 border-t border-[var(--border)] pt-5"><Button disabled={isInviting || !email.trim() || selectedAssignments.length === 0} type="submit" variant="primary">Send invite</Button><Button onClick={onClose} type="button" variant="secondary">Cancel</Button></div>
      </form>
    </Drawer>
  )
}

function SecretDrawer({ isCreating, onClose, onCreate, open }: { isCreating: boolean; onClose: () => void; onCreate: (values: { description: string; name: string; usedBy: string[]; value: string }) => void; open: boolean }) {
  const [name, setName] = useState('')
  const [value, setValue] = useState('')
  const [description, setDescription] = useState('')
  const [usedBy, setUsedBy] = useState('')

  useEffect(() => {
    if (open) {
      setName('')
      setValue('')
      setDescription('')
      setUsedBy('')
    }
  }, [open])

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onCreate({
      description,
      name,
      usedBy: usedBy.split(',').map((item) => item.trim()).filter(Boolean),
      value,
    })
  }

  return (
    <Drawer onClose={onClose} open={open} title="New organization secret">
      <form className="space-y-4" onSubmit={handleSubmit}>
        <Field label="Name"><Input onChange={(event) => setName(event.target.value)} placeholder="INTERCOM_ACCESS_TOKEN" required value={name} /></Field>
        <Field label="Secret value"><Input onChange={(event) => setValue(event.target.value)} required type="password" value={value} /></Field>
        <Field label="Description"><Textarea onChange={(event) => setDescription(event.target.value)} value={description} /></Field>
        <Field label="Used by"><Input onChange={(event) => setUsedBy(event.target.value)} placeholder="Channels, Conversations" value={usedBy} /></Field>
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 text-xs leading-5 text-[var(--muted)]">Only the reference name is retained in the frontend mock. A real backend should store values in a secret manager and return metadata only.</div>
        <div className="flex gap-2 border-t border-[var(--border)] pt-5"><Button disabled={isCreating || !name.trim() || value.trim().length < 8} type="submit" variant="primary">Create secret</Button><Button onClick={onClose} type="button" variant="secondary">Cancel</Button></div>
      </form>
    </Drawer>
  )
}

function OrganizationSettingsSkeleton() {
  return <div className="space-y-4"><Skeleton className="h-24" /><Skeleton className="h-96" /></div>
}

function TabButton({ active, children, onClick }: { active: boolean; children: ReactNode; onClick: () => void }) {
  return <button className={`relative -mb-px rounded-t-[var(--radius)] border border-b px-3 py-1.5 text-xs ${active ? 'border-[var(--border)] border-b-[var(--card)] bg-[var(--card)] text-[var(--foreground)]' : 'border-transparent text-[var(--muted)] hover:bg-[var(--primary-soft)] hover:text-[var(--foreground)]'}`} onClick={onClick} type="button">{children}</button>
}

function Field({ children, label }: { children: ReactNode; label: string }) {
  return <label className="block"><span className="mb-2 block text-sm font-medium text-[var(--foreground)]">{label}</span>{children}</label>
}
