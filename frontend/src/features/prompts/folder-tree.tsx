import { ChevronRight, Folder, FolderOpen } from 'lucide-react'
import { useMemo, useState } from 'react'
import { cn } from '../../lib/utils'
import type { Prompt } from './prompt.schema'

export type FolderNode = {
  children: FolderNode[]
  count: number
  name: string
  path: string
}

type FolderTreeProps = {
  onSelect: (folder: string) => void
  prompts: Prompt[]
  selectedFolder: string
}

export function FolderTree({ onSelect, prompts, selectedFolder }: FolderTreeProps) {
  const tree = useMemo(() => buildFolderTree(prompts), [prompts])
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(tree.map((node) => node.path)))

  const toggleExpanded = (path: string) => {
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(path)) {
        next.delete(path)
      } else {
        next.add(path)
      }
      return next
    })
  }

  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)]">
      <button
        className={cn(
          'flex w-full items-center justify-between border-b border-[var(--border)] px-3 py-2 text-left text-sm transition-colors hover:bg-[var(--primary-soft)]',
          selectedFolder === 'all' ? 'bg-[var(--primary-active)] text-[var(--foreground)]' : 'text-[var(--muted)]',
        )}
        onClick={() => onSelect('all')}
        type="button"
      >
        <span className="flex items-center gap-2">
          <FolderOpen className="h-4 w-4 text-[var(--accent)]" />
          All prompts
        </span>
        <span className="font-mono text-xs text-[var(--muted)]">{prompts.length}</span>
      </button>
      <div className="max-h-[560px] overflow-y-auto p-2">
        {tree.map((node) => (
          <FolderTreeItem
            expanded={expanded}
            key={node.path}
            node={node}
            onSelect={onSelect}
            selectedFolder={selectedFolder}
            toggleExpanded={toggleExpanded}
          />
        ))}
      </div>
    </div>
  )
}

function FolderTreeItem({
  expanded,
  node,
  onSelect,
  selectedFolder,
  toggleExpanded,
}: {
  expanded: Set<string>
  node: FolderNode
  onSelect: (folder: string) => void
  selectedFolder: string
  toggleExpanded: (path: string) => void
}) {
  const isExpanded = expanded.has(node.path)
  const hasChildren = node.children.length > 0
  const isSelected = selectedFolder === node.path

  return (
    <div>
      <div
        className={cn(
          'flex items-center gap-1 rounded-[var(--radius)] border border-transparent text-sm transition-colors',
          isSelected ? 'border-[var(--accent)] bg-[var(--primary-active)] text-[var(--foreground)]' : 'text-[var(--muted)] hover:bg-[var(--primary-soft)] hover:text-[var(--foreground)]',
        )}
      >
        <button
          aria-label={isExpanded ? `Collapse ${node.path}` : `Expand ${node.path}`}
          className="flex h-8 w-7 items-center justify-center"
          disabled={!hasChildren}
          onClick={() => toggleExpanded(node.path)}
          type="button"
        >
          {hasChildren ? <ChevronRight className={cn('h-3.5 w-3.5 transition-transform', isExpanded ? 'rotate-90' : null)} /> : null}
        </button>
        <button className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pr-2 text-left" onClick={() => onSelect(node.path)} type="button">
          {isExpanded ? <FolderOpen className="h-4 w-4 text-[var(--accent)]" /> : <Folder className="h-4 w-4 text-[var(--accent)]" />}
          <span className="truncate">{node.name}</span>
          <span className="ml-auto font-mono text-xs text-[var(--muted)]">{node.count}</span>
        </button>
      </div>
      {hasChildren && isExpanded ? (
        <div className="ml-4 border-l border-[var(--border)] pl-2">
          {node.children.map((child) => (
            <FolderTreeItem
              expanded={expanded}
              key={child.path}
              node={child}
              onSelect={onSelect}
              selectedFolder={selectedFolder}
              toggleExpanded={toggleExpanded}
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}

function buildFolderTree(prompts: Prompt[]): FolderNode[] {
  const root = new Map<string, FolderNode>()

  for (const prompt of prompts) {
    const parts = prompt.folder.split('/').map((part) => part.trim()).filter(Boolean)
    let siblings = root
    let path = ''

    for (const part of parts) {
      path = path ? `${path}/${part}` : part
      const existing = siblings.get(part)
      const node = existing ?? { children: [], count: 0, name: part, path }
      node.count += 1
      siblings.set(part, node)
      siblings = new Map(node.children.map((child) => [child.name, child]))
      node.children = Array.from(siblings.values()).sort((a, b) => a.name.localeCompare(b.name))
    }
  }

  return Array.from(root.values()).sort((a, b) => a.name.localeCompare(b.name))
}
