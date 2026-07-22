import { FlaskConical, MessageSquareText } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export type NavItem = {
  icon: LucideIcon
  label: string
  path: string
  to:
    | '/dashboard/$orgSlug/$workspaceSlug/ai-chat'
    | '/dashboard/$orgSlug/$workspaceSlug/mock-debug'
}

export type NavGroup = {
  items: NavItem[]
  label: string
}

export const navGroups: NavGroup[] = [
  {
    label: 'Chat',
    items: [
      { icon: MessageSquareText, label: 'AI Chat', path: 'ai-chat', to: '/dashboard/$orgSlug/$workspaceSlug/ai-chat' },
    ],
  },
  {
    label: 'Operate',
    items: [
      { icon: FlaskConical, label: 'Mock Debug', path: 'mock-debug', to: '/dashboard/$orgSlug/$workspaceSlug/mock-debug' },
    ],
  },
]
