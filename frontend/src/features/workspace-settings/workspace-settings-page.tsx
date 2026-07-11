import { MoreVertical, Plus, Star, Trash2, Users } from 'lucide-react'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardHeader } from '../../components/ui/card'
import { Drawer } from '../../components/ui/drawer'
import { EmptyState } from '../../components/ui/empty-state'
import { Input } from '../../components/ui/input'
import { Select } from '../../components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { Textarea } from '../../components/ui/textarea'
import { PageHeader } from '../shared/page-header'

type WorkspaceRole = 'owner' | 'admin' | 'member' | 'viewer'

type WorkspaceRecord = {
  createdAt: string
  description: string
  id: string
  isDefault: boolean
  name: string
  role: WorkspaceRole
  slug: string
}

type WorkspaceMember = {
  email: string
  fullName: string
  id: string
  joinedAt: string
  role: WorkspaceRole
}

const roleClassName: Record<WorkspaceRole, string> = {
  admin: 'border-[var(--accent)] text-[var(--accent)]',
  member: 'border-[var(--success)] text-[var(--success)]',
  owner: 'border-[var(--warning)] text-[var(--warning)]',
  viewer: 'border-[var(--muted)] text-[var(--muted)]',
}

const initialWorkspaces: WorkspaceRecord[] = [
  {
    createdAt: '2026-06-10T10:00:00Z',
    description: 'Primary production workspace for runtime agents and channels.',
    id: 'workspace-main',
    isDefault: true,
    name: 'Main',
    role: 'owner',
    slug: 'main',
  },
  {
    createdAt: '2026-06-22T13:30:00Z',
    description: 'Sandbox for support prompts, OCR bindings and channel experiments.',
    id: 'workspace-support-lab',
    isDefault: false,
    name: 'Support Lab',
    role: 'admin',
    slug: 'support-lab',
  },
  {
    createdAt: '2026-07-01T09:15:00Z',
    description: 'Internal risk triage experiments and analyst workflows.',
    id: 'workspace-risk-sandbox',
    isDefault: false,
    name: 'Risk Sandbox',
    role: 'member',
    slug: 'risk-sandbox',
  },
]

const initialMembersByWorkspace: Record<string, WorkspaceMember[]> = {
  'workspace-main': [
    { email: 'alejandro@eigencore.ai', fullName: 'Alejandro R.', id: 'user-alejandro', joinedAt: '2026-06-10T10:00:00Z', role: 'owner' },
    { email: 'cx-ops@eigencore.ai', fullName: 'CX Ops', id: 'user-cx', joinedAt: '2026-06-12T12:00:00Z', role: 'admin' },
    { email: 'quality@eigencore.ai', fullName: 'Quality Team', id: 'user-quality', joinedAt: '2026-06-18T15:20:00Z', role: 'member' },
  ],
  'workspace-risk-sandbox': [
    { email: 'risk@eigencore.ai', fullName: 'Risk Team', id: 'user-risk', joinedAt: '2026-07-01T09:15:00Z', role: 'admin' },
  ],
  'workspace-support-lab': [
    { email: 'alejandro@eigencore.ai', fullName: 'Alejandro R.', id: 'user-alejandro', joinedAt: '2026-06-22T13:30:00Z', role: 'owner' },
    { email: 'support@eigencore.ai', fullName: 'Support Team', id: 'user-support', joinedAt: '2026-06-23T09:00:00Z', role: 'member' },
  ],
}

