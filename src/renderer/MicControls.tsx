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

function LevelMeter({ subscribe, threshold }: { subscribe: Props['subscribeLevel']; threshold: number }) {
  const [db, setDb] = useState(-100)
  useEffect(() => subscribe(setDb), [subscribe])
  const pct = Math.max(0, Math.min(100, ((db + 70) / 70) * 100))
  return (
    <div data-testid="mic-level" role="meter" aria-label="Mic level" aria-valuemin={-70} aria-valuemax={0} aria-valuenow={Math.round(db)} data-db={db.toFixed(1)} className="relative h-2 w-32 rounded bg-neutral-700">
      <div className="h-full rounded bg-emerald-500" style={{ width: `${pct}%` }} />
      <div data-testid="threshold-tick" className="absolute top-0 h-full w-px bg-amber-400" style={{ left: `${Math.max(0, Math.min(100, ((threshold + 70) / 70) * 100))}%` }} />
    </div>
  )
}

const btn = 'rounded px-3 py-1 text-sm border border-neutral-600'

export function MicControls(p: Props) {
  return (
    <>
      <label className="flex items-center gap-1 whitespace-nowrap">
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
      <label className="flex items-center gap-1 whitespace-nowrap">
        Gain
        <input data-testid="mic-gain" type="range" min={0} max={200} value={p.gain} onChange={(e) => p.onGain(Number(e.target.value))} />
        <span data-testid="mic-gain-readout" className="w-10 text-right tabular-nums">
          {p.gain}%
        </span>
      </label>
      <button
        data-testid="mic-mute"
        title="Mute mic (Ctrl+Option+Shift+K)"
        aria-pressed={p.muted}
        className={`${btn} whitespace-nowrap ${p.muted ? 'border-red-600 bg-red-700' : ''}`}
        onClick={p.onMuted}
      >
        {p.muted ? 'Unmute mic' : 'Mic mute'}
      </button>
      <LevelMeter subscribe={p.subscribeLevel} threshold={p.threshold} />
      <label className="flex items-center gap-1 whitespace-nowrap">
        <input data-testid="auto-duck-toggle" type="checkbox" checked={p.autoDuck} onChange={(e) => p.onAutoDuck(e.target.checked)} />
        Auto-duck
      </label>
      <label className="flex items-center gap-1 whitespace-nowrap">
        Threshold
        <input
          data-testid="auto-duck-threshold"
          type="range"
          min={-70}
          max={-10}
          value={p.threshold}
          disabled={!p.autoDuck}
          onChange={(e) => p.onThreshold(Number(e.target.value))}
        />
        <span data-testid="threshold-readout" className="w-14 text-right tabular-nums">
          {p.threshold} dB
        </span>
      </label>
      {p.micError && (
        <span data-testid="mic-error" role="alert" className="text-red-400">
          Mic error: {p.micError}
        </span>
      )}
    </>
  )
}
