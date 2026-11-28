import { deviceOptions } from '../shared/devices'

interface Props {
  labels: string[]
  virtual: string
  monitor: string
  onVirtual: (label: string) => void
  onMonitor: (label: string) => void
}

export function DeviceSettings({ labels, virtual, monitor, onVirtual, onMonitor }: Props) {
  const select = (testId: string, title: string, value: string, onChange: (label: string) => void) => (
    <label className="flex items-center gap-1 text-sm">
      {title}
      <select
        data-testid={testId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded border border-neutral-600 bg-neutral-800 px-1 py-0.5"
      >
        {deviceOptions(labels, value).map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  )

  return (
    <div className="flex items-center gap-4 border-b border-neutral-700 px-3 py-1">
      {select('virtual-device-select', 'Music output', virtual, onVirtual)}
      {select('monitor-device-select', 'Monitor output', monitor, onMonitor)}
    </div>
  )
}
