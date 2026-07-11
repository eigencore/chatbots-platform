import { Link, Outlet, useNavigate, useParams } from '@tanstack/react-router'
import { Building2, ChevronDown, LogOut, PanelLeft, Settings, ShieldCheck, UserRound } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { EigenCoreMark } from '../brand/eigencore-mark'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { ThemeToggle } from './theme-toggle'
import { navGroups } from './nav'

export function AppShell() {
  const { orgSlug, workspaceSlug } = useParams({ from: '/dashboard/$orgSlug/$workspaceSlug' })
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false)
  const workspaceMenuRef = useRef<HTMLDivElement>(null)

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

  return (
    <div className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
      <Sidebar orgSlug={orgSlug} workspaceSlug={workspaceSlug} />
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
            onNavigate={() => setMobileNavOpen(false)}
            orgSlug={orgSlug}
            workspaceSlug={workspaceSlug}
          />
        </div>
      ) : null}

      <div className="lg:pl-56">
        <header className="sticky top-0 z-10 flex h-16 items-center justify-between border-b border-[var(--border)] bg-[var(--background)]/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <Button className="lg:hidden" onClick={() => setMobileNavOpen(true)} size="sm" variant="ghost">
              <PanelLeft className="h-4 w-4" />
            </Button>
            <div className="relative" ref={workspaceMenuRef}>
              <button
                className="flex items-center gap-3 rounded-[var(--radius)] border border-transparent px-2 py-1.5 text-left hover:border-[var(--border)] hover:bg-[var(--primary-soft)]"
                onClick={() => setWorkspaceMenuOpen((open) => !open)}
                type="button"
              >
                <div>
                  <div className="text-sm font-medium text-[var(--foreground)]">{workspaceSlug}</div>
                  <div className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--muted)]">{orgSlug}</div>
                </div>
                <ChevronDown className={`h-4 w-4 text-[var(--muted)] transition-transform ${workspaceMenuOpen ? 'rotate-180' : ''}`} />
              </button>
              {workspaceMenuOpen ? (
                <WorkspaceSwitcherPanel
                  onClose={() => setWorkspaceMenuOpen(false)}
                  orgSlug={orgSlug}
                  workspaceSlug={workspaceSlug}
                />
              ) : null}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge>Production-ready UI shell</Badge>
            <ThemeToggle />
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

type SidebarProps = {
  className?: string
  onNavigate?: () => void
  orgSlug: string
  workspaceSlug: string
}

