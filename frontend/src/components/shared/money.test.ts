import { describe, expect, it } from 'vitest'
import { formatCents, formatCentsShort } from '../../components/shared/money'

describe('formatCents', () => {
  it('formats cents to dollars with 2 decimals', () => {
    expect(formatCents(15000)).toBe('$150.00')
    expect(formatCents(99)).toBe('$0.99')
    expect(formatCents(0)).toBe('$0.00')
  })
})

describe('formatCentsShort', () => {
  it('formats cents to dollars without decimals', () => {
    expect(formatCentsShort(15000)).toBe('$150')
    expect(formatCentsShort(99)).toBe('$1')
  })
})
