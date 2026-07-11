import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'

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

const mockProviders: Provider[] = [
  {
    id: 'anthropic',
    label: 'Anthropic',
    models: [
      { contextWindow: 200_000, id: 'anthropic/claude-sonnet-4-5', label: 'Claude Sonnet 4.5', recommendedFor: ['support agents', 'tool use', 'complex routing'] },
      { contextWindow: 200_000, id: 'anthropic/claude-haiku-4-5', label: 'Claude Haiku 4.5', recommendedFor: ['fast triage', 'low latency'] },
    ],
    status: 'available',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    models: [
      { contextWindow: 1_000_000, id: 'openai/gpt-4.1', label: 'GPT-4.1', recommendedFor: ['analysis', 'broad compatibility'] },
      { contextWindow: 1_000_000, id: 'openai/gpt-4.1-mini', label: 'GPT-4.1 Mini', recommendedFor: ['cost-sensitive routing', 'structured outputs'] },
    ],
    status: 'available',
  },
  {
    id: 'google',
    label: 'Google',
    models: [
      { contextWindow: 1_000_000, id: 'google/gemini-2.5-pro', label: 'Gemini 2.5 Pro', recommendedFor: ['long context', 'document workflows'] },
      { contextWindow: 1_000_000, id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash', recommendedFor: ['fast QA', 'summaries'] },
    ],
    status: 'requires_secret',
  },
]

async function fetchProviders(): Promise<Provider[]> {
  await new Promise((resolve) => setTimeout(resolve, 80))
  return ProvidersResponseSchema.parse(mockProviders)
}

export function useProviders() {
  return useQuery({ queryFn: fetchProviders, queryKey: ['providers'] })
}
