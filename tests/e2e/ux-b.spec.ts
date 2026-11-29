import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'

// UX batch B: audio-state status (5), persistence (6), global hotkeys (7), local add/remove (12), tabs (15).

function wav(seconds = 1): Buffer {
  const n = 8000 * seconds
  const b = Buffer.alloc(44 + n, 128)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + n, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(8000, 24)
  b.writeUInt32LE(8000, 28)
  b.writeUInt16LE(1, 32)
  b.writeUInt16LE(8, 34)
  b.write('data', 36)
  b.writeUInt32LE(n, 40)
  return b
}

const PAGE = `<!doctype html><title>t</title>
<audio id="a" src="/s.wav" loop></audio>
<script>window.__els = [document.getElementById('a')]</script>`

type Src = { sinkError: string | null; tracked: number; playing: boolean } | null
type Host = {
  sources: { spotify: Src; ytmusic: Src }
  duckActive: boolean
  micGain: number
  autoDuck: boolean
  local: { tracks: number; pads: number; playingIndex: number | null }
}

let app: ElectronApplication
let page: Page
let server: Server
let gid: number

const SETTINGS_KEY = 'musicMic.settings.v1'
const host = () => page.evaluate(() => (window as any).__musicMicHost as Host)
const inGuest = <T>(code: string): Promise<T> =>
  app.evaluate(({ webContents }, { id, code }) => webContents.fromId(id)!.executeJavaScript(code, true), { id: gid, code })
const hotkey = (name: string) =>
  app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send('hotkey', name), name)
const setRange = (id: string, v: number) =>
  page.getByTestId(id).evaluate((el: HTMLInputElement, v) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    set.call(el, String(v))
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }, v)
const reload = async () => {
  await page.reload()
  await page.waitForLoadState('domcontentloaded')
  await expect(page.getByTestId('master-volume')).toBeVisible()
}

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/s.wav') {
      res.setHeader('content-type', 'audio/wav')
      res.end(wav())
    } else res.end(PAGE)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const url = `http://localhost:${(server.address() as AddressInfo).port}/`

  app = await electron.launch({ args: ['.'], env: { ...process.env, MUSIC_MIC_E2E: '1' } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await expect.poll(() => page.getByTestId('webview-spotify').evaluate((w: any) => w.getWebContentsId?.()).catch(() => 0), { timeout: 15_000 }).toBeGreaterThan(0)
  gid = await page.getByTestId('webview-spotify').evaluate((w: any) => w.getWebContentsId())
  await app.evaluate(({ webContents }, { id, url }) => webContents.fromId(id)!.loadURL(url), { id: gid, url })
  await expect.poll(() => inGuest<number>('window.__els ? window.__els.length : 0'), { timeout: 10_000 }).toBe(1)
})

test.afterAll(async () => {
  await app?.close()
  server?.close()
})

// ---- 5. status ----

test('5: guest audio-state reaches host: playing flips true on play, false on pause', async () => {
  await expect.poll(async () => (await host()).sources?.spotify?.tracked, { timeout: 10_000 }).toBeGreaterThanOrEqual(1)
  await inGuest('window.__els[0].play().catch(() => {}); 0')
  await expect.poll(async () => (await host()).sources?.spotify?.playing, { timeout: 10_000 }).toBe(true)
  await inGuest('window.__els[0].pause(); 0')
  await expect.poll(async () => (await host()).sources?.spotify?.playing, { timeout: 10_000 }).toBe(false)
})

test('5: route-status strip shows both route labels', async () => {
  const strip = page.getByTestId('route-status')
  await expect(strip).toBeVisible()
  await expect(strip).toContainText(/Teams mic: .+/)
  await expect(strip).toContainText(/Music: .+/)
})

