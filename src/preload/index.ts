import { contextBridge } from 'electron'

contextBridge.exposeInMainWorld('musicMic', {
  e2e: process.argv.includes('--music-mic-e2e')
})
