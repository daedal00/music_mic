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
  await expect(page.getByTestId('auto-duck-threshold')).toBeDisabled()
  await expect(page.getByTestId('mic-gain-readout')).toHaveText('100%')
  await expect(page.getByTestId('threshold-readout')).toHaveText('-40 dB')
  await expect(page.getByTestId('master-readout')).toHaveText('50%')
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
  await expect(page.getByTestId('mic-mute')).toHaveText('Unmute mic')
  await expect.poll(async () => (await host()).micGain, { timeout: 3000 }).toBe(0)
  await page.getByTestId('mic-mute').click()
  await expect(page.getByTestId('mic-mute')).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(async () => (await host()).micGain, { timeout: 3000 }).toBeCloseTo(1, 2)
})

test.describe('auto-duck', () => {
  test('threshold -70 ducks guest media to 20% of master', async () => {
    await setRange('auto-duck-threshold', -70)
    await expect(page.getByTestId('threshold-readout')).toHaveText('-70 dB')
    await page.getByTestId('auto-duck-toggle').check()
    await expect(page.getByTestId('auto-duck-threshold')).toBeEnabled()
    await expect.poll(async () => (await host()).autoDuck, { timeout: 3000 }).toBe(true)
    await expect.poll(async () => (await host()).duckActive, { timeout: 5000 }).toBe(true)
    await expectVolumes(0.1)
    await expect(page.getByTestId('duck-badge')).toBeVisible()
    await expect(page.getByTestId('duck-badge')).toHaveText('Ducking')
  })

  test('mic-mute releases the duck after the hold back to master', async () => {
    await page.getByTestId('mic-mute').click()
    await expect.poll(async () => (await host()).duckActive, { timeout: 5000 }).toBe(false)
    await expectVolumes(0.5)
    await expect(page.getByTestId('duck-badge')).toBeHidden()
    await page.getByTestId('mic-mute').click()
  })

  test('manual duck still works with auto-duck off, and ORs with auto', async () => {
    await page.getByTestId('auto-duck-toggle').uncheck()
    await expect.poll(async () => (await host()).autoDuck, { timeout: 3000 }).toBe(false)
    await expect.poll(async () => (await host()).duckActive, { timeout: 5000 }).toBe(false)
    const duckX = async () => (await page.getByTestId('duck-btn').boundingBox())!.x
    const xBefore = await duckX()
    await expect(page.getByTestId('duck-badge')).toHaveCount(1)
    await page.getByTestId('duck-btn').click()
    await expect.poll(async () => (await host()).duckActive, { timeout: 3000 }).toBe(true)
    expect(await duckX()).toBe(xBefore)
    await expectVolumes(0.1)
    await expect(page.getByTestId('duck-badge')).toBeVisible()
    await page.getByTestId('duck-btn').click()
    await expectVolumes(0.5)
    await expect(page.getByTestId('duck-badge')).toBeHidden()
  })
})

const outputLabels = () =>
  page.evaluate(async () => {
    const d = await navigator.mediaDevices.enumerateDevices()
    return d
      .filter((x) => x.kind === 'audiooutput' && x.label && x.deviceId !== 'default' && x.deviceId !== 'communications')
      .map((x) => x.label)
  })
const isMulti = (l: string) => /multi-output|\(aggregate\)/i.test(l)
const isVirtual = (l: string) => /blackhole|loopback|vb-cable|soundflower/i.test(l) || /\(Virtual\)$/.test(l)

test('mic never renders to the default output: System default => sink none', async () => {
  await page.getByTestId('virtual-device-select').selectOption('')
  await expect.poll(async () => (await host()).micSinkNone, { timeout: 5000 }).toBe(true)
  expect((await host()).micContextSinkId).toBe('')
})

test('non-virtual Music output: mic sink none, warning shown', async () => {
  const label = (await outputLabels()).find((l) => !isVirtual(l))
  test.skip(!label, 'no non-virtual labelled audiooutput on this machine')
  await page.getByTestId('virtual-device-select').selectOption(label!)
  await expect.poll(async () => (await host()).micSinkNone, { timeout: 5000 }).toBe(true)
  expect((await host()).micSinkLabel).toBe('')
  await expect(page.getByTestId('music-output-warning')).toBeVisible()
  await expect(page.getByTestId('music-output-warning')).toContainText('not to Teams')
  await expect(page.getByTestId('music-output-warning')).toContainText(label!)
  await page.getByTestId('virtual-device-select').selectOption('')
})

