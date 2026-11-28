import { describe, it, expect } from 'vitest'
import { isAllowedHostNavigation } from '../../src/shared/urls'

const packaged = 'file:///Applications/Music%20Mic.app/Contents/Resources/app.asar/out/renderer/index.html'
const dev = 'http://localhost:5173/'

describe('isAllowedHostNavigation', () => {
  it('allows the exact index URL', () => {
    expect(isAllowedHostNavigation(packaged, packaged)).toBe(true)
    expect(isAllowedHostNavigation(dev, dev)).toBe(true)
  })
  it('ignores hash and query (HMR reload)', () => {
    expect(isAllowedHostNavigation(dev + '#x', dev)).toBe(true)
    expect(isAllowedHostNavigation(dev + '?t=123', dev)).toBe(true)
    expect(isAllowedHostNavigation(packaged + '#/a?b=1', packaged)).toBe(true)
  })
  it('rejects a foreign file:// URL against a file:// host', () => {
    expect(isAllowedHostNavigation('file:///tmp/x.html', packaged)).toBe(false)
    expect(isAllowedHostNavigation('file:///Applications/Music%20Mic.app/Contents/Resources/app.asar/out/renderer/other.html', packaged)).toBe(false)
  })
  it.each(['https://example.com/', 'http://localhost:5174/', 'http://localhost:5173/other', 'javascript:alert(1)', 'data:text/html,hi', 'about:blank', '', 'not a url'])(
    'rejects %j',
    (t) => {
      expect(isAllowedHostNavigation(t, dev)).toBe(false)
      expect(isAllowedHostNavigation(t, packaged)).toBe(false)
    }
  )
})
