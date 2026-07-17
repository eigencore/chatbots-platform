import { createRootRoute, createRoute, createRouter, Navigate, Outlet } from '@tanstack/react-router'
import { AppShell } from '../components/layout/app-shell'
import { getDefaultOrgSlug, getDefaultWorkspaceSlug } from '../lib/api-client'
import {
  AgentsRoutePage,
  AiChatRoutePage,
  AuditLogsRoutePage,
  ChannelsRoutePage,
  ContactsRoutePage,
  DashboardRoutePage,
  KnowledgeBasesRoutePage,
  LoginRoutePage,
  McpServersRoutePage,
  OcrRoutePage,
  OrganizationSettingsRoutePage,
  PromptsRoutePage,
  RegisterRoutePage,
  SkillsRoutePage,
  ToolsRoutePage,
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

const agentsRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/agents',
  component: AgentsRoutePage,
})

const promptsRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/prompts',
  component: PromptsRoutePage,
})

const toolsRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/tools',
  component: ToolsRoutePage,
})

const skillsRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/skills',
  component: SkillsRoutePage,
})

const knowledgeBasesRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/knowledge-bases',
  component: KnowledgeBasesRoutePage,
})

const ocrRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/ocr',
  component: OcrRoutePage,
})

const mcpServersRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/mcp-servers',
  component: McpServersRoutePage,
})

const channelsRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/channels',
  component: ChannelsRoutePage,
})

const aiChatRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/ai-chat',
  component: AiChatRoutePage,
})

const contactsRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/contacts',
  component: ContactsRoutePage,
})

const auditLogsRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: '/audit-logs',
  component: AuditLogsRoutePage,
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
    agentsRoute,
    promptsRoute,
    toolsRoute,
    skillsRoute,
    knowledgeBasesRoute,
    ocrRoute,
    mcpServersRoute,
    channelsRoute,
    aiChatRoute,
    contactsRoute,
    auditLogsRoute,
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
