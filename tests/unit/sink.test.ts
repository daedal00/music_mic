import { describe, it, expect } from 'vitest'
import { musicSinkLabel } from '../../src/shared/sink'

describe('musicSinkLabel', () => {
  it('uses the monitor label when monitor is on and a label is set', () => {
    expect(musicSinkLabel({ monitor: true, virtualLabel: 'BlackHole 2ch', monitorLabel: 'Multi-Output' })).toBe('Multi-Output')
  })
  it('falls back to virtual when monitor is on but monitor label is empty or null', () => {
    expect(musicSinkLabel({ monitor: true, virtualLabel: 'BlackHole 2ch', monitorLabel: '' })).toBe('BlackHole 2ch')
    expect(musicSinkLabel({ monitor: true, virtualLabel: 'BlackHole 2ch', monitorLabel: null })).toBe('BlackHole 2ch')
  })
  it('uses virtual when monitor is off', () => {
    expect(musicSinkLabel({ monitor: false, virtualLabel: 'BlackHole 2ch', monitorLabel: 'Multi-Output' })).toBe('BlackHole 2ch')
  })
  it('returns null when nothing is selected', () => {
    expect(musicSinkLabel({ monitor: false, virtualLabel: null, monitorLabel: 'Multi-Output' })).toBeNull()
    expect(musicSinkLabel({ monitor: true, virtualLabel: null, monitorLabel: '' })).toBeNull()
    expect(musicSinkLabel({ monitor: true, virtualLabel: null, monitorLabel: null })).toBeNull()
  })
  it('treats an empty virtual label as system default (null)', () => {
    expect(musicSinkLabel({ monitor: false, virtualLabel: '', monitorLabel: null })).toBeNull()
  })
})
