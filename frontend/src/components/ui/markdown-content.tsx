import type { ReactNode } from 'react'

type MarkdownContentProps = {
  className?: string
  value: string
}

export function MarkdownContent({ className = '', value }: MarkdownContentProps) {
  return <div className={`space-y-2 ${className}`}>{renderMarkdownBlocks(value)}</div>
}

function renderMarkdownBlocks(value: string): ReactNode[] {
  const lines = value.split('\n')
  const nodes: ReactNode[] = []

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? ''

    if (line.trim().startsWith('```')) {
      const language = line.trim().slice(3).trim()
      const codeLines: string[] = []
      index += 1

      while (index < lines.length && !(lines[index] ?? '').trim().startsWith('```')) {
        codeLines.push(lines[index] ?? '')
        index += 1
      }

      nodes.push(
        <pre className="overflow-auto rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 font-mono text-xs leading-5 text-[var(--foreground)]" key={nodes.length}>
          {language ? <div className="mb-2 text-[10px] uppercase tracking-[0.16em] text-[var(--muted)]">{language}</div> : null}
          <code>{codeLines.join('\n')}</code>
        </pre>,
      )
      continue
    }

    if (line.startsWith('# ')) {
      nodes.push(<h1 className="text-lg font-semibold tracking-[-0.03em] text-[var(--foreground)]" key={nodes.length}>{renderInlineMarkdown(line.slice(2))}</h1>)
      continue
    }

    if (line.startsWith('## ')) {
      nodes.push(<h2 className="pt-1 text-sm font-semibold uppercase tracking-[0.14em] text-[var(--accent)]" key={nodes.length}>{renderInlineMarkdown(line.slice(3))}</h2>)
      continue
    }

    if (line.startsWith('### ')) {
      nodes.push(<h3 className="pt-1 text-sm font-semibold text-[var(--foreground)]" key={nodes.length}>{renderInlineMarkdown(line.slice(4))}</h3>)
      continue
    }

    if (line.startsWith('- ') || line.startsWith('* ')) {
      nodes.push(<div className="flex gap-2 text-sm leading-6 text-[var(--muted)]" key={nodes.length}><span className="text-[var(--accent)]">■</span><span>{renderInlineMarkdown(line.slice(2))}</span></div>)
      continue
    }

    if (/^\d+\.\s/.test(line)) {
      const marker = line.match(/^\d+\./)?.[0] ?? '1.'
      nodes.push(<div className="flex gap-2 text-sm leading-6 text-[var(--muted)]" key={nodes.length}><span className="font-mono text-[var(--accent)]">{marker}</span><span>{renderInlineMarkdown(line.replace(/^\d+\.\s/, ''))}</span></div>)
      continue
    }

    if (line.startsWith('> ')) {
      nodes.push(<blockquote className="border-l-2 border-[var(--accent)] pl-3 text-sm leading-6 text-[var(--muted)]" key={nodes.length}>{renderInlineMarkdown(line.slice(2))}</blockquote>)
      continue
    }

    if (line.trim().length === 0) {
      nodes.push(<div className="h-1" key={nodes.length} />)
      continue
    }

    nodes.push(<p className="text-sm leading-6 text-[var(--muted)]" key={nodes.length}>{renderInlineMarkdown(line)}</p>)
  }

  return nodes
}

function renderInlineMarkdown(value: string): ReactNode[] {
  return value.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|\[[^\]]+\]\([^)]+\)|{{\s*[a-zA-Z0-9_]+\s*}})/g).filter(Boolean).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong className="font-semibold text-[var(--foreground)]" key={index}>{part.slice(2, -2)}</strong>
    }

    if (part.startsWith('*') && part.endsWith('*')) {
      return <em className="text-[var(--foreground)]" key={index}>{part.slice(1, -1)}</em>
    }

    if (part.startsWith('`') && part.endsWith('`')) {
      return <code className="rounded-[calc(var(--radius)-2px)] border border-[var(--border)] bg-[var(--background)] px-1 py-0.5 font-mono text-xs text-[var(--foreground)]" key={index}>{part.slice(1, -1)}</code>
    }

    if (part.startsWith('[')) {
      const match = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
      if (match) {
        const [, label, href] = match
        const safeHref = href?.startsWith('http://') || href?.startsWith('https://') ? href : '#'
        return <a className="text-[var(--accent)] underline underline-offset-2" href={safeHref} key={index} rel="noreferrer" target="_blank">{label}</a>
      }
    }

    if (part.startsWith('{{')) {
      return <span className="font-mono text-[var(--warning)]" key={index}>{part}</span>
    }

    return <span key={index}>{part}</span>
  })
}
