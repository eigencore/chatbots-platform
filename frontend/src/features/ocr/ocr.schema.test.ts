import { describe, expect, it } from 'vitest'
import { OcrBindingApiSchema, OcrBuilderFieldSchema, OcrExtractorApiSchema, OcrRunApiSchema, OcrTaxonomyClassSchema } from './ocr.schema'

describe('OCR API schemas', () => {
  it('accepts the documented extractor response', () => {
    const extractor = {
      createdAt: '2026-07-10T10:00:00Z',
      description: 'Invoice extractor',
      failureReason: null,
      id: 'extractor-1',
      latestVersion: {
        confidencePolicyJson: {},
        fallbackPolicyJson: {},
        id: 'version-1',
        inputTypes: ['pdf', 'png'],
        normalizationJson: {},
        outputSchemaJson: { type: 'object' },
        promptTemplate: 'Extract invoice fields.',
        provider: 'openai',
        providerConfigJson: {},
        version: 1,
      },
      name: 'Invoice Extractor',
      owner: 'Ops',
      slug: 'invoice-extractor',
      status: 'draft',
      tags: ['invoice'],
      updatedAt: '2026-07-10T10:00:00Z',
      workspaceId: 'main',
    }

    expect(OcrExtractorApiSchema.parse(extractor).latestVersion.provider).toBe('openai')
  })

  it('accepts documented binding and run responses', () => {
    expect(OcrBindingApiSchema.parse({
      consumerId: 'agent-1',
      consumerName: 'Support',
      consumerType: 'agent',
      createdAt: '2026-07-10T10:00:00Z',
      enabled: true,
      extractorVersionId: 'version-1',
      id: 'binding-1',
      lowConfidenceAction: 'ask_human',
      minConfidence: 0.8,
      name: 'Support attachments',
      trigger: 'invoice',
      triggerClassIds: ['invoice'],
      updatedAt: '2026-07-10T10:00:00Z',
      workspaceId: 'main',
    }).enabled).toBe(true)

    expect(OcrRunApiSchema.parse({
      attempts: [{ latencyMs: 1200, modelId: 'anthropic/claude-sonnet-4-5' }],
      bindingId: null,
      completedAt: null,
      confidence: null,
      costUsd: null,
      createdAt: '2026-07-10T10:00:00Z',
      errorMessage: null,
      extractorVersionId: 'version-1',
      id: 'run-1',
      inputTokens: null,
      latencyMs: null,
      modelId: null,
      outputJson: {},
      outputTokens: null,
      provider: 'anthropic',
      sourceType: 'gcs',
      sourceUri: 'gs://bucket/file.pdf',
      status: 'queued',
      workspaceId: 'main',
    }).status).toBe('queued')
  })

  it('accepts documented taxonomy class responses', () => {
    expect(OcrTaxonomyClassSchema.parse({
      createdAt: '2026-07-10T10:00:00Z',
      description: 'Vendor invoice',
      id: 'class-1',
      name: 'Invoice',
      slug: 'invoice',
      updatedAt: '2026-07-10T10:00:00Z',
      visibility: 'platform',
      workspaceId: null,
    }).slug).toBe('invoice')
  })
})

describe('OcrBuilderFieldSchema', () => {
  it('validates extractor builder fields', () => {
    expect(OcrBuilderFieldSchema.parse({ description: 'Amount', name: 'amount', required: true, type: 'number' }).type).toBe('number')
  })
})
