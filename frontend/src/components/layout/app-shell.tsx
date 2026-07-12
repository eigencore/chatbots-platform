import { Link, Outlet, useNavigate, useParams } from '@tanstack/react-router'
import { Building2, ChevronDown, LogOut, PanelLeft, Settings, ShieldCheck, UserRound } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useAuth } from '../../features/auth/use-auth'
import { useLogout } from '../../features/auth/auth.api'
import type { OrgMembership, Workspace } from '../../features/auth/auth.schema'
import { persistLastWorkspace } from '../../features/auth/auth-workspace'
import { EigenCoreMark } from '../brand/eigencore-mark'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { setWorkspaceId } from '../../lib/api-client'
import { Skeleton } from '../ui/skeleton'
import { ThemeToggle } from './theme-toggle'
import { navGroups } from './nav'

export function AppShell() {
  const { orgSlug, workspaceSlug } = useParams({ from: '/dashboard/$orgSlug/$workspaceSlug' })
  const navigate = useNavigate()
  const { currentOrg, currentRole, currentWorkspace, isAdmin, isAuthenticated, isLoading, me, user } = useAuth()
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false)
  const workspaceMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (isLoading) return
    if (!isAuthenticated) {
      window.location.assign(`/login?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`)
      return
    }
    if (!currentOrg || !currentWorkspace) return
    setWorkspaceId(currentWorkspace.id)
    persistLastWorkspace(currentOrg.slug, currentWorkspace.id)
    if (currentOrg.slug !== orgSlug || currentWorkspace.id !== workspaceSlug) {
      void navigate({ params: { orgSlug: currentOrg.slug, workspaceSlug: currentWorkspace.id }, replace: true, to: '/dashboard/$orgSlug/$workspaceSlug' })
    }
  }, [currentOrg, currentWorkspace, isAuthenticated, isLoading, navigate, orgSlug, workspaceSlug])

  useEffect(() => {
    if (!workspaceMenuOpen) return

    const handlePointerDown = (event: PointerEvent) => {
      if (!workspaceMenuRef.current?.contains(event.target as Node)) {
        setWorkspaceMenuOpen(false)
      }
    }

    window.addEventListener('pointerdown', handlePointerDown)
    return () => window.removeEventListener('pointerdown', handlePointerDown)
  }, [workspaceMenuOpen])

  if (isLoading || !isAuthenticated || !user || !me || !currentOrg || !currentWorkspace) {
    return <ShellFallback />
  }

  return (
    <div className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
      <Sidebar collapsed={sidebarCollapsed} currentOrg={currentOrg} currentWorkspace={currentWorkspace} isAdmin={isAdmin} userName={user.name} userEmail={user.email} />
      {mobileNavOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            aria-label="Close navigation overlay"
            className="absolute inset-0 bg-black/55"
            onClick={() => setMobileNavOpen(false)}
            type="button"
          />
          <Sidebar
            className="z-50 block shadow-2xl"
            collapsed={false}
            currentOrg={currentOrg}
            currentWorkspace={currentWorkspace}
            isAdmin={isAdmin}
            onNavigate={() => setMobileNavOpen(false)}
            userEmail={user.email}
            userName={user.name}
          />
        </div>
      ) : null}

      <div className={sidebarCollapsed ? 'lg:pl-14' : 'lg:pl-52'}>
        <header className="sticky top-0 z-10 flex h-12 items-center justify-between border-b border-[var(--border)] bg-[var(--background)]/95 px-3 backdrop-blur sm:px-4">
          <div className="flex items-center gap-3">
            <Button className="lg:hidden" onClick={() => setMobileNavOpen(true)} size="sm" variant="ghost">
              <PanelLeft className="h-4 w-4" />
            </Button>
            <Button className="hidden lg:inline-flex" onClick={() => setSidebarCollapsed((collapsed) => !collapsed)} size="sm" variant="ghost" aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
              <PanelLeft className={`h-4 w-4 transition-transform ${sidebarCollapsed ? 'rotate-180' : ''}`} />
            </Button>
            <div className="relative" ref={workspaceMenuRef}>
              <button
                className="flex items-center gap-3 rounded-[var(--radius)] border border-transparent px-2 py-1.5 text-left hover:border-[var(--border)] hover:bg-[var(--primary-soft)]"
                onClick={() => setWorkspaceMenuOpen((open) => !open)}
                type="button"
              >
                <div>
                  <div className="text-xs font-medium text-[var(--foreground)]">{workspaceSlug}</div>
                  <div className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--muted)]">{orgSlug}</div>
                </div>
                <ChevronDown className={`h-4 w-4 text-[var(--muted)] transition-transform ${workspaceMenuOpen ? 'rotate-180' : ''}`} />
              </button>
              {workspaceMenuOpen ? (
                <WorkspaceSwitcherPanel
                  onClose={() => setWorkspaceMenuOpen(false)}
                  currentOrg={currentOrg}
                  currentWorkspace={currentWorkspace}
                  isAdmin={isAdmin}
                  orgs={me.orgs}
                />
              ) : null}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge>{currentRole}</Badge>
            <ThemeToggle />
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl px-3 py-3 sm:px-4 lg:px-5">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

