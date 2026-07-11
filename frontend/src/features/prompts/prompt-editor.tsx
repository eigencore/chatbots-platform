import { Code2, FileText, Rows3 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'
import type { PromptEditorMode } from './prompt.schema'

type PromptEditorProps = {
  mode: PromptEditorMode
  onChange: (value: string) => void
  onModeChange: (mode: PromptEditorMode) => void
  value: string
}

const modes: Array<{ icon: typeof FileText; label: string; value: PromptEditorMode }> = [
  { icon: FileText, label: 'Markdown', value: 'markdown' },
  { icon: Code2, label: 'XML', value: 'xml' },
  { icon: Rows3, label: 'Plain text', value: 'plain' },
]

export function PromptEditor({ mode, onChange, onModeChange, value }: PromptEditorProps) {
  const [markdownView, setMarkdownView] = useState<'edit' | 'preview'>('edit')
  const lineCount = value.length === 0 ? 1 : value.split('\n').length
  const variables = getVariables(value)
  const variableCount = variables.length
  const wordCount = getWordCount(value)

  useEffect(() => {
    if (mode !== 'markdown') {
      setMarkdownView('edit')
    }
  }, [mode])

  return (
    <div className="flex min-h-[430px] flex-1 flex-col overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)]">
      <div className="flex flex-col gap-2 border-b border-[var(--border)] bg-[var(--background)] p-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <ModeButtons mode={mode} onModeChange={onModeChange} />
          {mode === 'markdown' ? <MarkdownViewToggle value={markdownView} onChange={setMarkdownView} /> : null}
        </div>
        <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--muted)]">
          {lineCount} lines / {variableCount} variables
        </div>
      </div>
      <div className="grid min-h-[390px] flex-1 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="min-h-[390px]">
          {mode === 'markdown' && markdownView === 'preview' ? (
            <MarkdownPreview value={value} />
          ) : (
            <EditorSurface lineCount={lineCount} mode={mode} onChange={onChange} value={value} />
          )}
        </div>
        <EditorSidebar lineCount={lineCount} mode={mode} variables={variables} wordCount={wordCount} />
      </div>
    </div>
  )
}

function EditorSidebar({
  lineCount,
  mode,
  variables,
  wordCount,
}: {
  lineCount: number
  mode: PromptEditorMode
  variables: string[]
  wordCount: number
}) {
  return (
    <aside className="border-t border-[var(--border)] bg-[var(--background)] p-4 lg:border-l lg:border-t-0">
      <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--accent)]">Editor info</div>
      <div className="mt-3 grid grid-cols-3 gap-2 lg:grid-cols-1">
        <Stat label="Lines" value={String(lineCount)} />
        <Stat label="Words" value={String(wordCount)} />
        <Stat label="Variables" value={String(variables.length)} />
      </div>
      <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] p-3">
        <div className="text-xs font-medium text-[var(--foreground)]">Detected variables</div>
        <p className="mt-2 text-xs leading-5 text-[var(--muted)]">
          Reference variables with <code className="font-mono text-[var(--accent)]">{'{{variable_name}}'}</code>.
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {variables.length > 0 ? (
            variables.map((variable) => (
              <span
                className="rounded-[var(--radius)] border border-[var(--border-strong)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--accent)]"
                key={variable}
              >
                {variable}
              </span>
            ))
          ) : (
            <span className="text-xs text-[var(--muted-foreground)]">None yet</span>
          )}
        </div>
      </div>
      <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] p-3 text-xs leading-5 text-[var(--muted)]">
        {mode === 'markdown' ? 'Markdown preview is available from the Edit / Preview toggle.' : null}
        {mode === 'xml' ? 'XML tags are highlighted directly in the editor area.' : null}
        {mode === 'plain' ? 'Plain text mode keeps formatting invisible to the model.' : null}
      </div>
    </aside>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] p-2.5">
      <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--muted)]">{label}</div>
      <div className="mt-1 text-lg font-semibold tracking-[-0.04em] text-[var(--foreground)]">{value}</div>
    </div>
  )
}

function ModeButtons({ mode, onModeChange }: { mode: PromptEditorMode; onModeChange: (mode: PromptEditorMode) => void }) {
  return modes.map((item) => {
    const Icon = item.icon
    const active = item.value === mode
    return (
      <button
        className={cn(
          'inline-flex items-center gap-2 rounded-[var(--radius)] border px-2.5 py-1.5 text-xs font-medium transition-colors',
          active
            ? 'border-[var(--accent)] bg-[var(--primary-active)] text-[var(--foreground)]'
            : 'border-[var(--border)] text-[var(--muted)] hover:bg-[var(--primary-soft)] hover:text-[var(--foreground)]',
        )}
        key={item.value}
        onClick={() => onModeChange(item.value)}
        type="button"
      >
        <Icon className="h-3.5 w-3.5" />
        {item.label}
      </button>
    )
  })
}

