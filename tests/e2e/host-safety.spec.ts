import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'

let app: ElectronApplication
let page: Page
let gid: number

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  app = await electron.launch({ args: ['.'], env: { ...process.env, MUSIC_MIC_E2E: '1' } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await expect.poll(() => page.getByTestId('webview-spotify').evaluate((w: any) => w.getWebContentsId?.()).catch(() => 0), { timeout: 15_000 }).toBeGreaterThan(0)
  gid = await page.getByTestId('webview-spotify').evaluate((w: any) => w.getWebContentsId())
})

test.afterAll(async () => {
  await app?.close()
})

const dropOn = (selector: string) =>
  page.evaluate((sel) => {
    const target = document.querySelector(sel)!
    const dt = new DataTransfer()
    dt.items.add(new File(['<html><body>pwn</body></html>'], 'evil.html', { type: 'text/html' }))
    target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }))
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
  }, selector)

test('M1: dragover on body is default-prevented', async () => {
  const prevented = await page.evaluate(() => {
    const dt = new DataTransfer()
    dt.items.add(new File(['x'], 'a.mp3', { type: 'audio/mpeg' }))
    const e = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt })
    document.body.dispatchEvent(e)
    return e.defaultPrevented
  })
  expect(prevented).toBe(true)
})

test('M1: drop of an html file on header does not navigate the host', async () => {
  const url = page.url()
  await dropOn('header')
  await page.waitForTimeout(1000)
  expect(page.url()).toBe(url)
  expect(await page.evaluate(() => !!(window as any).__musicMicHost)).toBe(true)
})

test('M1: drop on body while Spotify tab is active does not navigate the host', async () => {
  await expect(page.getByTestId('tab-spotify')).toHaveAttribute('aria-selected', 'true')
  const url = page.url()
  await dropOn('body')
  await page.waitForTimeout(1000)
  expect(page.url()).toBe(url)
  expect(await page.evaluate(() => !!(window as any).__musicMicHost)).toBe(true)
})

test('S1: View menu tab item switches host while an OAuth popup is focused', async () => {
  test.setTimeout(30_000)
  await app.evaluate(({ webContents }, id) => {
    const G = globalThis as any
    G.__popupId = null
    webContents.fromId(id)!.once('did-create-window', (w: Electron.BrowserWindow) => {
      G.__popupId = w.webContents.id
    })
  }, gid)
  await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.executeJavaScript("window.open('https://accounts.google.com/'); 0"), gid)
  await expect.poll(() => app.evaluate(() => (globalThis as any).__popupId), { timeout: 10_000 }).not.toBeNull()
  await app.evaluate(({ BrowserWindow }) => {
    const pop = BrowserWindow.getAllWindows().find((w) => w.webContents.id === (globalThis as any).__popupId)!
    pop.focus()
  })
  await app.evaluate(({ Menu }) => {
    ;(Menu.getApplicationMenu()!.getMenuItemById('tab-local') as Electron.MenuItem).click()
  })
  await expect(page.getByTestId('tab-local')).toHaveAttribute('aria-selected', 'true', { timeout: 5000 })
})

test('S3: application menu has a close role item', async () => {
  const has = await app.evaluate(({ Menu }) => {
    const walk = (items: Electron.MenuItem[]): boolean =>
      items.some((i) => (i as any).role === 'close' || (i.submenu ? walk(i.submenu.items) : false))
    return walk(Menu.getApplicationMenu()!.items)
  })
  expect(has).toBe(true)
})