type SidebarProps = {
  className?: string
  collapsed?: boolean
  currentOrg: OrgMembership
  currentWorkspace: Workspace
  isAdmin: boolean
  onNavigate?: () => void
  userEmail: string
  userName: string
}

function Sidebar({ className = 'hidden lg:block', collapsed = false, currentOrg, currentWorkspace, isAdmin, onNavigate, userEmail, userName }: SidebarProps) {
  const [accountOpen, setAccountOpen] = useState(false)
  const accountMenuRef = useRef<HTMLDivElement>(null)
  const navItems = navGroups.map((group) => ({
    ...group,
    items: group.items.filter((item) => isAdmin || item.path !== 'channels'),
  })).filter((group) => group.items.length > 0)

  useEffect(() => {
    if (!accountOpen) return

    const handlePointerDown = (event: PointerEvent) => {
      if (!accountMenuRef.current?.contains(event.target as Node)) {
        setAccountOpen(false)
      }
    }

    window.addEventListener('pointerdown', handlePointerDown)
    return () => window.removeEventListener('pointerdown', handlePointerDown)
  }, [accountOpen])

  return (
    <aside className={`fixed inset-y-0 left-0 bg-[var(--card)] ${collapsed ? 'w-14' : 'w-52'} ${className}`}>
      <div className="pointer-events-none absolute bottom-0 right-0 top-0 z-0 w-px bg-[var(--border)]" />
      <div className={`flex h-12 items-center border-b border-[var(--border)] ${collapsed ? 'justify-center px-1.5' : 'px-3'}`}>
        <EigenCoreMark showWordmark={!collapsed} />
      </div>
      <div className={`absolute bottom-16 top-12 left-0 right-0 space-y-3 overflow-y-auto py-3 ${collapsed ? 'px-1.5' : 'pl-2 pr-0'}`}>
        {navItems.map((group) => (
          <nav key={group.label} aria-label={group.label} className="space-y-0.5">
              <div className={`px-2 pb-1 font-mono text-[9px] uppercase tracking-[0.16em] text-[var(--muted-foreground)] ${collapsed ? 'sr-only' : ''}`}>
              {group.label}
            </div>
            {group.items.map((item) => {
              const Icon = item.icon
              return (
                <Link
                  activeProps={{
                    className:
                      collapsed
                        ? '!border-[var(--accent)] bg-[var(--background)] text-[var(--foreground)] ring-1 ring-[var(--accent)]/35 [&>svg]:text-[var(--accent)]'
                        : 'relative z-10 !-mr-px rounded-r-none border-y border-l border-r-0 border-y-[var(--border)] border-l-[var(--border-strong)] bg-[var(--background)] text-[var(--foreground)] shadow-[inset_3px_0_0_var(--accent)] after:absolute after:-right-px after:bottom-[-1px] after:top-[-1px] after:w-px after:bg-[var(--background)]',
                  }}
                  className={`flex w-full items-center rounded-[var(--radius)] border border-transparent py-1.5 text-[13px] text-[var(--muted)] hover:bg-[var(--primary-soft)] hover:text-[var(--foreground)] ${collapsed ? 'justify-center px-1.5' : 'mr-2 gap-2 px-2'}`}
                  key={item.path}
                  onClick={onNavigate}
                  params={{ orgSlug: currentOrg.slug, workspaceSlug: currentWorkspace.id }}
                  to={item.to}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {collapsed ? <span className="sr-only">{item.label}</span> : item.label}
                </Link>
              )
            })}
          </nav>
        ))}
      </div>
      <div className="absolute bottom-0 left-0 right-0 border-t border-[var(--border)] bg-[var(--card)] p-1.5" ref={accountMenuRef}>
        {accountOpen ? <AccountPanel collapsed={collapsed} currentOrg={currentOrg} currentWorkspace={currentWorkspace} isAdmin={isAdmin} userEmail={userEmail} userName={userName} /> : null}
        <button
          className={`flex w-full items-center rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-1.5 text-left hover:bg-[var(--primary-soft)] ${collapsed ? 'justify-center' : 'gap-2'}`}
          onClick={() => setAccountOpen((open) => !open)}
          type="button"
        >
          <div className="flex h-7 w-7 items-center justify-center rounded-[var(--radius)] bg-[var(--primary-soft)] text-[11px] font-semibold text-[var(--accent)]">
              {getInitials(userName)}
          </div>
          <div className={`min-w-0 flex-1 ${collapsed ? 'sr-only' : ''}`}>
            <div className="truncate text-xs font-medium leading-4 text-[var(--foreground)]">{userName}</div>
            <div className="truncate text-xs text-[var(--muted)]">{currentOrg.role}</div>
          </div>
          {collapsed ? null : <ChevronDown className={`h-3.5 w-3.5 text-[var(--muted)] transition-transform ${accountOpen ? 'rotate-180' : ''}`} />}
        </button>
      </div>
    </aside>
  )
}

