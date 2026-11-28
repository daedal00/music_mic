import { describe, it, expect } from 'vitest'
import { rms, toDb, createAutoDuck } from '../../src/shared/vad'

describe('rms', () => {
  it('is 0 for empty', () => {
    expect(rms(new Float32Array(0))).toBe(0)
  })
  it('is 0 for silence', () => {
    expect(rms(new Float32Array(8))).toBe(0)
  })
  it('constant signal returns its magnitude', () => {
    expect(rms(new Float32Array([0.5, 0.5, 0.5, 0.5]))).toBeCloseTo(0.5)
    expect(rms(new Float32Array([-0.5, -0.5]))).toBeCloseTo(0.5)
  })
  it('alternating sign square wave', () => {
    expect(rms(new Float32Array([1, -1, 1, -1]))).toBeCloseTo(1)
  })
  it('computes root mean square', () => {
    expect(rms(new Float32Array([3, 4]))).toBeCloseTo(Math.sqrt(12.5))
  })
})

describe('toDb', () => {
  it('1 -> 0 dB', () => {
    expect(toDb(1)).toBeCloseTo(0)
  })
  it('0.1 -> -20 dB', () => {
    expect(toDb(0.1)).toBeCloseTo(-20)
  })
  it('0.5 -> about -6.02 dB', () => {
    expect(toDb(0.5)).toBeCloseTo(-6.0206, 3)
  })
  it('0 -> -Infinity', () => {
    expect(toDb(0)).toBe(-Infinity)
  })
  it('negative -> -Infinity', () => {
    expect(toDb(-0.5)).toBe(-Infinity)
  })
})

describe('createAutoDuck', () => {
  it('is not ducked below threshold initially', () => {
    const d = createAutoDuck({ thresholdDb: -30, holdMs: 500 })
    expect(d.update(-60, 0)).toBe(false)
    expect(d.update(-31, 100)).toBe(false)
  })
  it('ducks at exactly the threshold', () => {
    const d = createAutoDuck({ thresholdDb: -30, holdMs: 500 })
    expect(d.update(-30, 0)).toBe(true)
  })
  it('ducks above threshold', () => {
    const d = createAutoDuck({ thresholdDb: -30, holdMs: 500 })
    expect(d.update(-10, 0)).toBe(true)
  })
  it('stays ducked until holdMs passes since last loud sample', () => {
    const d = createAutoDuck({ thresholdDb: -30, holdMs: 500 })
    d.update(-10, 1000)
    expect(d.update(-60, 1001)).toBe(true)
    expect(d.update(-60, 1499)).toBe(true)
  })
  it('releases at exactly holdMs', () => {
    const d = createAutoDuck({ thresholdDb: -30, holdMs: 500 })
    d.update(-10, 1000)
    expect(d.update(-60, 1500)).toBe(false)
  })
  it('releases after holdMs and stays released', () => {
    const d = createAutoDuck({ thresholdDb: -30, holdMs: 500 })
    d.update(-10, 1000)
    expect(d.update(-60, 2000)).toBe(false)
    expect(d.update(-60, 2100)).toBe(false)
  })
  it('hold timer restarts on each loud sample', () => {
    const d = createAutoDuck({ thresholdDb: -30, holdMs: 500 })
    d.update(-10, 0)
    d.update(-10, 400)
    expect(d.update(-60, 899)).toBe(true)
    expect(d.update(-60, 900)).toBe(false)
  })
  it('re-ducks after release when loud again', () => {
    const d = createAutoDuck({ thresholdDb: -30, holdMs: 100 })
    d.update(-10, 0)
    expect(d.update(-60, 200)).toBe(false)
    expect(d.update(-10, 300)).toBe(true)
  })
  it('-Infinity level is never loud', () => {
    const d = createAutoDuck({ thresholdDb: -30, holdMs: 100 })
    expect(d.update(-Infinity, 0)).toBe(false)
  })
  it('holdMs 0 releases immediately on first quiet sample', () => {
    const d = createAutoDuck({ thresholdDb: -30, holdMs: 0 })
    expect(d.update(-10, 0)).toBe(true)
    expect(d.update(-60, 0)).toBe(false)
  })
  it('instances are independent', () => {
    const a = createAutoDuck({ thresholdDb: -30, holdMs: 500 })
    const b = createAutoDuck({ thresholdDb: -30, holdMs: 500 })
    a.update(-10, 0)
    expect(b.update(-60, 1)).toBe(false)
  })
})
