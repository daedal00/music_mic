import { contextBridge, ipcRenderer } from 'electron'
import { installMediaHook } from './media-hook'

// Page-world hook installed at preload time (before page scripts); host config is forwarded without exposing ipcRenderer.
contextBridge.executeInMainWorld({ func: installMediaHook })

ipcRenderer.on('audio-config', (_e, cfg: { sinkLabel: string | null; volume: number }) => {
  contextBridge.executeInMainWorld({
    func: (c: typeof cfg) => (window as any).__musicMicApply?.(c),
    args: [cfg]
  })
})

// Ask the host for current config right away so elements that play before dom-ready are covered.
ipcRenderer.sendToHost('audio-config-request')
