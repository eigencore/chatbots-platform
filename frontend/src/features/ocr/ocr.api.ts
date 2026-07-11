import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import {
  OcrBindingFormSchema,
  OcrBindingSchema,
  OcrPipelineFormSchema,
  OcrPipelineSchema,
  type OcrBinding,
  type OcrBindingFormValues,
  type OcrPipeline,
  type OcrPipelineFormValues,
  type OcrPipelineStatus,
  type OcrProvider,
} from './ocr.schema'

let mockOcrPipelines: OcrPipeline[] = [
  {
    agents: ['Support Core'],
    averageLatencyMs: 1840,
    description: 'Extracts invoice fields, due dates, payment references and totals from customer uploads.',
    documentsProcessed: 12840,
    failureReason: null,
    id: 'ocr-invoice-extraction',
    inputTypes: ['pdf', 'jpg', 'png'],
    name: 'Invoice Extraction',
    outputFormat: 'structured_json',
    owner: 'CX Ops',
    provider: 'google_document_ai',
    status: 'enabled',
    successRate: 98.4,
    tags: ['invoices', 'support', 'payments'],
    updatedAt: '2026-07-08T12:40:00Z',
  },
  {
    agents: ['Risk Triage'],
    averageLatencyMs: 3120,
    description: 'Reads identity documents and extracts normalized fields for manual risk review.',
    documentsProcessed: 3920,
    failureReason: null,
    id: 'ocr-id-review',
    inputTypes: ['jpg', 'png', 'pdf'],
    name: 'Identity Review OCR',
    outputFormat: 'json_with_confidence',
    owner: 'Risk',
    provider: 'nutrient',
    status: 'enabled',
    successRate: 96.1,
    tags: ['identity', 'risk'],
    updatedAt: '2026-07-07T18:25:00Z',
  },
  {
    agents: [],
    averageLatencyMs: 940,
    description: 'Low-cost plain text extractor for internal QA attachments and transcripts.',
    documentsProcessed: 860,
    failureReason: null,
    id: 'ocr-plain-text',
    inputTypes: ['pdf', 'txt'],
    name: 'Plain Text Extractor',
    outputFormat: 'plain_text',
    owner: 'Quality',
    provider: 'tesseract',
    status: 'draft',
    successRate: 91.7,
    tags: ['qa', 'internal'],
    updatedAt: '2026-07-06T10:00:00Z',
  },
  {
    agents: ['Support Core'],
    averageLatencyMs: 0,
    description: 'Legacy receipt parser retained while the invoice pipeline replaces it.',
    documentsProcessed: 0,
    failureReason: 'Missing processor configuration for staging workspace.',
    id: 'ocr-receipt-legacy',
    inputTypes: ['pdf', 'jpg'],
    name: 'Receipt Parser Legacy',
    outputFormat: 'legacy_json',
    owner: 'Platform Ops',
    provider: 'custom',
    status: 'failed',
    successRate: 0,
    tags: ['legacy', 'receipts'],
    updatedAt: '2026-07-01T09:10:00Z',
  },
]

const OcrPipelinesResponseSchema = z.array(OcrPipelineSchema)
const OcrBindingsResponseSchema = z.array(OcrBindingSchema)

let mockOcrBindings: OcrBinding[] = [
  {
    consumerName: 'extract_invoice_fields',
    consumerType: 'tool',
    enabled: true,
    extractorId: 'ocr-invoice-extraction',
    extractorName: 'Invoice Extraction',
    id: 'binding-invoice-tool',
    lowConfidenceAction: 'fallback_provider',
    minConfidence: 0.86,
    name: 'Invoice tool extraction',
    trigger: 'tool_call',
    updatedAt: '2026-07-08T12:50:00Z',
  },
  {
    consumerName: 'Payment Support',
    consumerType: 'skill',
    enabled: true,
    extractorId: 'ocr-invoice-extraction',
    extractorName: 'Invoice Extraction',
    id: 'binding-payment-skill',
    lowConfidenceAction: 'ask_human',
    minConfidence: 0.82,
    name: 'Payment support attachments',
    trigger: 'attachment_received',
    updatedAt: '2026-07-07T15:40:00Z',
  },
  {
    consumerName: 'Support Policy Library',
    consumerType: 'kb_ingestion',
    enabled: false,
    extractorId: 'ocr-plain-text',
    extractorName: 'Plain Text Extractor',
    id: 'binding-kb-ingestion',
    lowConfidenceAction: 'continue_with_warning',
    minConfidence: 0.7,
    name: 'Document ingestion text extraction',
    trigger: 'kb_document_ingested',
    updatedAt: '2026-07-06T11:10:00Z',
  },
]

type OcrPipelineFilters = {
  provider: OcrProvider | 'all'
  query: string
  status: OcrPipelineStatus | 'all'
}

type OcrBindingFilters = {
  query: string
}