function MarkdownViewToggle({ onChange, value }: { onChange: (value: 'edit' | 'preview') => void; value: 'edit' | 'preview' }) {
  return (
    <div className="ml-0 flex rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] p-0.5 sm:ml-2">
      {(['edit', 'preview'] as const).map((item) => (
        <button
          className={cn(
            'rounded-[calc(var(--radius)-1px)] px-2.5 py-1 text-xs font-medium capitalize transition-colors',
            value === item ? 'bg-[var(--primary)] text-[var(--primary-foreground)]' : 'text-[var(--muted)] hover:text-[var(--foreground)]',
          )}
          key={item}
          onClick={() => onChange(item)}
          type="button"
        >
          {item}
        </button>
      ))}
    </div>
  )
}

function EditorSurface({
  lineCount,
  mode,
  onChange,
  value,
}: {
  lineCount: number
  mode: PromptEditorMode
  onChange: (value: string) => void
  value: string
}) {
  return (
    <div className="relative min-h-[390px]">
      <div className="pointer-events-none absolute left-0 top-0 z-10 w-12 select-none border-r border-[var(--border)] py-4 text-right font-mono text-xs leading-6 text-[var(--muted-foreground)]">
        {Array.from({ length: lineCount }).map((_, index) => (
          <div className="pr-3" key={index}>{index + 1}</div>
        ))}
      </div>
      {mode === 'xml' ? (
        <pre aria-hidden="true" className="pointer-events-none absolute inset-0 whitespace-pre-wrap py-4 pl-16 pr-6 font-mono text-sm leading-6">
          {value ? renderXml(value) : null}
        </pre>
      ) : null}
      <textarea
        className={cn(
          'relative z-20 h-full min-h-[390px] w-full resize-none bg-transparent py-4 pl-16 pr-6 font-mono text-sm leading-6 outline-none placeholder:text-[var(--muted-foreground)]',
          mode === 'xml' ? 'text-transparent caret-[var(--foreground)] selection:bg-[rgb(74_112_169_/_40%)]' : 'text-[var(--foreground)]',
        )}
        onChange={(event) => onChange(event.target.value)}
        placeholder={getPlaceholder(mode)}
        spellCheck={false}
        value={value}
      />
    </div>
  )
}

function MarkdownPreview({ value }: { value: string }) {
  if (value.trim().length === 0) {
    return <div className="p-6 text-sm text-[var(--muted)]">Preview will appear here.</div>
  }

  return <div className="min-h-[390px] overflow-auto p-5 text-[var(--foreground)]">{renderMarkdown(value)}</div>
}

function renderMarkdown(value: string): ReactNode[] {
  return value.split('\n').map((line, index) => {
    if (line.startsWith('# ')) {
      return <h1 className="text-lg font-semibold tracking-[-0.03em] text-[var(--foreground)]" key={index}>{line.slice(2)}</h1>
    }

    if (line.startsWith('## ')) {
      return <h2 className="pt-2 text-sm font-semibold uppercase tracking-[0.14em] text-[var(--accent)]" key={index}>{line.slice(3)}</h2>
    }

    if (line.startsWith('- ')) {
      return <div className="flex gap-2 text-sm text-[var(--muted)]" key={index}><span className="text-[var(--accent)]">■</span><span>{line.slice(2)}</span></div>
    }

    if (line.trim().length === 0) {
      return <div className="h-2" key={index} />
    }

    return <p className="text-sm leading-6 text-[var(--muted)]" key={index}>{renderVariables(line)}</p>
  })
}

function renderXml(value: string): ReactNode[] {
  return value.split(/(<\/?[a-zA-Z0-9_-]+>|<[^>]+>)/g).map((part, index) => {
    if (part.startsWith('</')) {
      return <span className="text-[var(--danger)]" key={index}>{part}</span>
    }

    if (part.startsWith('<')) {
      return <span className="text-[var(--accent)]" key={index}>{part}</span>
    }

    return <span className="text-[var(--muted)]" key={index}>{renderVariables(part)}</span>
  })
}

function renderVariables(value: string): ReactNode[] {
  return value.split(/({{\s*[a-zA-Z0-9_]+\s*}})/g).map((part, index) => {
    if (part.startsWith('{{')) {
      return <span className="font-mono text-[var(--warning)]" key={index}>{part}</span>
    }

    return <span key={index}>{part}</span>
  })
}

function getVariables(value: string): string[] {
  return [
    ...new Set(
      [...value.matchAll(/{{\s*([a-zA-Z0-9_]+)\s*}}/g)]
        .map((match) => match[1])
        .filter((variable): variable is string => Boolean(variable)),
    ),
  ]
}

function getWordCount(value: string): number {
  const words = value.trim().match(/\S+/g)
  return words?.length ?? 0
}

function getPlaceholder(mode: PromptEditorMode): string {
  if (mode === 'xml') {
    return '<prompt>\n  <role>...</role>\n  <task>...</task>\n</prompt>'
  }

  if (mode === 'markdown') {
    return '# Role\nYou are...\n\n## Instructions\n- ...'
  }

  return 'Write the prompt instructions here...'
}
