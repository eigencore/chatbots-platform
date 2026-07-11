import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { apiRequest, getWorkspaceId } from '../../lib/api-client'
import {
  OcrBindingApiSchema,
  OcrExtractorApiSchema,
  OcrRunApiSchema,
  type OcrBindingApi,
  type OcrExtractorApi,
  type OcrRunApi,
  type OcrTaxonomyClass,
} from './ocr.schema'

const OcrExtractorsResponseSchema = z.array(OcrExtractorApiSchema)
const OcrBindingsResponseSchema = z.array(OcrBindingApiSchema)
const OcrRunsResponseSchema = z.array(OcrRunApiSchema)

const taxonomyClasses: OcrTaxonomyClass[] = [
  { description: 'Receipts, vouchers, or payment confirmations uploaded by customers.', id: 'payment_receipt', label: 'Payment receipt' },
  { description: 'Government IDs, passports, driver licenses, or identity verification documents.', id: 'id_document', label: 'ID document' },
  { description: 'Vendor invoices, bills, or statements with totals and due dates.', id: 'invoice', label: 'Invoice' },
]

async function fetchOcrExtractors(): Promise<OcrExtractorApi[]> {
  return apiRequest('/api/v1/ocr/extractors', { responseSchema: OcrExtractorsResponseSchema })
}

async function fetchOcrBindings(): Promise<OcrBindingApi[]> {
  return apiRequest('/api/v1/ocr/bindings', { responseSchema: OcrBindingsResponseSchema })
}

async function fetchOcrRuns(): Promise<OcrRunApi[]> {
  return apiRequest('/api/v1/ocr/runs', { responseSchema: OcrRunsResponseSchema })
}

export function useOcrExtractors() {
  return useQuery({ queryFn: fetchOcrExtractors, queryKey: ['ocr-extractors', getWorkspaceId()] })
}

export function useOcrBindings() {
  return useQuery({ queryFn: fetchOcrBindings, queryKey: ['ocr-bindings', getWorkspaceId()] })
}

export function useOcrRuns() {
  return useQuery({ queryFn: fetchOcrRuns, queryKey: ['ocr-runs', getWorkspaceId()] })
}

export function useOcrTaxonomyClasses() {
  return useQuery({ queryFn: async () => taxonomyClasses, queryKey: ['ocr-taxonomy-classes', getWorkspaceId()] })
}
