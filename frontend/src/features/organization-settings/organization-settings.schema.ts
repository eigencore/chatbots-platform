import { z } from 'zod'

export const OrganizationRoleSchema = z.enum(['owner', 'admin', 'member'])
export const InvitationStatusSchema = z.enum(['pending', 'accepted', 'cancelled', 'expired'])
export const WorkspaceRoleSchema = z.enum(['owner', 'admin', 'member', 'viewer'])

export const OrganizationSchema = z.object({
  createdAt: z.string(),
  description: z.string().nullable(),
  id: z.string(),
  name: z.string().min(4).max(100),
  primaryDomain: z.string(),
  readableId: z.string(),
  updatedAt: z.string(),
})

export const OrganizationMemberSchema = z.object({
  email: z.string().email(),
  fullName: z.string(),
  isPrimary: z.boolean(),
  joinedAt: z.string(),
  role: OrganizationRoleSchema,
  userId: z.string(),
})

export const InvitationWorkspaceSchema = z.object({
  role: WorkspaceRoleSchema,
  workspaceId: z.string(),
  workspaceName: z.string(),
  workspaceReadableId: z.string(),
})

export const OrganizationInvitationSchema = z.object({
  createdAt: z.string(),
  email: z.string().email(),
  expiresAt: z.string(),
  id: z.string(),
  role: OrganizationRoleSchema,
  status: InvitationStatusSchema,
  workspaces: z.array(InvitationWorkspaceSchema),
})

export const OrganizationWorkspaceSchema = z.object({
  environment: z.enum(['production', 'staging', 'development']),
  id: z.string(),
  name: z.string(),
  readableId: z.string(),
})

export const OrganizationSecretSchema = z.object({
  createdAt: z.string(),
  description: z.string(),
  id: z.string(),
  lastRotatedAt: z.string(),
  name: z.string().min(2),
  ref: z.string(),
  status: z.enum(['active', 'disabled']),
  usedBy: z.array(z.string()),
})

export const OrganizationSettingsSchema = z.object({
  invitations: z.array(OrganizationInvitationSchema),
  members: z.array(OrganizationMemberSchema),
  organization: OrganizationSchema,
  secrets: z.array(OrganizationSecretSchema),
  workspaces: z.array(OrganizationWorkspaceSchema),
})

export const OrganizationUpdateSchema = OrganizationSchema.pick({ description: true, name: true, primaryDomain: true })

export const OrganizationInviteSchema = z.object({
  email: z.string().email(),
  role: OrganizationRoleSchema,
  workspaces: z.array(InvitationWorkspaceSchema.pick({ role: true, workspaceId: true })).min(1),
})

export const OrganizationSecretCreateSchema = OrganizationSecretSchema.pick({ description: true, name: true, usedBy: true }).extend({
  value: z.string().min(8),
})

export type InvitationStatus = z.infer<typeof InvitationStatusSchema>
export type OrganizationInviteValues = z.infer<typeof OrganizationInviteSchema>
export type OrganizationMember = z.infer<typeof OrganizationMemberSchema>
export type OrganizationRole = z.infer<typeof OrganizationRoleSchema>
export type OrganizationSecretCreateValues = z.infer<typeof OrganizationSecretCreateSchema>
export type OrganizationSettings = z.infer<typeof OrganizationSettingsSchema>
export type OrganizationUpdateValues = z.infer<typeof OrganizationUpdateSchema>
export type OrganizationWorkspace = z.infer<typeof OrganizationWorkspaceSchema>
export type WorkspaceRole = z.infer<typeof WorkspaceRoleSchema>