test('monitor output lists only None and Multi-Output devices', async () => {
  const labels = await outputLabels()
  const opts = await page.getByTestId('monitor-device-select').locator('option').evaluateAll((os) =>
    (os as HTMLOptionElement[]).map((o) => ({ value: o.value, text: o.textContent ?? '' }))
  )
  expect(opts[0]).toEqual({ value: '', text: 'None' })
  for (const o of opts.slice(1)) expect(isMulti(o.value)).toBe(true)
  for (const l of labels.filter((x) => !isMulti(x))) expect(opts.map((o) => o.value)).not.toContain(l)
})

test('monitor toggle is disabled without a Multi-Output device and explains why', async () => {
  const labels = await outputLabels()
  test.skip(labels.some(isMulti), 'a Multi-Output device exists on this machine')
  await expect(page.getByTestId('monitor-toggle')).toBeDisabled()
  await expect(page.getByTestId('monitor-toggle')).toHaveAttribute('title', /Multi-Output Device/)
})

test('host window enforces a 760x560 minimum size', async () => {
  const min = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getMinimumSize())
  expect(min).toEqual([760, 560])
})

test('level meter draws a threshold tick', async () => {
  await expect(page.getByTestId('threshold-tick')).toHaveCount(1)
})

test('threshold tick uses the -70..0 dB meter scale and stays inside the meter', async () => {
  const box = async (id: string) => (await page.getByTestId(id).boundingBox())!
  await setRange('auto-duck-threshold', -70)
  await expect(page.getByTestId('threshold-readout')).toHaveText('-70 dB')
  const m = await box('mic-level')
  const t = await box('threshold-tick')
  expect(t.x).toBeGreaterThanOrEqual(m.x - 0.5)
  expect(t.x + t.width).toBeLessThanOrEqual(m.x + m.width + 0.5)
  await setRange('auto-duck-threshold', -10)
  await expect(page.getByTestId('threshold-readout')).toHaveText('-10 dB')
  const t2 = await box('threshold-tick')
  expect((t2.x - m.x) / m.width).toBeCloseTo(60 / 70, 1)
  expect(Math.abs((t2.x - m.x) / m.width - 60 / 70)).toBeLessThan(0.03)
  await setRange('auto-duck-threshold', -70)
})

test('master readout follows the master slider', async () => {
  await page.getByTestId('master-volume').fill('50')
  await expect(page.getByTestId('master-readout')).toHaveText('50%')
})

test('mic stays on BlackHole (or none) when Music goes to a non-virtual output', async () => {
  const label = (await outputLabels()).find((l) => !isVirtual(l))
  test.skip(!label, 'no non-virtual labelled audiooutput on this machine')
  const bh = (await outputLabels()).find(isVirtual) ?? ''
  await page.getByTestId('virtual-device-select').selectOption(label!)
  await expect.poll(async () => (await host()).micSinkLabel, { timeout: 5000 }).toBe(bh)
  expect((await host()).micSinkLabel).not.toBe(label)
  await page.getByTestId('virtual-device-select').selectOption('')
})

test('virtual Music output: mic sink follows it, warning hidden', async () => {
  const label = (await outputLabels()).find(isVirtual)
  test.skip(!label, 'no virtual audiooutput on this machine')
  await page.getByTestId('virtual-device-select').selectOption(label!)
  await expect.poll(async () => (await host()).micSinkLabel, { timeout: 5000 }).toBe(label)
  expect((await host()).micSinkNone).toBe(false)
  expect((await host()).micContextSinkId).toBeTruthy()
  await expect(page.getByTestId('music-output-warning')).toHaveCount(0)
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

test('setup strip shows only blocking problems; no monitor hint', async () => {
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
  await expect(page.getByTestId('setup-monitor-hint')).toHaveCount(0)
  if (!s.blackhole) {
    await expect(page.getByTestId('setup-panel')).toBeVisible()
    const m = page.getByTestId('setup-blackhole-missing')
    await expect(m).toBeVisible()
    await expect(m).toContainText('brew install blackhole-2ch')
    await expect(m.locator('a[href="https://existential.audio/blackhole/"]')).toHaveCount(1)
    await expect(page.getByTestId('setup-ok')).toHaveCount(0)
  } else {
    await expect(page.getByTestId('setup-blackhole-missing')).toHaveCount(0)
    await expect(page.getByTestId('setup-ok')).toBeVisible()
    await expect(page.getByTestId('setup-ok')).toContainText('BlackHole 2ch')
    await expect(page.getByTestId('setup-ok')).toContainText('In Teams')
  }
})