test('5: sink error shows route-error with label, clears when fixed', async () => {
  await expect(page.getByTestId('route-error')).toBeHidden()
  await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.send('audio-config', { sinkLabel: 'Bogus Device', volume: 1 }), gid)
  await expect.poll(async () => (await host()).sources?.spotify?.sinkError, { timeout: 5000 }).toBeTruthy()
  await expect(page.getByTestId('route-error')).toBeVisible()
  await expect(page.getByTestId('route-error')).toContainText('Music could not reach')
  await expect(page.getByTestId('route-error')).toContainText('Bogus Device')
  // fix: empty label = system default sink, no error
  await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.send('audio-config', { sinkLabel: '', volume: 1 }), gid)
  await expect.poll(async () => (await host()).sources?.spotify?.sinkError ?? null, { timeout: 5000 }).toBeNull()
  await expect(page.getByTestId('route-error')).toBeHidden()
})

// ---- 15. tabs ----

test('15: tablist with role=tab and aria-selected', async () => {
  await expect(page.getByRole('tablist')).toHaveCount(1)
  await expect(page.getByRole('tab')).toHaveCount(3)
  await expect(page.getByTestId('tab-spotify')).toHaveAttribute('role', 'tab')
  await expect(page.getByTestId('tab-spotify')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('tab-ytmusic')).toHaveAttribute('aria-selected', 'false')
  await page.getByTestId('tab-ytmusic').click()
  await expect(page.getByTestId('tab-ytmusic')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('tab-spotify')).toHaveAttribute('aria-selected', 'false')
  await page.getByTestId('tab-spotify').click()
})

test('15: tab:<id> hotkey IPC (Cmd+1/2/3 menu accelerators) switches tabs', async () => {
  await hotkey('tab:local')
  await expect(page.getByTestId('tab-local')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('panel-local')).toBeVisible()
  await hotkey('tab:ytmusic')
  await expect(page.getByTestId('tab-ytmusic')).toHaveAttribute('aria-selected', 'true')
  await hotkey('tab:spotify')
  await expect(page.getByTestId('tab-spotify')).toHaveAttribute('aria-selected', 'true')
})

// ---- 7. hotkeys ----

test('7: main registers the global shortcuts', async () => {
  const reg = await app.evaluate(({ globalShortcut }) =>
    ['Control+Alt+Shift+D', 'Control+Alt+Shift+M', 'Control+Alt+Shift+K'].map((a) => globalShortcut.isRegistered(a))
  )
  expect(reg).toEqual([true, true, true])
  const old = await app.evaluate(({ globalShortcut }) =>
    ['Control+Alt+D', 'Control+Alt+M', 'Control+Alt+K'].map((a) => globalShortcut.isRegistered(a))
  )
  expect(old).toEqual([false, false, false])
})

test('7: hotkey IPC toggles duck, mute and mic mute', async () => {
  expect((await host()).duckActive).toBe(false)
  await hotkey('duck')
  await expect.poll(async () => (await host()).duckActive).toBe(true)
  await hotkey('duck')
  await expect.poll(async () => (await host()).duckActive).toBe(false)

  await hotkey('mute')
  await expect(page.getByTestId('mute-btn')).toHaveAttribute('aria-pressed', 'true')
  await hotkey('mute')
  await expect(page.getByTestId('mute-btn')).toHaveAttribute('aria-pressed', 'false')

  await hotkey('micMute')
  await expect(page.getByTestId('mic-mute')).toHaveAttribute('aria-pressed', 'true')
  await hotkey('micMute')
  await expect(page.getByTestId('mic-mute')).toHaveAttribute('aria-pressed', 'false')
})

test('7: button titles mention the shortcuts', async () => {
  await expect(page.getByTestId('duck-btn')).toHaveAttribute('title', /Ctrl\+(Alt|Option)\+Shift\+D/i)
  await expect(page.getByTestId('mute-btn')).toHaveAttribute('title', /Ctrl\+(Alt|Option)\+Shift\+M/i)
  await expect(page.getByTestId('mic-mute')).toHaveAttribute('title', /Ctrl\+(Alt|Option)\+Shift\+K/i)
})

// ---- 6. persistence ----

