import { createRootRoute, createRoute, createRouter, Navigate, Outlet } from '@tanstack/react-router'
import { AppShell } from '../components/layout/app-shell'
import { getDefaultOrgSlug, getDefaultWorkspaceSlug } from '../lib/api-client'
import {
  AiChatRoutePage,
  DashboardRoutePage,
  LoginRoutePage,
  RegisterRoutePage,
  OrganizationSettingsRoutePage,
  WorkspaceSettingsRoutePage,
  MockDebugRoutePage,
} from './lazy-pages'

const rootRoute = createRootRoute({
  component: () => <Outlet />,
})

const dashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/dashboard/$orgSlug/$workspaceSlug',
  component: AppShell,
})

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  component: LoginRoutePage,
})

const registerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/register',
  component: RegisterRoutePage,
})

const dashboardIndexRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/',
  component: DashboardRoutePage,
})

const aiChatRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/ai-chat',
  component: AiChatRoutePage,
})

const workspaceSettingsRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/workspace-settings',
  component: WorkspaceSettingsRoutePage,
})

const organizationSettingsRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/organization-settings',
  component: OrganizationSettingsRoutePage,
})

const mockDebugRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/mock-debug',
  component: MockDebugRoutePage,
})

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: () => (
    <Navigate params={{ orgSlug: getDefaultOrgSlug(), workspaceSlug: getDefaultWorkspaceSlug() }} replace to="/dashboard/$orgSlug/$workspaceSlug" />
  ),
})

const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  registerRoute,
  dashboardRoute.addChildren([
    dashboardIndexRoute,
    aiChatRoute,
    workspaceSettingsRoute,
    organizationSettingsRoute,
    mockDebugRoute,
  ]),
])

export const router = createRouter({
  routeTree,
  defaultPreload: 'intent',
  defaultPreloadStaleTime: 1000 * 60 * 10,
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
