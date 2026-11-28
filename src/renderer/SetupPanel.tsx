import { setupStatus, type DeviceInfo } from '../shared/devices'
import { BLACKHOLE_URL } from '../shared/urls'

export function SetupPanel({ devices, onGrant }: { devices: DeviceInfo[]; onGrant: () => void }) {
  const s = setupStatus(devices)
  const note = 'border-b border-neutral-700 px-3 py-1 text-sm text-amber-300'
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
  } else if (!s.multiOutput) {
    body = (
      <p data-testid="setup-monitor-hint">
        To hear the music yourself, open Audio MIDI Setup and use Create Multi-Output Device (BlackHole 2ch + your headphones).
      </p>
    )
  } else {
    body = (
      <p data-testid="setup-ok" className="text-emerald-400">
        Setup looks good.
      </p>
    )
  }
  return (
    <div data-testid="setup-panel" className={note}>
      {body}
    </div>
  )
}
