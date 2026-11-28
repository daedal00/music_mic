import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'

let app: ElectronApplication
let page: Page
let gid: number

const inGuest = <T>(code: string): Promise<T> =>
  app.evaluate(({ webContents }, { id, code }) => webContents.fromId(id)!.executeJavaScript(code, true), { id: gid, code })

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  app = await electron.launch({ args: ['.'], env: { ...process.env, MUSIC_MIC_E2E: '1' } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await expect.poll(() => page.getByTestId('webview-spotify').evaluate((w: any) => w.getWebContentsId?.()).catch(() => 0), { timeout: 15_000 }).toBeGreaterThan(0)
  gid = await page.getByTestId('webview-spotify').evaluate((w: any) => w.getWebContentsId())
  await expect.poll(() => inGuest<unknown>('window.__musicMicHooked'), { timeout: 10_000 }).toBe(true)
})

test.afterAll(async () => {
  await app?.close()
})

test('guest top-level navigation to a disallowed origin is blocked and opened externally', async () => {
  await app.evaluate(({ shell }) => {
    ;(shell as any).openExternal = async (u: string) => {
      ;(globalThis as any).__opened = u
    }
  })
  const before = await inGuest<string>('location.href')
  await inGuest("location.href = 'https://example.com/'; 0")
  await expect.poll(() => app.evaluate(() => (globalThis as any).__opened), { timeout: 5000 }).toBe('https://example.com/')
  await page.waitForTimeout(500)
  expect(await inGuest<string>('location.href')).toBe(before)
})

test('allowed popup is in persist:music, unhooked, and may navigate to another allowed host', async () => {
  test.setTimeout(30_000)
  await app.evaluate(
    ({ webContents }, id) => {
      const g = webContents.fromId(id)!
      const G = globalThis as any
      G.__popupId = null
      G.__navs = []
      g.once('did-create-window', (w: Electron.BrowserWindow) => {
        G.__popupId = w.webContents.id
        w.webContents.on('did-start-navigation', (_e, url, _inPlace, isMain) => {
          if (isMain) G.__navs.push(url)
        })
      })
    },
    gid
  )
  await inGuest("window.open('https://accounts.google.com/'); 0")
  await expect.poll(() => app.evaluate(() => (globalThis as any).__popupId), { timeout: 10_000 }).not.toBeNull()

  const isMusic = await app.evaluate(({ webContents, session }) => {
    const wc = webContents.fromId((globalThis as any).__popupId)!
    return wc.session === session.fromPartition('persist:music')
  })
  expect(isMusic).toBe(true)

  // The popup's first load may be slow or offline; navigation start events are enough.
  await app.evaluate(({ webContents }) => {
    webContents.fromId((globalThis as any).__popupId)!.executeJavaScript("location.href = 'https://accounts.spotify.com/'")
  })
  await expect
    .poll(() => app.evaluate(() => (globalThis as any).__navs as string[]), { timeout: 15_000 })
    .toContain('https://accounts.spotify.com/')

  const hooked = await app.evaluate(
    ({ webContents }) => webContents.fromId((globalThis as any).__popupId)!.executeJavaScript('typeof window.__musicMicHooked').catch(() => 'undefined'),
  )
  expect(hooked).toBe('undefined')
})
