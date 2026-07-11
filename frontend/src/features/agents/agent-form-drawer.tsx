import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '../../components/ui/button'
import { Drawer } from '../../components/ui/drawer'
import { Input } from '../../components/ui/input'
import { Select } from '../../components/ui/select'
import { Textarea } from '../../components/ui/textarea'
import { AgentFormSchema, type Agent, type AgentFormValues, type AgentRoutingMode } from './agent.schema'
import { useCreateAgent, useUpdateAgent } from './agents.api'
import { useProviders } from './providers.api'

type AgentFormDrawerProps = {
  agent: Agent | null
  mode: 'create' | 'edit'
  onClose: () => void
  open: boolean
}

type FormState = {
  color: string
  description: string
  enableKbPreretrieval: boolean
  icon: string
  kbIds: string
  maxSteps: string
  mcpServerIds: string
  model: string
  name: string
  promptName: string
  promptVersion: string
  routingMode: AgentRoutingMode
  skillIds: string
  soulEnabled: boolean
  soulModel: string
  soulPromptName: string
  soulPromptVersion: string
  soulTemperature: string
  subagentIds: string
  temperature: string
  toolIds: string
}

type FormErrors = Partial<Record<keyof FormState, string>>

const defaultFormState: FormState = {
  color: '#4A70A9',
  description: '',
  enableKbPreretrieval: false,
  icon: 'robot',
  kbIds: '',
  maxSteps: '10',
  mcpServerIds: '',
  model: 'anthropic/claude-sonnet-4-5',
  name: '',
  promptName: '',
  promptVersion: '',
  routingMode: 'tool_use',
  skillIds: '',
  soulEnabled: false,
  soulModel: '',
  soulPromptName: '',
  soulPromptVersion: '',
  soulTemperature: '',
  subagentIds: '',
  temperature: '',
  toolIds: '',
}

