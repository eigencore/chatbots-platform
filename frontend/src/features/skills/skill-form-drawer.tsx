import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '../../components/ui/button'
import { Drawer } from '../../components/ui/drawer'
import { Input } from '../../components/ui/input'
import { MultiSelectChips } from '../../components/ui/multi-select-chips'
import { Select } from '../../components/ui/select'
import { Textarea } from '../../components/ui/textarea'
import { useAgents } from '../agents/agents.api'
import { usePrompts } from '../prompts/prompts.api'
import { useTools } from '../tools/tools.api'
import { SkillFormSchema, type PromptBinding, type PromptBindingRole, type Skill, type SkillFormValues, type SkillStatus } from './skill.schema'
import { useCreateSkill, useUpdateSkill } from './skills.api'

type SkillFormDrawerProps = {
  onClose: () => void
  open: boolean
  skill: Skill | null
}

type FormState = {
  agents: string[]
  category: string
  description: string
  expectedContext: string
  instructions: string
  name: string
  outputBehavior: string
  owner: string
  promptBindings: PromptBinding[]
  relatedTools: string[]
  status: SkillStatus
  tags: string
}

type FormErrors = Partial<Record<keyof FormState, string>>

const defaultFormState: FormState = {
  agents: [],
  category: 'Support',
  description: '',
  expectedContext: '',
  instructions: '',
  name: '',
  outputBehavior: '',
  owner: '',
  promptBindings: [],
  relatedTools: [],
  status: 'draft',
  tags: '',
}

const promptBindingRoles: PromptBindingRole[] = ['primary', 'fallback', 'eval', 'router']

