import { z } from 'zod'

export const OcrFieldTypeSchema = z.enum(['string', 'number', 'integer', 'boolean', 'date'])
export const OcrRunStatusSchema = z.enum(['queued', 'running', 'succeeded', 'needs_review', 'failed', 'dead_lettered'])
export const OcrProviderSchema = z.enum(['anthropic', 'openai', 'google'])
export const OcrAttemptApiSchema = z.object({
  error: z.string().optional(),
  latencyMs: z.number(),
  modelId: z.string(),
})

export const OcrExtractorVersionApiSchema = z.object({
  confidencePolicyJson: z.unknown(),
  fallbackPolicyJson: z.unknown(),
  id: z.string(),
  inputTypes: z.array(z.string()),
  normalizationJson: z.unknown(),
  outputSchemaJson: z.unknown(),
  promptTemplate: z.string(),
  provider: OcrProviderSchema,
  providerConfigJson: z.unknown(),
  version: z.number().int(),
})

export const OcrExtractorApiSchema = z.object({
  createdAt: z.string(),
  description: z.string(),
  failureReason: z.string().nullable(),
  id: z.string(),
  latestVersion: OcrExtractorVersionApiSchema,
  name: z.string(),
  owner: z.string(),
  slug: z.string(),
  status: z.string(),
  tags: z.array(z.string()),
  updatedAt: z.string(),
  workspaceId: z.string(),
})

export const OcrBindingApiSchema = z.object({
  consumerId: z.string(),
  consumerName: z.string(),
  consumerType: z.string(),
  createdAt: z.string(),
  enabled: z.boolean(),
  extractorVersionId: z.string(),
  id: z.string(),
  lowConfidenceAction: z.string(),
  minConfidence: z.number(),
  name: z.string(),
  trigger: z.string(),
  triggerClassIds: z.array(z.string()),
  updatedAt: z.string(),
  workspaceId: z.string(),
})

export const OcrRunApiSchema = z.object({
  attempts: z.array(OcrAttemptApiSchema),
  bindingId: z.string().nullable(),
  completedAt: z.string().nullable(),
  confidence: z.number().nullable(),
  costUsd: z.number().nullable(),
  createdAt: z.string(),
  errorMessage: z.string().nullable(),
  extractorVersionId: z.string(),
  id: z.string(),
  inputTokens: z.number().int().nullable(),
  latencyMs: z.number().nullable(),
  modelId: z.string().nullable(),
  outputJson: z.unknown(),
  outputTokens: z.number().int().nullable(),
  provider: OcrProviderSchema,
  sourceType: z.string(),
  sourceUri: z.string(),
  status: OcrRunStatusSchema,
  workspaceId: z.string(),
})

export const OcrBuilderFieldSchema = z.object({
  description: z.string(),
  name: z.string(),
  required: z.boolean(),
  type: OcrFieldTypeSchema,
})

export const OcrTaxonomyClassSchema = z.object({
  createdAt: z.string(),
  description: z.string(),
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  updatedAt: z.string(),
  visibility: z.string(),
  workspaceId: z.string().nullable(),
})

export type OcrBindingApi = z.infer<typeof OcrBindingApiSchema>
export type OcrBuilderField = z.infer<typeof OcrBuilderFieldSchema>
export type OcrExtractorApi = z.infer<typeof OcrExtractorApiSchema>
export type OcrFieldType = z.infer<typeof OcrFieldTypeSchema>
export type OcrRunApi = z.infer<typeof OcrRunApiSchema>
export type OcrRunStatus = z.infer<typeof OcrRunStatusSchema>
export type OcrTaxonomyClass = z.infer<typeof OcrTaxonomyClassSchema>