test('6: settings persist across host reload; muted and duck do not', async () => {
  await setRange('master-volume', 30)
  await setRange('mic-gain', 150)
  await page.getByTestId('auto-duck-toggle').check()
  await setRange('auto-duck-threshold', -50)
  await page.getByTestId('mute-btn').click()
  await page.getByTestId('duck-btn').click()
  await expect(page.getByTestId('mute-btn')).toHaveAttribute('aria-pressed', 'true')

  await expect
    .poll(() => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), SETTINGS_KEY), { timeout: 5000 })
    .toMatchObject({ master: 30, micGain: 150, autoDuck: true, thresholdDb: -50 })
  const stored = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)!), SETTINGS_KEY)
  expect(stored.muted).not.toBe(true)
  expect(stored.duck).toBeUndefined()
  expect(stored.ducked).toBeUndefined()

  await reload()
  await expect(page.getByTestId('master-volume')).toHaveValue('30')
  await expect(page.getByTestId('mic-gain')).toHaveValue('150')
  await expect(page.getByTestId('auto-duck-toggle')).toBeChecked()
  await expect(page.getByTestId('auto-duck-threshold')).toHaveValue('-50')
  await expect(page.getByTestId('mute-btn')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByTestId('duck-btn')).toHaveAttribute('aria-pressed', 'false')
})

test('6: corrupt stored JSON falls back to defaults without crashing', async () => {
  await page.evaluate((k) => localStorage.setItem(k, '{not json!!'), SETTINGS_KEY)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await reload()
  await expect(page.getByTestId('master-volume')).toHaveValue('100')
  await expect(page.getByTestId('mic-gain')).toHaveValue('100')
  await expect(page.getByTestId('auto-duck-toggle')).not.toBeChecked()
  await expect(page.getByTestId('auto-duck-threshold')).toHaveValue('-40')
  expect(errors).toEqual([])
})

// ---- 12. local ----

test('12: local empty state, add buttons, and per-item remove', async () => {
  await page.getByTestId('tab-local').click()
  await expect(page.getByTestId('local-empty')).toContainText('No tracks yet')
  await expect(page.getByTestId('local-add-btn')).toBeVisible()
  await expect(page.getByTestId('soundboard-add-btn')).toBeVisible()
  await expect(page.getByTestId('local-file-input')).toBeHidden()
  await expect(page.getByTestId('soundboard-add-input')).toBeHidden()

  await page.getByTestId('local-file-input').setInputFiles([
    { name: 'one.wav', mimeType: 'audio/wav', buffer: wav(5) },
    { name: 'two.wav', mimeType: 'audio/wav', buffer: wav(5) }
  ])
  await page.getByTestId('soundboard-add-input').setInputFiles([
    { name: 'a.wav', mimeType: 'audio/wav', buffer: wav(1) },
    { name: 'b.wav', mimeType: 'audio/wav', buffer: wav(1) }
  ])
  await expect(page.getByTestId('local-empty')).toBeHidden()
  await expect.poll(async () => (await host()).local.tracks).toBe(2)
  expect((await host()).local.pads).toBe(2)

  // removing the playing track stops it
  await page.getByTestId('local-play-1').click()
  await expect.poll(async () => (await host()).local.playingIndex).toBe(1)
  await page.getByTestId('local-remove-1').click()
  await expect.poll(async () => (await host()).local.tracks).toBe(1)
  expect((await host()).local.playingIndex).toBeNull()
  await expect(page.getByTestId('local-track-0')).toContainText('one.wav')
  await expect(page.getByTestId('local-track-1')).toHaveCount(0)

  // removing a pad
  await page.getByTestId('pad-remove-0').click()
  await expect.poll(async () => (await host()).local.pads).toBe(1)
  await expect(page.getByTestId('soundboard-pad-0')).toContainText('b.wav')

  await page.getByTestId('local-remove-0').click()
  await expect.poll(async () => (await host()).local.tracks).toBe(0)
  await expect(page.getByTestId('local-empty')).toContainText('No tracks yet')
})
