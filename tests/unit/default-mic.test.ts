import { describe, it, expect } from 'vitest'
import { defaultMic } from '../../src/shared/devices'

type Dev = { deviceId: string; kind: 'audioinput' | 'audiooutput' | 'videoinput'; label: string; groupId?: string }
const mic = (deviceId: string, label: string, groupId?: string): Dev => ({ deviceId, kind: 'audioinput', label, groupId })

describe('defaultMic', () => {
  it('returns the physical mic sharing the default alias groupId, not mics[0]', () => {
    const devices = [
      mic('default', 'Default - USB Mic', 'g-usb'),
      mic('cam', 'Webcam Microphone', 'g-cam'),
      mic('usb', 'USB Mic', 'g-usb'),
      mic('communications', 'Communications - Webcam Microphone', 'g-cam')
    ]
    expect(defaultMic(devices)?.deviceId).toBe('usb')
  })
  it('falls back to the "Default - <label>" suffix when groupIds are missing', () => {
    const devices = [
      mic('default', 'Default - USB Mic'),
      mic('cam', 'Webcam Microphone'),
      mic('usb', 'USB Mic')
    ]
    expect(defaultMic(devices)?.deviceId).toBe('usb')
  })
  it('falls back to the label suffix when the groupId matches nothing physical', () => {
    const devices = [mic('default', 'Default - USB Mic', 'g-none'), mic('cam', 'Webcam', 'g-cam'), mic('usb', 'USB Mic', 'g-usb')]
    expect(defaultMic(devices)?.deviceId).toBe('usb')
  })
  it('falls back to the first physical mic when there is no default alias', () => {
    expect(defaultMic([mic('a', 'Mic A', 'g1'), mic('b', 'Mic B', 'g2')])?.deviceId).toBe('a')
  })
  it('falls back to the first physical mic when the alias matches nothing', () => {
    const devices = [mic('default', 'Default - Gone Mic', 'g-gone'), mic('a', 'Mic A', 'g1'), mic('b', 'Mic B', 'g2')]
    expect(defaultMic(devices)?.deviceId).toBe('a')
  })
  it('never returns BlackHole even when it is the system default', () => {
    const devices = [
      mic('default', 'Default - BlackHole 2ch (Virtual)', 'g-bh'),
      mic('bh', 'BlackHole 2ch (Virtual)', 'g-bh'),
      mic('a', 'Mic A', 'g1')
    ]
    expect(defaultMic(devices)?.deviceId).toBe('a')
  })
  it('never returns alias ids', () => {
    const devices = [mic('default', 'Default - Mic A', 'g1'), mic('communications', 'Communications - Mic A', 'g1'), mic('a', 'Mic A', 'g1')]
    const id = defaultMic(devices)?.deviceId
    expect(id).toBe('a')
    expect(id).not.toBe('default')
    expect(id).not.toBe('communications')
  })
  it('ignores output and video devices', () => {
    const devices: Dev[] = [
      { deviceId: 'out', kind: 'audiooutput', label: 'Speakers', groupId: 'g1' },
      { deviceId: 'cam', kind: 'videoinput', label: 'Cam', groupId: 'g1' },
      mic('a', 'Mic A', 'g2')
    ]
    expect(defaultMic(devices)?.deviceId).toBe('a')
  })
  it('returns null with no physical mic', () => {
    expect(defaultMic([])).toBeNull()
    expect(defaultMic([mic('default', 'Default - BlackHole 2ch', 'g'), mic('bh', 'BlackHole 2ch', 'g')])).toBeNull()
  })
})
