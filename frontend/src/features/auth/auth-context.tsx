import { useMemo, type ReactNode } from 'react'
import { setWorkspaceId } from '../../lib/api-client'
import { useMe } from './auth.api'
import { AuthContext, type AuthContextValue } from './auth-state'
import { findCurrentOrg, findCurrentWorkspace, getRouteWorkspaceFromLocation, hasAdminRole } from './auth-workspace'
import { MOCK_ME, isAuthMockMode } from './mock-me'

export function AuthProvider({ children }: { children: ReactNode }) {
  const meQuery = useMe()
  const me = isAuthMockMode() ? MOCK_ME : (meQuery.data ?? null)
  const routeMatch = getRouteWorkspaceFromLocation()
  const currentOrg = me ? findCurrentOrg(me, routeMatch?.orgSlug ?? null) : null
  const currentWorkspace = currentOrg ? findCurrentWorkspace(currentOrg, routeMatch?.workspaceId ?? null) : null

  // Render-time on purpose: children's query effects run before a parent
  // useEffect would, and they must see the current workspace on first fetch.
  if (currentWorkspace) setWorkspaceId(currentWorkspace.id)

  const value = useMemo<AuthContextValue>(() => ({
    currentOrg,
    currentRole: currentOrg?.role ?? null,
    currentWorkspace,
    isAdmin: currentOrg ? hasAdminRole(currentOrg.role) : false,
    isAuthenticated: Boolean(me),
    isLoading: isAuthMockMode() ? false : meQuery.isLoading,
    me,
    user: me?.user ?? null,
  }), [currentOrg, currentWorkspace, me, meQuery.isLoading])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
