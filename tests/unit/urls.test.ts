import { describe, it, expect } from 'vitest'
import { isSiteUrl, isPopupUrl, isGuestNavAllowed } from '../../src/shared/urls'

const garbage = ['', 'null', 'undefined', 'not a url', '://', 'https://', 'javascript:alert(1)', 'file:///etc/passwd', '\u0000', 'https://[::1']

describe('isSiteUrl', () => {
  it.each(['about:blank', 'https://open.spotify.com/', 'https://open.spotify.com', 'https://open.spotify.com/album/1?x=y', 'https://music.youtube.com/', 'https://music.youtube.com/watch?v=1'])(
    'accepts %s',
    (s) => expect(isSiteUrl(s)).toBe(true)
  )
  it.each([
    'https://open.spotify.com.evil.example/',
    'https://music.youtube.com@evil.example/',
    'https://open.spotify.com:pw@evil.example/',
    'https://user@open.spotify.com/',
    'https://evil.example/open.spotify.com',
    'https://evilopen.spotify.com/',
    'about:blank#x',
    'about:blank?x',
    'http://open.spotify.com/',
    'http://music.youtube.com/',
    ...garbage
  ])('rejects %j', (s) => expect(isSiteUrl(s)).toBe(false))
})

describe('isPopupUrl', () => {
  const hosts = ['accounts.spotify.com', 'accounts.google.com', 'appleid.apple.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com', 'open.spotify.com', 'music.youtube.com', 'accounts.youtube.com']
  it.each(hosts)('accepts https://%s/path', (h) => expect(isPopupUrl(`https://${h}/path?a=b`)).toBe(true))
  it.each(hosts)('rejects http://%s/', (h) => expect(isPopupUrl(`http://${h}/`)).toBe(false))
  it.each([
    'https://accounts.google.com.evil.example/',
    'https://accounts.google.com@evil.example/',
    'https://evil.accounts.google.com/',
    'https://google.com/',
    'https://facebook.com/',
    'https://example.com/',
    'about:blank',
    ...garbage
  ])('rejects %j', (s) => expect(isPopupUrl(s)).toBe(false))
})

describe('isGuestNavAllowed', () => {
  it.each(['about:blank', 'https://open.spotify.com/', 'https://music.youtube.com/', 'https://accounts.google.com/signin', 'https://accounts.spotify.com/'])('allows %s', (s) =>
    expect(isGuestNavAllowed(s)).toBe(true)
  )
  it.each(['https://example.com/', 'http://accounts.google.com/', 'https://open.spotify.com.evil.example/', 'about:blank#x', ...garbage])('blocks %j', (s) =>
    expect(isGuestNavAllowed(s)).toBe(false)
  )
})

describe('never throws', () => {
  it.each([...garbage, 'x'.repeat(100000)])('%#', (s) => {
    for (const f of [isSiteUrl, isPopupUrl, isGuestNavAllowed]) expect(() => f(s)).not.toThrow()
  })
  it('handles non-string input defensively', () => {
    for (const f of [isSiteUrl, isPopupUrl, isGuestNavAllowed]) for (const v of [undefined, null, 42, {}]) expect(() => f(v as unknown as string)).not.toThrow()
  })
})

describe('consent and sign-in hosts', () => {
  const ok = [
    'https://consent.youtube.com/save',
    'https://consent.google.com/m?continue=https://music.youtube.com/',
    'https://www.youtube.com/signin?next=https://music.youtube.com/',
    'https://challenge.spotify.com/x/y'
  ]
  const bad = [
    'http://consent.youtube.com/save',
    'http://consent.google.com/',
    'http://www.youtube.com/signin',
    'http://challenge.spotify.com/',
    'https://consent.youtube.com.evil.example/',
    'https://consent.google.com.evil.example/',
    'https://www.youtube.com.evil.example/signin',
    'https://challenge.spotify.com.evil.example/',
    'https://consent.youtube.com@evil.example/',
    'https://consent.google.com@evil.example/',
    'https://www.youtube.com@evil.example/signin',
    'https://challenge.spotify.com@evil.example/',
    'https://user@consent.youtube.com/',
    'https://user:pw@challenge.spotify.com/',
    'https://evilconsent.youtube.com/',
    'https://evil.consent.google.com/',
    'https://evil.challenge.spotify.com/',
    'https://evilwww.youtube.com/signin'
  ]
  it.each(ok)('guest nav allows %s', (s) => expect(isGuestNavAllowed(s)).toBe(true))
  it.each(ok)('popup accepts %s', (s) => expect(isPopupUrl(s)).toBe(true))
  it.each(bad)('guest nav blocks %s', (s) => expect(isGuestNavAllowed(s)).toBe(false))
  it.each(bad)('popup rejects %s', (s) => expect(isPopupUrl(s)).toBe(false))
})