async function createOcrPipeline(values: OcrPipelineFormValues): Promise<OcrPipeline> {
  await new Promise((resolve) => setTimeout(resolve, 160))
  const parsedValues = OcrPipelineFormSchema.parse(values)
  const pipeline = OcrPipelineSchema.parse({
    ...parsedValues,
    id: `ocr-${parsedValues.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now()}`,
    updatedAt: new Date().toISOString(),
  })
  mockOcrPipelines = [pipeline, ...mockOcrPipelines]
  return pipeline
}

async function updateOcrPipeline(pipelineId: string, values: OcrPipelineFormValues): Promise<OcrPipeline> {
  await new Promise((resolve) => setTimeout(resolve, 160))
  const parsedValues = OcrPipelineFormSchema.parse(values)
  const existingPipeline = mockOcrPipelines.find((pipeline) => pipeline.id === pipelineId)

  if (!existingPipeline) {
    throw new Error('OCR pipeline not found')
  }

  const updatedPipeline = OcrPipelineSchema.parse({ ...existingPipeline, ...parsedValues, updatedAt: new Date().toISOString() })
  mockOcrPipelines = mockOcrPipelines.map((pipeline) => (pipeline.id === pipelineId ? updatedPipeline : pipeline))
  return updatedPipeline
}

async function fetchOcrBindings(filters: OcrBindingFilters): Promise<OcrBinding[]> {
  await new Promise((resolve) => setTimeout(resolve, 100))
  const normalizedQuery = filters.query.trim().toLowerCase()
  const filteredBindings = mockOcrBindings.filter((binding) => {
    if (normalizedQuery.length === 0) return true
    return [binding.name, binding.consumerName, binding.consumerType, binding.extractorName, binding.trigger].some((value) =>
      value.toLowerCase().includes(normalizedQuery),
    )
  })

  return OcrBindingsResponseSchema.parse(filteredBindings)
}

async function createOcrBinding(values: OcrBindingFormValues): Promise<OcrBinding> {
  await new Promise((resolve) => setTimeout(resolve, 160))
  const parsedValues = OcrBindingFormSchema.parse(values)
  const binding = OcrBindingSchema.parse({
    ...parsedValues,
    id: `binding-${parsedValues.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now()}`,
    updatedAt: new Date().toISOString(),
  })
  mockOcrBindings = [binding, ...mockOcrBindings]
  return binding
}

async function updateOcrBinding(bindingId: string, values: OcrBindingFormValues): Promise<OcrBinding> {
  await new Promise((resolve) => setTimeout(resolve, 160))
  const parsedValues = OcrBindingFormSchema.parse(values)
  const existingBinding = mockOcrBindings.find((binding) => binding.id === bindingId)

  if (!existingBinding) {
    throw new Error('OCR binding not found')
  }

  const updatedBinding = OcrBindingSchema.parse({ ...existingBinding, ...parsedValues, updatedAt: new Date().toISOString() })
  mockOcrBindings = mockOcrBindings.map((binding) => (binding.id === bindingId ? updatedBinding : binding))
  return updatedBinding
}

async function fetchOcrPipelines(filters: OcrPipelineFilters): Promise<OcrPipeline[]> {
  await new Promise((resolve) => setTimeout(resolve, 100))

  const normalizedQuery = filters.query.trim().toLowerCase()
  const filteredPipelines = mockOcrPipelines.filter((pipeline) => {
    const matchesProvider = filters.provider === 'all' || pipeline.provider === filters.provider
    const matchesStatus = filters.status === 'all' || pipeline.status === filters.status
    const matchesQuery =
      normalizedQuery.length === 0 ||
      [
        pipeline.name,
        pipeline.description,
        pipeline.owner,
        pipeline.provider,
        pipeline.outputFormat,
        ...pipeline.inputTypes,
        ...pipeline.tags,
        ...pipeline.agents,
      ].some((value) => value.toLowerCase().includes(normalizedQuery))

    return matchesProvider && matchesStatus && matchesQuery
  })

  return OcrPipelinesResponseSchema.parse(filteredPipelines)
}

export function useOcrPipelines(filters: OcrPipelineFilters) {
  return useQuery({
    queryFn: () => fetchOcrPipelines(filters),
    queryKey: ['ocr-pipelines', filters],
  })
}

export function useOcrBindings(filters: OcrBindingFilters) {
  return useQuery({
    queryFn: () => fetchOcrBindings(filters),
    queryKey: ['ocr-bindings', filters],
  })
}

export function useCreateOcrPipeline() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: createOcrPipeline, onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['ocr-pipelines'] }) })
}

export function useUpdateOcrPipeline() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ pipelineId, values }: { pipelineId: string; values: OcrPipelineFormValues }) => updateOcrPipeline(pipelineId, values),
    onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['ocr-pipelines'] }),
  })
}

export function useCreateOcrBinding() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: createOcrBinding, onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['ocr-bindings'] }) })
}

export function useUpdateOcrBinding() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ bindingId, values }: { bindingId: string; values: OcrBindingFormValues }) => updateOcrBinding(bindingId, values),
    onSuccess: async () => queryClient.invalidateQueries({ queryKey: ['ocr-bindings'] }),
  })
}
