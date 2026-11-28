import { describe, it, expect } from 'vitest'
import {
  findVirtualOutput,
  findVirtualInput,
  findMultiOutput,
  listPhysicalMics,
  setupStatus
} from '../../src/shared/devices'

type Dev = { deviceId: string; kind: 'audioinput' | 'audiooutput' | 'videoinput'; label: string; groupId?: string }
const d = (deviceId: string, kind: Dev['kind'], label: string): Dev => ({ deviceId, kind, label })

const devices: Dev[] = [
  d('default', 'audioinput', 'Default - MacBook Pro Microphone'),
  d('mic1', 'audioinput', 'MacBook Pro Microphone'),
  d('mic2', 'audioinput', 'USB Mic'),
  d('communications', 'audioinput', 'Communications - USB Mic'),
  d('bh-in', 'audioinput', 'BlackHole 2ch (Virtual)'),
  d('default', 'audiooutput', 'Default - BlackHole 2ch (Virtual)'),
  d('communications', 'audiooutput', 'Communications - BlackHole 2ch (Virtual)'),
  d('spk', 'audiooutput', 'MacBook Pro Speakers'),
  d('bh-out', 'audiooutput', 'BlackHole 2ch (Virtual)'),
  d('multi', 'audiooutput', 'Multi-Output Device'),
  d('cam', 'videoinput', 'BlackHole 2ch camera?')
]

describe('findVirtualOutput', () => {
  it('returns the BlackHole audiooutput, ignoring aliases', () => {
    expect(findVirtualOutput(devices)?.deviceId).toBe('bh-out')
  })
  it('ignores audioinput and videoinput kinds', () => {
    expect(findVirtualOutput([d('bh-in', 'audioinput', 'BlackHole 2ch')])).toBeNull()
    expect(findVirtualOutput([d('cam', 'videoinput', 'BlackHole 2ch')])).toBeNull()
  })
  it('matches case-insensitively and with flexible whitespace', () => {
    expect(findVirtualOutput([d('x', 'audiooutput', 'blackhole   2CH')])?.deviceId).toBe('x')
    expect(findVirtualOutput([d('x', 'audiooutput', 'BlackHole2ch')])?.deviceId).toBe('x')
  })
  it('returns null when only aliases match', () => {
    expect(findVirtualOutput([d('default', 'audiooutput', 'Default - BlackHole 2ch')])).toBeNull()
    expect(findVirtualOutput([d('communications', 'audiooutput', 'BlackHole 2ch')])).toBeNull()
  })
  it('returns null for empty list or no match', () => {
    expect(findVirtualOutput([])).toBeNull()
    expect(findVirtualOutput([d('spk', 'audiooutput', 'Speakers')])).toBeNull()
  })
})

describe('findVirtualInput', () => {
  it('returns the BlackHole audioinput', () => {
    expect(findVirtualInput(devices)?.deviceId).toBe('bh-in')
  })
  it('ignores outputs and aliases', () => {
    expect(findVirtualInput([d('bh-out', 'audiooutput', 'BlackHole 2ch')])).toBeNull()
    expect(findVirtualInput([d('default', 'audioinput', 'Default - BlackHole 2ch')])).toBeNull()
  })
  it('returns null for empty list', () => {
    expect(findVirtualInput([])).toBeNull()
  })
})

describe('findMultiOutput', () => {
  it('returns the Multi-Output audiooutput', () => {
    expect(findMultiOutput(devices)?.deviceId).toBe('multi')
  })
  it('matches case-insensitively', () => {
    expect(findMultiOutput([d('m', 'audiooutput', 'my MULTI-OUTPUT thing')])?.deviceId).toBe('m')
  })
  it('ignores non-outputs', () => {
    expect(findMultiOutput([d('m', 'audioinput', 'Multi-Output Device')])).toBeNull()
  })
  it('returns null when absent', () => {
    expect(findMultiOutput([d('spk', 'audiooutput', 'Speakers')])).toBeNull()
    expect(findMultiOutput([])).toBeNull()
  })
})

describe('listPhysicalMics', () => {
  it('returns only real mics, excluding BlackHole and aliases', () => {
    expect(listPhysicalMics(devices).map((x) => x.deviceId)).toEqual(['mic1', 'mic2'])
  })
  it('excludes outputs and video', () => {
    expect(listPhysicalMics([d('spk', 'audiooutput', 'Speakers'), d('cam', 'videoinput', 'Cam')])).toEqual([])
  })
  it('returns empty for empty list', () => {
    expect(listPhysicalMics([])).toEqual([])
  })
})

describe('setupStatus', () => {
  it('reports blackhole, multiOutput and labels available', () => {
    expect(setupStatus(devices)).toEqual({ blackhole: true, multiOutput: true, labelsAvailable: true })
  })
  it('reports missing pieces', () => {
    expect(setupStatus([d('mic1', 'audioinput', 'Mic'), d('spk', 'audiooutput', 'Speakers')])).toEqual({
      blackhole: false,
      multiOutput: false,
      labelsAvailable: true
    })
  })
  it('labelsAvailable is false when every label is empty', () => {
    expect(setupStatus([d('a', 'audioinput', ''), d('b', 'audiooutput', '')])).toEqual({
      blackhole: false,
      multiOutput: false,
      labelsAvailable: false
    })
  })
  it('labelsAvailable is true if any label is non-empty', () => {
    expect(setupStatus([d('a', 'audioinput', ''), d('b', 'audiooutput', 'Speakers')]).labelsAvailable).toBe(true)
  })
  it('empty device list: nothing available', () => {
    expect(setupStatus([])).toEqual({ blackhole: false, multiOutput: false, labelsAvailable: false })
  })
  it('blackhole true when only the input side exists', () => {
    expect(setupStatus([d('bh', 'audioinput', 'BlackHole 2ch')]).blackhole).toBe(true)
  })
})
