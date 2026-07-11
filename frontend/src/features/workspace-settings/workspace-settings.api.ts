import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { WorkspaceSettingsFormSchema, WorkspaceSettingsSchema, type WorkspaceSettings, type WorkspaceSettingsFormValues } from './workspace-settings.schema'

let mockWorkspaceSettings: WorkspaceSettings = {
  auditRetentionDays: 90,
  defaultModel: 'gpt-4.1-mini',
  environment: 'production',
  id: 'workspace-main',
  langfuseTracing: true,
  maxConversationTurns: 24,
  monthlyBudgetUsd: 2500,
  name: 'Main',
  piiScrubbing: true,
  readableId: 'main',
  redisCache: true,
  routingMode: 'skill_router',
  toolTimeoutMs: 12000,
  updatedAt: '2026-07-08T15:30:00Z',
  webhookBaseUrl: 'https://agent.eigencore.dev/agent',
}

async function fetchWorkspaceSettings(): Promise<WorkspaceSettings> {
  await new Promise((resolve) => setTimeout(resolve, 100))
  return WorkspaceSettingsSchema.parse(mockWorkspaceSettings)
}

async function updateWorkspaceSettings(values: WorkspaceSettingsFormValues): Promise<WorkspaceSettings> {
  await new Promise((resolve) => setTimeout(resolve, 160))
  const parsedValues = WorkspaceSettingsFormSchema.parse(values)
  mockWorkspaceSettings = WorkspaceSettingsSchema.parse({ ...mockWorkspaceSettings, ...parsedValues, updatedAt: new Date().toISOString() })
  return mockWorkspaceSettings
}

export function useWorkspaceSettings() {
  return useQuery({ queryFn: fetchWorkspaceSettings, queryKey: ['workspace-settings'] })
}

export function useUpdateWorkspaceSettings() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: updateWorkspaceSettings,
    onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['workspace-settings'] }),
  })
}
