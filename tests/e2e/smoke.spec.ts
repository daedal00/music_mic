import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'

let app: ElectronApplication
let page: Page

test.beforeAll(async () => {
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, MUSIC_MIC_E2E: '1' }
  })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
})

test.afterAll(async () => {
  await app?.close()
})

const ids = [
  'tab-spotify',
  'tab-ytmusic',
  'tab-local',
  'webview-spotify',
  'webview-ytmusic',
  'panel-local',
  'master-volume',
  'duck-btn',
  'mute-btn',
  'monitor-toggle'
]

test('window opens', async () => {
  expect(app.windows().length).toBe(1)
  await expect(page.getByTestId('tab-spotify')).toBeVisible()
})

for (const id of ids) {
  test(`has testid ${id}`, async () => {
    await expect(page.getByTestId(id)).toHaveCount(1)
  })
}

test('tabs switch panels and keep webviews in DOM', async () => {
  const panels = { spotify: 'webview-spotify', ytmusic: 'webview-ytmusic', local: 'panel-local' } as const
  for (const active of Object.keys(panels) as (keyof typeof panels)[]) {
    await page.getByTestId(`tab-${active}`).click()
    for (const [name, tid] of Object.entries(panels)) {
      const el = page.getByTestId(tid)
      await expect(el).toHaveCount(1)
      if (name === active) await expect(el).toBeVisible()
      else await expect(el).toBeHidden()
    }
    await expect(page.getByTestId('webview-spotify')).toHaveCount(1)
    await expect(page.getByTestId('webview-ytmusic')).toHaveCount(1)
  }
})

test('webviews use persist:music partition', async () => {
  for (const id of ['webview-spotify', 'webview-ytmusic']) {
    await expect(page.getByTestId(id)).toHaveAttribute('partition', 'persist:music')
  }
})

test('webviews load about:blank in e2e mode', async () => {
  for (const id of ['webview-spotify', 'webview-ytmusic']) {
    await expect(page.getByTestId(id)).toHaveAttribute('src', 'about:blank')
  }
})

test('webviews have no preload or useragent attribute', async () => {
  for (const id of ['webview-spotify', 'webview-ytmusic']) {
    const el = page.getByTestId(id)
    expect(await el.getAttribute('preload')).toBeNull()
    expect(await el.getAttribute('useragent')).toBeNull()
  }
})

test.describe('webview guest', () => {
  let ids: number[]

  test.beforeAll(async () => {
    await expect
      .poll(
        async () => {
          ids = await app.evaluate(({ webContents }) =>
            webContents
              .getAllWebContents()
              .filter((w) => w.getType() === 'webview')
              .map((w) => w.id)
          )
          return ids.length
        },
        { timeout: 15_000 }
      )
      .toBe(2)
  })

  const inGuest = <T>(id: number, code: string): Promise<T> =>
    app.evaluate(({ webContents }, { id, code }) => webContents.fromId(id)!.executeJavaScript(code), { id, code })

  test('preload hooked the guest', async () => {
    for (const id of ids) {
      await expect
        .poll(() => inGuest<unknown>(id, 'window.__musicMicHooked'), { timeout: 10_000 })
        .toBe(true)
    }
  })

  test('widevine key system is available', async () => {
    test.setTimeout(90_000)
    // about:blank is not a secure context (requestMediaKeySystemAccess is undefined), so
    // navigate the guest to a localhost page, which is secure.
    const server = createServer((_req, res) => res.end('<!doctype html><title>t</title>'))
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const url = `http://localhost:${(server.address() as AddressInfo).port}/`
    for (const id of ids) {
      await app.evaluate(({ webContents }, { id, url }) => webContents.fromId(id)!.loadURL(url), { id, url })
      await expect
        .poll(
          () =>
            inGuest<string>(
              id,
              `navigator.requestMediaKeySystemAccess('com.widevine.alpha', [{initDataTypes:['cenc'],audioCapabilities:[{contentType:'audio/mp4; codecs="mp4a.40.2"'}]}]).then(a => a.keySystem, e => 'ERR: ' + e.message)`
            ),
          { timeout: 40_000, intervals: [1000] }
        )
        .toBe('com.widevine.alpha')
    }
    server.close()
  })

  test('guest session is persist:music', async () => {
    const results = await app.evaluate(
      ({ webContents, session }, ids) =>
        ids.map((id) => webContents.fromId(id)!.session === session.fromPartition('persist:music')),
      ids
    )
    expect(results).toEqual([true, true])
  })

  test('guest user agent has no Electron token', async () => {
    for (const id of ids) {
      const ua = await inGuest<string>(id, 'navigator.userAgent')
      expect(ua).not.toContain('Electron')
    }
  })
})
