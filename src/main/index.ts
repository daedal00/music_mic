import { app, BrowserWindow, components, session, shell } from 'electron'
import type { Session, WebContents } from 'electron'
import { join } from 'node:path'
import { BLACKHOLE_URL, isGuestNavAllowed, isPopupUrl, isSiteUrl } from '../shared/urls'

const MUSIC_PARTITION = 'persist:music'
const MUSIC_PERMISSIONS = new Set(['mediaKeySystem', 'speaker-selection', 'fullscreen', 'clipboard-sanitized-write'])
const HOST_PERMISSIONS = new Set(['media', 'speaker-selection'])

const hostOrigin = (): string =>
  process.env.ELECTRON_RENDERER_URL ? new URL(process.env.ELECTRON_RENDERER_URL).origin : 'file://'
function isHostUrl(url: string): boolean {
  try {
    return url.startsWith('file://') ? hostOrigin() === 'file://' : new URL(url).origin === hostOrigin()
  } catch {
    return false
  }
}

function setPermissions(
  ses: Session,
  allowRequest: (permission: string, url: string) => boolean,
  allowCheck: (permission: string, origin: string) => boolean
): void {
  ses.setPermissionRequestHandler((_wc, permission, callback, details) => callback(allowRequest(permission, details.requestingUrl)))
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => allowCheck(permission, requestingOrigin))
}

const originOf = (url: string): string => {
  try {
    return new URL(url).origin
  } catch {
    return ''
  }
}
// 'media' checks (not requests) let the hook see device labels, only on the music sites (and localhost fixtures in e2e).
const LABEL_ORIGINS = new Set(['https://open.spotify.com', 'https://music.youtube.com'])
const labelOrigin = (origin: string): boolean =>
  LABEL_ORIGINS.has(originOf(origin)) || (process.env.MUSIC_MIC_E2E === '1' && /^http:\/\/localhost(:\d+)?\/?$/.test(origin))

function guestWindowOpen(url: string): Electron.WindowOpenHandlerResponse {
  if (isPopupUrl(url)) {
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        webPreferences: { partition: MUSIC_PARTITION, preload: '', contextIsolation: true, sandbox: true, nodeIntegration: false }
      }
    }
  }
  openExternalIfWeb(url)
  return { action: 'deny' }
}

function openExternalIfWeb(url: string): void {
  try {
    const { protocol } = new URL(url)
    if (protocol === 'http:' || protocol === 'https:') void shell.openExternal(url)
  } catch {
    // not a URL: ignore
  }
}

function hardenWebContents(wc: WebContents): void {
  // Guests (webviews) and their OAuth popups live in the music session; the host window does not.
  if (wc.session === session.fromPartition(MUSIC_PARTITION)) {
    wc.setWindowOpenHandler(({ url }) => guestWindowOpen(url))
    wc.on('will-frame-navigate', (e) => {
      if (!e.isMainFrame || isGuestNavAllowed(e.url)) return
      e.preventDefault()
      openExternalIfWeb(e.url)
    })
    return
  }
  wc.setWindowOpenHandler(({ url }) => {
    if (url === BLACKHOLE_URL) openExternalIfWeb(url)
    return { action: 'deny' }
  })
  wc.on('will-navigate', (e, url) => {
    if (!isHostUrl(url)) e.preventDefault()
  })
  wc.on('will-attach-webview', (e, prefs, params) => {
    prefs.preload = join(__dirname, '../preload/webview-preload.js')
    prefs.nodeIntegration = false
    prefs.nodeIntegrationInSubFrames = false
    prefs.contextIsolation = true
    prefs.sandbox = true
    delete (prefs as { preloadURL?: string }).preloadURL
    if (params.partition !== MUSIC_PARTITION || !isSiteUrl(params.src)) e.preventDefault()
  })
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      backgroundThrottling: false,
      additionalArguments: process.env.MUSIC_MIC_E2E === '1' ? ['--music-mic-e2e'] : []
    }
  })
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

// Playwright's launcher disables the component updater, which Widevine needs.
if (process.env.MUSIC_MIC_E2E === '1') {
  app.commandLine.removeSwitch('disable-component-update')
  app.commandLine.appendSwitch('use-fake-device-for-media-stream')
  app.commandLine.appendSwitch('use-fake-ui-for-media-stream')
}

app.on('web-contents-created', (_e, wc) => hardenWebContents(wc))

app.whenReady().then(async () => {
  try {
    await components.whenReady()
  } catch (err) {
    console.error('Widevine component unavailable:', err)
  }

  const music = session.fromPartition(MUSIC_PARTITION)
  music.setUserAgent(music.getUserAgent().replace(/\s(Electron|music-mic)\/\S+/g, ''))
  setPermissions(
    music,
    (p) => MUSIC_PERMISSIONS.has(p),
    (p, origin) => MUSIC_PERMISSIONS.has(p) || (p === 'media' && labelOrigin(origin))
  )
  setPermissions(
    session.defaultSession,
    (p, url) => HOST_PERMISSIONS.has(p) && isHostUrl(url),
    (p, origin) => HOST_PERMISSIONS.has(p) && isHostUrl(origin)
  )

  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
