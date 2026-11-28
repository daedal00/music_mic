export interface DeviceInfo {
  deviceId: string
  kind: 'audioinput' | 'audiooutput' | 'videoinput'
  label: string
  groupId?: string
}

const BLACKHOLE = /blackhole\s*2ch/i
const MULTI_OUTPUT = /multi-output/i

const isAlias = (d: DeviceInfo): boolean => d.deviceId === 'default' || d.deviceId === 'communications'

const find = (devices: DeviceInfo[], kind: DeviceInfo['kind'], re: RegExp): DeviceInfo | null =>
  devices.find((d) => d.kind === kind && !isAlias(d) && re.test(d.label)) ?? null

export const findVirtualOutput = (devices: DeviceInfo[]): DeviceInfo | null =>
  find(devices, 'audiooutput', BLACKHOLE)

export const findVirtualInput = (devices: DeviceInfo[]): DeviceInfo | null =>
  find(devices, 'audioinput', BLACKHOLE)

export const findMultiOutput = (devices: DeviceInfo[]): DeviceInfo | null =>
  find(devices, 'audiooutput', MULTI_OUTPUT)

export const listPhysicalMics = (devices: DeviceInfo[]): DeviceInfo[] =>
  devices.filter((d) => d.kind === 'audioinput' && !isAlias(d) && !BLACKHOLE.test(d.label))

export function defaultMic(devices: DeviceInfo[]): DeviceInfo | null {
  const mics = listPhysicalMics(devices)
  const alias = devices.find((d) => d.kind === 'audioinput' && d.deviceId === 'default')
  if (alias) {
    const byGroup = alias.groupId ? mics.find((m) => m.groupId === alias.groupId) : undefined
    if (byGroup) return byGroup
    const name = alias.label.replace(/^Default - /, '')
    const byLabel = name !== alias.label ? mics.find((m) => m.label === name) : undefined
    if (byLabel) return byLabel
  }
  return mics[0] ?? null
}

export const setupStatus = (
  devices: DeviceInfo[]
): { blackhole: boolean; multiOutput: boolean; labelsAvailable: boolean } => ({
  blackhole: findVirtualInput(devices) !== null || findVirtualOutput(devices) !== null,
  multiOutput: findMultiOutput(devices) !== null,
  labelsAvailable: devices.some((d) => d.label !== '')
})

export const effectiveSelection = (userChoice: string | null, detected: string | null, _available: string[]): string =>
  userChoice !== null ? userChoice : (detected ?? '')

export function deviceOptions(available: string[], selected: string): { value: string; label: string }[] {
  const opts = [{ value: '', label: 'System default' }, ...available.map((l) => ({ value: l, label: l }))]
  if (selected !== '' && !available.includes(selected)) opts.push({ value: selected, label: `${selected} (disconnected)` })
  return opts
}
