export type MultiSelectOption = {
  description?: string
  label: string
  value: string
}

type MultiSelectChipsProps = {
  emptyLabel: string
  onChange: (values: string[]) => void
  options: MultiSelectOption[]
  selected: string[]
}

export function MultiSelectChips({ emptyLabel, onChange, options, selected }: MultiSelectChipsProps) {
  const selectedSet = new Set(selected)

  const toggle = (value: string) => {
    if (selectedSet.has(value)) {
      onChange(selected.filter((item) => item !== value))
      return
    }
    onChange([...selected, value])
  }

  if (options.length === 0) {
    return <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3 text-sm text-[var(--muted)]">{emptyLabel}</div>
  }

  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-2">
      <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
        {options.map((option) => {
          const checked = selectedSet.has(option.value)
          return (
            <button
              className={`flex w-full items-center justify-between gap-3 rounded-[var(--radius)] px-2.5 py-2 text-left text-sm transition-colors hover:bg-[var(--primary-soft)] ${checked ? 'bg-[var(--primary-active)] text-[var(--foreground)]' : 'text-[var(--muted)]'}`}
              key={option.value}
              onClick={() => toggle(option.value)}
              type="button"
            >
              <span className="min-w-0">
                <span className="block truncate text-[var(--foreground)]">{option.label}</span>
                {option.description ? <span className="block truncate text-xs text-[var(--muted)]">{option.description}</span> : null}
              </span>
              <span className={`h-4 w-4 shrink-0 rounded border ${checked ? 'border-[var(--accent)] bg-[var(--accent)]' : 'border-[var(--border-strong)]'}`} />
            </button>
          )
        })}
      </div>
      {selected.length > 0 ? <div className="mt-2 border-t border-[var(--border)] pt-2 text-xs text-[var(--muted)]">{selected.length} selected</div> : null}
    </div>
  )
}