function WorkspaceSwitcherPanel({ currentOrg, currentWorkspace, isAdmin, onClose, orgs }: { currentOrg: OrgMembership; currentWorkspace: Workspace; isAdmin: boolean; onClose: () => void; orgs: OrgMembership[] }) {
  const navigate = useNavigate()

  const handleOpenSettings = async (target: 'workspace' | 'organization') => {
    if (!isAdmin) return
    await navigate({
      params: { orgSlug: currentOrg.slug, workspaceSlug: currentWorkspace.id },
      to: target === 'workspace' ? '/dashboard/$orgSlug/$workspaceSlug/workspace-settings' : '/dashboard/$orgSlug/$workspaceSlug/organization-settings',
    })
    onClose()
  }

  const handleSelectWorkspace = async (org: OrgMembership, workspace: Workspace) => {
    persistLastWorkspace(org.slug, workspace.id)
    setWorkspaceId(workspace.id)
    await navigate({ params: { orgSlug: org.slug, workspaceSlug: workspace.id }, to: '/dashboard/$orgSlug/$workspaceSlug' })
    onClose()
  }

  return (
    <div className="absolute left-0 top-12 z-30 w-[22rem] max-w-[calc(100vw-2rem)] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] p-2 shadow-2xl">
      <div className="border-b border-[var(--border)] p-3">
        <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--muted)]">Current workspace</div>
        <div className="mt-2 flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-[var(--foreground)]">{currentWorkspace.name}</div>
            <div className="mt-1 text-xs text-[var(--muted)]">{currentOrg.slug} / {currentWorkspace.id}</div>
          </div>
          <Badge>{currentOrg.role}</Badge>
        </div>
      </div>

      <div className="max-h-64 overflow-y-auto p-2">
        {orgs.map((org) => (
          <div className="space-y-1 py-1" key={org.id}>
            <div className="px-2 py-1 font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--muted)]">{org.name}</div>
            {org.workspaces.map((workspace) => (
              <button
                className="flex w-full items-center justify-between rounded-[var(--radius)] px-2 py-2 text-left text-sm hover:bg-[var(--primary-soft)]"
                key={workspace.id}
                onClick={() => void handleSelectWorkspace(org, workspace)}
                type="button"
              >
                <span>{workspace.name}</span>
                {org.slug === currentOrg.slug && workspace.id === currentWorkspace.id ? <Badge>current</Badge> : null}
              </button>
            ))}
          </div>
        ))}
      </div>

      <div className="grid gap-2 border-t border-[var(--border)] p-2">
        <Button className="w-full justify-start whitespace-normal text-left" disabled={!isAdmin} onClick={() => void handleOpenSettings('workspace')} size="sm" variant="secondary">Workspace settings</Button>
        <Button className="w-full justify-start whitespace-normal text-left" disabled={!isAdmin} onClick={() => void handleOpenSettings('organization')} size="sm" variant="secondary">Org settings</Button>
      </div>
    </div>
  )
}

