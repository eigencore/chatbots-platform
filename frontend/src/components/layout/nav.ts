import {
  Bot,
  Boxes,
  BrainCircuit,
  Cable,
  Database,
  FileText,
  FlaskConical,
  MessageSquareText,
  ScanText,
  ShieldCheck,
  Users,
  Wrench,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export type NavItem = {
  icon: LucideIcon
  label: string
  path: string
  to:
    | '/dashboard/$orgSlug/$workspaceSlug/agents'
    | '/dashboard/$orgSlug/$workspaceSlug/skills'
    | '/dashboard/$orgSlug/$workspaceSlug/prompts'
    | '/dashboard/$orgSlug/$workspaceSlug/tools'
    | '/dashboard/$orgSlug/$workspaceSlug/ocr'
    | '/dashboard/$orgSlug/$workspaceSlug/knowledge-bases'
    | '/dashboard/$orgSlug/$workspaceSlug/mcp-servers'
    | '/dashboard/$orgSlug/$workspaceSlug/channels'
    | '/dashboard/$orgSlug/$workspaceSlug/ai-chat'
    | '/dashboard/$orgSlug/$workspaceSlug/contacts'
    | '/dashboard/$orgSlug/$workspaceSlug/audit-logs'
    | '/dashboard/$orgSlug/$workspaceSlug/mock-debug'
}

export type NavGroup = {
  items: NavItem[]
  label: string
}

export const navGroups: NavGroup[] = [
  {
    label: 'Build',
    items: [
      { icon: Bot, label: 'Agents', path: 'agents', to: '/dashboard/$orgSlug/$workspaceSlug/agents' },
      { icon: BrainCircuit, label: 'Skills', path: 'skills', to: '/dashboard/$orgSlug/$workspaceSlug/skills' },
      { icon: FileText, label: 'Prompts', path: 'prompts', to: '/dashboard/$orgSlug/$workspaceSlug/prompts' },
      { icon: Wrench, label: 'Tools', path: 'tools', to: '/dashboard/$orgSlug/$workspaceSlug/tools' },
    ],
  },
  {
    label: 'Data',
    items: [
      { icon: Database, label: 'Knowledge Bases', path: 'knowledge-bases', to: '/dashboard/$orgSlug/$workspaceSlug/knowledge-bases' },
      { icon: ScanText, label: 'OCR', path: 'ocr', to: '/dashboard/$orgSlug/$workspaceSlug/ocr' },
      { icon: Boxes, label: 'MCP Servers', path: 'mcp-servers', to: '/dashboard/$orgSlug/$workspaceSlug/mcp-servers' },
    ],
  },
  {
    label: 'Channels',
    items: [
      { icon: Cable, label: 'Channels', path: 'channels', to: '/dashboard/$orgSlug/$workspaceSlug/channels' },
      { icon: MessageSquareText, label: 'AI Chat', path: 'ai-chat', to: '/dashboard/$orgSlug/$workspaceSlug/ai-chat' },
      { icon: Users, label: 'Contacts', path: 'contacts', to: '/dashboard/$orgSlug/$workspaceSlug/contacts' },
    ],
  },
  {
    label: 'Operate',
    items: [
      { icon: ShieldCheck, label: 'Audit Logs', path: 'audit-logs', to: '/dashboard/$orgSlug/$workspaceSlug/audit-logs' },
      { icon: FlaskConical, label: 'Mock Debug', path: 'mock-debug', to: '/dashboard/$orgSlug/$workspaceSlug/mock-debug' },
    ],
  },
]
