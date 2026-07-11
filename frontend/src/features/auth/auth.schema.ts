import { z } from 'zod'

export const UserSchema = z.object({
  createdAt: z.string(),
  email: z.string().email(),
  id: z.string(),
  name: z.string(),
  status: z.string(),
})

export const WorkspaceSchema = z.object({
  createdAt: z.string(),
  id: z.string(),
  name: z.string(),
  organizationId: z.string(),
  timezone: z.string(),
})

export const OrgRoleSchema = z.enum(['owner', 'admin', 'member', 'viewer'])

export const OrgMembershipSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: OrgRoleSchema,
  slug: z.string(),
  workspaces: z.array(WorkspaceSchema),
})

export const MeSchema = z.object({
  orgs: z.array(OrgMembershipSchema),
  user: UserSchema,
})

export const SessionResponseSchema = z.object({
  expiresAt: z.string(),
  token: z.string(),
  user: UserSchema,
})

export const LoginFormSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
})

export const RegisterFormSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1),
  organizationName: z.string().optional(),
  password: z.string().min(10),
})

export const LogoutResponseSchema = z.object({ status: z.literal('logged_out') })

export type LoginFormValues = z.infer<typeof LoginFormSchema>
export type Me = z.infer<typeof MeSchema>
export type OrgMembership = z.infer<typeof OrgMembershipSchema>
export type OrgRole = z.infer<typeof OrgRoleSchema>
export type RegisterFormValues = z.infer<typeof RegisterFormSchema>
export type User = z.infer<typeof UserSchema>
export type Workspace = z.infer<typeof WorkspaceSchema>
