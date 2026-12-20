export const spotifyPages = {
  home: '/', search: '/search', favorites: '/collection/tracks', albums: '/collection/albums',
  artists: '/collection/artists', playlists: '/collection/playlists', login: '/login'
} as const
export type SpotifyPage = keyof typeof spotifyPages
export type PlayerRect = { x: number; y: number; width: number; height: number }
const origin = 'https://open.spotify.com'
const accounts = 'https://accounts.spotify.com'

/** 只允许预定义的官方页面。粘贴分享链接时移除分享参数，并重新构造目标地址。 */
export function spotifyTarget(page: SpotifyPage, query?: string): string {
  if (!Object.hasOwn(spotifyPages, page) || typeof page !== 'string') throw new Error('无效的 Spotify 页面')
  if (page === 'login') return accounts + '/login?continue=' + encodeURIComponent(origin + '/')
  if (page !== 'search' || !query) return origin + spotifyPages[page]
  if (typeof query !== 'string') throw new Error('无效的搜索内容')
  const q = query.trim().slice(0, 250)
  if (!q || q === '.' || q === '..') return origin + '/search'
  const item = spotifyItem(q)
  if (item) return item
  return origin + '/search/' + encodeURIComponent(q)
}
export function spotifyItem(input: string): string | undefined {
  try {
    const u = new URL(input)
    if (u.origin !== origin || u.username || u.password) return
    const p = /^\/(?:intl-[a-z-]+\/)?(track|album|artist|playlist|show|episode)\/([a-zA-Z0-9]{22})\/?$/.exec(u.pathname)
    if (p) return origin + '/' + p[1] + '/' + p[2]
  } catch { /* 普通搜索词 */ }
  return
}
export function spotifyNavigation(input: string): boolean {
  try {
    const u = new URL(input)
    return !u.username && !u.password && u.protocol === 'https:' &&
      (u.origin === origin || u.origin === accounts || u.origin === 'https://www.spotify.com')
  } catch { return false }
}
export function spotifyBounds(rect: PlayerRect, scale: number, w: number, h: number): PlayerRect | null {
  if (!rect || ![rect.x,rect.y,rect.width,rect.height,scale,w,h].every(Number.isFinite) ||
      rect.width < 100 || rect.height < 100 || scale <= 0) return null
  const x = Math.max(0, Math.round(rect.x * scale)), y = Math.max(0, Math.round(rect.y * scale))
  const width = Math.min(w - x, Math.round(rect.width * scale))
  const height = Math.min(h - y, Math.round(rect.height * scale))
  return width >= 100 && height >= 100 ? { x, y, width, height } : null
}
