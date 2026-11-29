import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'

// Mono 8kHz 8-bit silence of the given length
function wav(seconds: number): Buffer {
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

type Local = {
  tracks: number
  pads: number
  playingIndex: number | null
  volume: number
  sinkLabel: string
  sinkId: string
  padsPlaying: number
  lastPadTime: number | null // currentTime (s) of the most recently triggered pad element, null if none triggered
  padVolume: number // volume of the first pad element, 0 if no pads
  padSinkId: string // sinkId of the first pad element, '' if no pads
  sinkError: string | null // last local setSinkId failure message, null when the current sink applied OK
}

// Contract for the e2e hooks used below:
// - window.__musicMicTest.pauseLocal(i): e2e-only (window.musicMic.e2e), calls .pause() on local track element i,
//   as a media key / media session would. Must coexist with the existing endMicTrack (merge, do not overwrite).
// - __musicMicHost.local.sinkError: string | null. Set (non-empty message) when a local element's setSinkId rejects;
//   cleared (null) once the configured sink next applies successfully, including when elements already match it.
// - data-testid="local-sink-error": rendered (visible, role=alert) only while sinkError is non-null.
// - setSinkId must be called at most once per element per sink change (not on volume changes).

let app: ElectronApplication
let page: Page

const local = () => page.evaluate(() => (window as any).__musicMicHost.local as Local)
const expectVolume = (v: number) =>
  expect.poll(async () => Math.abs((await local()).volume - v) < 0.02, { timeout: 5000 }).toBe(true)

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  app = await electron.launch({ args: ['.'], env: { ...process.env, MUSIC_MIC_E2E: '1' } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.getByTestId('tab-local').click()
})

test.afterAll(async () => {
  await app?.close()
})

test('added files render as tracks and pads with filenames', async () => {
  await page.getByTestId('local-file-input').setInputFiles([
    { name: 'one.wav', mimeType: 'audio/wav', buffer: wav(5) },
    { name: 'two.wav', mimeType: 'audio/wav', buffer: wav(5) }
  ])
  await expect(page.getByTestId('local-track-0')).toContainText('one.wav')
  await expect(page.getByTestId('local-track-1')).toContainText('two.wav')
  await page.getByTestId('soundboard-add-input').setInputFiles([{ name: 'clip.wav', mimeType: 'audio/wav', buffer: wav(5) }])
  await expect(page.getByTestId('soundboard-pad-0')).toContainText('clip.wav')
  const l = await local()
  expect(l.tracks).toBe(2)
  expect(l.pads).toBe(1)
  expect(l.playingIndex).toBeNull()
})

test('only one track plays at a time', async () => {
  await page.getByTestId('local-play-0').click()
  await expect.poll(async () => (await local()).playingIndex).toBe(0)
  await expect(page.getByTestId('local-play-0')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('local-play-1').click()
  await expect.poll(async () => (await local()).playingIndex).toBe(1)
  await expect(page.getByTestId('local-play-0')).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByTestId('local-play-1')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('local-play-1').click()
  await expect.poll(async () => (await local()).playingIndex).toBeNull()
})

test('volume follows master, duck ramp and mute', async () => {
  await page.getByTestId('master-volume').fill('50')
  await expectVolume(0.5)
  await page.getByTestId('duck-btn').click()
  await expectVolume(0.1)
  await page.getByTestId('duck-btn').click()
  await expectVolume(0.5)
  await page.getByTestId('mute-btn').click()
  await expectVolume(0)
  await page.getByTestId('mute-btn').click()
  await expectVolume(0.5)
  const l = await local()
  expect(l.padVolume).toBeCloseTo(l.volume, 2)
  expect(l.padSinkId).toBe(l.sinkId)
})

test('setSinkId is not re-issued on volume changes (slider, duck ramp)', async () => {
  await page.evaluate(() => {
    const w = window as any
    w.__sinkCalls = 0
    w.__sinkReject = false
    if (!w.__sinkOrig) {
      w.__sinkOrig = HTMLMediaElement.prototype.setSinkId
      HTMLMediaElement.prototype.setSinkId = function (this: any, id: string) {
        w.__sinkCalls++
        if (w.__sinkReject) return Promise.reject(new DOMException('x', 'NotFoundError'))
        return w.__sinkOrig.call(this, id)
      }
    }
  })
  await page.waitForTimeout(500)
  await page.evaluate(() => ((window as any).__sinkCalls = 0))
  const slider = page.getByTestId('master-volume')
  for (let i = 0; i < 20; i++) await slider.fill(String(20 + i * 3))
  await slider.fill('50')
  await page.getByTestId('duck-btn').click()
  await expectVolume(0.1)
  await page.getByTestId('duck-btn').click()
  await expectVolume(0.5)
  await page.waitForTimeout(300)
  // sink never changed in this window: zero calls on any of the 3 elements
  expect(await page.evaluate(() => (window as any).__sinkCalls)).toBe(0)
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

  test('virtual device select routes the track element', async () => {
    test.skip(labels.length === 0, 'no labelled audiooutput on this machine')
    await page.getByTestId('virtual-device-select').selectOption(labels[0])
    await expect.poll(async () => (await local()).sinkLabel, { timeout: 5000 }).toBe(labels[0])
    await expect.poll(async () => (await local()).sinkId, { timeout: 5000 }).toBeTruthy()
    expect((await local()).padSinkId).toBe((await local()).sinkId)
    await page.evaluate(() => ((window as any).__sinkCalls = 0))
    await page.getByTestId('virtual-device-select').selectOption('')
    await expect.poll(async () => (await local()).sinkId, { timeout: 5000 }).toBe('')
    // one sink change, 3 elements: at most one call each
    expect(await page.evaluate(() => (window as any).__sinkCalls)).toBeLessThanOrEqual(3)
  })

  test('setSinkId rejection surfaces as sinkError and local-sink-error, then clears', async () => {
    test.skip(labels.length === 0, 'no labelled audiooutput on this machine')
    await page.getByTestId('virtual-device-select').selectOption('')
    await expect.poll(async () => (await local()).sinkId).toBe('')
    expect((await local()).sinkError).toBeNull()
    await expect(page.getByTestId('local-sink-error')).toBeHidden()
    await page.evaluate(() => ((window as any).__sinkReject = true))
    await page.getByTestId('virtual-device-select').selectOption(labels[0])
    await expect.poll(async () => (await local()).sinkError, { timeout: 5000 }).toBeTruthy()
    await expect(page.getByTestId('local-sink-error')).toBeVisible()
    await page.evaluate(() => ((window as any).__sinkReject = false))
    await page.getByTestId('virtual-device-select').selectOption('')
    await expect.poll(async () => (await local()).sinkError, { timeout: 5000 }).toBeNull()
    await expect(page.getByTestId('local-sink-error')).toBeHidden()
  })

  test('monitor toggle switches sink to the monitor select', async () => {
    const multi = labels.find((l) => /multi-output|\(aggregate\)/i.test(l))
    test.skip(!multi || labels.length < 2, 'needs a Multi-Output device (monitor output is Multi-Output only)')
    await page.getByTestId('virtual-device-select').selectOption(labels.find((l) => l !== multi)!)
    await page.getByTestId('monitor-device-select').selectOption(multi!)
    await expect.poll(async () => (await local()).sinkId, { timeout: 5000 }).toBeTruthy()
    const virtualId = (await local()).sinkId
    await page.getByTestId('monitor-toggle').check()
    await expect.poll(async () => (await local()).sinkLabel, { timeout: 5000 }).toBe(multi)
    await expect.poll(async () => (await local()).sinkId, { timeout: 5000 }).not.toBe(virtualId)
    const monitorId = (await local()).sinkId
    expect(monitorId).toBeTruthy()
    expect((await local()).padSinkId).toBe(monitorId)
    await page.getByTestId('monitor-toggle').uncheck()
    await expect.poll(async () => (await local()).sinkLabel, { timeout: 5000 }).toBe(labels[0])
    await expect.poll(async () => (await local()).sinkId, { timeout: 5000 }).toBe(virtualId)
  })
})

test('pad plays one-shot from the start, restarts, and overlaps a playing track', async () => {
  await page.getByTestId('local-play-0').click()
  await expect.poll(async () => (await local()).playingIndex).toBe(0)
  await page.getByTestId('soundboard-pad-0').click()
  await expect.poll(async () => (await local()).padsPlaying).toBe(1)
  expect((await local()).playingIndex).toBe(0)
  expect((await local()).lastPadTime).toBeLessThan(0.5)
  await page.waitForTimeout(1200)
  expect((await local()).lastPadTime).toBeGreaterThan(0.8)
  await page.getByTestId('soundboard-pad-0').click()
  await expect.poll(async () => (await local()).lastPadTime ?? 99, { timeout: 2000 }).toBeLessThan(0.5)
  expect((await local()).padsPlaying).toBe(1)
})

test('a non-decodable file resets playingIndex and the button', async () => {
  const bad = Buffer.from(Array.from({ length: 2048 }, () => Math.floor(Math.random() * 256)))
  await page.getByTestId('local-file-input').setInputFiles([{ name: 'bad.wav', mimeType: 'audio/wav', buffer: bad }])
  await expect(page.getByTestId('local-track-2')).toContainText('bad.wav')
  await page.getByTestId('local-play-2').click()
  await expect.poll(async () => (await local()).playingIndex, { timeout: 2000 }).toBeNull()
  await expect(page.getByTestId('local-play-2')).toHaveAttribute('aria-pressed', 'false', { timeout: 2000 })
})

test('an external pause of the playing element resets playingIndex', async () => {
  await page.getByTestId('local-play-0').click()
  await expect.poll(async () => (await local()).playingIndex).toBe(0)
  await page.evaluate(() => (window as any).__musicMicTest.pauseLocal(0))
  await expect.poll(async () => (await local()).playingIndex, { timeout: 2000 }).toBeNull()
  await expect(page.getByTestId('local-play-0')).toHaveAttribute('aria-pressed', 'false')
})
