import { lazy, Suspense, type ComponentType, type ReactNode } from 'react'

const AiChatPage = lazy(() => import('../features/ai-chat/ai-chat-page').then((module) => ({ default: module.AiChatPage })))
const DashboardPage = lazy(() => import('../features/dashboard/dashboard-page').then((module) => ({ default: module.DashboardPage })))
const LoginPage = lazy(() => import('../features/auth/login-page').then((module) => ({ default: module.LoginPage })))
const OrganizationSettingsPage = lazy(() =>
  import('../features/organization-settings/organization-settings-page').then((module) => ({ default: module.OrganizationSettingsPage })),
)
const RegisterPage = lazy(() => import('../features/auth/register-page').then((module) => ({ default: module.RegisterPage })))
const WorkspaceSettingsPage = lazy(() =>
  import('../features/workspace-settings/workspace-settings-page').then((module) => ({ default: module.WorkspaceSettingsPage })),
)
const MockDebugPage = lazy(() =>
  import('../features/mock-debug/mock-debug-page').then((module) => ({ default: module.MockDebugPage })),
)

export function AiChatRoutePage() {
  return <LazyRoute component={AiChatPage} />
}

export function DashboardRoutePage() {
  return <LazyRoute component={DashboardPage} />
}

export function LoginRoutePage() {
  return <LazyRoute component={LoginPage} />
}

export function RegisterRoutePage() {
  return <LazyRoute component={RegisterPage} />
}

export function OrganizationSettingsRoutePage() {
  return <LazyRoute component={OrganizationSettingsPage} />
}

export function WorkspaceSettingsRoutePage() {
  return <LazyRoute component={WorkspaceSettingsPage} />
}

export function MockDebugRoutePage() {
  return <LazyRoute component={MockDebugPage} />
}

function LazyRoute({ component: Component }: { component: ComponentType }) {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Component />
    </Suspense>
  )
}

function RouteFallback(): ReactNode {
  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] p-6">
      <div className="h-4 w-40 rounded-[var(--radius)] bg-[var(--primary-soft)]" />
      <div className="mt-4 h-24 rounded-[var(--radius)] bg-[var(--primary-soft)]" />
    </div>
  )
}