function AccountPanel({ collapsed, currentOrg, currentWorkspace, isAdmin, userEmail, userName }: { collapsed: boolean; currentOrg: OrgMembership; currentWorkspace: Workspace; isAdmin: boolean; userEmail: string; userName: string }) {
  const navigate = useNavigate()
  const logout = useLogout()

  const handleOpenOrganizationSettings = async () => {
    if (!isAdmin) return
    await navigate({
      params: { orgSlug: currentOrg.slug, workspaceSlug: currentWorkspace.id },
      to: '/dashboard/$orgSlug/$workspaceSlug/organization-settings',
    })
  }

  const handleLogout = async () => {
    try {
      await logout.mutateAsync()
      toast.success('Logged out')
      await navigate({ replace: true, to: '/login' })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not log out')
    }
  }

  return (
    <div className={`absolute bottom-[calc(100%+0.5rem)] z-20 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] p-1.5 shadow-2xl ${collapsed ? 'left-1 w-64' : 'left-2 right-2'}`}>
      <div className="border-b border-[var(--border)] p-2.5">
        <div className="text-sm font-semibold text-[var(--foreground)]">{userName}</div>
        <div className="mt-1 text-xs text-[var(--muted)]">{userEmail}</div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Badge>{currentOrg.slug}</Badge>
          <Badge>{currentWorkspace.name}</Badge>
        </div>
      </div>
      <div className="py-1.5">
        <AccountAction icon={UserRound} label="Profile" onClick={() => toast.info('Profile settings opened')} />
        <AccountAction icon={Settings} label="User preferences" onClick={() => toast.info('User preferences opened')} />
        <AccountAction icon={Building2} label="Switch workspace" onClick={() => toast.info('Use the workspace menu in the header')} />
        <AccountAction disabled={!isAdmin} icon={ShieldCheck} label="Organization settings" onClick={() => void handleOpenOrganizationSettings()} />
      </div>
      <div className="border-t border-[var(--border)] pt-1.5">
        <AccountAction danger disabled={logout.isPending} icon={LogOut} label="Log out" onClick={() => void handleLogout()} />
      </div>
    </div>
  )
}

function AccountAction({
  danger = false,
  disabled = false,
  icon: Icon,
  label,
  onClick,
}: {
  danger?: boolean
  disabled?: boolean
  icon: typeof UserRound
  label: string
  onClick: () => void
}) {
  return (
    <button
      className={`flex w-full items-center gap-2.5 rounded-[var(--radius)] px-2.5 py-1.5 text-left text-sm hover:bg-[var(--primary-soft)] disabled:pointer-events-none disabled:opacity-50 ${danger ? 'text-[var(--danger)]' : 'text-[var(--muted)] hover:text-[var(--foreground)]'}`}
      disabled={disabled}
      onClick={onClick}
      type="button"
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </button>
  )
}

function ShellFallback() {
  return (
    <div className="min-h-screen bg-[var(--background)] p-6 text-[var(--foreground)]">
      <div className="mx-auto max-w-5xl space-y-4">
        <Skeleton className="h-12 w-64" />
        <Skeleton className="h-96 w-full" />
      </div>
    </div>
  )
}

function getInitials(name: string): string {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('')
  return initials || 'U'
}