function Sidebar({ className = 'hidden lg:block', onNavigate, orgSlug, workspaceSlug }: SidebarProps) {
  const [accountOpen, setAccountOpen] = useState(false)
  const accountMenuRef = useRef<HTMLDivElement>(null)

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
    <aside className={`fixed inset-y-0 left-0 w-56 border-r border-[var(--border)] bg-[var(--card)] ${className}`}>
      <div className="flex h-14 items-center border-b border-[var(--border)] px-4">
        <EigenCoreMark showWordmark />
      </div>
      <div className="absolute bottom-20 top-14 left-0 right-0 space-y-4 overflow-y-auto px-2.5 py-4">
        {navGroups.map((group) => (
          <nav key={group.label} aria-label={group.label} className="space-y-0.5">
            <div className="px-2 pb-1 font-mono text-[9px] uppercase tracking-[0.18em] text-[var(--muted-foreground)]">
              {group.label}
            </div>
            {group.items.map((item) => {
              const Icon = item.icon
              return (
                <Link
                  activeProps={{
                    className:
                      'border-[var(--accent)] bg-[var(--primary-active)] text-[var(--foreground)] shadow-[inset_3px_0_0_var(--accent)]',
                  }}
                  className="flex items-center gap-2.5 rounded-[var(--radius)] border border-transparent px-2.5 py-1.5 text-sm text-[var(--muted)] hover:bg-[var(--primary-soft)] hover:text-[var(--foreground)]"
                  key={item.path}
                  onClick={onNavigate}
                  params={{ orgSlug, workspaceSlug }}
                  to={item.to}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </Link>
              )
            })}
          </nav>
        ))}
      </div>
      <div className="absolute bottom-0 left-0 right-0 border-t border-[var(--border)] bg-[var(--card)] p-2" ref={accountMenuRef}>
        {accountOpen ? <AccountPanel orgSlug={orgSlug} workspaceSlug={workspaceSlug} /> : null}
        <button
          className="flex w-full items-center gap-2.5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-2 text-left hover:bg-[var(--primary-soft)]"
          onClick={() => setAccountOpen((open) => !open)}
          type="button"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-[var(--radius)] bg-[var(--primary-soft)] text-xs font-semibold text-[var(--accent)]">
            AR
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium leading-5 text-[var(--foreground)]">Alejandro R.</div>
            <div className="truncate text-xs text-[var(--muted)]">Platform Admin</div>
          </div>
          <ChevronDown className={`h-3.5 w-3.5 text-[var(--muted)] transition-transform ${accountOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>
    </aside>
  )
}

const fallbackWorkspace = { slug: 'main', name: 'Main', environment: 'prod' }
const fallbackOrganization = {
  slug: 'eigencore',
  name: 'EigenCore',
  workspaces: [
    fallbackWorkspace,
    { slug: 'support-lab', name: 'Support Lab', environment: 'dev' },
    { slug: 'risk-sandbox', name: 'Risk Sandbox', environment: 'stg' },
  ],
}

const mockOrganizations = [
  fallbackOrganization,
  {
    slug: 'cashea',
    name: 'Cashea',
    workspaces: [
      { slug: 'cx-prod', name: 'CX Prod', environment: 'prod' },
      { slug: 'ops-qa', name: 'Ops QA', environment: 'dev' },
    ],
  },
]

function WorkspaceSwitcherPanel({ onClose, orgSlug, workspaceSlug }: { onClose: () => void; orgSlug: string; workspaceSlug: string }) {
  const navigate = useNavigate()
  const currentOrg = mockOrganizations.find((org) => org.slug === orgSlug) ?? fallbackOrganization
  const currentWorkspace = currentOrg.workspaces.find((workspace) => workspace.slug === workspaceSlug) ?? fallbackWorkspace

  const handleSwitch = async (nextOrgSlug: string, nextWorkspaceSlug: string) => {
    await navigate({
      params: { orgSlug: nextOrgSlug, workspaceSlug: nextWorkspaceSlug },
      to: '/dashboard/$orgSlug/$workspaceSlug',
    })
    toast.success(`Switched to ${nextOrgSlug}/${nextWorkspaceSlug}`)
    onClose()
  }

  const handleOpenSettings = async (target: 'workspace' | 'organization') => {
    await navigate({
      params: { orgSlug, workspaceSlug },
      to: target === 'workspace' ? '/dashboard/$orgSlug/$workspaceSlug/workspace-settings' : '/dashboard/$orgSlug/$workspaceSlug/organization-settings',
    })
    onClose()
  }

  return (
    <div className="absolute left-0 top-12 z-30 w-[22rem] max-w-[calc(100vw-2rem)] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] p-2 shadow-2xl">
      <div className="border-b border-[var(--border)] p-3">
        <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--muted)]">Current workspace</div>
        <div className="mt-2 flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-[var(--foreground)]">{currentWorkspace.name}</div>
            <div className="mt-1 text-xs text-[var(--muted)]">{currentOrg.name} / {currentWorkspace.slug}</div>
          </div>
          <Badge>{currentWorkspace.environment}</Badge>
        </div>
      </div>

      <div className="max-h-80 overflow-y-auto py-2">
        {mockOrganizations.map((org) => (
          <div className="py-1" key={org.slug}>
            <div className="px-3 pb-1 font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--muted-foreground)]">{org.name}</div>
            {org.workspaces.map((workspace) => {
              const isCurrent = org.slug === orgSlug && workspace.slug === workspaceSlug
              return (
                <button
                  className={`flex w-full items-center justify-between gap-3 rounded-[var(--radius)] px-3 py-2 text-left text-sm hover:bg-[var(--primary-soft)] ${isCurrent ? 'bg-[var(--primary-soft)] text-[var(--foreground)]' : 'text-[var(--muted)] hover:text-[var(--foreground)]'}`}
                  key={`${org.slug}-${workspace.slug}`}
                  onClick={() => void handleSwitch(org.slug, workspace.slug)}
                  type="button"
                >
                  <span>
                    <span className="block font-medium">{workspace.name}</span>
                    <span className="mt-0.5 block font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)]">{org.slug}/{workspace.slug}</span>
                  </span>
                  <Badge>{workspace.environment}</Badge>
                </button>
              )
            })}
          </div>
        ))}
      </div>

      <div className="grid gap-2 border-t border-[var(--border)] p-2">
        <Button className="w-full justify-start whitespace-normal text-left" onClick={() => void handleOpenSettings('workspace')} size="sm" variant="secondary">Workspace settings</Button>
        <Button className="w-full justify-start whitespace-normal text-left" onClick={() => void handleOpenSettings('organization')} size="sm" variant="secondary">Org settings</Button>
      </div>
    </div>
  )
}

function AccountPanel({ orgSlug, workspaceSlug }: { orgSlug: string; workspaceSlug: string }) {
  const navigate = useNavigate()

  const handleOpenOrganizationSettings = async () => {
    await navigate({
      params: { orgSlug, workspaceSlug },
      to: '/dashboard/$orgSlug/$workspaceSlug/organization-settings',
    })
  }

  return (
    <div className="absolute bottom-[calc(100%+0.5rem)] left-2 right-2 z-20 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] p-1.5 shadow-2xl">
      <div className="border-b border-[var(--border)] p-2.5">
        <div className="text-sm font-semibold text-[var(--foreground)]">Alejandro R.</div>
        <div className="mt-1 text-xs text-[var(--muted)]">alejandro@eigencore.ai</div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Badge>{orgSlug}</Badge>
          <Badge>{workspaceSlug}</Badge>
        </div>
      </div>
      <div className="py-1.5">
        <AccountAction icon={UserRound} label="Profile" onClick={() => toast.info('Profile settings opened')} />
        <AccountAction icon={Settings} label="User preferences" onClick={() => toast.info('User preferences opened')} />
        <AccountAction icon={Building2} label="Switch workspace" onClick={() => toast.info('Workspace switcher opened')} />
        <AccountAction icon={ShieldCheck} label="Organization settings" onClick={() => void handleOpenOrganizationSettings()} />
      </div>
      <div className="border-t border-[var(--border)] pt-1.5">
        <AccountAction danger icon={LogOut} label="Log out" onClick={() => toast.success('Logged out mock action')} />
      </div>
    </div>
  )
}

function AccountAction({
  danger = false,
  icon: Icon,
  label,
  onClick,
}: {
  danger?: boolean
  icon: typeof UserRound
  label: string
  onClick: () => void
}) {
  return (
    <button
      className={`flex w-full items-center gap-2.5 rounded-[var(--radius)] px-2.5 py-1.5 text-left text-sm hover:bg-[var(--primary-soft)] ${danger ? 'text-[var(--danger)]' : 'text-[var(--muted)] hover:text-[var(--foreground)]'}`}
      onClick={onClick}
      type="button"
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </button>
  )
}