export function WorkspaceSettingsPage() {
  const [workspaces, setWorkspaces] = useState(initialWorkspaces)
  const [membersByWorkspace, setMembersByWorkspace] = useState(initialMembersByWorkspace)
  const [editingWorkspace, setEditingWorkspace] = useState<WorkspaceRecord | null>(null)
  const [membersWorkspace, setMembersWorkspace] = useState<WorkspaceRecord | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const canManage = true

  const handleSetDefault = (workspaceId: string) => {
    setWorkspaces(workspaces.map((workspace) => ({ ...workspace, isDefault: workspace.id === workspaceId })))
    toast.success('Default workspace updated')
  }

  const handleDelete = (workspace: WorkspaceRecord) => {
    if (workspace.isDefault) {
      toast.error('Default workspace cannot be deleted')
      return
    }
    setWorkspaces(workspaces.filter((item) => item.id !== workspace.id))
    toast.success('Workspace deleted')
  }

  const handleSaveWorkspace = (values: WorkspaceFormValues, workspace: WorkspaceRecord | null) => {
    if (workspace) {
      setWorkspaces(workspaces.map((item) => (item.id === workspace.id ? { ...item, ...values } : item)))
      toast.success('Workspace updated')
      setEditingWorkspace(null)
      return
    }

    const newWorkspace: WorkspaceRecord = {
      ...values,
      createdAt: new Date().toISOString(),
      id: `workspace-${values.slug}-${Date.now()}`,
      isDefault: workspaces.length === 0,
      role: 'owner',
    }
    setWorkspaces([newWorkspace, ...workspaces])
    setMembersByWorkspace({
      ...membersByWorkspace,
      [newWorkspace.id]: [{ email: 'alejandro@eigencore.ai', fullName: 'Alejandro R.', id: 'user-alejandro', joinedAt: new Date().toISOString(), role: 'owner' }],
    })
    toast.success('Workspace created')
    setCreateOpen(false)
  }

  return (
    <div>
      <PageHeader
        actions={canManage ? <Button onClick={() => setCreateOpen(true)} variant="primary"><Plus className="h-4 w-4" />New workspace</Button> : null}
        description="Manage workspaces in EigenCore: roles, members, defaults and lifecycle."
        eyebrow="Settings"
        title="Workspaces"
      />

      <Card>
        <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold">Organization workspaces</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">Each workspace scopes agents, prompts, tools, OCR bindings, channels and contacts.</p>
          </div>
          <Badge>{workspaces.length} workspaces</Badge>
        </CardHeader>
        <CardContent className="p-0">
          {workspaces.length === 0 ? <div className="p-4"><EmptyState description="Create a workspace to start configuring agents." title="No workspaces" /></div> : null}
          {workspaces.length > 0 ? (
            <div className="overflow-x-auto">
              <Table className="min-w-[820px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Workspace</TableHead>
                    <TableHead>Your role</TableHead>
                    <TableHead>Members</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {workspaces.map((workspace) => (
                    <TableRow className="hover:bg-[var(--primary-soft)]" key={workspace.id}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="font-medium text-[var(--foreground)]">{workspace.name}</div>
                          {workspace.isDefault ? <Badge className="border-[var(--warning)] text-[var(--warning)]">Default</Badge> : null}
                        </div>
                        <div className="mt-1 text-xs text-[var(--muted)]">{workspace.description}</div>
                        <div className="mt-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)]">{workspace.slug}</div>
                      </TableCell>
                      <TableCell><Badge className={roleClassName[workspace.role]}>{workspace.role}</Badge></TableCell>
                      <TableCell className="text-[var(--muted)]">{membersByWorkspace[workspace.id]?.length ?? 0}</TableCell>
                      <TableCell className="text-[var(--muted)]">{new Date(workspace.createdAt).toLocaleDateString()}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button onClick={() => setMembersWorkspace(workspace)} size="sm" variant="ghost"><Users className="h-4 w-4" />Members</Button>
                          {canManage ? <WorkspaceActions onDelete={() => handleDelete(workspace)} onEdit={() => setEditingWorkspace(workspace)} onSetDefault={() => handleSetDefault(workspace.id)} workspace={workspace} /> : null}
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

      <WorkspaceFormDrawer onClose={() => setCreateOpen(false)} onSave={(values) => handleSaveWorkspace(values, null)} open={createOpen} workspace={null} />
      <WorkspaceFormDrawer onClose={() => setEditingWorkspace(null)} onSave={(values) => handleSaveWorkspace(values, editingWorkspace)} open={editingWorkspace !== null} workspace={editingWorkspace} />
      <MembersDrawer
        members={membersWorkspace ? membersByWorkspace[membersWorkspace.id] ?? [] : []}
        onChange={(members) => { if (membersWorkspace) setMembersByWorkspace({ ...membersByWorkspace, [membersWorkspace.id]: members }) }}
        onClose={() => setMembersWorkspace(null)}
        open={membersWorkspace !== null}
        workspace={membersWorkspace}
      />
    </div>
  )
}

function WorkspaceActions({ onDelete, onEdit, onSetDefault, workspace }: { onDelete: () => void; onEdit: () => void; onSetDefault: () => void; workspace: WorkspaceRecord }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="relative">
      <Button onClick={() => setOpen((value) => !value)} size="sm" variant="secondary"><MoreVertical className="h-4 w-4" /></Button>
      {open ? (
        <div className="absolute right-0 top-9 z-20 w-44 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] p-1 shadow-xl">
          <ActionItem label="Edit" onClick={() => { onEdit(); setOpen(false) }} />
          {!workspace.isDefault ? <ActionItem icon={Star} label="Set as default" onClick={() => { onSetDefault(); setOpen(false) }} /> : null}
          <ActionItem danger disabled={workspace.isDefault} icon={Trash2} label="Delete" onClick={() => { onDelete(); setOpen(false) }} />
        </div>
      ) : null}
    </div>
  )
}

function ActionItem({ danger = false, disabled = false, icon: Icon, label, onClick }: { danger?: boolean; disabled?: boolean; icon?: typeof Star; label: string; onClick: () => void }) {
  return <button className={`flex w-full items-center gap-2 rounded-[var(--radius)] px-3 py-2 text-left text-sm hover:bg-[var(--primary-soft)] disabled:cursor-not-allowed disabled:opacity-50 ${danger ? 'text-[var(--danger)]' : 'text-[var(--muted)] hover:text-[var(--foreground)]'}`} disabled={disabled} onClick={onClick} type="button">{Icon ? <Icon className="h-4 w-4" /> : null}{label}</button>
}

type WorkspaceFormValues = Pick<WorkspaceRecord, 'description' | 'name' | 'slug'>

function WorkspaceFormDrawer({ onClose, onSave, open, workspace }: { onClose: () => void; onSave: (values: WorkspaceFormValues) => void; open: boolean; workspace: WorkspaceRecord | null }) {
  const [name, setName] = useState(workspace?.name ?? '')
  const [slug, setSlug] = useState(workspace?.slug ?? '')
  const [description, setDescription] = useState(workspace?.description ?? '')

  useEffect(() => {
    if (open) {
      setName(workspace?.name ?? '')
      setSlug(workspace?.slug ?? '')
      setDescription(workspace?.description ?? '')
    }
  }, [open, workspace])

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onSave({ description, name, slug })
  }

  return (
    <Drawer onClose={onClose} open={open} title={workspace ? 'Edit workspace' : 'New workspace'}>
      <form className="space-y-4" onSubmit={handleSubmit}>
        <Field label="Name"><Input required onChange={(event) => setName(event.target.value)} value={name} /></Field>
        <Field label="Slug"><Input required onChange={(event) => setSlug(event.target.value)} value={slug} /></Field>
        <Field label="Description"><Textarea onChange={(event) => setDescription(event.target.value)} value={description} /></Field>
        <div className="flex gap-2 border-t border-[var(--border)] pt-5"><Button disabled={!name.trim() || !slug.trim()} type="submit" variant="primary">{workspace ? 'Save changes' : 'Create workspace'}</Button><Button onClick={onClose} type="button" variant="secondary">Cancel</Button></div>
      </form>
    </Drawer>
  )
}

function MembersDrawer({ members, onChange, onClose, open, workspace }: { members: WorkspaceMember[]; onChange: (members: WorkspaceMember[]) => void; onClose: () => void; open: boolean; workspace: WorkspaceRecord | null }) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<WorkspaceRole>('member')

  const handleAdd = () => {
    if (!email.trim()) return
    onChange([{ email: email.trim(), fullName: email.split('@')[0] ?? email, id: `user-${Date.now()}`, joinedAt: new Date().toISOString(), role }, ...members])
    setEmail('')
    setRole('member')
    toast.success('Member added')
  }

  return (
    <Drawer onClose={onClose} open={open} size="workspace" title={workspace ? `${workspace.name} members` : 'Members'}>
      <div className="space-y-5">
        <div className="grid gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 md:grid-cols-[1fr_150px_auto]">
          <Input onChange={(event) => setEmail(event.target.value)} placeholder="member@example.com" type="email" value={email} />
          <Select onChange={(event) => setRole(event.target.value as WorkspaceRole)} value={role}><option value="owner">Owner</option><option value="admin">Admin</option><option value="member">Member</option><option value="viewer">Viewer</option></Select>
          <Button disabled={!email.trim()} onClick={handleAdd} type="button" variant="primary">Add member</Button>
        </div>
        <div className="overflow-x-auto rounded-[var(--radius)] border border-[var(--border)]">
          <Table className="min-w-[720px]">
            <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Email</TableHead><TableHead>Role</TableHead><TableHead>Joined</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
            <TableBody>{members.map((member) => <MemberRow key={member.id} member={member} members={members} onChange={onChange} />)}</TableBody>
          </Table>
        </div>
      </div>
    </Drawer>
  )
}

function MemberRow({ member, members, onChange }: { member: WorkspaceMember; members: WorkspaceMember[]; onChange: (members: WorkspaceMember[]) => void }) {
  return (
    <TableRow>
      <TableCell>{member.fullName}</TableCell>
      <TableCell className="text-[var(--muted)]">{member.email}</TableCell>
      <TableCell><Select onChange={(event) => { onChange(members.map((item) => item.id === member.id ? { ...item, role: event.target.value as WorkspaceRole } : item)); toast.success('Role updated') }} value={member.role}><option value="owner">Owner</option><option value="admin">Admin</option><option value="member">Member</option><option value="viewer">Viewer</option></Select></TableCell>
      <TableCell className="text-[var(--muted)]">{new Date(member.joinedAt).toLocaleDateString()}</TableCell>
      <TableCell className="text-right"><Button onClick={() => { onChange(members.filter((item) => item.id !== member.id)); toast.success('Member removed') }} size="sm" variant="ghost">Remove</Button></TableCell>
    </TableRow>
  )
}

function Field({ children, label }: { children: ReactNode; label: string }) {
  return <label className="block"><span className="mb-2 block text-sm font-medium text-[var(--foreground)]">{label}</span>{children}</label>
}
