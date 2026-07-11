import type { Me, OrgMembership, OrgRole, Workspace } from './auth.schema'

const LAST_WORKSPACE_KEY = 'chatbots-platform:last-workspace'

export type LastWorkspace = {
  orgSlug: string
  workspaceId: string
}

export function getLastWorkspace(): LastWorkspace | null {
  if (typeof window === 'undefined') return null
  const rawValue = window.localStorage.getItem(LAST_WORKSPACE_KEY)
  if (!rawValue) return null

  try {
    const value = JSON.parse(rawValue) as Partial<LastWorkspace>
    return value.orgSlug && value.workspaceId ? { orgSlug: value.orgSlug, workspaceId: value.workspaceId } : null
  } catch {
    return null
  }
}

export function persistLastWorkspace(orgSlug: string, workspaceId: string): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(LAST_WORKSPACE_KEY, JSON.stringify({ orgSlug, workspaceId }))
}

export function getDefaultWorkspaceTarget(me: Me): LastWorkspace | null {
  const lastWorkspace = getLastWorkspace()
  if (lastWorkspace && me.orgs.some((org) => org.slug === lastWorkspace.orgSlug && org.workspaces.some((workspace) => workspace.id === lastWorkspace.workspaceId))) {
    return lastWorkspace
  }

  const firstOrg = me.orgs[0]
  const firstWorkspace = firstOrg?.workspaces[0]
  return firstOrg && firstWorkspace ? { orgSlug: firstOrg.slug, workspaceId: firstWorkspace.id } : null
}

export function hasAdminRole(role: OrgRole): boolean {
  return role === 'admin' || role === 'owner'
}

export function findCurrentOrg(me: Me, orgSlug: string | null): OrgMembership | null {
  return me.orgs.find((org) => org.slug === orgSlug) ?? me.orgs[0] ?? null
}

export function findCurrentWorkspace(org: OrgMembership, workspaceId: string | null): Workspace | null {
  return org.workspaces.find((workspace) => workspace.id === workspaceId) ?? org.workspaces[0] ?? null
}

export function getRouteWorkspaceFromLocation(): LastWorkspace | null {
  if (typeof window === 'undefined') return null
  const match = /^\/dashboard\/([^/]+)\/([^/]+)/.exec(window.location.pathname)
  const orgSlug = match?.[1]
  const workspaceId = match?.[2]
  return orgSlug && workspaceId ? { orgSlug: decodeURIComponent(orgSlug), workspaceId: decodeURIComponent(workspaceId) } : null
}
