import { Bot, BrainCircuit, Code2, Database, FileSearch, GitBranch, Headphones, MessagesSquare, Network, Search, ShieldCheck, Sparkles, Store, TerminalSquare, Wand2, Wrench, type LucideIcon } from 'lucide-react'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '../../components/ui/button'
import { Drawer } from '../../components/ui/drawer'
import { Input } from '../../components/ui/input'
import { MultiSelectChips } from '../../components/ui/multi-select-chips'
import { Select } from '../../components/ui/select'
import { Textarea } from '../../components/ui/textarea'
import { useKnowledgeBases } from '../knowledge-bases/knowledge-bases.api'
import { useMcpServers } from '../mcp-servers/mcp-servers.api'
import { useSkills } from '../skills/skills.api'
import { useTools } from '../tools/tools.api'
import { AgentFormSchema, type Agent, type AgentFormValues, type AgentRoutingMode } from './agent.schema'
import { useAgents, useCreateAgent, useUpdateAgent } from './agents.api'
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
  kbIds: string[]
  maxSteps: string
  mcpServerIds: string[]
  model: string
  name: string
  promptName: string
  promptVersion: string
  routingMode: AgentRoutingMode
  skillIds: string[]
  soulEnabled: boolean
  soulModel: string
  soulPromptName: string
  soulPromptVersion: string
  soulTemperature: string
  subagentIds: string[]
  temperature: string
  toolIds: string[]
}

type FormErrors = Partial<Record<keyof FormState, string>>

const defaultFormState: FormState = {
  color: '#4A70A9',
  description: '',
  enableKbPreretrieval: false,
  icon: 'robot',
  kbIds: [],
  maxSteps: '10',
  mcpServerIds: [],
  model: 'anthropic/claude-sonnet-4-5',
  name: '',
  promptName: '',
  promptVersion: '',
  routingMode: 'tool_use',
  skillIds: [],
  soulEnabled: false,
  soulModel: '',
  soulPromptName: '',
  soulPromptVersion: '',
  soulTemperature: '',
  subagentIds: [],
  temperature: '',
  toolIds: [],
}

const colorPresets = [
  '#4A70A9', '#8FABD4', '#34527D', '#4FB477', '#2F9E6D', '#D6A642', '#B7791F', '#D46A6A',
  '#B94A64', '#8B6FD6', '#6D5BD0', '#3CAEA3', '#198F8A', '#F26B38', '#C4562D', '#607D8B',
]

const iconOptions: Array<{ icon: LucideIcon; label: string; value: string }> = [
  { icon: Bot, label: 'Robot', value: 'robot' },
  { icon: BrainCircuit, label: 'Brain', value: 'brain' },
  { icon: Wrench, label: 'Operator', value: 'operator' },
  { icon: MessagesSquare, label: 'Chat', value: 'chat' },
  { icon: ShieldCheck, label: 'Guard', value: 'guard' },
  { icon: GitBranch, label: 'Router', value: 'router' },
  { icon: Search, label: 'Research', value: 'research' },
  { icon: Sparkles, label: 'Creative', value: 'creative' },
  { icon: Code2, label: 'Code', value: 'code' },
  { icon: Database, label: 'Data', value: 'data' },
  { icon: FileSearch, label: 'Review', value: 'review' },
  { icon: Headphones, label: 'Support', value: 'support' },
  { icon: Network, label: 'Network', value: 'network' },
  { icon: Store, label: 'Sales', value: 'sales' },
  { icon: TerminalSquare, label: 'Terminal', value: 'terminal' },
  { icon: Wand2, label: 'Magic', value: 'magic' },
]

