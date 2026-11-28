import { useEffect, useState } from 'react'
import type { DeviceInfo } from '../shared/devices'

interface Props {
  mics: DeviceInfo[]
  deviceId: string
  onDevice: (id: string) => void
  gain: number
  onGain: (v: number) => void
  muted: boolean
  onMuted: () => void
  subscribeLevel: (cb: (db: number) => void) => () => void
  autoDuck: boolean
  onAutoDuck: (v: boolean) => void
  micError: string | null
  threshold: number
  onThreshold: (v: number) => void
}

function LevelMeter({ subscribe }: { subscribe: Props['subscribeLevel'] }) {
  const [db, setDb] = useState(-100)
  useEffect(() => subscribe(setDb), [subscribe])
  const pct = Math.max(0, Math.min(100, ((db + 60) / 60) * 100))
  return (
    <div data-testid="mic-level" data-db={db.toFixed(1)} className="h-2 w-32 rounded bg-neutral-700">
      <div className="h-full rounded bg-emerald-500" style={{ width: `${pct}%` }} />
    </div>
  )
}

const btn = 'rounded px-3 py-1 text-sm border border-neutral-600'

export function MicControls(p: Props) {
  return (
    <div className="flex items-center gap-4 border-b border-neutral-700 px-3 py-1 text-sm">
      <label className="flex items-center gap-1">
        Mic
        <select
          data-testid="mic-select"
          value={p.deviceId}
          onChange={(e) => p.onDevice(e.target.value)}
          className="rounded border border-neutral-600 bg-neutral-800 px-1 py-0.5"
        >
          {p.mics.map((m) => (
            <option key={m.deviceId} value={m.deviceId}>
              {m.label || m.deviceId}
            </option>
          ))}
        </select>
      </label>
      <input data-testid="mic-gain" type="range" min={0} max={200} value={p.gain} onChange={(e) => p.onGain(Number(e.target.value))} aria-label="Mic gain" />
      <button data-testid="mic-mute" aria-pressed={p.muted} className={`${btn} ${p.muted ? 'bg-emerald-600 border-emerald-500' : ''}`} onClick={p.onMuted}>
        Mic mute
      </button>
      <LevelMeter subscribe={p.subscribeLevel} />
      <label className="flex items-center gap-1">
        <input data-testid="auto-duck-toggle" type="checkbox" checked={p.autoDuck} onChange={(e) => p.onAutoDuck(e.target.checked)} />
        Auto-duck
      </label>
      <input
        data-testid="auto-duck-threshold"
        type="range"
        min={-70}
        max={-10}
        value={p.threshold}
        onChange={(e) => p.onThreshold(Number(e.target.value))}
        aria-label="Auto-duck threshold (dB)"
      />
      {p.micError && (
        <span data-testid="mic-error" role="alert" className="text-red-400">
          Mic error: {p.micError}
        </span>
      )}
    </div>
  )
}
