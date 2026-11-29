const SITE_HOSTS = new Set(['open.spotify.com', 'music.youtube.com'])
const POPUP_HOSTS = new Set([
  'accounts.spotify.com',
  'accounts.google.com',
  'appleid.apple.com',
  'www.facebook.com',
  'm.facebook.com',
  'web.facebook.com',
  'open.spotify.com',
  'music.youtube.com',
  'accounts.youtube.com',
  'consent.youtube.com',
  'consent.google.com',
  'challenge.spotify.com'
])

function httpsHostIn(hosts: Set<string>, s: string): boolean {
  try {
    const u = new URL(s)
    return u.protocol === 'https:' && hosts.has(u.hostname) && !u.username && !u.password
  } catch {
    return false
  }
}

export const isSiteUrl = (s: string): boolean => s === 'about:blank' || httpsHostIn(SITE_HOSTS, s)
// www.youtube.com is allowed only for its sign-in path, not the whole host.
function isYoutubeSignin(s: string): boolean {
  try {
    const u = new URL(s)
    return httpsHostIn(new Set(['www.youtube.com']), s) && (u.pathname === '/signin' || u.pathname.startsWith('/signin/'))
  } catch {
    return false
  }
}

export const isPopupUrl = (s: string): boolean => httpsHostIn(POPUP_HOSTS, s) || isYoutubeSignin(s)
export const isGuestNavAllowed = (s: string): boolean => isSiteUrl(s) || isPopupUrl(s)

export const BLACKHOLE_URL = 'https://existential.audio/blackhole/'

// The host window is a single page: only its own index URL (ignoring hash/query, e.g. HMR) may be navigated to.
export function isAllowedHostNavigation(target: string, indexUrl: string): boolean {
  try {
    const strip = (s: string): string => {
      const u = new URL(s)
      u.hash = ''
      u.search = ''
      return u.href
    }
    return strip(target) === strip(indexUrl)
  } catch {
    return false
  }
}
