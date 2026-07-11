import { createContext } from 'react'
import type { Me, OrgMembership, OrgRole, User, Workspace } from './auth.schema'

export type AuthContextValue = {
  currentOrg: OrgMembership | null
  currentRole: OrgRole | null
  currentWorkspace: Workspace | null
  isAdmin: boolean
  isAuthenticated: boolean
  isLoading: boolean
  me: Me | null
  user: User | null
}

export const AuthContext = createContext<AuthContextValue | null>(null)
