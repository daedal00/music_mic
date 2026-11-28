const clamp01 = (x: number): number => Math.min(1, Math.max(0, x))

export function musicVolume(o: { master: number; muted: boolean; duckActive: boolean; duckLevel: number }): number {
  if (o.muted) return 0
  return clamp01(clamp01(o.master) * (o.duckActive ? clamp01(o.duckLevel) : 1))
}

export function rampStep(current: number, target: number, dtMs: number, rampMs: number): number {
  if (rampMs <= 0) return target
  const step = Math.max(0, dtMs) / rampMs
  return current < target ? Math.min(target, current + step) : Math.max(target, current - step)
}

export const nextDuckState = (o: { manual: boolean; auto: boolean; autoEnabled: boolean; micMuted: boolean }): boolean =>
  o.manual || (o.autoEnabled && !o.micMuted && o.auto)
