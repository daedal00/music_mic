import type { ReactNode } from 'react'
import { setupStatus, type DeviceInfo } from '../shared/devices'
import { BLACKHOLE_URL } from '../shared/urls'

export function SetupPanel({ devices, onGrant, status }: { devices: DeviceInfo[]; onGrant: () => void; status: ReactNode }) {
  const s = setupStatus(devices)
  const ok = s.labelsAvailable && s.blackhole
  const note = 'flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-neutral-700 px-3 py-1 text-sm'
  let body
  if (!s.labelsAvailable) {
    body = (
      <button data-testid="grant-mic-btn" className="rounded border border-neutral-600 px-3 py-1" onClick={onGrant}>
        Grant microphone access
      </button>
    )
  } else if (!s.blackhole) {
    body = (
      <p data-testid="setup-blackhole-missing">
        BlackHole 2ch is not installed. Run <code>brew install blackhole-2ch</code> or download it from{' '}
        <a href={BLACKHOLE_URL} target="_blank" rel="noreferrer" className="underline">
          existential.audio
        </a>
        .
      </p>
    )
  } else {
    body = (
      <p data-testid="setup-ok" className="text-neutral-400">
        In Teams: Settings &gt; Devices &gt; Microphone = BlackHole 2ch, Speaker = your headphones.
      </p>
    )
  }
  return (
    <div data-testid="setup-panel" className={note}>
      {status}
      <div className={ok ? '' : 'text-amber-300'}>{body}</div>
    </div>
  )
}
