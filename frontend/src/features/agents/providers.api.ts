import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { apiRequest } from '../../lib/api-client'

const ProviderModelSchema = z.object({
  contextWindow: z.number(),
  id: z.string(),
  label: z.string(),
  recommendedFor: z.array(z.string()),
})

const ProviderSchema = z.object({
  id: z.string(),
  label: z.string(),
  models: z.array(ProviderModelSchema),
  status: z.enum(['available', 'requires_secret']),
})

const ProvidersResponseSchema = z.array(ProviderSchema)

export type Provider = z.infer<typeof ProviderSchema>

async function fetchProviders(): Promise<Provider[]> {
  return apiRequest('/api/v1/llm/providers', { responseSchema: ProvidersResponseSchema })
}

export function useProviders() {
  return useQuery({ queryFn: fetchProviders, queryKey: ['providers'] })
}
