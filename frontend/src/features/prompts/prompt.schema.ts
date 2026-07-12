import { z } from 'zod'

export const PromptStatusSchema = z.enum(['published', 'draft', 'archived'])
export const PromptApiStatusSchema = z.enum(['published', 'draft', 'archived', 'deleted'])
export const PromptEditorModeSchema = z.enum(['markdown', 'xml', 'plain'])

export const PromptSchema = z.object({
  agent: z.string(),
  description: z.string(),
  editorMode: PromptEditorModeSchema,
  folder: z.string(),
  gitCommitSha: z.string().nullable().optional(),
  id: z.string(),
  name: z.string(),
  owner: z.string(),
  status: PromptStatusSchema,
  tags: z.array(z.string()),
  template: z.string(),
  updatedAt: z.string(),
  variables: z.array(z.string()),
  version: z.string(),
  versionId: z.string().optional(),
})

export const PromptFormSchema = PromptSchema.omit({ id: true, updatedAt: true })

export const PromptApiSchema = z.object({
  agent: z.string(),
  createdAt: z.string(),
  description: z.string(),
  editorMode: PromptEditorModeSchema,
  folder: z.string(),
  gitCommitSha: z.string().nullable(),
  id: z.string(),
  name: z.string(),
  owner: z.string(),
  slug: z.string(),
  status: PromptApiStatusSchema,
  tags: z.array(z.string()),
  template: z.string(),
  updatedAt: z.string(),
  variables: z.array(z.string()),
  version: z.string(),
  versionId: z.string(),
  workspaceId: z.string(),
})

export const PromptVersionSchema = z.object({
  changeSummary: z.string(),
  createdAt: z.string(),
  createdBy: z.string(),
  editorMode: PromptEditorModeSchema,
  gitCommitSha: z.string().nullable(),
  id: z.string(),
  promptId: z.string(),
  template: z.string(),
  variables: z.array(z.string()),
  version: z.string(),
})

export const PromptAuditEventSchema = z.object({
  action: z.string(),
  actorEmail: z.string(),
  actorId: z.string(),
  createdAt: z.string(),
  diff: z.string(),
  gitCommitSha: z.string().nullable(),
  id: z.string(),
  promptId: z.string().nullable(),
  promptVersionId: z.string().nullable(),
})

export type Prompt = z.infer<typeof PromptSchema>
export type PromptAuditEvent = z.infer<typeof PromptAuditEventSchema>
export type PromptApi = z.infer<typeof PromptApiSchema>
export type PromptEditorMode = z.infer<typeof PromptEditorModeSchema>
export type PromptFormValues = z.infer<typeof PromptFormSchema>
export type PromptStatus = z.infer<typeof PromptStatusSchema>
export type PromptVersion = z.infer<typeof PromptVersionSchema>
