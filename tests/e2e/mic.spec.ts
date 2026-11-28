import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'

function wav(): Buffer {
  const n = 800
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

type Host = {
  micRestarts: number
  micActive: boolean
  micDeviceId: string
  micGain: number
  micSinkLabel: string
  micContextSinkId: string
  micSinkNone: boolean
  micSampleRate: number
  micError: string | null
  duckActive: boolean
  autoDuck: boolean
}

let app: ElectronApplication
let page: Page
let server: Server
let gid: number

const inGuest = <T>(code: string): Promise<T> =>
  app.evaluate(({ webContents }, { id, code }) => webContents.fromId(id)!.executeJavaScript(code), { id: gid, code })
const vols = () => inGuest<number[]>('window.__els.map(e => e.volume)')
const expectVolumes = (v: number, timeout = 8000) =>
  expect.poll(async () => (await vols()).every((x) => Math.abs(x - v) < 0.02), { timeout }).toBe(true)
const host = () => page.evaluate(() => (window as any).__musicMicHost as Host)
const db = async () => Number(await page.getByTestId('mic-level').getAttribute('data-db'))
const setRange = (id: string, v: number) =>
  page.getByTestId(id).evaluate((el: HTMLInputElement, v) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    set.call(el, String(v))
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }, v)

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

  app = await electron.launch({
    args: ['.', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    env: { ...process.env, MUSIC_MIC_E2E: '1' }
  })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await expect
    .poll(() => page.getByTestId('webview-spotify').evaluate((w: any) => w.getWebContentsId?.()).catch(() => 0), { timeout: 15_000 })
    .toBeGreaterThan(0)
  gid = await page.getByTestId('webview-spotify').evaluate((w: any) => w.getWebContentsId())
  await app.evaluate(({ webContents }, { id, url }) => webContents.fromId(id)!.loadURL(url), { id: gid, url })
  await expect.poll(() => inGuest<number>('window.__els ? window.__els.length : 0'), { timeout: 10_000 }).toBe(1)
  await page.getByTestId('master-volume').fill('50')
  await expectVolumes(0.5)
})

test.afterAll(async () => {
  await app?.close()
  server?.close()
})

test('mic-select lists a mic and the mic chain starts', async () => {
  await expect.poll(() => page.getByTestId('mic-select').locator('option').count(), { timeout: 10_000 }).toBeGreaterThan(0)
  await expect.poll(async () => (await host()).micActive, { timeout: 10_000 }).toBe(true)
  const h = await host()
  expect(h.micDeviceId).toBeTruthy()
  expect(await page.getByTestId('mic-select').inputValue()).toBe(h.micDeviceId)
})

test('defaults: gain 100, unmuted, auto-duck off, threshold -40', async () => {
  expect(await page.getByTestId('mic-gain').inputValue()).toBe('100')
  expect(await page.getByTestId('mic-mute').getAttribute('aria-pressed')).toBe('false')
  await expect(page.getByTestId('auto-duck-toggle')).not.toBeChecked()
  expect(await page.getByTestId('auto-duck-threshold').inputValue()).toBe('-40')
  const h = await host()
  expect(h.micGain).toBeCloseTo(1, 2)
  expect(h.autoDuck).toBe(false)
})

test('mic-level meter rises above -60 dB with the fake tone', async () => {
  await expect.poll(db, { timeout: 8000, intervals: [50] }).toBeGreaterThan(-60)
})

test('mic-gain 0 and mic-mute reflect in the host state', async () => {
  await setRange('mic-gain', 0)
  await expect.poll(async () => (await host()).micGain, { timeout: 3000 }).toBe(0)
  await setRange('mic-gain', 100)
  await expect.poll(async () => (await host()).micGain, { timeout: 3000 }).toBeCloseTo(1, 2)
  await page.getByTestId('mic-mute').click()
  await expect(page.getByTestId('mic-mute')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => (await host()).micGain, { timeout: 3000 }).toBe(0)
  await page.getByTestId('mic-mute').click()
  await expect(page.getByTestId('mic-mute')).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(async () => (await host()).micGain, { timeout: 3000 }).toBeCloseTo(1, 2)
})

test.describe('auto-duck', () => {
  test('threshold -70 ducks guest media to 20% of master', async () => {
    await setRange('auto-duck-threshold', -70)
    await page.getByTestId('auto-duck-toggle').check()
    await expect.poll(async () => (await host()).autoDuck, { timeout: 3000 }).toBe(true)
    await expect.poll(async () => (await host()).duckActive, { timeout: 5000 }).toBe(true)
    await expectVolumes(0.1)
  })

  test('mic-mute releases the duck after the hold back to master', async () => {
    await page.getByTestId('mic-mute').click()
    await expect.poll(async () => (await host()).duckActive, { timeout: 5000 }).toBe(false)
    await expectVolumes(0.5)
    await page.getByTestId('mic-mute').click()
  })

  test('manual duck still works with auto-duck off, and ORs with auto', async () => {
    await page.getByTestId('auto-duck-toggle').uncheck()
    await expect.poll(async () => (await host()).autoDuck, { timeout: 3000 }).toBe(false)
    await expect.poll(async () => (await host()).duckActive, { timeout: 5000 }).toBe(false)
    await page.getByTestId('duck-btn').click()
    await expect.poll(async () => (await host()).duckActive, { timeout: 3000 }).toBe(true)
    await expectVolumes(0.1)
    await page.getByTestId('duck-btn').click()
    await expectVolumes(0.5)
  })
})

