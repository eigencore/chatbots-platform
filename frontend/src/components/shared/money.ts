/** Format cents (int) to a money string: 15000 → "$150.00" */
export function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`
}

/** Format cents without decimals: 15000 → "$150" */
export function formatCentsShort(cents: number): string {
  return `$${Math.round(cents / 100)}`
}
