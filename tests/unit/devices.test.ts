import { describe, it, expect } from 'vitest'
import {
  findVirtualOutput,
  findVirtualInput,
  findMultiOutput,
  listPhysicalMics,
  setupStatus,
  isVirtualLabel,
  micSinkLabel,
  monitorOptions,
  musicOutputOptions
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
  it('excludes labels ending (Virtual), e.g. the Teams audio device', () => {
    const list = [
      d('mic1', 'audioinput', 'MacBook Pro Microphone'),
      d('teams', 'audioinput', 'Microsoft Teams Audio Device (Virtual)'),
      d('other', 'audioinput', 'Some Device (Virtual)')
    ]
    expect(listPhysicalMics(list).map((x) => x.deviceId)).toEqual(['mic1'])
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

describe('isVirtualLabel', () => {
  it.each([
    'BlackHole 2ch (Virtual)',
    'BlackHole 2ch',
    'Loopback Audio',
    'VB-Cable',
    'Soundflower (2ch)'
  ])('virtual: %s', (l) => expect(isVirtualLabel(l)).toBe(true))
  it.each([
    'MacBook Pro Speakers (Built-in)',
    'Default - MacBook Pro Speakers (Built-in)',
    "Samuel's AirPods Pro",
    'External Headphones (Built-in)',
    'Microsoft Teams Audio Device (Virtual)',
    'Some Device (Virtual)',
    ''
  ])('not virtual: %j', (l) => expect(isVirtualLabel(l)).toBe(false))
})

describe('micSinkLabel', () => {
  const BH = 'BlackHole 2ch (Virtual)'
  it('uses the selected music output when it is virtual', () => {
    expect(micSinkLabel(BH, BH)).toBe(BH)
    expect(micSinkLabel(BH, null)).toBe(BH)
  })
  it('ignores a generic (Virtual) device such as the Teams audio device', () => {
    expect(micSinkLabel('Microsoft Teams Audio Device (Virtual)', BH)).toBe(BH)
  })
  it('keeps the mic on the detected virtual device when music goes to speakers', () => {
    expect(micSinkLabel('MacBook Pro Speakers (Built-in)', BH)).toBe(BH)
    expect(micSinkLabel('', BH)).toBe(BH)
  })
  it("returns '' (sink none) when nothing virtual is available", () => {
    expect(micSinkLabel('MacBook Pro Speakers (Built-in)', null)).toBe('')
    expect(micSinkLabel('', null)).toBe('')
  })
})

describe('monitorOptions', () => {
  const none = { value: '', label: 'None' }
  it('lists only Multi-Output / (Aggregate) devices after None', () => {
    expect(
      monitorOptions(
        ['MacBook Pro Speakers (Built-in)', 'BlackHole 2ch (Virtual)', 'Multi-Output Device', 'My Aggregate (Aggregate)', 'multi-output 2'],
        ''
      )
    ).toEqual([
      none,
      { value: 'Multi-Output Device', label: 'Multi-Output Device' },
      { value: 'My Aggregate (Aggregate)', label: 'My Aggregate (Aggregate)' },
      { value: 'multi-output 2', label: 'multi-output 2' }
    ])
  })
  it('only None when no multi-output exists', () => {
    expect(monitorOptions(['MacBook Pro Speakers (Built-in)', 'BlackHole 2ch (Virtual)'], '')).toEqual([none])
    expect(monitorOptions([], '')).toEqual([none])
  })
  it('keeps a disconnected selected entry, like deviceOptions', () => {
    expect(monitorOptions(['Multi-Output Device'], 'Old Multi-Output')).toEqual([
      none,
      { value: 'Multi-Output Device', label: 'Multi-Output Device' },
      { value: 'Old Multi-Output', label: 'Old Multi-Output (disconnected)' }
    ])
  })
})

describe('musicOutputOptions', () => {
  const sys = { value: '', label: 'System default' }
  const BH = 'BlackHole 2ch (Virtual)'
  const SPK = 'MacBook Pro Speakers (Built-in)'
  it('keeps System default when no virtual device exists', () => {
    expect(musicOutputOptions([SPK], '')).toEqual([sys, { value: SPK, label: SPK }])
  })
  it('omits System default when a virtual device exists and one is selected', () => {
    expect(musicOutputOptions([SPK, BH], BH)).toEqual([
      { value: SPK, label: SPK },
      { value: BH, label: BH }
    ])
  })
  it('keeps System default when selected is empty, even with a virtual device (Loopback only)', () => {
    expect(musicOutputOptions(['Loopback Audio'], '')).toEqual([sys, { value: 'Loopback Audio', label: 'Loopback Audio' }])
  })
  it('does not treat a generic (Virtual) label as virtual', () => {
    expect(musicOutputOptions(['Microsoft Teams Audio Device (Virtual)'], 'Microsoft Teams Audio Device (Virtual)')[0]).toEqual(sys)
  })
  it('still lists a disconnected selection', () => {
    expect(musicOutputOptions([BH], 'Old')).toEqual([
      { value: BH, label: BH },
      { value: 'Old', label: 'Old (disconnected)' }
    ])
  })
})