test('mic AudioContext sink follows virtual-device-select', async () => {
  const labels = await page.evaluate(async () => {
    const d = await navigator.mediaDevices.enumerateDevices()
    return d
      .filter((x) => x.kind === 'audiooutput' && x.label && x.deviceId !== 'default' && x.deviceId !== 'communications')
      .map((x) => x.label)
  })
  test.skip(labels.length === 0, 'no labelled audiooutput on this machine')
  await page.getByTestId('virtual-device-select').selectOption(labels[0])
  await expect.poll(async () => (await host()).micSinkLabel, { timeout: 5000 }).toBe(labels[0])
  expect((await host()).micContextSinkId).toBeTruthy()
  await page.getByTestId('virtual-device-select').selectOption('')
  await expect.poll(async () => (await host()).micSinkLabel, { timeout: 5000 }).toBe('')
})

test('mic never renders to the default output: System default => sink none', async () => {
  await page.getByTestId('virtual-device-select').selectOption('')
  await expect.poll(async () => (await host()).micSinkNone, { timeout: 5000 }).toBe(true)
  expect((await host()).micContextSinkId).toBe('')
})

test('mic sink is not none when a real output is selected', async () => {
  const labels = await page.evaluate(async () => {
    const d = await navigator.mediaDevices.enumerateDevices()
    return d
      .filter((x) => x.kind === 'audiooutput' && x.label && x.deviceId !== 'default' && x.deviceId !== 'communications')
      .map((x) => x.label)
  })
  test.skip(labels.length === 0, 'no labelled audiooutput on this machine')
  await page.getByTestId('virtual-device-select').selectOption(labels[0])
  await expect.poll(async () => (await host()).micSinkNone, { timeout: 5000 }).toBe(false)
  await page.getByTestId('virtual-device-select').selectOption('')
  await expect.poll(async () => (await host()).micSinkNone, { timeout: 5000 }).toBe(true)
})

test('mic AudioContext runs at 48000 Hz regardless of the default output', async () => {
  expect((await host()).micSampleRate).toBe(48000)
})

test('mic track end restarts the chain and clears micError', async () => {
  await expect.poll(async () => (await host()).micActive, { timeout: 5000 }).toBe(true)
  expect((await host()).micError).toBeNull()
  const before = (await host()).micRestarts
  expect(typeof before).toBe('number')
  await page.evaluate(() => (window as any).__musicMicTest.endMicTrack())
  await expect.poll(async () => (await host()).micRestarts, { timeout: 3000 }).toBe(before + 1)
  await expect.poll(async () => (await host()).micActive, { timeout: 3000 }).toBe(true)
  expect((await host()).micActive).toBe(true)
  expect((await host()).micError).toBeNull()
})

test('host window disables backgroundThrottling', async () => {
  const v = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getBackgroundThrottling())
  expect(v).toBe(false)
})

test('setup panel reflects installed devices', async () => {
  await expect(page.getByTestId('setup-panel')).toBeVisible()
  const s = await page.evaluate(async () => {
    const d = await navigator.mediaDevices.enumerateDevices()
    const has = (k: string, re: RegExp) => d.some((x) => x.kind === k && x.deviceId !== 'default' && x.deviceId !== 'communications' && re.test(x.label))
    return {
      labels: d.some((x) => x.label !== ''),
      blackhole: has('audioinput', /blackhole\s*2ch/i) || has('audiooutput', /blackhole\s*2ch/i),
      multi: has('audiooutput', /multi-output/i)
    }
  })
  expect(s.labels).toBe(true)
  await expect(page.getByTestId('grant-mic-btn')).toHaveCount(0)
  if (!s.blackhole) {
    const m = page.getByTestId('setup-blackhole-missing')
    await expect(m).toBeVisible()
    await expect(m).toContainText('brew install blackhole-2ch')
    await expect(m.locator('a[href="https://existential.audio/blackhole/"]')).toHaveCount(1)
    await expect(page.getByTestId('setup-ok')).toHaveCount(0)
  } else if (!s.multi) {
    await expect(page.getByTestId('setup-blackhole-missing')).toHaveCount(0)
    await expect(page.getByTestId('setup-monitor-hint')).toBeVisible()
    await expect(page.getByTestId('setup-monitor-hint')).toContainText(/Multi-Output/i)
  } else {
    await expect(page.getByTestId('setup-ok')).toBeVisible()
  }
})
