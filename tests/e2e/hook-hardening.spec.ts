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

// Spy on enumerateDevices before any config arrives.
const PAGE = `<!doctype html><title>t</title>
<audio id="a" src="/s.wav" loop></audio>
<script>
window.__enumCalls = 0
const orig = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices)
navigator.mediaDevices.enumerateDevices = function () { window.__enumCalls++; return orig() }
window.__els = [document.getElementById('a')]
</script>`

// Plays immediately from an inline script; the slow blocking script delays dom-ready by ~1.5s,
// so only config that does not wait for dom-ready can reach the element in time.
const EARLY_PAGE = `<!doctype html><title>t</title>
<script>
window.__t0 = performance.now()
window.__early = new Audio('/s.wav')
window.__early.play().catch(() => {})
window.__okAt = null
const iv = setInterval(() => {
  if (window.__okAt === null && Math.abs(window.__early.volume - 0.4) < 0.02) { window.__okAt = performance.now() - window.__t0; clearInterval(iv) }
}, 2)
</script>
<script src="/slow.js"></script>`

let app: ElectronApplication
let page: Page
let server: Server
let gid: number
let url: string

const inGuest = <T>(code: string): Promise<T> =>
  app.evaluate(({ webContents }, { id, code }) => webContents.fromId(id)!.executeJavaScript(code), { id: gid, code })
const state = () => inGuest<{ sinkLabel: string | null; sinkError: string | null; volume: number; tracked: number }>('window.__musicMicState')
const load = (u: string) => app.evaluate(({ webContents }, { id, u }) => webContents.fromId(id)!.loadURL(u), { id: gid, u })


test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/s.wav') {
      res.setHeader('content-type', 'audio/wav')
      res.end(wav())
    } else if (req.url === '/slow.js') {
      setTimeout(() => { res.setHeader('content-type', 'text/javascript'); res.end('0') }, 1500)
    } else if (req.url?.startsWith('/early')) {
      res.end(EARLY_PAGE)
    } else res.end(PAGE)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  url = `http://localhost:${(server.address() as AddressInfo).port}/`

  app = await electron.launch({ args: ['.', '--js-flags=--expose-gc'], env: { ...process.env, MUSIC_MIC_E2E: '1' } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await expect.poll(() => page.getByTestId('webview-spotify').evaluate((w: any) => w.getWebContentsId?.()).catch(() => 0), { timeout: 15_000 }).toBeGreaterThan(0)
  gid = await page.getByTestId('webview-spotify').evaluate((w: any) => w.getWebContentsId())
  await load(url)
  await expect.poll(() => inGuest<number>('window.__els ? window.__els.length : 0'), { timeout: 10_000 }).toBe(1)
  await page.getByTestId('master-volume').fill('50')
  await expect.poll(async () => (await state()).volume, { timeout: 5000 }).toBeCloseTo(0.5, 1)
})

test.afterAll(async () => {
  await app?.close()
  server?.close()
})

// Finding 3
test('sink errors do not re-run enumerateDevices on every volume push', async () => {
  await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.send('audio-config', { sinkLabel: 'Nope', volume: 0.5 }), gid)
  await expect.poll(async () => (await state()).sinkError, { timeout: 5000 }).toBe('not-found')
  const before = await inGuest<number>('window.__enumCalls')
  for (let i = 0; i < 20; i++) {
    const volume = 0.3 + (i % 5) * 0.05
    await app.evaluate(({ webContents }, { id, volume }) => webContents.fromId(id)!.send('audio-config', { sinkLabel: 'Nope', volume }), { id: gid, volume })
  }
  await expect.poll(async () => (await state()).volume, { timeout: 5000 }).toBeCloseTo(0.3 + 19 % 5 * 0.05, 2)
  await new Promise((r) => setTimeout(r, 300))
  const after = await inGuest<number>('window.__enumCalls')
  expect(after - before, `enumerateDevices calls during 20 pushes`).toBeLessThanOrEqual(1)
  // restore a known host config for later tests
  await page.getByTestId('master-volume').fill('50')
  await page.getByTestId('master-volume').fill('60')
})

// Finding 2
test('tracked counts only live elements (dropped detached Audio are pruned after GC)', async () => {
  expect(await inGuest<string>('typeof gc')).toBe('function')
  await inGuest('(() => { for (let i = 0; i < 50; i++) new Audio(); })(); 0')
  expect((await state()).tracked).toBeGreaterThanOrEqual(50)
  let flip = 0
  await expect
    .poll(
      async () => {
        await inGuest('gc(); 0')
        await page.getByTestId('master-volume').fill(String(40 + (flip++ % 2)))
        return (await state()).tracked
      },
      { timeout: 15_000, intervals: [300] }
    )
    .toBeLessThan(10)
})

// Finding 5
test('page script cannot overwrite or delete the hook entry point or mutate state', async () => {
  await inGuest('window.__musicMicApply = () => {}; 0')
  await inGuest('delete window.__musicMicApply; 0')
  const before = (await state()).volume
  await inGuest('window.__musicMicState.volume = 7; 0')
  expect((await state()).volume).toBe(before)
  expect(await inGuest<boolean>("typeof window.__musicMicApply === 'function'")).toBe(true)
  await page.getByTestId('master-volume').fill('25')
  await expect.poll(async () => (await state()).volume, { timeout: 5000 }).toBeCloseTo(0.25, 1)
  await expect.poll(() => inGuest<number>('window.__els[0].volume'), { timeout: 5000 }).toBeCloseTo(0.25, 1)
})

// Finding 7
test('config reaches elements that play before dom-ready after a navigation', async () => {
  await page.getByTestId('master-volume').fill('40')
  await load(url + 'early?1')
  await expect.poll(() => inGuest<boolean>('window.__okAt !== undefined'), { timeout: 10_000 }).toBe(true)
  await expect.poll(() => inGuest<number | null>('window.__okAt'), { timeout: 5000, message: 'volume was never applied to the early element' }).not.toBeNull()
  const at = await inGuest<number>('window.__okAt')
  expect(at).toBeLessThan(200)
})
