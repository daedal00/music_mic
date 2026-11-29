import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('musicMic', {
  e2e: process.argv.includes('--music-mic-e2e'),
  onHotkey: (cb: (name: string) => void) => {
    const h = (_e: unknown, name: unknown) => {
      if (typeof name === 'string') cb(name)
    }
    ipcRenderer.on('hotkey', h)
    return () => void ipcRenderer.removeListener('hotkey', h)
  }
})
