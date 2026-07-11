import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '../../components/ui/button'
import { Drawer } from '../../components/ui/drawer'
import { Input } from '../../components/ui/input'
import { Select } from '../../components/ui/select'
import { Textarea } from '../../components/ui/textarea'
import { PromptEditor } from './prompt-editor'
import { PromptFormSchema, type Prompt, type PromptEditorMode, type PromptFormValues, type PromptStatus } from './prompt.schema'
import { useCreatePrompt, useUpdatePrompt } from './prompts.api'

type PromptFormDrawerProps = {
  onClose: () => void
  open: boolean
  prompt: Prompt | null
}

type FormState = {
  agent: string
  description: string
  editorMode: PromptEditorMode
  folder: string
  name: string
  owner: string
  status: PromptStatus
  tags: string
  template: string
  version: string
}

type FormErrors = Partial<Record<keyof FormState, string>>

const defaultFormState: FormState = {
  agent: '',
  description: '',
  editorMode: 'markdown',
  folder: 'general',
  name: '',
  owner: '',
  status: 'draft',
  tags: '',
  template: '',
  version: 'v1',
}

export function PromptFormDrawer({ onClose, open, prompt }: PromptFormDrawerProps) {
  const [formState, setFormState] = useState<FormState>(() => getInitialState(prompt))
  const [errors, setErrors] = useState<FormErrors>({})
  const createPrompt = useCreatePrompt()
  const updatePrompt = useUpdatePrompt()
  const isSubmitting = createPrompt.isPending || updatePrompt.isPending
  const mode = prompt ? 'edit' : 'create'

  useEffect(() => {
    if (open) {
      setErrors({})
      setFormState(getInitialState(prompt))
    }
  }, [open, prompt])

  const handleClose = () => {
    setErrors({})
    onClose()
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const parsed = parseFormState(formState)

    if (!parsed.success) {
      setErrors(parsed.errors)
      return
    }

    try {
      if (prompt) {
        await updatePrompt.mutateAsync({ promptId: prompt.id, values: parsed.values })
        toast.success('Prompt updated')
      } else {
        await createPrompt.mutateAsync(parsed.values)
        toast.success('Prompt created')
      }
      handleClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save prompt')
    }
  }

  return (
    <Drawer onClose={handleClose} open={open} size="workspace" title={mode === 'create' ? 'New prompt' : 'Edit prompt'}>
      <form className="flex min-h-[calc(100vh-6.5rem)] flex-col gap-3" onSubmit={handleSubmit}>
        <FormSection title="Prompt identity">
          <div className="grid gap-3 lg:grid-cols-[1.15fr_1fr_100px_135px]">
            <Field label="Name" name="name" error={errors.name}>
              <Input onChange={(event) => setFormState({ ...formState, name: event.target.value })} value={formState.name} />
            </Field>
            <Field label="Folder" name="folder" error={errors.folder}>
              <Input
                onChange={(event) => setFormState({ ...formState, folder: event.target.value })}
                placeholder="support/production"
                value={formState.folder}
              />
            </Field>
            <Field label="Version" name="version" error={errors.version}>
              <Input onChange={(event) => setFormState({ ...formState, version: event.target.value })} value={formState.version} />
            </Field>
            <Field label="Status" name="status" error={errors.status}>
              <Select onChange={(event) => setFormState({ ...formState, status: event.target.value as PromptStatus })} value={formState.status}>
                <option value="draft">Draft</option>
                <option value="published">Published</option>
                <option value="archived">Archived</option>
              </Select>
            </Field>
          </div>
          <div className="grid gap-3 lg:grid-cols-[1fr_1fr]">
            <Field label="Owner" name="owner" error={errors.owner}>
              <Input onChange={(event) => setFormState({ ...formState, owner: event.target.value })} value={formState.owner} />
            </Field>
            <Field label="Tags" name="tags" error={errors.tags}>
              <Input onChange={(event) => setFormState({ ...formState, tags: event.target.value })} value={formState.tags} />
            </Field>
          </div>
          <Field label="Description" name="description" error={errors.description}>
            <Textarea
              className="min-h-12 resize-none py-2"
              onChange={(event) => setFormState({ ...formState, description: event.target.value })}
              value={formState.description}
            />
          </Field>
        </FormSection>

        <FormSection className="flex min-h-0 flex-1 flex-col" title="Prompt editor">
          <PromptEditor
            mode={formState.editorMode}
            onChange={(template) => setFormState({ ...formState, template })}
            onModeChange={(editorMode) => setFormState({ ...formState, editorMode })}
            value={formState.template}
          />
          {errors.template ? <div className="text-xs text-[var(--danger)]">{errors.template}</div> : null}
        </FormSection>

        <div className="flex shrink-0 gap-2 border-t border-[var(--border)] pt-5">
          <Button disabled={isSubmitting} type="submit" variant="primary">
            {isSubmitting ? 'Saving...' : mode === 'create' ? 'Create prompt' : 'Save changes'}
          </Button>
          <Button disabled={isSubmitting} onClick={handleClose} type="button" variant="secondary">
            Cancel
          </Button>
        </div>
      </form>
    </Drawer>
  )
}

function FormSection({ children, className, title }: { children: ReactNode; className?: string; title: string }) {
  return (
    <section className={`space-y-3 border-b border-[var(--border)] pb-3 last:border-b-0 last:pb-0 ${className ?? ''}`}>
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
    <label className="block" htmlFor={name}>
      <span className="mb-2 block text-sm font-medium text-[var(--foreground)]">{label}</span>
      {children}
      {error ? <span className="mt-2 block text-xs text-[var(--danger)]">{error}</span> : null}
    </label>
  )
}

function getInitialState(prompt: Prompt | null): FormState {
  if (!prompt) {
    return defaultFormState
  }

  return {
    agent: prompt.agent,
    description: prompt.description,
    editorMode: prompt.editorMode,
    folder: prompt.folder,
    name: prompt.name,
    owner: prompt.owner,
    status: prompt.status,
    tags: prompt.tags.join(', '),
    template: prompt.template,
    version: prompt.version,
  }
}

function parseFormState(formState: FormState):
  | { success: true; values: PromptFormValues }
  | { errors: FormErrors; success: false } {
  const payload = {
    ...formState,
    tags: splitList(formState.tags),
    variables: detectVariables(formState.template),
  }
  const result = PromptFormSchema.safeParse(payload)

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

function detectVariables(value: string): string[] {
  return [
    ...new Set(
      [...value.matchAll(/{{\s*([a-zA-Z0-9_]+)\s*}}/g)]
        .map((match) => match[1])
        .filter((variable): variable is string => Boolean(variable)),
    ),
  ]
}

function getFormErrors(error: z.ZodError<PromptFormValues>): FormErrors {
  const errors: FormErrors = {}

  for (const issue of error.issues) {
    const field = issue.path[0]
    if (typeof field === 'string' && field in defaultFormState) {
      errors[field as keyof FormState] = issue.message
    }
  }

  return errors
}
