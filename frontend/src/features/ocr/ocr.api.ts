import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { apiRequest, getWorkspaceId } from '../../lib/api-client'
import {
  OcrBindingApiSchema,
  OcrExtractorApiSchema,
  OcrRunApiSchema,
  OcrTaxonomyClassSchema,
  type OcrBindingApi,
  type OcrExtractorApi,
  type OcrRunApi,
  type OcrTaxonomyClass,
} from './ocr.schema'

const OcrExtractorsResponseSchema = z.array(OcrExtractorApiSchema)
const OcrBindingsResponseSchema = z.array(OcrBindingApiSchema)
const OcrRunsResponseSchema = z.array(OcrRunApiSchema)
const OcrTaxonomyClassesResponseSchema = z.array(OcrTaxonomyClassSchema)

async function fetchOcrExtractors(): Promise<OcrExtractorApi[]> {
  return apiRequest('/api/v1/ocr/extractors', { responseSchema: OcrExtractorsResponseSchema })
}

async function fetchOcrBindings(): Promise<OcrBindingApi[]> {
  return apiRequest('/api/v1/ocr/bindings', { responseSchema: OcrBindingsResponseSchema })
}

async function fetchOcrRuns(): Promise<OcrRunApi[]> {
  return apiRequest('/api/v1/ocr/runs', { responseSchema: OcrRunsResponseSchema })
}

async function fetchOcrTaxonomyClasses(): Promise<OcrTaxonomyClass[]> {
  return apiRequest('/api/v1/ocr/taxonomy-classes', { responseSchema: OcrTaxonomyClassesResponseSchema })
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
  return useQuery({ queryFn: fetchOcrTaxonomyClasses, queryKey: ['ocr-taxonomy-classes', getWorkspaceId()] })
}
