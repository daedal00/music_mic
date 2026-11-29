import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'

// 0.1s of 8kHz mono 8-bit silence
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
<script>
window.__els = [document.getElementById('a')]
window.__els.push(new Audio('/s.wav'))
setTimeout(() => { const v = document.createElement('video'); window.__els.push(v) }, 500)
</script>`

let app: ElectronApplication
let page: Page
let server: Server
let gid: number

const inGuest = <T>(code: string): Promise<T> =>
  app.evaluate(({ webContents }, { id, code }) => webContents.fromId(id)!.executeJavaScript(code), { id: gid, code })
const vols = () => inGuest<number[]>('window.__els.map(e => e.volume)')
const state = () => inGuest<{ sinkLabel: string | null; sinkId: string; sinkError: string | null; volume: number; tracked: number }>('window.__musicMicState')
const expectVolumes = (v: number) =>
  expect.poll(async () => (await vols()).every((x) => Math.abs(x - v) < 0.02), { timeout: 5000 }).toBe(true)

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
  await expect.poll(() => inGuest<number>('window.__els ? window.__els.length : 0'), { timeout: 10_000 }).toBe(3)
})

test.afterAll(async () => {
  await app?.close()
  server?.close()
})

test('hook tracks in-DOM, detached Audio and later-created video elements', async () => {
  await expect.poll(async () => (await state()).tracked, { timeout: 5000 }).toBeGreaterThanOrEqual(3)
})

test('master volume 50% applies to every element', async () => {
  await page.getByTestId('master-volume').fill('50')
  await expectVolumes(0.5)
  expect((await state()).volume).toBeCloseTo(0.5, 1)
})

test('duck ramps to 20% of master and releases', async () => {
  await inGuest('window.__hist = []; setInterval(() => window.__hist.push(window.__els[0].volume), 10); 0')
  await page.getByTestId('duck-btn').click()
  await expectVolumes(0.1)
  const hist = await inGuest<number[]>('window.__hist')
  expect(hist.some((v) => v > 0.11 && v < 0.49), `expected an intermediate ramp sample, got ${JSON.stringify(hist.slice(-40))}`).toBe(true)
  await page.getByTestId('duck-btn').click()
  await expectVolumes(0.5)
})

test('mute sets 0 and unmute restores', async () => {
  await page.getByTestId('mute-btn').click()
  await expectVolumes(0)
  await expect(page.getByTestId('mute-btn')).toHaveText('Unmute')
  await page.getByTestId('mute-btn').click()
  await expectVolumes(0.5)
  await expect(page.getByTestId('mute-btn')).toHaveText('Mute')
})

test('hook restores volume when the page changes it', async () => {
  await inGuest('window.__els.forEach(e => { e.volume = 1 }); 0')
  await expectVolumes(0.5)
})

test.describe('sink routing', () => {
  let labels: string[]

  test.beforeAll(async () => {
    labels = await page.evaluate(async () => {
      const d = await navigator.mediaDevices.enumerateDevices()
      return d
        .filter((x) => x.kind === 'audiooutput' && x.label && x.deviceId !== 'default' && x.deviceId !== 'communications')
        .map((x) => x.label)
    })
  })

  test('virtual device select routes every element to the matching sink', async () => {
    test.skip(labels.length === 0, 'no labelled audiooutput on this machine')
    await expect(page.getByTestId('virtual-device-select')).toHaveCount(1)
    await page.getByTestId('virtual-device-select').selectOption(labels[0])
    await expect.poll(async () => (await state()).sinkLabel, { timeout: 5000 }).toBe(labels[0])
    const s = await state()
    expect(s.sinkError).toBeNull()
    expect(s.sinkId).toBeTruthy()
    const ids = await inGuest<string[]>('window.__els.map(e => e.sinkId)')
    expect(ids).toEqual([s.sinkId, s.sinkId, s.sinkId])
  })

  test('unknown sink label reports not-found and still applies volume', async () => {
    await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.send('audio-config', { sinkLabel: 'Nope', volume: 0.5 }), gid)
    await expect.poll(async () => (await state()).sinkError, { timeout: 5000 }).toBe('not-found')
    expect((await state()).sinkLabel).toBe('Nope')
    await expectVolumes(0.5)
  })

  test('monitor toggle switches sink to the monitor select', async () => {
    const multi = labels.find((l) => /multi-output|\(aggregate\)/i.test(l))
    test.skip(!multi || labels.length < 2, 'needs a Multi-Output device (monitor output is Multi-Output only)')
    await page.getByTestId('virtual-device-select').selectOption(labels.find((l) => l !== multi)!)
    await page.getByTestId('monitor-device-select').selectOption(multi!)
    await page.getByTestId('monitor-toggle').check()
    await expect.poll(async () => (await state()).sinkLabel, { timeout: 5000 }).toBe(multi)
    await page.getByTestId('monitor-toggle').uncheck()
    await expect.poll(async () => (await state()).sinkLabel, { timeout: 5000 }).toBe(labels.find((l) => l !== multi))
  })
})
