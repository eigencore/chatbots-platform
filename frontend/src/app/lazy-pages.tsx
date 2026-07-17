import { lazy, Suspense, type ComponentType, type ReactNode } from 'react'

const AgentsPage = lazy(() => import('../features/agents/agents-page').then((module) => ({ default: module.AgentsPage })))
const AiChatPage = lazy(() => import('../features/ai-chat/ai-chat-page').then((module) => ({ default: module.AiChatPage })))
const AuditLogsPage = lazy(() => import('../features/audit-logs/audit-logs-page').then((module) => ({ default: module.AuditLogsPage })))
const ChannelsPage = lazy(() => import('../features/channels/channels-page').then((module) => ({ default: module.ChannelsPage })))
const ContactsPage = lazy(() => import('../features/contacts/contacts-page').then((module) => ({ default: module.ContactsPage })))
const DashboardPage = lazy(() => import('../features/dashboard/dashboard-page').then((module) => ({ default: module.DashboardPage })))
const LoginPage = lazy(() => import('../features/auth/login-page').then((module) => ({ default: module.LoginPage })))
const KnowledgeBasesPage = lazy(() =>
  import('../features/knowledge-bases/knowledge-bases-page').then((module) => ({ default: module.KnowledgeBasesPage })),
)
const OcrPage = lazy(() => import('../features/ocr/ocr-page').then((module) => ({ default: module.OcrPage })))
const OrganizationSettingsPage = lazy(() =>
  import('../features/organization-settings/organization-settings-page').then((module) => ({ default: module.OrganizationSettingsPage })),
)
const McpServersPage = lazy(() =>
  import('../features/mcp-servers/mcp-servers-page').then((module) => ({ default: module.McpServersPage })),
)
const PromptsPage = lazy(() => import('../features/prompts/prompts-page').then((module) => ({ default: module.PromptsPage })))
const RegisterPage = lazy(() => import('../features/auth/register-page').then((module) => ({ default: module.RegisterPage })))
const SkillsPage = lazy(() => import('../features/skills/skills-page').then((module) => ({ default: module.SkillsPage })))
const ToolsPage = lazy(() => import('../features/tools/tools-page').then((module) => ({ default: module.ToolsPage })))
const WorkspaceSettingsPage = lazy(() =>
  import('../features/workspace-settings/workspace-settings-page').then((module) => ({ default: module.WorkspaceSettingsPage })),
)
const MockDebugPage = lazy(() =>
  import('../features/mock-debug/mock-debug-page').then((module) => ({ default: module.MockDebugPage })),
)

export function AgentsRoutePage() {
  return <LazyRoute component={AgentsPage} />
}

export function AiChatRoutePage() {
  return <LazyRoute component={AiChatPage} />
}

export function AuditLogsRoutePage() {
  return <LazyRoute component={AuditLogsPage} />
}

export function DashboardRoutePage() {
  return <LazyRoute component={DashboardPage} />
}

export function ChannelsRoutePage() {
  return <LazyRoute component={ChannelsPage} />
}

export function ContactsRoutePage() {
  return <LazyRoute component={ContactsPage} />
}

export function KnowledgeBasesRoutePage() {
  return <LazyRoute component={KnowledgeBasesPage} />
}

export function LoginRoutePage() {
  return <LazyRoute component={LoginPage} />
}

export function OcrRoutePage() {
  return <LazyRoute component={OcrPage} />
}

export function OrganizationSettingsRoutePage() {
  return <LazyRoute component={OrganizationSettingsPage} />
}

export function McpServersRoutePage() {
  return <LazyRoute component={McpServersPage} />
}

export function PromptsRoutePage() {
  return <LazyRoute component={PromptsPage} />
}

export function RegisterRoutePage() {
  return <LazyRoute component={RegisterPage} />
}

export function SkillsRoutePage() {
  return <LazyRoute component={SkillsPage} />
}

export function ToolsRoutePage() {
  return <LazyRoute component={ToolsPage} />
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
