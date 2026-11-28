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

// Report routing state to the host whenever it changes (apply, sink result, play/pause).
let lastState = ''
setInterval(() => {
  try {
    const raw = contextBridge.executeInMainWorld({
      func: () => (window as any).__musicMicState ?? {}
    }) as Record<string, unknown>
    const state = {
      sinkError: typeof raw.sinkError === 'string' ? raw.sinkError : null,
      sinkLabel: typeof raw.sinkLabel === 'string' ? raw.sinkLabel : null,
      tracked: Number(raw.tracked) || 0,
      playing: raw.playing === true
    }
    const json = JSON.stringify(state)
    if (json === lastState) return
    lastState = json
    ipcRenderer.sendToHost('audio-state', state)
  } catch {
    // page is tearing down
  }
}, 400)