export function AgentFormDrawer({ agent, mode, onClose, open }: AgentFormDrawerProps) {
  const [formState, setFormState] = useState<FormState>(() => getInitialState(agent))
  const [errors, setErrors] = useState<FormErrors>({})
  const createAgent = useCreateAgent()
  const updateAgent = useUpdateAgent()
  const providersQuery = useProviders()
  const isSubmitting = createAgent.isPending || updateAgent.isPending
  const modelOptions = providersQuery.data?.flatMap((provider) => provider.models.map((model) => ({ ...model, provider }))) ?? []

  useEffect(() => {
    if (open) {
      setErrors({})
      setFormState(getInitialState(agent))
    }
  }, [agent, open])

  const handleClose = () => {
    setErrors({})
    setFormState(getInitialState(agent))
    onClose()
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const parsed = parseFormState(formState)

    if (!parsed.success) {
      setErrors(parsed.errors)
      return
    }

    setErrors({})

    try {
      if (mode === 'create') {
        await createAgent.mutateAsync(parsed.values)
        toast.success('Agent created')
      } else if (agent) {
        await updateAgent.mutateAsync({ agentId: agent.id, values: parsed.values })
        toast.success('Agent updated')
      }
      handleClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save agent')
    }
  }

  return (
    <Drawer onClose={handleClose} open={open} title={mode === 'create' ? 'New agent' : 'Edit agent'}>
      <form className="space-y-6" onSubmit={handleSubmit}>
        <FormSection title="Basic">
          <Field label="Name" name="name" error={errors.name}>
            <Input onChange={(event) => setFormState({ ...formState, name: event.target.value })} value={formState.name} />
          </Field>
          <Field label="Description" name="description" error={errors.description}>
            <Textarea
              onChange={(event) => setFormState({ ...formState, description: event.target.value })}
              placeholder="What does this agent do?"
              value={formState.description}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Icon" name="icon" error={errors.icon}>
              <Input onChange={(event) => setFormState({ ...formState, icon: event.target.value })} value={formState.icon} />
            </Field>
            <Field label="Color" name="color" error={errors.color}>
              <Input onChange={(event) => setFormState({ ...formState, color: event.target.value })} value={formState.color} />
            </Field>
          </div>
        </FormSection>

        <FormSection title="AI Configuration">
          <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
            <Field label="Prompt name" name="promptName" error={errors.promptName}>
              <Input
                onChange={(event) => setFormState({ ...formState, promptName: event.target.value })}
                placeholder="langfuse-prompt-key"
                value={formState.promptName}
              />
            </Field>
            <Field label="Version" name="promptVersion" error={errors.promptVersion}>
              <Input
                inputMode="numeric"
                onChange={(event) => setFormState({ ...formState, promptVersion: event.target.value })}
                placeholder="latest"
                value={formState.promptVersion}
              />
            </Field>
          </div>
          <Field label="Model" name="model" error={errors.model}>
            <Select onChange={(event) => setFormState({ ...formState, model: event.target.value })} value={formState.model}>
              {modelOptions.length === 0 ? <option value={formState.model}>{formState.model}</option> : null}
              {modelOptions.map((model) => (
                <option key={model.id} value={model.id}>{model.provider.label} / {model.label}</option>
              ))}
            </Select>
            <ModelHint modelId={formState.model} models={modelOptions} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Max steps" name="maxSteps" error={errors.maxSteps}>
              <Input
                inputMode="numeric"
                onChange={(event) => setFormState({ ...formState, maxSteps: event.target.value })}
                value={formState.maxSteps}
              />
            </Field>
            <Field label="Temperature" name="temperature" error={errors.temperature}>
              <Input
                inputMode="decimal"
                onChange={(event) => setFormState({ ...formState, temperature: event.target.value })}
                placeholder="default"
                value={formState.temperature}
              />
            </Field>
            <Field label="Routing mode" name="routingMode" error={errors.routingMode}>
              <Select
                onChange={(event) => setFormState({ ...formState, routingMode: event.target.value as AgentRoutingMode })}
                value={formState.routingMode}
              >
                <option value="direct">Direct</option>
                <option value="tool_use">Tool-use</option>
                <option value="planner">Planner</option>
                <option value="router">Router</option>
              </Select>
            </Field>
          </div>
        </FormSection>

        <FormSection title="Capabilities">
          <Field label="Skills" name="skillIds" error={errors.skillIds}>
            <Input onChange={(event) => setFormState({ ...formState, skillIds: event.target.value })} value={formState.skillIds} />
          </Field>
          <Field label="Tools" name="toolIds" error={errors.toolIds}>
            <Input onChange={(event) => setFormState({ ...formState, toolIds: event.target.value })} value={formState.toolIds} />
          </Field>
          <Field label="MCP servers" name="mcpServerIds" error={errors.mcpServerIds}>
            <Input
              onChange={(event) => setFormState({ ...formState, mcpServerIds: event.target.value })}
              value={formState.mcpServerIds}
            />
          </Field>
          <Field label="Knowledge bases" name="kbIds" error={errors.kbIds}>
            <Input onChange={(event) => setFormState({ ...formState, kbIds: event.target.value })} value={formState.kbIds} />
          </Field>
          <label className="flex items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 text-sm">
            <input
              checked={formState.enableKbPreretrieval}
              onChange={(event) => setFormState({ ...formState, enableKbPreretrieval: event.target.checked })}
              type="checkbox"
            />
            Enable KB pre-retrieval
          </label>
          <Field label="Subagents" name="subagentIds" error={errors.subagentIds}>
            <Input onChange={(event) => setFormState({ ...formState, subagentIds: event.target.value })} value={formState.subagentIds} />
          </Field>
        </FormSection>

        <FormSection title="Soul Router">
          <label className="flex items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 text-sm">
            <input
              checked={formState.soulEnabled}
              onChange={(event) => setFormState({ ...formState, soulEnabled: event.target.checked })}
              type="checkbox"
            />
            Enable soul router
          </label>
          <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
            <Field label="Soul prompt" name="soulPromptName" error={errors.soulPromptName}>
              <Input
                disabled={!formState.soulEnabled}
                onChange={(event) => setFormState({ ...formState, soulPromptName: event.target.value })}
                value={formState.soulPromptName}
              />
            </Field>
            <Field label="Version" name="soulPromptVersion" error={errors.soulPromptVersion}>
              <Input
                disabled={!formState.soulEnabled}
                inputMode="numeric"
                onChange={(event) => setFormState({ ...formState, soulPromptVersion: event.target.value })}
                value={formState.soulPromptVersion}
              />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
            <Field label="Soul model" name="soulModel" error={errors.soulModel}>
              <Select disabled={!formState.soulEnabled} onChange={(event) => setFormState({ ...formState, soulModel: event.target.value })} value={formState.soulModel}>
                <option value="">Use runtime default</option>
                {modelOptions.map((model) => (
                  <option key={model.id} value={model.id}>{model.provider.label} / {model.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Temperature" name="soulTemperature" error={errors.soulTemperature}>
              <Input
                disabled={!formState.soulEnabled}
                inputMode="decimal"
                onChange={(event) => setFormState({ ...formState, soulTemperature: event.target.value })}
                value={formState.soulTemperature}
              />
            </Field>
          </div>
        </FormSection>

        <div className="flex gap-2 border-t border-[var(--border)] pt-5">
          <Button disabled={isSubmitting} type="submit" variant="primary">
            {isSubmitting ? 'Saving...' : mode === 'create' ? 'Create agent' : 'Save changes'}
          </Button>
          <Button disabled={isSubmitting} onClick={handleClose} type="button" variant="secondary">
            Cancel
          </Button>
        </div>
      </form>
    </Drawer>
  )
}

function FormSection({ children, title }: { children: ReactNode; title: string }) {
  return (
    <section className="space-y-4 border-b border-[var(--border)] pb-5 last:border-b-0 last:pb-0">
      <div className="font-mono text-xs uppercase tracking-[0.2em] text-[var(--accent)]">{title}</div>
      {children}
    </section>
  )
}

function ModelHint({ modelId, models }: { modelId: string; models: Array<{ contextWindow: number; id: string; recommendedFor: string[] }> }) {
  const model = models.find((item) => item.id === modelId)
  if (!model) return null

  return (
    <div className="mt-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 text-xs leading-5 text-[var(--muted)]">
      <span className="font-medium text-[var(--foreground)]">{model.contextWindow.toLocaleString()} context</span>
      <span> / recommended for {model.recommendedFor.join(', ')}</span>
    </div>
  )
}

function Field({
  children,
  error,
  label,
  name,
}: {
  children: ReactNode
  error?: string | undefined
  label: string
  name: keyof FormState
}) {
  return (
    <label className="block" htmlFor={name}>
      <span className="mb-2 block text-sm font-medium text-[var(--foreground)]">{label}</span>
      {children}
      {error ? <span className="mt-2 block text-xs text-[var(--danger)]">{error}</span> : null}
    </label>
  )
}

function getInitialState(agent: Agent | null): FormState {
  if (!agent) {
    return defaultFormState
  }

  return {
    color: agent.color,
    description: agent.description,
    enableKbPreretrieval: agent.enableKbPreretrieval,
    icon: agent.icon,
    kbIds: agent.kbIds.join(', '),
    maxSteps: String(agent.maxSteps),
    mcpServerIds: agent.mcpServerIds.join(', '),
    model: agent.model,
    name: agent.name,
    promptName: agent.promptName,
    promptVersion: agent.promptVersion === null ? '' : String(agent.promptVersion),
    routingMode: agent.routingMode,
    skillIds: agent.skillIds.join(', '),
    soulEnabled: agent.soulEnabled,
    soulModel: agent.soulModel ?? '',
    soulPromptName: agent.soulPromptName ?? '',
    soulPromptVersion: agent.soulPromptVersion === null ? '' : String(agent.soulPromptVersion),
    soulTemperature: agent.soulTemperature === null ? '' : String(agent.soulTemperature),
    subagentIds: agent.subagentIds.join(', '),
    temperature: agent.temperature === null ? '' : String(agent.temperature),
    toolIds: agent.toolIds.join(', '),
  }
}

function parseFormState(formState: FormState):
  | { success: true; values: AgentFormValues }
  | { errors: FormErrors; success: false } {
  const payload = {
    color: formState.color,
    description: formState.description,
    enableKbPreretrieval: formState.enableKbPreretrieval,
    icon: formState.icon,
    kbIds: splitList(formState.kbIds),
    maxSteps: Number(formState.maxSteps),
    mcpServerIds: splitList(formState.mcpServerIds),
    model: formState.model,
    name: formState.name,
    promptName: formState.promptName,
    promptVersion: nullablePositiveNumber(formState.promptVersion),
    routingMode: formState.routingMode,
    skillIds: splitList(formState.skillIds),
    soulEnabled: formState.soulEnabled,
    soulModel: nullableString(formState.soulModel),
    soulPromptName: nullableString(formState.soulPromptName),
    soulPromptVersion: nullablePositiveNumber(formState.soulPromptVersion),
    soulTemperature: nullableNumber(formState.soulTemperature),
    subagentIds: splitList(formState.subagentIds),
    temperature: nullableNumber(formState.temperature),
    toolIds: splitList(formState.toolIds),
  }

  const result = AgentFormSchema.safeParse(payload)

  if (result.success) {
    return { success: true, values: result.data }
  }

  return { errors: getFormErrors(result.error), success: false }
}

function splitList(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

function nullableString(value: string): string | null {
  const trimmed = value.trim()
  return trimmed.length === 0 ? null : trimmed
}

function nullableNumber(value: string): number | null {
  return value.trim().length === 0 ? null : Number(value)
}

function nullablePositiveNumber(value: string): number | null {
  return value.trim().length === 0 ? null : Number(value)
}

function getFormErrors(error: z.ZodError<AgentFormValues>): FormErrors {
  const errors: FormErrors = {}

  for (const issue of error.issues) {
    const field = issue.path[0]
    if (typeof field === 'string' && field in defaultFormState) {
      errors[field as keyof FormState] = issue.message
    }
  }

  return errors
}
