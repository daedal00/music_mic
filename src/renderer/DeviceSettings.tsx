import { monitorOptions, musicOutputOptions } from '../shared/devices'

interface Props {
  labels: string[]
  virtual: string
  virtualOk: boolean
  monitor: string
  onVirtual: (label: string) => void
  onMonitor: (label: string) => void
}

export function DeviceSettings({ labels, virtual, virtualOk, monitor, onVirtual, onMonitor }: Props) {
  const select = (testId: string, title: string, value: string, opts: { value: string; label: string }[], onChange: (label: string) => void) => (
    <label className="flex items-center gap-1 whitespace-nowrap text-sm">
      {title}
      <select
        data-testid={testId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded border border-neutral-600 bg-neutral-800 px-1 py-0.5"
      >
        {opts.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  )
  const musicOpts = musicOutputOptions(labels, virtual)

  return (
    <>
      {select('virtual-device-select', 'Music output', virtual, musicOpts, onVirtual)}
      {select('monitor-device-select', 'Monitor output', monitor, monitorOptions(labels, monitor), onMonitor)}
      {!virtualOk && (
        <span data-testid="music-output-warning" className="text-sm text-amber-400">
          Music is going to {virtual || 'System default'}, not to Teams. Pick BlackHole 2ch.
        </span>
      )}
    </>
  )
}
