import { signHeader, sha256, type Query } from './sign'
import type { FnAlbum, FnArtist, FnPaged, FnPlaylist, FnTrack, FnUser } from './types'

export const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

export const API_PREFIX = '/music/api/v1'

export interface ApiEnvelope<T> {
  code: number
  msg: string
  data: T
}

export class FnosError extends Error {
  code: number
  constructor(code: number, msg: string) {
    super(msg)
    this.name = 'FnosError'
    this.code = code
  }
}

/** 规范化用户填写的地址：补协议、去尾部斜杠 */
export function normalizeBase(input: string): string {
  let s = (input || '').trim().replace(/\/+$/, '')
  if (!s) throw new FnosError(-1, '请填写 NAS 地址')
  if (/^[a-z][\w+.-]*:\/\//i.test(s) && !/^https?:\/\//i.test(s)) throw new FnosError(-1, '请填写 HTTP 或 HTTPS 地址')
  if (!/^https?:\/\//i.test(s)) s = 'http://' + s
  try {
    const url = new URL(s)
    if (url.username || url.password || !url.hostname) throw new Error('invalid address')
    // 可以原样粘贴浏览器里的飞牛音乐入口，包括 /music 和路由片段。
    const prefix = url.pathname.replace(/\/+$/, '').replace(/\/music$/i, '')
    return url.origin + prefix
  } catch {
    throw new FnosError(-1, '地址格式不正确，例如 192.168.1.100:5666')
  }
}

export interface RequestOptions {
  method?: string
  query?: Query
  body?: unknown
  headers?: Record<string, string>
  timeout?: number
}

export class FnosClient {
  baseUrl = ''
  token = ''
  deviceId = ''
  onUnauthorized: (() => void) | null = null

  constructor(deviceId: string) {
    this.deviceId = deviceId
  }

  /** 底层请求：自动签名 + 注入 Cookie，统一解包 { code, msg, data } */
  async raw<T = unknown>(path: string, opts: RequestOptions = {}): Promise<T> {
    if (!this.baseUrl) throw new FnosError(-1, '尚未连接服务器')
    const { token, baseUrl } = this
    const invalidate = (): void => {
      if (token && token === this.token && baseUrl === this.baseUrl && path !== '/user/logout') this.onUnauthorized?.()
    }
    const method = (opts.method ?? 'GET').toUpperCase()
    const pathname = API_PREFIX + path
    const bodyStr = opts.body === undefined ? undefined : JSON.stringify(opts.body)

    const url = new URL(this.baseUrl + pathname)
    if (opts.query) {
      for (const [k, v] of Object.entries(opts.query)) {
        if (v === null || v === undefined) continue
        url.searchParams.set(k, String(v))
      }
    }

    const headers: Record<string, string> = {
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': 'zh-CN,zh;q=0.9',
      'User-Agent': UA,
      Referer: this.baseUrl + '/',
      authx: signHeader(method, pathname, opts.query, bodyStr),
      ...opts.headers
    }
    if (this.token) headers.Cookie = `music-token=${encodeURIComponent(this.token)}`
    if (bodyStr !== undefined && !headers['Content-Type']) headers['Content-Type'] = 'application/json'
    // 登录握手不能带版本头，否则网关直接拒绝
    if (!headers['X-Music-API'] && !/\/user\/(?:password|auth)-login$/.test(pathname)) {
      headers['X-Music-API'] = 'v1'
    }

    let res: Response
    try {
      res = await fetch(url, {
        method,
        headers,
        body: bodyStr,
        signal: AbortSignal.timeout(opts.timeout ?? 20000)
      })
    } catch (e: unknown) {
      const err = e as { name?: string; message?: string; cause?: { message?: string } }
      const detail = err?.name === 'TimeoutError' ? '连接超时' : err?.cause?.message || err?.message || '网络错误'
      throw new FnosError(-1, `无法连接 NAS：${detail}`)
    }

    const text = await res.text()
    let json: ApiEnvelope<T> | null = null
    try {
      json = JSON.parse(text) as ApiEnvelope<T>
    } catch {
      json = null
    }

    if (!json) {
      if (res.status === 401 || res.status === 403) {
        invalidate()
        throw new FnosError(120001, '登录已过期，请重新登录')
      }
      throw new FnosError(res.status, `服务器响应异常（HTTP ${res.status}）`)
    }
    if (json.code === 120001 || json.code === 99999) {
      invalidate()
      throw new FnosError(json.code, json.msg || '登录已过期，请重新登录')
    }
    if (json.code !== 0) throw new FnosError(json.code ?? -1, json.msg || '请求失败')
    return json.data
  }

  // ---------- 连接与账号 ----------

  /** 探测地址是否可达 */
  async probe(): Promise<void> {
    await this.raw('/initialization/state', { timeout: 8000 })
  }

  async login(
    username: string,
    password: string,
    accessCode?: string
  ): Promise<{ userToken: string; user?: FnUser }> {
    const headers: Record<string, string> = {}
    if (accessCode) {
      headers['x-access-code'] = Buffer.from(accessCode, 'utf8').toString('base64')
      headers['x-access-source'] = 'app'
    }
    const data = await this.raw<{ userToken: string; user?: FnUser }>('/user/password-login', {
      method: 'POST',
      headers,
      body: { username, password: sha256(password), deviceId: this.deviceId },
      timeout: 15000
    })
    if (!data?.userToken) throw new FnosError(-1, '登录失败：服务端未返回 token')
    this.token = data.userToken
    return data
  }

  async logout(): Promise<void> {
    const { token, baseUrl } = this
    if (!token) return
    try {
      await this.raw('/user/logout', { method: 'POST', body: {}, timeout: 6000 })
    } catch {
      /* 忽略登出失败 */
    }
    if (this.token === token && this.baseUrl === baseUrl) this.token = ''
  }

  me(): Promise<FnUser> {
    return this.raw<FnUser>('/user/me')
  }

  // ---------- 曲库 ----------

  trackList(page = 1, size = 200): Promise<FnPaged<FnTrack>> {
    return this.raw<FnPaged<FnTrack>>('/track/list', { query: { page, size } })
  }

  albumList(page = 1, size = 100): Promise<FnPaged<FnAlbum>> {
    return this.raw<FnPaged<FnAlbum>>('/album/list', { query: { page, size } })
  }

  artistList(page = 1, size = 200): Promise<FnPaged<FnArtist>> {
    return this.raw<FnPaged<FnArtist>>('/artist/list', { query: { page, size } })
  }

  playlistList(page = 1, size = 100): Promise<FnPaged<FnPlaylist>> {
    return this.raw<FnPaged<FnPlaylist>>('/playlist/list', { query: { page, size } })
  }

  albumDetail(guid: string): Promise<FnAlbum> {
    return this.raw<FnAlbum>('/album/detail', { query: { guid } })
  }

  artistDetail(guid: string): Promise<FnArtist> {
    return this.raw<FnArtist>('/artist/detail', { query: { guid } })
  }

  playlistDetail(guid: string): Promise<FnPlaylist> {
    return this.raw<FnPlaylist>('/playlist/detail', { query: { guid } })
  }

  /** 实测确认：albumGUID / artistGUID（大写 GUID），歌单用 guid */
  albumTracks(guid: string, page = 1, size = 300): Promise<FnPaged<FnTrack>> {
    return this.raw<FnPaged<FnTrack>>('/track/album-detail/list', { query: { albumGUID: guid, page, size } })
  }

  artistTracks(guid: string, page = 1, size = 300): Promise<FnPaged<FnTrack>> {
    return this.raw<FnPaged<FnTrack>>('/track/artist-detail/list', { query: { artistGUID: guid, page, size } })
  }

  /**
   * 歌单曲目：参数名必须叫 playlistGUID。
   * 2.11.13 及以前传的是 guid，飞牛新版本会直接回 code 100002 invalid arguments，
   * 表现为「歌单点进去有名无歌」（2026-12-08 实测：guid → 100002；playlistGUID → 正常返回 20 首）。
   */
  playlistTracks(guid: string, page = 1, size = 300): Promise<FnPaged<FnTrack>> {
    return this.raw<FnPaged<FnTrack>>('/track/playlist-detail/list', {
      query: { playlistGUID: guid, page, size }
    })
  }

  searchTracks(q: string, page = 1, size = 50): Promise<FnPaged<FnTrack>> {
    return this.raw<FnPaged<FnTrack>>('/search/track', { query: { q, page, size } })
  }

  searchAlbums(q: string, page = 1, size = 50): Promise<FnPaged<FnAlbum>> {
    return this.raw<FnPaged<FnAlbum>>('/search/album', { query: { q, page, size } })
  }

  searchArtists(q: string, page = 1, size = 50): Promise<FnPaged<FnArtist>> {
    return this.raw<FnPaged<FnArtist>>('/search/artist', { query: { q, page, size } })
  }

  searchPlaylists(q: string, page = 1, size = 50): Promise<FnPaged<FnPlaylist>> {
    return this.raw<FnPaged<FnPlaylist>>('/search/playlist', { query: { q, page, size } })
  }

  favorites(page = 1, size = 200): Promise<FnPaged<FnTrack>> {
    return this.raw<FnPaged<FnTrack>>('/favorite-track/list', { query: { page, size } })
  }

  history(page = 1, size = 50): Promise<FnPaged<FnTrack>> {
    return this.raw<FnPaged<FnTrack>>('/play-history/list', { query: { page, size } })
  }

  /**
   * 歌词：GET /lyric/list?trackGUID=<guid>（GUID 为大写，实测确认）
   * 返回 { list: [{guid, source, content, isLRC, offset}], preferred }
   */
  lyricRaw(guid: string): Promise<unknown> {
    return this.raw('/lyric/list', { query: { trackGUID: guid }, timeout: 10000 })
  }
}
