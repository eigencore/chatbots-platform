import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  OrganizationInviteSchema,
  OrganizationSecretCreateSchema,
  OrganizationSettingsSchema,
  OrganizationUpdateSchema,
  type OrganizationInviteValues,
  type OrganizationMember,
  type OrganizationRole,
  type OrganizationSecretCreateValues,
  type OrganizationSettings,
  type OrganizationUpdateValues,
} from './organization-settings.schema'

let mockOrganizationSettings: OrganizationSettings = {
  invitations: [
    {
      createdAt: '2026-07-05T14:30:00Z',
      email: 'ops-lead@eigencore.ai',
      expiresAt: '2026-07-19T14:30:00Z',
      id: 'invite-ops-lead',
      role: 'admin',
      status: 'pending',
      workspaces: [
        { role: 'admin', workspaceId: 'workspace-main', workspaceName: 'Main', workspaceReadableId: 'main' },
        { role: 'member', workspaceId: 'workspace-support-lab', workspaceName: 'Support Lab', workspaceReadableId: 'support-lab' },
      ],
    },
    {
      createdAt: '2026-07-02T11:05:00Z',
      email: 'risk-analyst@eigencore.ai',
      expiresAt: '2026-07-16T11:05:00Z',
      id: 'invite-risk',
      role: 'member',
      status: 'pending',
      workspaces: [
        { role: 'viewer', workspaceId: 'workspace-risk-sandbox', workspaceName: 'Risk Sandbox', workspaceReadableId: 'risk-sandbox' },
      ],
    },
  ],
  members: [
    { email: 'alejandro@eigencore.ai', fullName: 'Alejandro R.', isPrimary: true, joinedAt: '2026-06-10T10:00:00Z', role: 'owner', userId: 'user-alejandro' },
    { email: 'cx-ops@eigencore.ai', fullName: 'CX Ops', isPrimary: false, joinedAt: '2026-06-12T12:00:00Z', role: 'admin', userId: 'user-cx' },
    { email: 'quality@eigencore.ai', fullName: 'Quality Team', isPrimary: false, joinedAt: '2026-06-18T15:20:00Z', role: 'member', userId: 'user-quality' },
  ],
  organization: {
    createdAt: '2026-06-10T10:00:00Z',
    description: 'Production AI operations platform for support automation, OCR workflows and agent tooling.',
    id: 'org-eigencore',
    name: 'EigenCore',
    primaryDomain: 'eigencore.ai',
    readableId: 'eigencore',
    updatedAt: '2026-07-08T15:30:00Z',
  },
  secrets: [
    {
      createdAt: '2026-06-15T09:00:00Z',
      description: 'Intercom access token for production inbox sync.',
      id: 'secret-intercom-token',
      lastRotatedAt: '2026-07-01T09:00:00Z',
      name: 'INTERCOM_ACCESS_TOKEN',
      ref: '$secret:INTERCOM_ACCESS_TOKEN',
      status: 'active',
      usedBy: ['Channels', 'Conversations'],
    },
    {
      createdAt: '2026-06-20T16:45:00Z',
      description: 'Slack bot token used by internal report workflows.',
      id: 'secret-slack-bot',
      lastRotatedAt: '2026-06-20T16:45:00Z',
      name: 'SLACK_BOT_TOKEN_CHEO_METRICS',
      ref: '$secret:SLACK_BOT_TOKEN_CHEO_METRICS',
      status: 'active',
      usedBy: ['Internal reports'],
    },
  ],
  workspaces: [
    { environment: 'production', id: 'workspace-main', name: 'Main', readableId: 'main' },
    { environment: 'development', id: 'workspace-support-lab', name: 'Support Lab', readableId: 'support-lab' },
    { environment: 'staging', id: 'workspace-risk-sandbox', name: 'Risk Sandbox', readableId: 'risk-sandbox' },
  ],
}

const queryKey = ['organization-settings']

async function fetchOrganizationSettings(): Promise<OrganizationSettings> {
  await delay(120)
  return OrganizationSettingsSchema.parse(mockOrganizationSettings)
}

async function updateOrganization(values: OrganizationUpdateValues): Promise<OrganizationSettings> {
  await delay(180)
  const parsedValues = OrganizationUpdateSchema.parse(values)
  mockOrganizationSettings = OrganizationSettingsSchema.parse({
    ...mockOrganizationSettings,
    organization: {
      ...mockOrganizationSettings.organization,
      ...parsedValues,
      updatedAt: new Date().toISOString(),
    },
  })
  return mockOrganizationSettings
}

async function updateMemberRole({ role, userId }: { role: OrganizationRole; userId: string }): Promise<OrganizationMember> {
  await delay(120)
  const member = mockOrganizationSettings.members.find((item) => item.userId === userId)
  if (!member) throw new Error('Member not found')
  if (member.role === 'owner') throw new Error('Owner role cannot be changed in the mock workflow')

  mockOrganizationSettings = OrganizationSettingsSchema.parse({
    ...mockOrganizationSettings,
    members: mockOrganizationSettings.members.map((item) => (item.userId === userId ? { ...item, role } : item)),
  })
  return mockOrganizationSettings.members.find((item) => item.userId === userId) as OrganizationMember
}

