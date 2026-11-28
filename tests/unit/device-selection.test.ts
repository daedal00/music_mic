import { describe, it, expect } from 'vitest'
import { effectiveSelection, deviceOptions } from '../../src/shared/devices'

describe('effectiveSelection(userChoice, detected, available)', () => {
  const avail = ['BlackHole 2ch', 'MacBook Speakers']

  it('uses the detected device while the user has not chosen', () => {
    expect(effectiveSelection(null, 'BlackHole 2ch', avail)).toBe('BlackHole 2ch')
  })

  it('follows a device detected later (BlackHole installed after launch)', () => {
    expect(effectiveSelection(null, null, ['MacBook Speakers'])).toBe('')
    expect(effectiveSelection(null, 'BlackHole 2ch', avail)).toBe('BlackHole 2ch')
  })

  it('falls back to System default (empty string) when nothing is detected', () => {
    expect(effectiveSelection(null, null, [])).toBe('')
  })

  it('an explicit user choice wins over detection', () => {
    expect(effectiveSelection('MacBook Speakers', 'BlackHole 2ch', avail)).toBe('MacBook Speakers')
  })

  it('an explicit System default choice (empty string) is kept, not replaced by detection', () => {
    expect(effectiveSelection('', 'BlackHole 2ch', avail)).toBe('')
  })
})

describe('deviceOptions(available, selected)', () => {
  it('lists System default first, then each available label', () => {
    expect(deviceOptions(['A', 'B'], 'A')).toEqual([
      { value: '', label: 'System default' },
      { value: 'A', label: 'A' },
      { value: 'B', label: 'B' }
    ])
  })

  it('adds no extra entry when selected is System default', () => {
    expect(deviceOptions(['A'], '')).toEqual([
      { value: '', label: 'System default' },
      { value: 'A', label: 'A' }
    ])
  })

  it('appends the selected label as "<label> (disconnected)" when it is not available', () => {
    const opts = deviceOptions(['A'], 'BlackHole 2ch')
    expect(opts[0]).toEqual({ value: '', label: 'System default' })
    expect(opts[opts.length - 1]).toEqual({ value: 'BlackHole 2ch', label: 'BlackHole 2ch (disconnected)' })
    expect(opts).toHaveLength(3)
  })

  it('shows the disconnected entry even when nothing is available', () => {
    expect(deviceOptions([], 'Gone')).toEqual([
      { value: '', label: 'System default' },
      { value: 'Gone', label: 'Gone (disconnected)' }
    ])
  })
})
