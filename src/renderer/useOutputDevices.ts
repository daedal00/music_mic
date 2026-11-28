import { useCallback, useEffect, useState } from 'react'
import { findMultiOutput, findVirtualOutput, type DeviceInfo } from '../shared/devices'

export interface OutputDevices {
  all: DeviceInfo[]
  labels: string[]
  detectedVirtual: string | null
  detectedMonitor: string | null
  refresh: () => Promise<void>
}

export function useOutputDevices(): OutputDevices {
  const [state, setState] = useState<Omit<OutputDevices, 'refresh'>>({
    all: [],
    labels: [],
    detectedVirtual: null,
    detectedMonitor: null
  })

  const refresh = useCallback(async () => {
    const devices = (await navigator.mediaDevices.enumerateDevices()) as DeviceInfo[]
    setState({
      all: devices,
      labels: devices
        .filter((d) => d.kind === 'audiooutput' && d.label && d.deviceId !== 'default' && d.deviceId !== 'communications')
        .map((d) => d.label),
      detectedVirtual: findVirtualOutput(devices)?.label ?? null,
      detectedMonitor: findMultiOutput(devices)?.label ?? null
    })
  }, [])

  useEffect(() => {
    void refresh()
    navigator.mediaDevices.addEventListener('devicechange', refresh)
    return () => navigator.mediaDevices.removeEventListener('devicechange', refresh)
  }, [refresh])

  return { ...state, refresh }
}