async function inviteMember(values: OrganizationInviteValues): Promise<OrganizationSettings> {
  await delay(180)
  const parsedValues = OrganizationInviteSchema.parse(values)
  const workspaces = parsedValues.workspaces.map((workspace) => {
    const match = mockOrganizationSettings.workspaces.find((item) => item.id === workspace.workspaceId)
    return {
      role: workspace.role,
      workspaceId: workspace.workspaceId,
      workspaceName: match?.name ?? workspace.workspaceId,
      workspaceReadableId: match?.readableId ?? workspace.workspaceId,
    }
  })

  mockOrganizationSettings = OrganizationSettingsSchema.parse({
    ...mockOrganizationSettings,
    invitations: [
      {
        createdAt: new Date().toISOString(),
        email: parsedValues.email,
        expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
        id: `invite-${Date.now()}`,
        role: parsedValues.role,
        status: 'pending',
        workspaces,
      },
      ...mockOrganizationSettings.invitations,
    ],
  })
  return mockOrganizationSettings
}

async function cancelInvitation(invitationId: string): Promise<OrganizationSettings> {
  await delay(100)
  mockOrganizationSettings = OrganizationSettingsSchema.parse({
    ...mockOrganizationSettings,
    invitations: mockOrganizationSettings.invitations.map((invitation) => (
      invitation.id === invitationId ? { ...invitation, status: 'cancelled' } : invitation
    )),
  })
  return mockOrganizationSettings
}

async function createSecret(values: OrganizationSecretCreateValues): Promise<OrganizationSettings> {
  await delay(180)
  const parsedValues = OrganizationSecretCreateSchema.parse(values)
  const normalizedName = parsedValues.name.trim().toUpperCase().replace(/[^A-Z0-9_]+/g, '_')

  if (mockOrganizationSettings.secrets.some((secret) => secret.name === normalizedName)) {
    throw new Error('A secret with this name already exists')
  }

  mockOrganizationSettings = OrganizationSettingsSchema.parse({
    ...mockOrganizationSettings,
    secrets: [
      {
        createdAt: new Date().toISOString(),
        description: parsedValues.description,
        id: `secret-${normalizedName.toLowerCase().replace(/_/g, '-')}-${Date.now()}`,
        lastRotatedAt: new Date().toISOString(),
        name: normalizedName,
        ref: `$secret:${normalizedName}`,
        status: 'active',
        usedBy: parsedValues.usedBy,
      },
      ...mockOrganizationSettings.secrets,
    ],
  })
  return mockOrganizationSettings
}

async function rotateSecret({ secretId, value }: { secretId: string; value: string }): Promise<OrganizationSettings> {
  await delay(160)
  if (value.trim().length < 8) throw new Error('Secret value must be at least 8 characters')

  mockOrganizationSettings = OrganizationSettingsSchema.parse({
    ...mockOrganizationSettings,
    secrets: mockOrganizationSettings.secrets.map((secret) => (
      secret.id === secretId ? { ...secret, lastRotatedAt: new Date().toISOString(), status: 'active' } : secret
    )),
  })
  return mockOrganizationSettings
}

async function toggleSecretStatus(secretId: string): Promise<OrganizationSettings> {
  await delay(100)
  mockOrganizationSettings = OrganizationSettingsSchema.parse({
    ...mockOrganizationSettings,
    secrets: mockOrganizationSettings.secrets.map((secret) => (
      secret.id === secretId ? { ...secret, status: secret.status === 'active' ? 'disabled' : 'active' } : secret
    )),
  })
  return mockOrganizationSettings
}

export function useOrganizationSettings() {
  return useQuery({ queryFn: fetchOrganizationSettings, queryKey })
}

export function useUpdateOrganization() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: updateOrganization,
    onSuccess: async () => queryClient.invalidateQueries({ queryKey }),
  })
}

export function useUpdateOrganizationMemberRole() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: updateMemberRole,
    onSuccess: async () => queryClient.invalidateQueries({ queryKey }),
  })
}

export function useInviteOrganizationMember() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: inviteMember,
    onSuccess: async () => queryClient.invalidateQueries({ queryKey }),
  })
}

export function useCancelOrganizationInvitation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: cancelInvitation,
    onSuccess: async () => queryClient.invalidateQueries({ queryKey }),
  })
}

export function useCreateOrganizationSecret() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: createSecret,
    onSuccess: async () => queryClient.invalidateQueries({ queryKey }),
  })
}

export function useRotateOrganizationSecret() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: rotateSecret,
    onSuccess: async () => queryClient.invalidateQueries({ queryKey }),
  })
}

export function useToggleOrganizationSecretStatus() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: toggleSecretStatus,
    onSuccess: async () => queryClient.invalidateQueries({ queryKey }),
  })
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
