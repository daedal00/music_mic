import { describe, it, expect } from 'vitest'
import { musicVolume, rampStep, nextDuckState } from '../../src/shared/duck'

describe('musicVolume', () => {
  it('returns master when not ducked or muted', () => {
    expect(musicVolume({ master: 0.8, muted: false, duckActive: false, duckLevel: 0.2 })).toBeCloseTo(0.8)
  })
  it('applies duck level when active', () => {
    expect(musicVolume({ master: 0.5, muted: false, duckActive: true, duckLevel: 0.2 })).toBeCloseTo(0.1)
  })
  it('is 0 when muted regardless of duck', () => {
    expect(musicVolume({ master: 1, muted: true, duckActive: false, duckLevel: 0.2 })).toBe(0)
    expect(musicVolume({ master: 1, muted: true, duckActive: true, duckLevel: 0.2 })).toBe(0)
  })
  it('clamps master above 1 and below 0', () => {
    expect(musicVolume({ master: 1.5, muted: false, duckActive: false, duckLevel: 0.2 })).toBe(1)
    expect(musicVolume({ master: -0.5, muted: false, duckActive: false, duckLevel: 0.2 })).toBe(0)
  })
  it('clamps duckLevel inputs', () => {
    expect(musicVolume({ master: 0.6, muted: false, duckActive: true, duckLevel: 2 })).toBeCloseTo(0.6)
    expect(musicVolume({ master: 0.6, muted: false, duckActive: true, duckLevel: -1 })).toBe(0)
  })
  it('ignores duckLevel when not ducking', () => {
    expect(musicVolume({ master: 0.7, muted: false, duckActive: false, duckLevel: 0 })).toBeCloseTo(0.7)
  })
  it('master 0 gives 0', () => {
    expect(musicVolume({ master: 0, muted: false, duckActive: true, duckLevel: 0.5 })).toBe(0)
  })
})

describe('rampStep', () => {
  it('moves linearly toward a higher target', () => {
    expect(rampStep(0, 1, 100, 1000)).toBeCloseTo(0.1)
  })
  it('moves linearly toward a lower target', () => {
    expect(rampStep(1, 0, 250, 1000)).toBeCloseTo(0.75)
  })
  it('full 0..1 transition takes rampMs', () => {
    let v = 0
    for (let i = 0; i < 10; i++) v = rampStep(v, 1, 100, 1000)
    expect(v).toBeCloseTo(1)
  })
  it('never overshoots upward', () => {
    expect(rampStep(0.95, 1, 500, 1000)).toBe(1)
  })
  it('never overshoots downward', () => {
    expect(rampStep(0.05, 0.2, 100, 100)).toBeCloseTo(0.2)
    expect(rampStep(0.3, 0.2, 1000, 1000)).toBe(0.2)
  })
  it('stays at target', () => {
    expect(rampStep(0.4, 0.4, 100, 1000)).toBe(0.4)
  })
  it('rampMs <= 0 jumps to target', () => {
    expect(rampStep(0, 0.7, 10, 0)).toBe(0.7)
    expect(rampStep(1, 0.2, 10, -5)).toBe(0.2)
  })
  it('dt 0 does not move', () => {
    expect(rampStep(0.3, 1, 0, 1000)).toBe(0.3)
  })
  it('partial step to a nearby target scales with 0..1 span rate', () => {
    expect(rampStep(1, 0.2, 100, 1000)).toBeCloseTo(0.9)
  })
})

describe('nextDuckState', () => {
  const f = (manual: boolean, auto: boolean, autoEnabled: boolean, micMuted: boolean) =>
    nextDuckState({ manual, auto, autoEnabled, micMuted })
  it('manual always wins', () => {
    expect(f(true, false, false, false)).toBe(true)
    expect(f(true, false, true, true)).toBe(true)
  })
  it('auto ducks only when enabled and mic not muted', () => {
    expect(f(false, true, true, false)).toBe(true)
    expect(f(false, true, false, false)).toBe(false)
    expect(f(false, true, true, true)).toBe(false)
  })
  it('nothing active means no duck', () => {
    expect(f(false, false, true, false)).toBe(false)
    expect(f(false, false, false, false)).toBe(false)
  })
})
