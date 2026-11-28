export function rms(samples: Float32Array): number {
  if (samples.length === 0) return 0
  let sum = 0
  for (const s of samples) sum += s * s
  return Math.sqrt(sum / samples.length)
}

export const toDb = (x: number): number => (x <= 0 ? -Infinity : 20 * Math.log10(x))

export function createAutoDuck({ thresholdDb, holdMs }: { thresholdDb: number; holdMs: number }) {
  let lastLoud = -Infinity
  return {
    // Keeps lastLoud so dragging the threshold mid-speech does not release the duck early.
    setThreshold(db: number): void {
      thresholdDb = db
    },
    update(levelDb: number, nowMs: number): boolean {
      if (levelDb >= thresholdDb) lastLoud = nowMs
      return nowMs - lastLoud < holdMs || levelDb >= thresholdDb
    }
  }
}
