import { z } from 'zod'

export const OcrPipelineStatusSchema = z.enum(['enabled', 'draft', 'paused', 'failed'])
export const OcrProviderSchema = z.enum(['google_document_ai', 'nutrient', 'tesseract', 'custom'])
export const OcrBindingConsumerTypeSchema = z.enum(['tool', 'skill', 'agent', 'channel', 'kb_ingestion'])
export const OcrBindingTriggerSchema = z.enum(['attachment_received', 'tool_call', 'manual_run', 'kb_document_ingested', 'channel_event'])
export const OcrLowConfidenceActionSchema = z.enum(['fallback_provider', 'ask_human', 'skip', 'continue_with_warning'])

export const OcrPipelineSchema = z.object({
  agents: z.array(z.string()),
  averageLatencyMs: z.number(),
  description: z.string(),
  documentsProcessed: z.number(),
  failureReason: z.string().nullable(),
  id: z.string(),
  inputTypes: z.array(z.string()),
  name: z.string(),
  outputFormat: z.string(),
  owner: z.string(),
  provider: OcrProviderSchema,
  status: OcrPipelineStatusSchema,
  successRate: z.number(),
  tags: z.array(z.string()),
  updatedAt: z.string(),
})

export const OcrPipelineFormSchema = OcrPipelineSchema.omit({ id: true, updatedAt: true })

export const OcrBindingSchema = z.object({
  consumerName: z.string(),
  consumerType: OcrBindingConsumerTypeSchema,
  enabled: z.boolean(),
  extractorId: z.string(),
  extractorName: z.string(),
  id: z.string(),
  lowConfidenceAction: OcrLowConfidenceActionSchema,
  minConfidence: z.number(),
  name: z.string(),
  trigger: OcrBindingTriggerSchema,
  updatedAt: z.string(),
})

export const OcrBindingFormSchema = OcrBindingSchema.omit({ id: true, updatedAt: true })

export type OcrPipeline = z.infer<typeof OcrPipelineSchema>
export type OcrPipelineFormValues = z.infer<typeof OcrPipelineFormSchema>
export type OcrPipelineStatus = z.infer<typeof OcrPipelineStatusSchema>
export type OcrProvider = z.infer<typeof OcrProviderSchema>
export type OcrBinding = z.infer<typeof OcrBindingSchema>
export type OcrBindingConsumerType = z.infer<typeof OcrBindingConsumerTypeSchema>
export type OcrBindingFormValues = z.infer<typeof OcrBindingFormSchema>
export type OcrBindingTrigger = z.infer<typeof OcrBindingTriggerSchema>
export type OcrLowConfidenceAction = z.infer<typeof OcrLowConfidenceActionSchema>
