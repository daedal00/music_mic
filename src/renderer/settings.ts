export interface Settings {
  master: number
  micDeviceId: string | null
  micGain: number
  virtualLabel: string | null
  monitorLabel: string | null
  monitor: boolean
  autoDuck: boolean
  thresholdDb: number
}

// Versioned: bump the key if the shape changes incompatibly. Mute and duck are never persisted.
export const SETTINGS_KEY = 'musicMic.settings.v1'

export const DEFAULT_SETTINGS: Settings = {
  master: 100,
  micDeviceId: null,
  micGain: 100,
  virtualLabel: null,
  monitorLabel: null,
  monitor: false,
  autoDuck: false,
  thresholdDb: -40
}

const num = (v: unknown, min: number, max: number, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)

export function loadSettings(): Settings {
  const d = DEFAULT_SETTINGS
  try {
    // e2e: every app launch starts from defaults; a host reload (same sessionStorage) keeps what was saved.
    if (window.musicMic.e2e && !sessionStorage.getItem('musicMic.e2e.fresh')) {
      sessionStorage.setItem('musicMic.e2e.fresh', '1')
      localStorage.removeItem(SETTINGS_KEY)
    }
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') as Record<string, unknown> | null
    if (!raw || typeof raw !== 'object') return d
    return {
      master: num(raw.master, 0, 100, d.master),
      micDeviceId: str(raw.micDeviceId),
      micGain: num(raw.micGain, 0, 200, d.micGain),
      virtualLabel: str(raw.virtualLabel),
      monitorLabel: str(raw.monitorLabel),
      monitor: raw.monitor === true,
      autoDuck: raw.autoDuck === true,
      thresholdDb: num(raw.thresholdDb, -70, -10, d.thresholdDb)
    }
  } catch {
    return d
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s))
  } catch {
    // storage unavailable: settings just won't persist
  }
}