export function AgentFormDrawer({ agent, mode, onClose, open }: AgentFormDrawerProps) {
  const [formState, setFormState] = useState<FormState>(() => getInitialState(agent))
  const [errors, setErrors] = useState<FormErrors>({})
  const createAgent = useCreateAgent()
  const updateAgent = useUpdateAgent()
  const providersQuery = useProviders()
  const skillsQuery = useSkills({ category: 'all', query: '', status: 'all' })
  const toolsQuery = useTools({ query: '', status: 'all' })
  const mcpServersQuery = useMcpServers({ query: '', status: 'all', transport: 'all' })
  const knowledgeBasesQuery = useKnowledgeBases({ query: '', source: 'all', status: 'all' })
  const agentsQuery = useAgents({ query: '' })
  const isSubmitting = createAgent.isPending || updateAgent.isPending
  const modelOptions = providersQuery.data?.flatMap((provider) => provider.models.map((model) => ({ ...model, provider }))) ?? []
  const subagentOptions = (agentsQuery.data ?? []).filter((item) => item.id !== agent?.id)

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
              <IconPicker value={formState.icon} onChange={(icon) => setFormState({ ...formState, icon })} />
            </Field>
            <Field label="Color" name="color" error={errors.color}>
              <ColorPicker value={formState.color} onChange={(color) => setFormState({ ...formState, color })} />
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
            <MultiSelectChips
              emptyLabel="No skills available"
              options={(skillsQuery.data ?? []).map((skill) => ({ description: skill.category, label: skill.name, value: skill.id }))}
              selected={formState.skillIds}
              onChange={(skillIds) => setFormState({ ...formState, skillIds })}
            />
          </Field>
          <Field label="Tools" name="toolIds" error={errors.toolIds}>
            <MultiSelectChips
              emptyLabel="No tools available"
              options={(toolsQuery.data ?? []).map((tool) => ({ description: tool.invocationType, label: tool.name, value: tool.id }))}
              selected={formState.toolIds}
              onChange={(toolIds) => setFormState({ ...formState, toolIds })}
            />
          </Field>
          <Field label="MCP servers" name="mcpServerIds" error={errors.mcpServerIds}>
            <MultiSelectChips
              emptyLabel="No MCP servers available"
              options={(mcpServersQuery.data ?? []).map((server) => ({ description: server.transport, label: server.name, value: server.id }))}
              selected={formState.mcpServerIds}
              onChange={(mcpServerIds) => setFormState({ ...formState, mcpServerIds })}
            />
          </Field>
          <Field label="Knowledge bases" name="kbIds" error={errors.kbIds}>
            <MultiSelectChips
              emptyLabel="No knowledge bases available"
              options={(knowledgeBasesQuery.data ?? []).map((kb) => ({ description: kb.source, label: kb.name, value: kb.id }))}
              selected={formState.kbIds}
              onChange={(kbIds) => setFormState({ ...formState, kbIds })}
            />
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
            <MultiSelectChips
              emptyLabel="No other agents available"
              options={subagentOptions.map((item) => ({ description: item.model, label: item.name, value: item.id }))}
              selected={formState.subagentIds}
              onChange={(subagentIds) => setFormState({ ...formState, subagentIds })}
            />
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

function ColorPicker({ onChange, value }: { onChange: (value: string) => void; value: string }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <input
          aria-label="Agent color"
          className="h-10 w-12 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] p-1"
          onChange={(event) => onChange(event.target.value)}
          type="color"
          value={value}
        />
        <Input onChange={(event) => onChange(event.target.value)} value={value} />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {colorPresets.map((color) => (
          <button
            aria-label={`Use color ${color}`}
            className={`h-6 w-6 rounded-[var(--radius)] border ${value.toLowerCase() === color.toLowerCase() ? 'border-[var(--foreground)]' : 'border-[var(--border)]'}`}
            key={color}
            onClick={() => onChange(color)}
            style={{ backgroundColor: color }}
            type="button"
          />
        ))}
      </div>
    </div>
  )
}

function IconPicker({ onChange, value }: { onChange: (value: string) => void; value: string }) {
  return (
    <div className="grid grid-cols-8 gap-1.5 sm:grid-cols-8">
      {iconOptions.map((option) => {
        const Icon = option.icon
        const selected = option.value === value
        return (
          <button
            className={`flex h-8 items-center justify-center rounded-[var(--radius)] border text-[var(--muted)] transition-colors hover:bg-[var(--primary-soft)] hover:text-[var(--foreground)] ${selected ? 'border-[var(--accent)] bg-[var(--primary-active)] text-[var(--foreground)]' : 'border-[var(--border)] bg-[var(--card)]'}`}
            key={option.value}
            onClick={() => onChange(option.value)}
            title={option.label}
            type="button"
          >
            <Icon className="h-4 w-4" />
          </button>
        )
      })}
    </div>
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
    <div className="block" data-field={name}>
      <span className="mb-2 block text-sm font-medium text-[var(--foreground)]">{label}</span>
      {children}
      {error ? <span className="mt-2 block text-xs text-[var(--danger)]">{error}</span> : null}
    </div>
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
    kbIds: agent.kbIds,
    maxSteps: String(agent.maxSteps),
    mcpServerIds: agent.mcpServerIds,
    model: agent.model,
    name: agent.name,
    promptName: agent.promptName,
    promptVersion: agent.promptVersion === null ? '' : String(agent.promptVersion),
    routingMode: agent.routingMode,
    skillIds: agent.skillIds,
    soulEnabled: agent.soulEnabled,
    soulModel: agent.soulModel ?? '',
    soulPromptName: agent.soulPromptName ?? '',
    soulPromptVersion: agent.soulPromptVersion === null ? '' : String(agent.soulPromptVersion),
    soulTemperature: agent.soulTemperature === null ? '' : String(agent.soulTemperature),
    subagentIds: agent.subagentIds,
    temperature: agent.temperature === null ? '' : String(agent.temperature),
    toolIds: agent.toolIds,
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
    kbIds: formState.kbIds,
    maxSteps: Number(formState.maxSteps),
    mcpServerIds: formState.mcpServerIds,
    model: formState.model,
    name: formState.name,
    promptName: formState.promptName,
    promptVersion: nullablePositiveNumber(formState.promptVersion),
    routingMode: formState.routingMode,
    skillIds: formState.skillIds,
    soulEnabled: formState.soulEnabled,
    soulModel: nullableString(formState.soulModel),
    soulPromptName: nullableString(formState.soulPromptName),
    soulPromptVersion: nullablePositiveNumber(formState.soulPromptVersion),
    soulTemperature: nullableNumber(formState.soulTemperature),
    subagentIds: formState.subagentIds,
    temperature: nullableNumber(formState.temperature),
    toolIds: formState.toolIds,
  }

  const result = AgentFormSchema.safeParse(payload)

  if (result.success) {
    return { success: true, values: result.data }
  }

  return { errors: getFormErrors(result.error), success: false }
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
