import type { ProbeResult } from './types'

const MUSIC = 'https://music.apple.com'
const PERSONAL_HOSTS = new Set(['api.music.apple.com', 'amp-api.music.apple.com', 'amp-api.music.apple.com.cn'])

export function isAppleMusicPage(raw: string): boolean {
  try {
    const url = new URL(raw)
    return url.origin === MUSIC && !url.username && !url.password
  } catch { return false }
}

/** The renderer can navigate the shared player to a track or search, never an arbitrary URL. */
export function applePlayerTarget(raw?: string): string {
  if (raw === undefined) return MUSIC + '/cn/'
  if (!isAppleMusicPage(raw)) throw new Error('无效的 Apple Music 链接')
  const u = new URL(raw)
  if (/^\/(cn|tw)\/(?:song\/[1-9]\d*|library\/songs|login|)$/.test(u.pathname)) return MUSIC + u.pathname
  if (/^\/(cn|tw)\/library\/playlists$/.test(u.pathname) ||
      /^\/(cn|tw)\/(?:library\/)?playlist\/(?:p|pl)\.[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/.test(u.pathname))
    return MUSIC + u.pathname
  const album = /^\/(cn|tw)\/album\/(\d+)$/.exec(u.pathname)
  const track = u.searchParams.get('i')
  if (album && track === null && /^[1-9]\d*$/.test(album[2])) return MUSIC + u.pathname
  if (album && track && /^\d+$/.test(track)) return MUSIC + u.pathname + '?i=' + track
  const query = u.searchParams.get('term')?.trim()
  if (/^\/(cn|tw)\/search$/.test(u.pathname) && query)
    return MUSIC + u.pathname + '?term=' + encodeURIComponent(query.slice(0, 250))
  throw new Error('无效的 Apple Music 曲目')
}

/** No headers, response bodies or tokens are inspected. Public catalogue and preflight requests do not count. */
export function isApplePersonalResponse(d: {
  webContentsId?: number; statusCode: number; url: string; method: string; fromCache?: boolean
}, windowId: number): boolean {
  if (d.webContentsId !== windowId || d.method !== 'GET' || d.statusCode !== 200 || d.fromCache) return false
  try {
    const u = new URL(d.url)
    return u.protocol === 'https:' && PERSONAL_HOSTS.has(u.host) && !u.username && !u.password &&
      /^\/v1\/me\/(?:library|recommendations|recent|heavy-rotation|ratings|favorites)(?:\/|$)/.test(u.pathname)
  } catch { return false }
}

export type AppleSidebar = { name?: string; library?: boolean; signIn?: boolean }

export function appleAccount(sidebar: AppleSidebar, personal: boolean): ProbeResult | null {
  if (sidebar.signIn) return null
  const name = typeof sidebar.name === 'string' ? sidebar.name.replace(/\s+/g,' ').trim() : ''
  const label = name && name.length <= 80 && !/[@\u0000-\u001f]|^(?:登录|登入|登錄|退出登录|账户|帐户|账号|帳號|帳戶|设置|个人资料|订阅|account|profile|sign ?in|sign ?out|log ?in|apple music|subscribe|try it free)$/i.test(name) ? name : ''
  if (!personal && !(sidebar.library && label)) return null
  return { account: label || 'Apple Music 网页用户', detail: 'Apple Music · 网页已登录' }
}

/** Runs in an isolated world on the official top-level page. Only the visible account control is read. */
export const appleSidebarScript = String.raw`(() => {
  if (location.origin !== 'https://music.apple.com') return {}
  const visible = el => el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'
  const first = (root, selector) => Array.from(root.querySelectorAll(selector)).find(visible)
  const nav = first(document, '[data-testid="navigation"], [data-testid="sidebar"], .navigation, .sidebar, aside, nav, [role="navigation"]')
  const links = [...document.querySelectorAll('a[href*="/library/"]')].filter(a =>
    visible(a) && a.origin === location.origin && /\/library\/(?:songs|albums|artists|recently-added|playlists)(?:\/|$)/.test(a.pathname))
  const library = new Set(links.map(a => a.pathname)).size >= 2
  const selector = '[data-testid="account-button"], [data-testid="user-menu-button"], [data-testid="account-menu-button"], [data-testid="user-account-button"], .account-button, .user-menu__button, .user-account__button, .navigation__account button, button[class*="account-button"]'
  const button = first(document, selector) || (nav && first(nav, 'button[data-testid*="account"], button[class*="user-menu"], button[class*="profile"], button[class*="account"]'))
  const signIn = !!first(document, '[data-testid="sign-in-button"], [data-testid="auth-sign-in-button"], .auth-button--sign-in')
    || !!(nav && Array.from(nav.querySelectorAll('button')).some(b => visible(b) && /^(?:登录|登入|登錄|sign in|log in)$/i.test(b.innerText.trim())))
  const name = (button?.innerText || '').trim().slice(0, 81)
  return { name, library, signIn }
})()`