export function SkillFormDrawer({ onClose, open, skill }: SkillFormDrawerProps) {
  const [formState, setFormState] = useState<FormState>(() => getInitialState(skill))
  const [errors, setErrors] = useState<FormErrors>({})
  const createSkill = useCreateSkill()
  const updateSkill = useUpdateSkill()
  const promptsQuery = usePrompts({ folder: 'all', query: '', status: 'all' })
  const agentsQuery = useAgents({ query: '' })
  const toolsQuery = useTools({ query: '', status: 'all' })
  const prompts = promptsQuery.data ?? []
  const [promptIdToAdd, setPromptIdToAdd] = useState('')
  const [promptRoleToAdd, setPromptRoleToAdd] = useState<PromptBindingRole>('primary')
  const [promptVersionToAdd, setPromptVersionToAdd] = useState('latest')
  const isSubmitting = createSkill.isPending || updateSkill.isPending

  useEffect(() => {
    if (open) {
      setErrors({})
      setFormState(getInitialState(skill))
      setPromptIdToAdd('')
      setPromptRoleToAdd('primary')
      setPromptVersionToAdd('latest')
    }
  }, [open, skill])

  const availablePrompts = prompts.filter((prompt) => !formState.promptBindings.some((binding) => binding.promptId === prompt.id))
  const selectedPromptToAdd = prompts.find((prompt) => prompt.id === promptIdToAdd) ?? null

  const handleAddPromptBinding = () => {
    if (!selectedPromptToAdd) {
      setErrors({ ...errors, promptBindings: 'Select an existing prompt first.' })
      return
    }

    const binding: PromptBinding = {
      promptId: selectedPromptToAdd.id,
      promptName: selectedPromptToAdd.name,
      promptVersion: promptVersionToAdd,
      role: promptRoleToAdd,
    }

    const remainingErrors = { ...errors }
    delete remainingErrors.promptBindings
    setErrors(remainingErrors)
    setFormState({ ...formState, promptBindings: [...formState.promptBindings, binding] })
    setPromptIdToAdd('')
    setPromptRoleToAdd('primary')
    setPromptVersionToAdd('latest')
  }

  const handleRemovePromptBinding = (promptId: string) => {
    setFormState({ ...formState, promptBindings: formState.promptBindings.filter((binding) => binding.promptId !== promptId) })
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const parsed = parseFormState(formState)

    if (!parsed.success) {
      setErrors(parsed.errors)
      return
    }

    try {
      if (skill) {
        await updateSkill.mutateAsync({ skillId: skill.id, values: parsed.values })
        toast.success('Skill updated')
      } else {
        await createSkill.mutateAsync(parsed.values)
        toast.success('Skill created')
      }
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save skill')
    }
  }

  return (
    <Drawer onClose={onClose} open={open} title={skill ? 'Edit skill' : 'New skill'}>
      <form className="space-y-6" onSubmit={handleSubmit}>
        <FormSection title="Identity">
          <Field label="Name" name="name" error={errors.name}>
            <Input onChange={(event) => setFormState({ ...formState, name: event.target.value })} value={formState.name} />
          </Field>
          <Field label="Description" name="description" error={errors.description}>
            <Textarea onChange={(event) => setFormState({ ...formState, description: event.target.value })} value={formState.description} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Category" name="category" error={errors.category}>
              <Input onChange={(event) => setFormState({ ...formState, category: event.target.value })} value={formState.category} />
            </Field>
            <Field label="Status" name="status" error={errors.status}>
              <Select onChange={(event) => setFormState({ ...formState, status: event.target.value as SkillStatus })} value={formState.status}>
                <option value="draft">Draft</option>
                <option value="active">Active</option>
                <option value="archived">Archived</option>
              </Select>
            </Field>
            <Field label="Owner" name="owner" error={errors.owner}>
              <Input onChange={(event) => setFormState({ ...formState, owner: event.target.value })} value={formState.owner} />
            </Field>
          </div>
        </FormSection>

        <FormSection title="Behavior">
          <Field label="Instructions" name="instructions" error={errors.instructions}>
            <Textarea onChange={(event) => setFormState({ ...formState, instructions: event.target.value })} value={formState.instructions} />
          </Field>
          <Field label="Expected context" name="expectedContext" error={errors.expectedContext}>
            <Textarea onChange={(event) => setFormState({ ...formState, expectedContext: event.target.value })} value={formState.expectedContext} />
          </Field>
          <Field label="Output behavior" name="outputBehavior" error={errors.outputBehavior}>
            <Textarea onChange={(event) => setFormState({ ...formState, outputBehavior: event.target.value })} value={formState.outputBehavior} />
          </Field>
        </FormSection>

        <FormSection title="Relationships">
          <Field label="Used by agents" name="agents" error={errors.agents}>
            <MultiSelectChips
              emptyLabel="No agents available"
              options={(agentsQuery.data ?? []).map((agent) => ({ description: agent.model, label: agent.name, value: agent.id }))}
              selected={formState.agents}
              onChange={(agents) => setFormState({ ...formState, agents })}
            />
          </Field>
          <Field label="Related tools" name="relatedTools" error={errors.relatedTools}>
            <MultiSelectChips
              emptyLabel="No tools available"
              options={(toolsQuery.data ?? []).map((tool) => ({ description: tool.invocationType, label: tool.name, value: tool.id }))}
              selected={formState.relatedTools}
              onChange={(relatedTools) => setFormState({ ...formState, relatedTools })}
            />
          </Field>
        </FormSection>

        <FormSection title="Prompt source">
          <div>
            <div className="mb-2 text-sm font-medium text-[var(--foreground)]">Prompt bindings</div>
            <div className="space-y-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3">
              {formState.promptBindings.length > 0 ? (
                formState.promptBindings.map((binding) => (
                  <div className="flex flex-col justify-between gap-3 rounded-[var(--radius)] border border-[var(--border)] p-3 sm:flex-row sm:items-center" key={binding.promptId}>
                    <div>
                      <div className="font-mono text-sm text-[var(--foreground)]">{binding.promptName}</div>
                      <div className="mt-1 text-xs text-[var(--muted)]">
                        {binding.role} / {binding.promptVersion}
                      </div>
                    </div>
                    <Button onClick={() => handleRemovePromptBinding(binding.promptId)} size="sm" type="button" variant="ghost">
                      Remove
                    </Button>
                  </div>
                ))
              ) : (
                <div className="text-sm text-[var(--muted)]">No prompts bound yet. Add one from the workspace prompt library.</div>
              )}
            </div>
            {errors.promptBindings ? <span className="mt-2 block text-xs text-[var(--danger)]">{errors.promptBindings}</span> : null}
          </div>

          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_150px_140px_auto]">
            <Select onChange={(event) => setPromptIdToAdd(event.target.value)} value={promptIdToAdd}>
              <option value="">Select existing prompt</option>
              {availablePrompts.map((prompt) => (
                <option key={prompt.id} value={prompt.id}>
                  {prompt.name} / {prompt.folder} / {prompt.version}
                </option>
              ))}
            </Select>
            <Select onChange={(event) => setPromptRoleToAdd(event.target.value as PromptBindingRole)} value={promptRoleToAdd}>
              {promptBindingRoles.map((role) => (
                <option key={role} value={role}>{role}</option>
              ))}
            </Select>
            <Select onChange={(event) => setPromptVersionToAdd(event.target.value)} value={promptVersionToAdd}>
              <option value="latest">latest</option>
              {selectedPromptToAdd ? <option value={selectedPromptToAdd.version}>{selectedPromptToAdd.version}</option> : null}
            </Select>
            <Button disabled={availablePrompts.length === 0} onClick={handleAddPromptBinding} type="button" variant="secondary">
              Add
            </Button>
          </div>
          <p className="text-xs leading-5 text-[var(--muted)]">
            Bindings define how a skill composes prompts: primary behavior, fallback behavior, evaluation rubrics or routing policy.
          </p>
          <Field label="Tags" name="tags" error={errors.tags}>
            <Input onChange={(event) => setFormState({ ...formState, tags: event.target.value })} value={formState.tags} />
          </Field>
        </FormSection>

        <div className="flex gap-2 border-t border-[var(--border)] pt-5">
          <Button disabled={isSubmitting} type="submit" variant="primary">
            {isSubmitting ? 'Saving...' : skill ? 'Save changes' : 'Create skill'}
          </Button>
          <Button disabled={isSubmitting} onClick={onClose} type="button" variant="secondary">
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

function getInitialState(skill: Skill | null): FormState {
  if (!skill) {
    return defaultFormState
  }

  return {
    agents: skill.agents,
    category: skill.category,
    description: skill.description,
    expectedContext: skill.expectedContext,
    instructions: skill.instructions,
    name: skill.name,
    outputBehavior: skill.outputBehavior,
    owner: skill.owner,
    promptBindings: skill.promptBindings,
    relatedTools: skill.relatedTools,
    status: skill.status,
    tags: skill.tags.join(', '),
  }
}

function parseFormState(formState: FormState):
  | { success: true; values: SkillFormValues }
  | { errors: FormErrors; success: false } {
  const result = SkillFormSchema.safeParse({
    ...formState,
    tags: splitList(formState.tags),
  })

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

function getFormErrors(error: z.ZodError<SkillFormValues>): FormErrors {
  const errors: FormErrors = {}

  for (const issue of error.issues) {
    const field = issue.path[0]
    if (typeof field === 'string' && field in defaultFormState) {
      errors[field as keyof FormState] = issue.message
    }
  }

  return errors
}
