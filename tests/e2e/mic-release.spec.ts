import { writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'

// 48 kHz mono 16-bit sine at about -30 dB RMS, 2s (Chromium loops the file).
function quietWav(): Buffer {
  const rate = 48000
  const n = rate * 2
  const amp = 10 ** (-30 / 20) * Math.SQRT2
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + n * 2, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * amp * 32767), 44 + i * 2)
  return b
}

let app: ElectronApplication
let page: Page

const host = () => page.evaluate(() => (window as any).__musicMicHost as { micActive: boolean; duckActive: boolean })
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
  const file = join(mkdtempSync(join(tmpdir(), 'mm-quiet-')), 'quiet.wav')
  writeFileSync(file, quietWav())
  app = await electron.launch({
    args: ['.', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--no-sandbox', // macOS sandbox blocks the audio capture file read
      `--use-file-for-fake-audio-capture=${file}`],
    env: { ...process.env, MUSIC_MIC_E2E: '1' }
  })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await expect.poll(async () => (await host()).micActive, { timeout: 15_000 }).toBe(true)
})

test.afterAll(async () => {
  await app?.close()
})

test('quiet input sits near -30 dB', async () => {
  await expect.poll(async () => { const v = await db(); return v > -45 && v < -20 }, { timeout: 8000, intervals: [50] }).toBe(true)
})

test('threshold -10 (above the quiet input) never ducks', async () => {
  await setRange('auto-duck-threshold', -10)
  await page.getByTestId('auto-duck-toggle').check()
  await page.waitForTimeout(1200)
  expect((await host()).duckActive).toBe(false)
})

test('threshold -60 ducks, then raising to -10 releases after the ~800ms hold', async () => {
  await setRange('auto-duck-threshold', -60)
  await expect.poll(async () => (await host()).duckActive, { timeout: 5000 }).toBe(true)
  const t0 = Date.now()
  await setRange('auto-duck-threshold', -10)
  await page.waitForTimeout(400 - (Date.now() - t0))
  expect((await host()).duckActive).toBe(true)
  await expect.poll(async () => (await host()).duckActive, { timeout: 1500 - (Date.now() - t0), intervals: [50] }).toBe(false)
  expect(Date.now() - t0).toBeGreaterThan(600)
})
